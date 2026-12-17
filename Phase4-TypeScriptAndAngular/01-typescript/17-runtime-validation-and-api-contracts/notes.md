# Runtime Validation and API Contracts

> TypeScript · Topic 17 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

TypeScript checks your code, not your data. Every type is erased before the code runs, so when JSON arrives from the ASP.NET Core API, nothing compares it with the `TaskResponse` interface you wrote. If the API renames a field, sends `null`, or a proxy returns an HTML error page, the type still says everything is fine, and the app crashes later, far from the cause. On the server you never think about this: model binding and System.Text.Json convert the JSON into C# objects and fail loudly when they cannot, and FluentValidation checks the rules. A TypeScript client has to add both steps itself. This note explains why types cannot check data, how a schema library (Zod or Valibot) checks JSON and gives you the TypeScript type from the same definition, where validation belongs, how to generate TypeScript types from the API's OpenAPI document, and how to keep those types in sync with the C# DTOs. The demo builds a tiny schema library in the style of Zod, so it runs with plain Node and shows how the mechanism works.

## Types Disappear at Runtime

`JSON.parse` returns `any`, and so does `response.json()` (its type is `Promise<any>`). Annotating the result or casting it with `as` is a statement you make to the compiler, not a check:

```ts
interface TaskResponseByHand {
  id: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
}

// What the server actually sent: a renamed field, a null and a number where a string was expected.
const body = '{"id":"3f2b8c1e-5d4a-4b6e-9c7d-1a2b3c4d5e6f","name":"Write notes","status":2,"dueDate":null}';

const cast = JSON.parse(body) as TaskResponseByHand; // compiles: JSON.parse returns any
console.log('  typeof title:', typeof cast.title, '| typeof status:', typeof cast.status);
// →   typeof title: undefined | typeof status: number
cast.title.toUpperCase();
// →   crash far from the cause: Cannot read properties of undefined (reading 'toUpperCase')
```

Angular's `HttpClient` works the same way. `http.get<TaskResponse>(url)` is a typed cast: the type argument only tells the compiler what to assume ([HttpClient](../../02-angular/20-httpclient/notes.md)).

| Step | ASP.NET Core receiving JSON | TypeScript client receiving JSON |
| --- | --- | --- |
| Parse | System.Text.Json | `JSON.parse` / `response.json()` |
| Convert to typed objects | Deserializer creates a `CreateTaskRequest`; a string where an `int` belongs throws `JsonException`, and `[ApiController]` turns it into a 400 | Nothing. The plain object is used as-is, whatever its shape |
| Check business rules | FluentValidation (`CreateTaskValidator`), DataAnnotations | Nothing, unless you add it |
| Result of bad data | A 400 response before your code runs | `undefined` or the wrong type somewhere later |

> **Note:** Type the result of parsing as `unknown`, not `any`. `unknown` forces a check before use ([Type narrowing](../06-type-narrowing/notes.md)); `any` silently turns checking off.

## Where Data Enters the App

Validate at the **trust boundaries**, the places where data comes from outside your compiled code, and trust the types everywhere inside:

