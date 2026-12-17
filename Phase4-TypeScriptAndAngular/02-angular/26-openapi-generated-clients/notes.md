# OpenAPI-Generated Clients

> Angular · Topic 26 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

An ASP.NET Core API can describe itself in an OpenAPI document: every route, parameter, request body, response and schema, as JSON. A code generator can turn that document into TypeScript interfaces for the DTOs and ready-made Angular services that call each endpoint, so nobody hand-copies `TaskResponse` into TypeScript and nobody misspells a route. This note looks at the documents the Phase 2 Task API produces (and why they are not yet good enough to generate from), compares the main generators (openapi-generator's `typescript-angular`, NSwag and Kiota), and shows how to regenerate the client from a script so it never drifts from the C# code.

## Why Generate a Client

| | Hand-written services | Generated client |
| --- | --- | --- |
| DTO interfaces | Copied by hand from C#, drift silently | Regenerated from the API, always match the document |
| Routes and verbs | Strings in each service, typos found at runtime | One method per operation |
| A renamed property in C# | Breaks at runtime, in production | Breaks the TypeScript build after regenerating |
| Code you own | All of it | Only the wrapper around it |
| Quality depends on | Discipline | How accurately the API describes itself |

The C# side has the same tools: NSwag and Kiota also generate C# clients, Visual Studio's "Connected Services" and `dotnet-openapi` wrap them, and Refit is the hand-written-interface alternative. The last row of the table is the important one: a generator can only be as precise as the document, so most of the work is on the ASP.NET Core side.

## The Task API's OpenAPI Documents

`Program.cs` registers **two** generators, and `UseRequiredPipeline` maps both only in Development:

```csharp
builder.Services.AddOpenApi();          // Microsoft.AspNetCore.OpenApi (built in since .NET 9)
builder.Services.AddSwaggerGen(c => { /* Bearer security scheme */ });   // Swashbuckle

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();                   // GET /openapi/v1.json
    app.UseSwagger();                   // GET /swagger/v1/swagger.json
    app.UseSwaggerUI();                 // the interactive UI at /swagger
}
```

| | `AddOpenApi()` + `MapOpenApi()` | `AddSwaggerGen()` + `UseSwagger()` |
| --- | --- | --- |
| Package in the csproj | `Microsoft.AspNetCore.OpenApi` 9.0.15 | `Swashbuckle.AspNetCore.*` 9.0.6 |
| URL | `/openapi/v1.json` | `/swagger/v1/swagger.json` |
| OpenAPI version | 3.0 with the 9.x package; the 10.x package defaults to 3.1 | 3.0 |
| Bearer security scheme | Not configured | Configured (`AddSecurityDefinition`) |
| Build-time generation | `Microsoft.Extensions.ApiDescription.Server` | Swashbuckle's own CLI tool |

Pick one document as the contract; two generators can disagree on details such as nullability and names, and a client generated from one will not match a test written against the other. Microsoft's own templates moved to `AddOpenApi()` from .NET 9, so it is the natural long-term choice; its security scheme can be added with a document transformer. Background on OpenAPI and Swagger UI is in Phase 2's [OpenAPI and Swagger](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/OpenAPIandSwagger.md).

### Getting the document out of the API

**From the running API** (Development only). `-k` accepts the development certificate:

```bash
curl -k https://localhost:7060/openapi/v1.json -o openapi/task-api.json
```

**At build time**, without running the API: add the `Microsoft.Extensions.ApiDescription.Server` package, and `dotnet build` writes the document next to the build output (by default named after the project). Two MSBuild properties put it somewhere useful:

```xml
<PropertyGroup>
  <OpenApiDocumentsDirectory>../../../client/openapi</OpenApiDocumentsDirectory>
  <OpenApiGenerateDocumentsOptions>--file-name task-api</OpenApiGenerateDocumentsOptions>
</PropertyGroup>
```

The build-time tool works by launching the app's entry point with a mock server, so startup code runs. In the Task API that includes reading the PEM key file in `AddAuthInfrastructure`, the database check in `UseRequiredPipeline` and the identity seeding, any of which fails on a build agent. Guard such code with the check Microsoft documents:

```csharp
using System.Reflection;

var isGeneratingOpenApi = Assembly.GetEntryAssembly()?.GetName().Name == "GetDocument.Insider";
if (!isGeneratingOpenApi)
{
    // code that needs keys, databases or secrets
}
```

## Make the Document Worth Generating From

Generating from the Task API's current document gives a weak client. Each problem below comes from the C# code, and each fix is on the C# side:

| What the generator sees | Cause in the Task API | Fix in C# |
| --- | --- | --- |
| `register`, `login`, `refresh` return no schema, so the generated method returns `any` or nothing typed | `AuthController` actions return `IActionResult` | Return `ActionResult<AuthResponse>`, or add `[ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]` |
| Every `TaskResponse` property is optional and nullable (`id?: string \| null`) | All properties are declared nullable (`Guid?`, `string?`) | Make properties non-nullable and mark them `required` where they always have a value |
| `status` and `priority` are plain `string` | The response maps the enums with `.ToString()` | Expose `TaskItemStatus` and `TaskPriority` and add `JsonStringEnumConverter`, so the schema lists `Todo`, `InProgress`, `Done` |
| Method names built from path and verb (something like `apiTaskIdStatusPatch`) | No `operationId` on any action | Name the routes: `[HttpPatch("{Id:guid}/status", Name = "UpdateTaskStatus")]`; the route name becomes the `operationId` |
| Error responses are undocumented | Controllers return anonymous `{ error }` and `{ errors }` objects; `ValidationFilter` returns its own shape | Document them with `[ProducesResponseType<...>(400)]`, ideally after standardising on `ProblemDetails` ([Error handling](../31-error-handling-and-debugging/notes.md)) |
| Tag `Task` produces a service named like your own | Tags come from controller names | Choose a service suffix in the generator (`Api`) or set tags explicitly |

```csharp
// Enums as strings everywhere (request binding, responses and the OpenAPI schema)
builder.Services.AddControllers(o => o.Filters.Add<ValidationFilter>())
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
```

After those changes, the generated model reads like the C# record instead of a bag of optional strings:

```ts
// what a good document lets the generator produce (shape, not exact generator output)
export interface TaskResponse {
  id: string;
  projectId: string | null;
  title: string;
  description: string | null;
  status: 'Todo' | 'InProgress' | 'Done';
  priority: 'Low' | 'Medium' | 'High';
  dueDate: string;            // DateTimeOffset → ISO string; JSON has no date type
}
```

## The Generators

| | openapi-generator `typescript-angular` | NSwag (Angular template) | Kiota (TypeScript) |
| --- | --- | --- | --- |
| Install | npm wrapper `@openapitools/openapi-generator-cli`; the generator itself is a Java program, so it needs a Java runtime | npm `nswag` or the .NET tool / `NSwag.MSBuild`; needs .NET | `kiota` CLI (a .NET tool or standalone binary) |
| Output | One injectable service per tag plus model interfaces, many files | One file with client classes and DTOs | Fluent request builders plus models |
| HTTP stack | Angular `HttpClient` | Angular `HttpClient` | `fetch` through Kiota's request adapter |
| Interceptors, `HttpTestingController`, XSRF | Work | Work | Do not apply: Kiota bypasses `HttpClient` |
| Return type | `Observable<T>` | `Observable<T>` | `Promise<T \| undefined>` |
| Base URL | `provideApi(basePath)` or a `Configuration` provider | `API_BASE_URL` injection token | Set on the request adapter |
| Best for | Angular-idiomatic clients, many options | .NET teams already using NSwag for C# clients, MSBuild integration | The same client shape across many languages, very large APIs |

Other tools exist: `ng-openapi-gen` and `orval` generate Angular services too, and `openapi-typescript` generates types only, which [Runtime validation and API contracts](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md) covers together with validating responses at runtime.

### openapi-generator: `typescript-angular`

```bash
npx @openapitools/openapi-generator-cli generate \
  -i openapi/task-api.json \
  -g typescript-angular \
  -o src/app/api/generated \
  --additional-properties=providedIn=root,stringEnums=true,fileNaming=kebab-case,serviceSuffix=Api,useSingleRequestParameter=true
```

| Option | Effect |
| --- | --- |
| `providedIn=root` | Services are tree-shakable root singletons (the default) |
| `stringEnums=true` | Emits string enums instead of objects for enum values |
| `fileNaming=kebab-case` | Matches Angular's file naming |
| `serviceSuffix=Api` | `TaskApi` and `AuthApi` instead of `TaskService` and `AuthService`, which would clash with your own `AuthService` |
| `useSingleRequestParameter=true` | Each method takes one object with named parameters, so adding a parameter does not shift positional arguments |
| `ngVersion` | The Angular version to target; it defaults to a recent version |

The first run creates `openapitools.json`, which pins the generator version; commit it so every machine generates identical code. Recent versions of the generator emit a `provideApi()` function for standalone apps (older ones use an `ApiModule` with a `Configuration`):

```ts
// app.config.ts
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideApi } from './api/generated';
import { authInterceptor } from './auth/auth.interceptor';

export const appConfig = {
  providers: [
    provideHttpClient(withInterceptors([authInterceptor])),   // generated calls pass through it
    provideApi(''),                                            // base path: same origin (or the dev proxy)
  ],
};
```

Override the base path deliberately. If the document carries a `servers` entry (a runtime document often lists the URL it was fetched from, such as `https://localhost:7060`), the generator uses it as the default, and production would call your laptop. With a runtime `config.json` ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)), provide the generated `Configuration` class from a factory instead: `{ provide: Configuration, useFactory: () => new Configuration({ basePath: inject(APP_CONFIG).apiBaseUrl }) }`.