- HTTP responses, including error bodies (`ProblemDetails`, the Task API's `{ Message, Instance, TraceId, Errors }` validation shape).
- `localStorage` and `sessionStorage` (written by an older version of your app, or edited by the user).
- URL route and query parameters.
- Real-time messages (SignalR, WebSockets) and `postMessage` from other windows.
- Configuration loaded at runtime (a `config.json` fetched at startup).

This mirrors the backend rule that DTOs are validated at the controller boundary, and domain code then relies on them.

## Option 1: Hand-Written Type Guards

A type guard (`function isTask(v: unknown): v is TaskResponse`, from [Type narrowing](../06-type-narrowing/notes.md)) checks a value and narrows its type. It works, but you write the shape twice, once as the interface and once as the checks, and nothing stops the two from drifting apart. For one or two small shapes it is fine. For an API with dozens of DTOs, use a schema. ([Project 1](../../03-projects/01-typed-api-client/notes.md) builds small composable decoders by hand, which is the middle ground.)

## Option 2: A Schema Library

A **schema** is a value that describes a shape. It can check data at runtime, and, through TypeScript's type inference, it can also produce the static type. You write the shape once, and the type and the check cannot drift apart.

### How it works

The demo implements the idea in about 80 lines. Each schema is an object with a `safeParse` method, and its type parameter records what a successful parse returns. `Infer` reads that parameter back out, using a conditional type with `infer` ([Topic 12](../12-mapped-conditional-template-types/notes.md)):

```ts
type Issue = { path: string; message: string };
type Result<T> = { success: true; data: T } | { success: false; issues: Issue[] };

interface Schema<T> {
  safeParse(value: unknown, path?: string): Result<T>;
}

type Infer<S> = S extends Schema<infer T> ? T : never;

const TaskResponse = s.object({
  id: s.string(),
  title: s.string(),
  description: s.nullable(s.string()),
  status: s.oneOf(['Todo', 'InProgress', 'Done']),
  dueDate: s.isoDateTime(),
});
type TaskResponse = Infer<typeof TaskResponse>;
// → { id: string; title: string; description: string | null; status: "Todo" | "InProgress" | "Done"; dueDate: Date }
```

The same bad JSON as before now produces a report that names every problem and where it is:

```text
2. The same JSON through a schema
  $.title: expected string, received undefined
  $.description: expected string, received undefined
  $.status: expected one of Todo|InProgress|Done, received 2
  $.dueDate: expected ISO date-time string, received null
```

Two details matter. `description: null` passes but a **missing** `description` fails, because `nullable` accepts `null`, not `undefined` (the same "missing vs `undefined`" distinction as `exactOptionalPropertyTypes` in [Topic 16](../16-tsconfig-and-strict-mode/notes.md)). And a valid response comes out **transformed**: `dueDate` is a `Date`, and keys the schema does not know (`internalNotes`) are dropped (`→   keys: id, title, description, status, dueDate`). Zod and Valibot work the same way, with many more types, better messages and years of edge cases handled.

### Zod

[Zod](https://zod.dev) is the most widely used schema library. Schemas are built with methods on `z`. The code below uses Zod 4 (`npm install zod`):

```ts
import { z } from 'zod';

const TaskStatus = z.enum(['Todo', 'InProgress', 'Done']);
const TaskPriority = z.enum(['Low', 'Medium', 'High']);

export const TaskResponse = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  title: z.string(),
  description: z.string().nullable(),
  status: TaskStatus,
  priority: TaskPriority,
  dueDate: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
});
export type TaskResponse = z.infer<typeof TaskResponse>; // the output type: dueDate is a Date

export const TaskListResponse = z.object({
  tasks: z.array(TaskResponse),
  page: z.number().int(),
  pageSize: z.number().int(),
  totalCount: z.number().int(),
  totalPages: z.number().int(),
});
```

`parse` returns the typed value or throws a `ZodError`. `safeParse` never throws and returns `{ success, data }` or `{ success, error }`, where `error.issues` lists every problem with its path:

```ts
const result = TaskResponse.safeParse({ ...validTask, status: 'Archived', dueDate: undefined });
if (!result.success) {
  for (const issue of result.error.issues) console.log(issue.path.join('.'), '|', issue.message);
}
// → status | Invalid option: expected one of "Todo"|"InProgress"|"Done"
// → dueDate | Invalid input: expected string, received undefined
```

`z.prettifyError(result.error)` formats the same issues as readable text for logs. `z.infer<typeof X>` is the output type (after transforms); `z.input<typeof X>` is the type before them (`dueDate: string`), which is the type of the raw JSON.

### Valibot

[Valibot](https://valibot.dev) has the same model with a different API: schemas are built from small, separate functions, and checks are chained with `pipe`. Because each function is a separate import, a bundler can drop the ones you do not use, which keeps the browser bundle small. The code below uses Valibot 1 (`npm install valibot`):

```ts
import * as v from 'valibot';

export const TaskResponse = v.object({
  id: v.pipe(v.string(), v.uuid()),
  projectId: v.pipe(v.string(), v.uuid()),
  title: v.string(),
  description: v.nullable(v.string()),
  status: v.picklist(['Todo', 'InProgress', 'Done']),
  priority: v.picklist(['Low', 'Medium', 'High']),
  dueDate: v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s))),
});
export type TaskResponse = v.InferOutput<typeof TaskResponse>;

const result = v.safeParse(TaskResponse, { ...validTask, status: 'Archived' });
if (!result.success) {
  for (const issue of result.issues) console.log(v.getDotPath(issue), '|', issue.message);
}
// → status | Invalid type: Expected ("Todo" | "InProgress" | "Done") but received "Archived"
```

| | Zod | Valibot |
| --- | --- | --- |
| API style | Methods: `z.string().nullable()` | Functions: `v.nullable(v.string())`, `v.pipe(...)` |
| Bundle size | Larger; Zod 4 also ships `zod/mini`, a function-based variant | Small: unused functions are tree-shaken |
| Infer the type | `z.infer<typeof X>`, `z.input<typeof X>` | `v.InferOutput<typeof X>`, `v.InferInput<typeof X>` |
| Ecosystem | Widest: form libraries, tRPC, OpenAPI tools | Smaller but growing; implements the shared Standard Schema interface, as Zod does |

Either is a good choice. Pick Zod when the team or other libraries already use it, and Valibot when bundle size matters most. Do not mix both in one app.

### Unknown keys: strip, reject or keep

| Behaviour | Zod | Valibot | Use for |
| --- | --- | --- | --- |
| Drop unknown keys (default) | `z.object` | `v.object` | API responses |
| Fail on unknown keys | `z.strictObject` | `v.strictObject` | Data you fully control, such as your own config |
| Keep unknown keys | `z.looseObject` | `v.looseObject` | Passing data through unchanged |

For API responses, never fail on unknown keys. Adding a field to a C# DTO is a backward-compatible change for the API, and a strict schema would turn it into an outage for every client that has not been redeployed yet.

## Validating at the Boundary

Validate once, where the data enters, and hand the rest of the app typed, transformed data. The demo's `readJson` is the pattern:

```ts
async function readJson<T>(url: string, response: Response, schema: Schema<T>): Promise<T> {
  const json: unknown = await response.json(); // unknown, not any: nothing is trusted yet
  const result = schema.safeParse(json);
  if (!result.success) throw new ContractError(url, result.issues);
  return result.data;
}
// →   Response from /api/Task does not match the contract (2 issue(s))
// →     $.tasks[1].status: expected one of Todo|InProgress|Done, received "Archived"
// →     $.totalCount: expected integer, received string
```

In an Angular service, the same idea is one `map` on the HTTP Observable, so components only ever see validated data:

```ts
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { TaskResponse } from './task.schema';

@Injectable({ providedIn: 'root' })
export class TaskApi {
  private readonly http = inject(HttpClient);

  getTask(id: string): Observable<TaskResponse> {
    return this.http.get<unknown>(`/api/Task/${id}`).pipe(map((json) => TaskResponse.parse(json)));
  }
}
```

A `ZodError` thrown inside `map` becomes an error notification on the Observable, so the caller's normal error handling sees it. Log the issues (they say exactly which field broke) and show a generic error to the user.

The same schemas can check request bodies before sending, giving the user immediate feedback that mirrors the server's FluentValidation rules:

```ts
export const CreateTaskRequest = z.object({
  title: z.string().min(1, 'Title should be provided and cannot be empty').max(256),
  description: z.string().min(1).max(1024),
  projectId: z.uuid(),
  dueDate: z.iso.date(), // C# DateOnly travels as "2026-12-31"
  priority: TaskPriority.optional(),
});
```

The server stays the authority: a client-side rule is a convenience, and the API must reject bad input on its own.

## Generating Types From the OpenAPI Document

Writing schemas or interfaces by hand still duplicates the C# DTOs. The API already describes itself in an **OpenAPI document** (a JSON description of every route, parameter and DTO), so you can generate the TypeScript types from it instead.

### Getting the document from ASP.NET Core

```csharp
builder.Services.AddOpenApi();   // Microsoft.AspNetCore.OpenApi

var app = builder.Build();
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();            // serves /openapi/v1.json
}
```

The Task API registers both this and Swashbuckle in Development, so its document is available at `/openapi/v1.json` and `/swagger/v1/swagger.json` (for example `http://localhost:5287/openapi/v1.json` with the `http` launch profile). The `Microsoft.Extensions.ApiDescription.Server` package can also write the document to a file during `dotnet build`, which suits CI. It works by starting the app's entry point with a mock server, so startup code that connects to a database or seeds users (as the Task API's does) must be skipped during generation; Microsoft Learn shows how.

### Generating TypeScript types

`openapi-typescript` turns the document into a single declaration file with no runtime code:

```bash
npx openapi-typescript http://localhost:5287/openapi/v1.json -o src/app/api/schema.d.ts
```

```ts
import type { components } from './api/schema';

type TaskResponse = components['schemas']['TaskResponse'];
```

For the Task API's current `TaskResponse` DTO, where every property is nullable (`Guid?`, `string?`) and `Status` is a plain `string`, the document says that every property may be missing or `null`, and the generated type says the same:

```ts
TaskResponse: {
    /** Format: uuid */
    id?: string | null;
    title?: string | null;
    status?: string | null;
    /** Format: date-time */
    dueDate?: string | null;
    // ...
};
```

The generator is not wrong: it reports exactly what the C# contract promises, which is very little. Every use in Angular now needs null checks, and `status` is not the `'Todo' | 'InProgress' | 'Done'` union.

### Fixing the contract at the source

The fix belongs in the C# DTO, so that the document states what the API actually guarantees:

```csharp
public class TaskResponse
{
    public required Guid Id { get; init; }
    public required string Title { get; init; }
    public string? Description { get; init; }              // genuinely optional
    public required TaskItemStatus Status { get; init; }   // the enum, not a string
    public required DateTimeOffset DueDate { get; init; }
}

// Program.cs: send enums as their names ("Done"), not numbers (2)
builder.Services.AddControllers()
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
```

When the document marks properties as required and non-nullable and lists the enum values, the generated type is precise:

```ts
TaskResponse: {
    /** Format: uuid */
    id: string;
    title: string;
    description?: string | null;
    /** @enum {string} */
    status: "Todo" | "InProgress" | "Done";
    /** Format: date-time */
    dueDate: string;
};
```

Open the generated document after changing a DTO and check what it says, because document generators differ in how they map nullability and `required`.

### How C# types arrive in TypeScript

| C# | JSON | Generated TypeScript | Watch out for |
| --- | --- | --- | --- |
| `Guid` | `"3f2b8c1e-..."` | `string` (`format: uuid`) | No type distinguishes it from other strings |
| `DateTimeOffset`, `DateTime` | `"2026-12-31T00:00:00+00:00"` | `string` (`format: date-time`) | Still a string; convert to `Date` in a schema transform |
| `DateOnly` | `"2026-12-31"` | `string` (`format: date`) | `new Date("2026-12-31")` is midnight UTC, which can show as the previous day locally |
| `int`, `double` | `42`, `4.5` | `number` | — |
| `long` | `9007199254740993` | `number` | Values above `Number.MAX_SAFE_INTEGER` (2^53 - 1) lose precision |
| `decimal` | `19.99` | `number` | Parsed as a double; send money as a string or in minor units if precision matters |
| `enum` | `2`, or `"Done"` with `JsonStringEnumConverter` | `number`, or a string literal union | Numbers are meaningless in the UI; use the converter |
| `string?` | `null` | `string \| null` | Only if the document says so |
| `List<T>`, `T[]` | `[...]` | `T[]` | — |
| `Dictionary<string, T>` | `{...}` | `Record<string, T>` | — |

Types-only generation (above) is the lightest option. Generators such as NSwag, Kiota and openapi-generator also write complete API client services, and some (Orval, Hey API) can emit Zod schemas as well; those are compared in [OpenAPI-generated clients](../../02-angular/26-openapi-generated-clients/notes.md).

## Keeping the Client in Sync With the C# DTOs

The goal is one source of truth: the C# DTOs. Everything on the TypeScript side is derived from them:

```text
C# DTOs --(Microsoft.AspNetCore.OpenApi)--> openapi.json --(openapi-typescript)--> schema.d.ts --> Angular code
```

- **Generate, never hand-edit.** Put the command in an npm script (`"generate:api": "openapi-typescript ..."`) and treat `schema.d.ts` as build output that happens to be committed, or regenerate it in CI.
- **Generate from a file in CI.** Fetching from a running API makes the build depend on a server. Generate the document at build time (or commit it), then generate the types from the file.
- **Detect drift.** In CI, regenerate the types and fail if they differ from the committed ones (`git diff --exit-code`). A renamed C# property then shows up as a failed check, and after regenerating, `ng build` reports every place in the Angular code that uses the old name. That is the payoff: the C# compiler and the TypeScript compiler see the same contract.
- **Version breaking changes.** Removing or renaming a field breaks clients that are already deployed. Add the new field first, migrate the client, then remove the old one, or version the endpoint.
- **Still validate at runtime where it matters.** Generated types describe the API version you generated from, not the one that is deployed right now. Deploy order, caches and proxies can make them differ. Validate responses that drive important decisions (money, permissions, anything stored), or generate schemas instead of plain types.

## Common Mistakes

- **Treating `http.get<T>()` or `as T` as validation.** Both are casts. Nothing checks the JSON.
- **Typing parsed JSON as `any`.** Use `unknown`, so the compiler forces a check.
- **Validating deep inside components.** Validate once, in the service or fetch wrapper, and pass typed data inward.
- **Writing the interface and the schema separately.** Derive the type from the schema (`z.infer`, `v.InferOutput`) or generate both.
- **Using strict object schemas for responses.** A new field added to the C# DTO then breaks every client. Strip unknown keys instead.
- **Keeping dates as strings deep in the app.** Convert at the boundary with a transform, once.
- **Blaming the generator for `string | null` everywhere.** The C# DTO says every property is nullable. Fix the DTO (`required`, non-nullable types, enum converter).
- **Hand-editing generated files.** The next regeneration silently removes the edit.
- **Relying on client-side checks for security.** They can be bypassed; the API validates every request.

## Key Takeaways

- Types are erased. `JSON.parse`, `response.json()` and `HttpClient`'s type argument check nothing.
- Validate at trust boundaries (HTTP, storage, URL, messages) and trust the types inside.
- A schema library gives you a runtime check and the static type from one definition. Zod is the most common; Valibot is smaller.
- `safeParse` returns issues with paths, which is what you log and show; `parse` throws.
- Transform at the boundary (strings to `Date`) and strip unknown keys from responses.
- ASP.NET Core serves an OpenAPI document (`/openapi/v1.json`); `openapi-typescript` turns it into TypeScript types.
- Generated types are only as precise as the C# DTOs: use `required`, real nullability and string enums.
- Keep one source of truth (the C# DTOs), regenerate in CI and fail on drift.

## Interview Questions

### Junior (0–1 year)

**Q1. Why can't TypeScript types validate the JSON an API returns?**

Types exist only at compile time and are erased from the JavaScript that runs. `JSON.parse` and `response.json()` return `any`, so annotating or casting the result tells the compiler what to assume without checking anything. If the API sends a different shape, the code runs with wrong data and fails later, often far from where the data arrived.

**Q2. Does `http.get<TaskResponse>(url)` in Angular check the response?**

No. The type argument is a cast: it sets the type of the Observable's values, but `HttpClient` parses the body as JSON and passes it on unchecked. To validate, request it as `unknown` and run a schema in a `map` operator, or validate in a wrapper used by every service.

**Q3. What is an API contract, and in a .NET + Angular project, where should it come from?**

The contract is the agreed shape of every request and response: routes, parameters, field names, types and which fields are required. In a .NET + Angular project it should come from one place, the C# DTOs, which ASP.NET Core describes in its OpenAPI document. The Angular side derives its types (and possibly schemas or a client) from that document instead of writing them by hand, so a change on the server shows up as a compile error on the client.

**Q4. What is a schema library, and what does `z.infer` do?**

A schema library (Zod, Valibot) lets you describe a shape as a value. The value can check data at runtime and report problems. `z.infer<typeof Schema>` derives the TypeScript type from that value, so the type and the runtime check come from one definition and cannot drift apart.

**Q5. What is the difference between `parse` and `safeParse`?**

`parse` returns the typed value or throws an error (in Zod a `ZodError`) listing the issues. `safeParse` never throws: it returns `{ success: true, data }` or `{ success: false, error }`. Use `safeParse` when you want to branch on the result (form feedback, logging and a fallback), and `parse` when invalid data should become an exception, such as inside an RxJS `map`.

### Mid-level (2–4 years)

**Q6. Where should validation happen in a front-end app?**

At the trust boundaries: HTTP responses, storage, URL parameters, real-time messages and runtime configuration. Validate once there, transform into the shapes the app uses (for example `Date` objects), and pass typed data inward. Scattering checks through components duplicates work and still misses cases. It is the same rule as validating DTOs at the controller in ASP.NET Core.

**Q7. How do you choose between Zod and Valibot?**

Both define schemas, infer types and report issues with paths. Zod uses method chaining and has the largest ecosystem (form libraries, OpenAPI tools, tRPC). Valibot uses small standalone functions combined with `pipe`, which tree-shakes well and keeps the bundle small. Choose Zod when ecosystem support or team familiarity matters most, Valibot when bundle size is the priority, and use one library per app.

**Q8. Should a response schema reject unknown properties?**

No. Adding a property to a response is a backward-compatible change on the API side. A strict schema (`z.strictObject`, `v.strictObject`) would make every deployed client fail as soon as the API adds a field. Strip unknown keys (the default of `z.object` and `v.object`), and keep strict schemas for data you fully own, such as your own configuration file.

**Q9. How do you generate TypeScript types from an ASP.NET Core API?**

Have the API produce an OpenAPI document: `AddOpenApi()` and `MapOpenApi()` serve it at `/openapi/v1.json` (or Swashbuckle at `/swagger/v1/swagger.json`), and `Microsoft.Extensions.ApiDescription.Server` can write it to a file at build time. Then run a generator: `openapi-typescript` for types only, or NSwag, Kiota or openapi-generator for full clients. Reference the generated types (`components['schemas']['TaskResponse']`) instead of writing interfaces by hand.

**Q10. The generated types show every property as optional and `string | null`, and enums as `string`. Why, and how do you fix it?**

The generator reflects the C# DTO. Properties declared as `string?` or `Guid?` are nullable, properties without `required` are optional, and a `string Status` property has no list of values. Fix the DTO: use non-nullable types for values that are always present, the `required` modifier, and the real enum type with `JsonStringEnumConverter` so the document lists the names. Then check the generated document, and regenerate.

**Q11. If the TypeScript types are generated from OpenAPI, do you still need runtime validation?**

Generated types guarantee that the client code matches the document it was generated from. They do not guarantee that the deployed API matches it at runtime: deploy order, a stale cache, a proxy's error page or a bug in the API can all send something else. For most read-only screens, generated types plus good error handling are enough. For data that drives money, permissions or stored state, validate at the boundary too, ideally with schemas generated from the same document.

**Q12. Why convert values such as date strings inside the schema, instead of in the components that display them?**

JSON has no date type, so dates arrive as strings. If each component converts them, the conversion is repeated, done inconsistently (time zones, invalid strings), and every component has to remember that the "date" is really a string. A schema transform (`z.iso.datetime().transform((s) => new Date(s))`) checks the format and converts once, at the boundary, and the inferred output type says `Date`, so the compiler enforces it everywhere else. This is often summarized as "parse, don't validate": turn untrusted input into a more precise type once, instead of re-checking a loose one. Keep the input type (`z.input<typeof Schema>`) for the rare places that handle the raw JSON, such as tests.

### Senior (5+ years)

**Q13. Design the contract workflow between a .NET API team and an Angular team.**

Make the C# DTOs the single source of truth. The API build produces the OpenAPI document as a file (build-time generation), and the document is published as a build artifact or committed. The Angular build generates types (or a client, or schemas) from that file with a pinned generator version, and CI fails if the generated output differs from what is committed, so drift is visible in review. API changes follow expand-and-contract: add fields first, migrate clients, remove later; breaking changes get a new version or endpoint. Add a contract check in the API's CI that diffs the new document against the published one and flags breaking changes. Recommendation: build-time OpenAPI generation in the API, types or schemas generated in the client from that file, a CI drift check on both sides, and expand-and-contract for every change.

**Q14. After a backend deploy, the front end's response schemas start rejecting responses and users see errors. Should validation fail hard or degrade?**

It depends on what the data is used for. Failing hard protects correctness: rendering or acting on wrong data can be worse than an error. Degrading (logging the issues and using the data anyway) keeps the app usable but can hide real bugs. A practical middle ground is to fail hard for data that drives decisions (prices, permissions, anything written back) and, for display-only data, log the issues to monitoring with the endpoint and paths, then render what is valid. Fix the cause as a contract problem: compare the deployed document with the one the client was built from, and add the drift and breaking-change checks that should have caught it. Recommendation: strict for critical paths, log-and-continue for display data, monitoring alerts on contract failures, and CI checks so it does not reach production again.

**Q15. A dashboard polls an endpoint every 5 seconds and receives 10,000 rows each time. Profiling shows schema validation is a large part of the frame time. What do you do?**

First measure, then reduce the work. Options: validate only the envelope and a sample or the first page of rows in production while validating everything in development and tests; validate on change (skip when an ETag or version field is unchanged); move parsing and validation into a Web Worker so the main thread stays responsive; use a faster or smaller schema (fewer transforms, no refinements on every row); and reduce the payload itself with server-side paging, which is usually the real fix. Recommendation: page or diff the data on the server first; if large payloads remain, validate fully in development and CI, validate the envelope plus a sample in production, and move heavy parsing off the main thread.

> **Note:** Related questions answered elsewhere: [Basic types and type inference](../02-basic-types-and-inference/notes.md) (`any` vs `unknown`, typing C# `Guid`, `DateTimeOffset`, `decimal`, `long` and enums in JSON, money rounding), [Type narrowing](../06-type-narrowing/notes.md) (type guards and assertion functions, narrowing `unknown` JSON step by step), [HttpClient](../../02-angular/20-httpclient/notes.md) (typed requests and `HttpErrorResponse`), [OpenAPI-generated clients](../../02-angular/26-openapi-generated-clients/notes.md) (NSwag, Kiota, openapi-generator, regenerating from a build script), [Reactive forms](../../02-angular/18-reactive-forms/notes.md) (showing validation errors next to fields), [Error handling and debugging](../../02-angular/31-error-handling-and-debugging/notes.md) (mapping `ProblemDetails` onto the UI), [Typed API client project](../../03-projects/01-typed-api-client/notes.md) (hand-written decoders).

## References

- [Zod documentation](https://zod.dev)
- [Valibot documentation](https://valibot.dev)
- [openapi-typescript documentation](https://openapi-ts.dev)
- [Generate OpenAPI documents (ASP.NET Core, Microsoft Learn)](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/aspnetcore-openapi)
- [OpenAPI support in ASP.NET Core API apps (Microsoft Learn)](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/overview)
- [OpenAPI Specification](https://spec.openapis.org/oas/latest.html)
- [TypeScript Handbook: The `unknown` type (Narrowing)](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [MDN: Response.json()](https://developer.mozilla.org/docs/Web/API/Response/json)
- [Standard Schema](https://standardschema.dev)