Calling it looks like calling your own service; the exact method names come from the `operationId`s:

```ts
private readonly taskApi = inject(TaskApi);

load(id: string) {
  return this.taskApi.getTaskById({ id });   // Observable<TaskResponse>, through HttpClient and the interceptors
}
```

### NSwag

NSwag reads either the OpenAPI document or, from .NET, the compiled API itself, and its `Angular` template generates `HttpClient`-based client classes in a single file. Settings that matter for Angular are `Template` (`Angular`), `HttpClass` (`HttpClient`), `InjectionTokenType`, `RxJsVersion`, `UseSingletonProvider` and the base-URL token name (`API_BASE_URL` by default):

```bash
nswag openapi2tsclient /input:openapi/task-api.json /output:src/app/api/task-api.client.ts /template:Angular
```

```ts
import { API_BASE_URL } from './api/task-api.client';

{ provide: API_BASE_URL, useFactory: () => inject(APP_CONFIG).apiBaseUrl },
```

Its main attraction for a .NET team is `NSwag.MSBuild`: the API's `dotnet build` can regenerate the TypeScript client in the same step, from the same tool that generates C# clients for other services. Be aware that the generated code requests responses as blobs and parses them itself, and reports failures with its own exception type, so a global error interceptor that inspects `HttpErrorResponse.error` sees a `Blob` rather than parsed JSON.

### Kiota

Kiota generates a fluent client: `client.api.task.byId(id).get()`. It is the generator behind Microsoft Graph's SDKs and produces the same shape in C#, TypeScript, Java and other languages.

```bash
kiota generate -l typescript -d openapi/task-api.json -c TaskApiClient -o src/app/api/kiota
```

```ts
import { AnonymousAuthenticationProvider } from '@microsoft/kiota-abstractions';
import { FetchRequestAdapter } from '@microsoft/kiota-http-fetchlibrary';
import { createTaskApiClient } from './api/kiota/taskApiClient';

const adapter = new FetchRequestAdapter(new AnonymousAuthenticationProvider());
const client = createTaskApiClient(adapter);
```

In an Angular app the trade-off is that Kiota uses `fetch`, not `HttpClient`: your interceptors (auth, refresh-on-401, `X-ClientId`), Angular's XSRF support and `provideHttpClientTesting` do not apply, and results are Promises. You would re-implement token handling as a Kiota authentication provider. Choose it when cross-language consistency matters more than Angular integration.

## Regenerating From a Build Script

The client is only useful if regenerating it is one command that everyone (and CI) runs the same way:

```json
{
  "scripts": {
    "api:fetch": "curl -k https://localhost:7060/openapi/v1.json -o openapi/task-api.json",
    "api:generate": "openapi-generator-cli generate -i openapi/task-api.json -g typescript-angular -o src/app/api/generated --additional-properties=providedIn=root,stringEnums=true,fileNaming=kebab-case,serviceSuffix=Api,useSingleRequestParameter=true",
    "api": "npm run api:fetch && npm run api:generate",
    "prebuild": "npm run api:generate"
  }
}
```

- `api:fetch` is a developer convenience; in CI the document comes from the API's build (`Microsoft.Extensions.ApiDescription.Server`) instead, so no running API is needed.
- `prebuild` regenerates from the committed `openapi/task-api.json` before every `npm run build`, so the client can never be older than the spec in the repository.
- In CI, rebuild the API, regenerate the spec, and fail if it differs from the committed one (`git diff --exit-code openapi/`). Then a C# change that alters the contract cannot be merged without the spec change, and the TypeScript build shows what broke.

Policies that keep this healthy:

| Question | Recommendation |
| --- | --- |
| Commit the spec? | Yes: it is the reviewed contract, and a diff of it in a pull request shows API changes plainly |
| Commit generated code? | Either works. Committing shows diffs in review and lets CI build without Java or .NET; generating keeps the repository smaller. Never both stale |
| Edit generated files? | Never; the next run overwrites them. Fix the C# side or a generator option |
| Lint and format generated code? | Exclude the generated folder from ESLint and Prettier |
| Use generated DTOs in components? | Prefer a thin wrapper (repository or facade) that maps wire DTOs to UI models where they differ, so an API rename touches one file |

## Common Mistakes

- **Generating from a vague document** and blaming the generator for `any` returns, optional-everything models and `apiTaskIdGet` method names; fix `IActionResult`, nullability, enums and `operationId`s in C#.
- **Mixing two documents** (the built-in one and Swashbuckle's) as the contract, which disagree in details.
- **Editing generated files by hand**, then losing the edits on the next run.
- **Letting the generated default base path reach production**, because the document's `servers` entry said `https://localhost:7060`.
- **Choosing a fetch-based client in an Angular app** and then wondering why the auth interceptor never runs.
- **Service names that clash** with your own classes (`AuthService`) because the generator's default suffix is `Service`.
- **Not pinning the generator version**, so two developers generate different code from the same spec.
- **Regenerating by hand "when someone remembers"** instead of from a script that CI enforces.
- **Build-time document generation failing on CI** because the API's startup reads key files or connects to a database; guard that code.

## Key Takeaways

- The OpenAPI document is the contract; a generator turns it into Angular services and DTO interfaces, but only as accurately as the API describes itself.
- The Task API serves two documents in Development (`/openapi/v1.json` and `/swagger/v1/swagger.json`); pick one, and fix `IActionResult` returns, nullable-everything DTOs, string enums and missing `operationId`s first.
- openapi-generator's `typescript-angular` and NSwag's Angular template use `HttpClient`, so interceptors and testing utilities keep working; Kiota uses `fetch` and suits multi-language consistency instead.
- Set the base URL explicitly (`provideApi`, `Configuration` or `API_BASE_URL`), ideally from runtime configuration.
- Regenerate from a script, commit and diff the spec in CI, pin the generator version, and never edit generated code.

## Interview Questions

### Junior (0–1 year)

**Q1. What is an OpenAPI document, and where does the Task API expose one?**
It is a machine-readable JSON (or YAML) description of an HTTP API: its paths, verbs, parameters, request and response bodies and schemas. Tools use it for documentation UIs, testing and client generation. The Task API serves two in Development: `/openapi/v1.json` from `AddOpenApi()`/`MapOpenApi()`, and `/swagger/v1/swagger.json` from Swashbuckle, which also powers the Swagger UI at `/swagger`.

**Q2. Why generate an Angular client instead of writing the services by hand?**
Hand-written interfaces and URLs are copies of the C# code, and copies drift: a renamed property or route becomes a runtime bug. A generated client is rebuilt from the API's own description, so a contract change shows up as a TypeScript compile error after regenerating. It also removes boilerplate: one method per operation, typed parameters and typed responses.

**Q3. Should you edit the generated files?**
No. The next generation overwrites them, silently undoing the change. If the output is wrong, fix the source: the C# attributes and types that shape the document, or the generator's options. If you need extra behaviour, wrap the generated service in your own service or add an interceptor.

**Q4. Do Angular interceptors still run for calls made by a generated client?**
For clients built on Angular's `HttpClient`, such as openapi-generator's `typescript-angular` and NSwag's Angular template, yes: they inject `HttpClient`, so every interceptor registered with `provideHttpClient(withInterceptors(...))` applies. Kiota's TypeScript client uses `fetch` through its own request adapter, so interceptors, Angular's XSRF handling and `HttpTestingController` do not see its requests.

**Q5. The generated `TaskResponse` has every property optional and nullable. Why?**
The generator copies what the document says, and the document copies the C# types: `TaskResponse` declares every property nullable (`Guid?`, `string?`), so the schema marks them nullable and not required. The fix is in C#: non-nullable types and `required` members for values that always exist, after which the generated interface has `id: string` instead of `id?: string | null`.

### Mid-level (2–4 years)

**Q6. Compare openapi-generator, NSwag and Kiota for an Angular front end.**
openapi-generator's `typescript-angular` produces idiomatic Angular code (injectable services per tag, Observables, `HttpClient`) with many options, but the generator runs on Java. NSwag produces `HttpClient`-based clients in one file, runs on .NET and integrates with MSBuild, which suits teams already generating C# clients with it. Kiota generates fluent request builders with the same shape in many languages but uses `fetch` and Promises, bypassing Angular's HTTP pipeline. For an Angular app that depends on interceptors, either of the first two; Kiota when cross-language consistency or a very large API (like Microsoft Graph) matters most.

**Q7. The generated methods are called `apiTaskIdStatusPatch`. Why, and how do you fix it?**
Generators name methods after each operation's `operationId`; when it is missing, they build a name from the path and verb. ASP.NET Core sets the `operationId` from the route name, and the Task API's actions have none. Add names to the route attributes (`[HttpPatch("{Id:guid}/status", Name = "UpdateTaskStatus")]`, unique across the app) or set them with a generator option or document transformer. The method then becomes `updateTaskStatus(...)`, and renaming a C# method no longer changes the client.

**Q8. How do you point a generated client at the right API URL in each environment?**
Override the base path at startup instead of trusting the document: `provideApi('')` (or a factory-provided `Configuration`) for openapi-generator, the `API_BASE_URL` token for NSwag. Take the value from runtime configuration (`config.json` loaded before bootstrap) so one build works everywhere, or use an empty base path with same-origin hosting and the dev proxy. The trap is the document's `servers` entry: a document fetched from a developer's machine says `https://localhost:7060`, and a client that keeps that default calls localhost in production.

**Q9. The generated `login` method returns nothing typed. What is wrong on the API side?**
`AuthController.Login` returns `Task<IActionResult>`, which tells the OpenAPI generator nothing about the success body, so the operation has no response schema. Return `ActionResult<AuthResponse>` or add `[ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]`, plus attributes for the documented error responses (`401` with its error body). The other controllers already return `ActionResult<TaskResponse>`, which is why their methods are typed.

**Q10. How would you keep the generated client in sync with the API?**
Make the spec a build artifact: the API's build writes it (`Microsoft.Extensions.ApiDescription.Server`) into the repository, CI fails if the committed spec differs from what the build produces, and the front end regenerates the client from that spec in a `prebuild` script with a pinned generator version. A contract change then appears as a spec diff in the pull request and as TypeScript errors wherever the client is used, before anything is deployed.

**Q11. Build-time OpenAPI generation fails on the build server, but the API runs fine locally. Why?**
The build-time tool launches the app's entry point (with a mock server) to discover endpoints, so all startup code runs on the build agent. The Task API reads PEM key files during service registration, checks the database connection and seeds identity data, each of which fails where those resources do not exist. Wrap such code in a check for the `GetDocument.Insider` entry assembly, or move it behind configuration that the build sets, so document generation only needs what describing the endpoints needs.

### Senior (5+ years)

**Q12. Contract-first or code-first: should the OpenAPI document be written by hand and the C# code generated from it, or generated from the C# code?**
Code-first (the Task API's approach) keeps one source of truth in C# that compiles and is tested, and fits a team that owns both sides; its risk is accidental contract changes from refactoring, and documents that only describe what attributes happen to say. Contract-first makes the API design an explicit, reviewable artifact that several teams agree on before implementation and lets front end and back end work in parallel against mocks; its cost is keeping hand-written YAML and the implementation aligned, usually with generated server stubs or contract tests. Recommendation: code-first with the spec committed and diffed in CI for a single team owning API and SPA; contract-first when the API is a product consumed by other teams or external clients.

**Q13. How do you stop a backend change from breaking the Angular app in production?**
Detect it before merge: CI regenerates the spec from the API, compares it with the main branch using an OpenAPI diff tool that classifies breaking changes (removed fields, new required parameters, changed types), and fails or requires an explicit approval. Regenerate the client in the same pipeline so the front-end build fails on incompatible changes. Then manage the rollout: additive changes first, removals only after the client stopped using them, and versioned endpoints when a break is unavoidable, because the deployed SPA and the API are released separately and old tabs keep running old code. Recommendation: automated breaking-change detection on every API pull request, plus an expand-then-contract release policy.

**Q14. The team wants to use generated DTOs directly in components, stores and forms. Is that a good idea?**
It is quick, and for simple CRUD screens it can be fine. But it couples every component to the wire format: an API rename ripples through templates, nullable wire types leak into the UI, and UI-only state (selection, editing flags) has nowhere to live. Mixing generated services into components also makes them harder to test. A thin layer (a repository or facade per feature) that calls the generated service and maps DTOs to UI models where they differ contains the change to one place. Recommendation: generated code is infrastructure; let it be imported only by data-access services, enforce that with a lint boundary rule, and map at that edge.

**Q15. Your API has 300 operations. The generated client is huge. How do you keep bundle size and build time under control?**
Check what actually ships: `providedIn: 'root'` services that no lazy route injects are tree-shaken, but a single generated file with every client and DTO (NSwag's default) or a barrel that re-exports everything can defeat that, and model interfaces cost nothing at runtime anyway. Options: generate one service per tag and import them from feature routes so they land in lazy chunks; split the document per bounded context (multiple OpenAPI documents in ASP.NET Core, one generated package each); in a monorepo, put each generated client in its own library so only affected projects rebuild. Measure with the bundle analyzer before and after. Recommendation: per-tag services imported only from lazy feature code, separate documents per domain once the API is large, and a bundle budget in CI so growth is noticed.

> **Note:** Related questions answered elsewhere: [Runtime validation and API contracts](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md) (generating types only, and validating responses at runtime); [HttpClient](../20-httpclient/notes.md) (typed requests by hand); [Error handling and debugging](../31-error-handling-and-debugging/notes.md) (mapping `ProblemDetails` and validation errors onto the UI).

## References

- [Microsoft Learn: Generate OpenAPI documents](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/aspnetcore-openapi)
- [Microsoft Learn: Use the generated OpenAPI documents](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/using-openapi-documents)
- [Microsoft Learn: Get started with Swashbuckle and ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/tutorials/getting-started-with-swashbuckle)
- [Microsoft Learn: Get started with NSwag and ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/tutorials/getting-started-with-nswag)
- [Microsoft Learn: Build API clients for TypeScript with Kiota](https://learn.microsoft.com/en-us/openapi/kiota/quickstarts/typescript)
- [OpenAPI Generator: typescript-angular generator](https://openapi-generator.tech/docs/generators/typescript-angular/)
- [NSwag wiki: TypeScriptClientGenerator](https://github.com/RicoSuter/NSwag/wiki/TypeScriptClientGenerator)
- [OpenAPI Specification](https://spec.openapis.org/oas/v3.1.1.html)
