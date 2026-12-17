# Project 1: A Typed API Client in TypeScript

> Project · Topic 1 · Demo: [client.ts](client.ts) · [types.ts](types.ts) · Run: `node client.ts` (Node 24; a fake API answers with canned responses) · `node client.ts --live` (needs the Task API running, see below)

This project is the bridge between the TypeScript section and Angular: a small, framework-free TypeScript program that calls the Phase 2 [Task Management System API](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/Examples/Task_Management_System_API/ProjectRelatedStuff.md) with `fetch`. It uses interfaces for the C# DTOs, generics for one reusable request helper, discriminated unions for errors, and runtime checks, because TypeScript types vanish at runtime and the server can send anything. The demo runs offline against a fake API that returns the real API's response shapes (they were checked against ASP.NET Core 10), and the same code runs against the real API with `--live`. Project 2 rebuilds the same ideas with Angular's `HttpClient` and interceptors.

## What You Build

| Requirement | Where in the demo | TypeScript topic it uses |
| --- | --- | --- |
| Types for every request and response DTO | `types.ts` | [Interfaces and type aliases](../../01-typescript/04-interfaces-and-type-aliases/notes.md), [Unions and literals](../../01-typescript/05-unions-intersections-literals/notes.md) |
| A runtime check of every JSON response | `client.ts` section 1 | [Generics](../../01-typescript/09-generics/notes.md), [Mapped types](../../01-typescript/12-mapped-conditional-template-types/notes.md), [Runtime validation](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md) |
| One error type for every failure the API can produce | `types.ts` `ApiError`, `client.ts` section 2 | [Type narrowing](../../01-typescript/06-type-narrowing/notes.md) |
| One generic `request<T>()` used by every endpoint | `client.ts` section 3 | [Async code](../../01-typescript/14-async-and-resource-management/notes.md) |
| Login, token refresh before expiry, logout | `TaskApiClient` | [Classes](../../01-typescript/08-classes/notes.md) (`#private` fields) |
| The `X-ClientId` header and a retry after `429` | `request()` | |
| Runs without the API | `createFakeApi()` | |

## The API You Are Calling

All routes come from the controllers in `Src/API/Controllers/`. Each controller uses `[Route("api/[controller]")]`, so Swagger shows `api/Task` and `api/Project`. ASP.NET Core matches routes case-insensitively, and the client uses lowercase paths.

| Method and route | Body or query | Success | Notes |
| --- | --- | --- | --- |
| `POST api/auth/register` | `{ firstName, lastName, email, password }` | 200 `AuthResponse` | `[AllowAnonymous]`; assigns the `User` role |
| `POST api/auth/login` | `{ email, password }` | 200 `AuthResponse` | `[AllowAnonymous]` |
| `POST api/auth/refresh` | `{ refreshToken }` | 200 `AuthResponse` | `[Authorize]`: needs a **valid** access token too |
| `POST api/auth/revoke` | `{ refreshToken }` | 204 | `[Authorize]`; 404 if the token is unknown |
| `GET api/Task` | `?status=&priority=&dueDate=&page=1&pageSize=10` | 200 `TaskListResponse` | Only the caller's tasks, newest first |
| `GET api/Task/{id}` | | 200 `TaskResponse` | |
| `POST api/Task` | `CreateTaskRequest` | 201 `TaskResponse` | New tasks start as `InProgress` |
| `PATCH api/Task/{id}/Update` | any subset of title, description, status, priority, dueDate | 200 `TaskResponse` | |
| `PATCH api/Task/{id}/status` | `{ status }` | 200 `TaskResponse` | |
| `DELETE api/Task/{id}` | | 204 | |
| `POST api/Project` | `{ name, description?, dueDate }` | 201 `ProjectResponse` | 409 if the name exists |
| `GET api/Project` | `?page=1&pageSize=1024` | 200 `ProjectListResponse` | |
| `GET api/Project/{id}/Tasks` | | 200 `TaskListResponse` | |

Two things every request must respect:

- **Authentication.** `AuthInfrastructure.cs` sets a fallback policy that requires an authenticated user, so every endpoint except register and login needs `Authorization: Bearer <accessToken>`.
- **Rate limiting.** `Program.cs` chains two limiters. The first is a token bucket of 10 requests per 5 seconds, partitioned by the `X-ClientId` header; requests without the header share one `anonymous` bucket. The second allows only 5 concurrent requests across all clients. Rejected requests get `429` with a plain-text body and a non-standard `Retry-After-Sec: 5` header.

**Running the API.** It fails fast at startup unless SQL Server, the JWT key files and the admin password variable are in place. The root `CLAUDE.md` (section "Commands", ".NET notes projects") lists the three prerequisites and the `dotnet run` command. Plain `dotnet run` uses the `http` launch profile on `http://localhost:5287`, which is the client's default base URL. Node's `fetch` is not a browser, so CORS does not apply here; it will in Project 2.

## Step 1: Contracts From the C# DTOs

`types.ts` is written by hand from the DTOs in `Src/API/DTOs/`. ASP.NET Core serializes with System.Text.Json's web defaults, so every property name arrives in camelCase.

| C# type in the DTO | JSON on the wire | TypeScript type |
| --- | --- | --- |
| `Guid` / `Guid?` | `"6a68cd14-57e2-..."` | `string` (checked with a regex) |
| `string?` | `"text"` or `null` | `string \| null` |
| `int` | `3` | `number` |
| `DateOnly` (request `DueDate`) | `"2027-01-31"` | `string` in `yyyy-MM-dd` form |
| `DateTimeOffset?` (response `DueDate`) | `"2027-01-31T00:00:00+00:00"` | `string`, validated as ISO 8601 |
| `TaskItemStatus` (sent as `Status.ToString()`) | `"InProgress"` | `"Todo" \| "InProgress" \| "Done"` |

The enums become arrays declared `as const`, which gives you a runtime list (the decoder needs it) and a literal union type from one declaration:

```ts
export const TASK_STATUSES = ["Todo", "InProgress", "Done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number]; // "Todo" | "InProgress" | "Done"
```

A TypeScript `enum` would also work, but it is not erasable syntax, so Node's type stripping cannot run it (see [Enums and their alternatives](../../01-typescript/07-enums-and-alternatives/notes.md)). Every property of the C# `TaskResponse` is nullable, yet a real task always has an id, title, status and priority. The interface states what the client **accepts**, and the decoder in Step 2 enforces it:

```ts
export interface TaskResponse {
  id: string;
  projectId: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
}
```

The literal unions also stop mistakes before they reach the server. The create-task mapping on the API parses `Priority` case-sensitively, while its validator accepts any casing, so `"high"` would pass validation and then fail in the mapping. With the union type it does not compile:

```ts
client.setStatus(id, "Archived");
// ❌ Error: Argument of type '"Archived"' is not assignable to parameter of type '"Todo" | "InProgress" | "Done"'.
```

## Step 2: Runtime Checks With Decoders

`await response.json()` is typed `any`. Writing `as TaskResponse` only silences the compiler: if the server sends `status: "Archived"`, the wrong value flows through the app and breaks somewhere far from the request.

```ts
// ❌ a cast is a promise to the compiler that nobody checks
const task = (await response.json()) as TaskResponse;

// ✅ check the JSON, then trust the type
const task = taskResponse(await response.json(), "$"); // throws DecodeError("$.status: ...")
```

A **decoder** is a function from `unknown` to `T` that throws when the value does not fit. Small decoders combine into bigger ones, which is the idea behind Zod and Valibot ([Runtime validation](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md) uses those libraries; this demo builds a tiny one so there is no `package.json`).

```ts
export type Decoder<T> = (value: unknown, path: string) => T;

export const string: Decoder<string> = (v, path) => {
  if (typeof v !== "string") throw new DecodeError(path, `expected string, got ${describe(v)}`);
  return v;
};

export const nullable =
  <T>(decoder: Decoder<T>): Decoder<T | null> =>
  (v, path) =>
    v === null || v === undefined ? null : decoder(v, path);

export const oneOf =
  <const T extends readonly string[]>(values: T): Decoder<T[number]> =>
  (v, path) => {
    if (typeof v === "string" && (values as readonly string[]).includes(v)) return v as T[number];
    throw new DecodeError(path, `expected one of ${values.join(" | ")}, got ${JSON.stringify(v)}`);
  };
```

The interesting one is `object<T>()`. Its parameter is a **mapped type**: one decoder per property of `T`, and `-?` removes optionality so even optional properties need a decoder.

```ts
export const object =
  <T>(shape: { [K in keyof T]-?: Decoder<T[K]> }): Decoder<T> =>
  (v, path) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) {
      throw new DecodeError(path, `expected object, got ${describe(v)}`);
    }
    const source = v as Record<string, unknown>;
    const result: Partial<T> = {};
    for (const key in shape) {
      result[key] = shape[key](source[key], `${path}.${key}`);
    }
    return result as T;
  };

export const taskList = object<TaskListResponse>({
  tasks: arrayOf(taskResponse),
  page: integer,
  pageSize: integer,
  totalCount: integer,
  totalPages: integer,
});
```

Because the shape is checked against the interface, the compiler catches a decoder that drifts from `types.ts`:

```ts
object<TaskListResponse>({ tasks: arrayOf(taskResponse), page: integer, pageSize: integer, totalCount: integer });
// ❌ Error: Property 'totalPages' is missing in type '{ tasks: Decoder<TaskResponse[]>; ... }' but required in type '{ ...; totalPages: Decoder<number>; }'.

object<Pick<TaskResponse, "id" | "status">>({ id: string, status: string });
// ❌ Error: Type 'Decoder<string>' is not assignable to type 'Decoder<"Todo" | "InProgress" | "Done">'.
```

Decoders copy only the declared properties, so unknown extra fields from a newer server are dropped instead of leaking into the app. The `path` argument makes failures precise: `$.tasks[3].status` points at the exact value.

## Step 3: Every Error Shape the API Returns

The API returns failures in seven shapes, produced by different layers. The JSON below was captured from ASP.NET Core 10 with the API's own filter, middleware and limiter code.

| Source | Status | Body |
| --- | --- | --- |
| `ValidationFilter` (FluentValidation) | 400 | `{ "message": "Validation Failed", "instance": …, "traceId": "…", "errors": [{ "field": "Title", "errors": ["…"] }] }` |
| `[ApiController]` model binding (missing required property, unreadable JSON) | 400 | `{ "type": "…", "title": "One or more validation errors occurred.", "status": 400, "errors": { "$.dueDate": ["…"] }, "traceId": "…" }` |
| `GlobalExceptionMiddleware` (thrown exceptions) | 400, 401, 404, 500 | `{ "title": "Bad request, Value not found", "status": 404, "detail": "Project not found", "instance": "/api/project/…/tasks", "traceId": "…" }` |
| A failed `Result<T>` in a controller | 400, 404, 408, 409, 500 | `{ "error": "A task with this name already exists" }` |
| `AuthController` | 400, 401 | `{ "errors": ["Invalid email or password."] }` |
| JWT bearer authentication | 401 | Empty body, `WWW-Authenticate: Bearer` (plus `error="invalid_token"` when a bad or expired token was sent) |
| Rate limiter | 429 | `Too many requests. Please try again later.` as plain text, header `Retry-After-Sec: 5` |

Details that matter for the client:

- Field names differ by source: FluentValidation uses the C# property name (`"Title"`), System.Text.Json uses a JSON path (`"$.dueDate"`). `toFieldKey()` turns both into the camelCase key a form would use (`title`, `dueDate`).
- An object-level rule such as `RuleFor(t => t).Must(...)` in `UpdateTaskValidator` has the field name `""`. It belongs to the whole form, not to one input.
- `ValidationFilter` writes `Instance = context.HttpContext.Request.Path`. That is a `PathString` struct inside an anonymous object, so System.Text.Json serializes it as `{ "value": "/api/auth/login", "hasValue": true }`, not as a string. The client never reads `instance`, so it does not care; the API fix is `Request.Path.Value`.
- A `401` with a JSON body means "your credentials are wrong" (login). A `401` with an empty body means "your token is missing, invalid or expired".

`ApiError` in `types.ts` is a discriminated union with one member per meaning, and `toApiError()` is the only code that knows the raw shapes:

```ts
export function toApiError(status: number, headers: Headers, text: string): ApiError {
  if (status === 429) {
    const seconds = Number(headers.get("Retry-After-Sec") ?? headers.get("Retry-After"));
    return { kind: "rate-limited", status, retryAfterSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 5 };
  }
  const body = parseJson(text);
  if (status === 401 && !isRecord(body)) {
    return { kind: "unauthorized", status, challenge: headers.get("WWW-Authenticate") };
  }
  if (status === 403) return { kind: "forbidden", status };

  if (isRecord(body)) {
    const errors = body.errors;
    if (Array.isArray(errors) && errors.length > 0 && errors.every(isFieldGroup)) {
      // ValidationFilter
      return {
        kind: "validation",
        status,
        message: stringOrNull(body.message) ?? "Validation failed",
        fieldErrors: groupFieldErrors(errors.map((g): [string, string[]] => [g.field, g.errors])),
        traceId: stringOrNull(body.traceId),
      };
    }
    // ...ValidationProblemDetails, ProblemDetails, { error }, { errors: [...] } in the same style
  }
  return { kind: "http", status, body: text };
}
```

The order of the checks matters: `{ errors: [...] }` from `AuthController` is also an object with an `errors` array, so the field-group check (every item has `field` and `errors`) must come first. Code that consumes errors switches on `kind`, and the `never` default turns a forgotten case into a compile error:

```ts
export function describeError(error: ApiError): string {
  switch (error.kind) {
    case "validation":
      return `validation ${error.status}: ${Object.entries(error.fieldErrors)
        .map(([field, messages]) => `${field || "(form)"}: ${messages.join("; ")}`)
        .join(" | ")}`;
    case "problem":
      return `problem ${error.status}: ${error.title}${error.detail ? ` (${error.detail})` : ""}`;
    // ...one case per kind...
    default: {
      const unreachable: never = error; // ❌ Error: Type '{ kind: "problem"; ... }' is not assignable to type 'never'. (if a case is missing)
      return unreachable;
    }
  }
}
```

## Step 4: One Generic Request Helper

Every endpoint goes through `request<T>()`. It returns `ApiResult<T>`, the TypeScript twin of the API's own `Result<T>`: expected failures are values, not exceptions.

```ts
export type ApiResult<T> = { ok: true; status: number; value: T } | { ok: false; error: ApiError };

async request<T>(method: HttpMethod, path: string, options: RequestOptions<T>): Promise<ApiResult<T>> {
  const auth = options.auth ?? true;
  if (auth && !options.skipRefresh) await this.#refreshIfExpiring();

  const url = new URL(path, this.#options.baseUrl);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value)); // skip unset filters
  }

  const headers = new Headers({ Accept: "application/json", "X-ClientId": this.#options.clientId });
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (auth && this.#session) headers.set("Authorization", `Bearer ${this.#session.accessToken}`);
  const body = options.body === undefined ? null : JSON.stringify(options.body);

  let response: Response;
  let text: string;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await this.#options.transport(url.href, {
        method, headers, body, signal: AbortSignal.timeout(this.#options.timeoutMs),
      });
      text = await response.text();
    } catch (err) {
      return { ok: false, error: { kind: "network", message: err instanceof Error ? err.message : String(err) } };
    }
    if (response.status !== 429 || attempt >= this.#options.retriesOn429) break;
    // ...wait Retry-After-Sec, then try again
  }

  if (!response.ok) return { ok: false, error: toApiError(response.status, response.headers, text) };
  try {
    const json: unknown = text === "" ? undefined : JSON.parse(text); // 204 has no body
    return { ok: true, status: response.status, value: options.decode(json, "$") };
  } catch (err) {
    return { ok: false, error: { kind: "invalid-response", status: response.status, /* path, reason */ } };
  }
}
```

Design decisions, each one a common interview follow-up:

| Decision | Why |
| --- | --- |
| `decode` is required | No endpoint can skip the runtime check; `noContent` is the decoder for 204 responses |
| Read the body as text first | Error bodies may be JSON, plain text (429) or empty (401); one read handles all three |
| `AbortSignal.timeout()` per attempt | `fetch` has no timeout of its own; a hung server would otherwise hang the caller forever |
| `X-ClientId` on every request | Without it the client shares the `anonymous` bucket with every other header-less caller |
| Retry only `429`, once | The limiter rejects a request before any controller runs, so a retry cannot duplicate a write. A `500` or a timeout may have done the work already |
| `transport` is injectable | The fake API plugs in here; so would a test double (the same idea as `HttpMessageHandler` in .NET) |

Endpoint methods are then one line each, and the type argument is inferred from the decoder:

```ts
listTasks(filter: TaskFilter = {}): Promise<ApiResult<TaskListResponse>> {
  return this.request("GET", "/api/task", { query: { ...filter }, decode: taskList });
}

setStatus(id: string, status: TaskStatus): Promise<ApiResult<TaskResponse>> {
  return this.request("PATCH", `/api/task/${encodeURIComponent(id)}/status`, { body: { status }, decode: taskResponse });
}
```

Callers must check `ok` before they can touch `value`:

```ts
const result = await client.getTask(id);
result.value;
// ❌ Error: Property 'value' does not exist on type 'ApiResult<TaskResponse>'.
if (result.ok) console.log(result.value.title); // ✅ narrowed
```

## Step 5: Tokens: Login, Refresh Before Expiry, Logout

Login and register store the `AuthResponse` in a `#session` field (a JavaScript private field, private at runtime, unlike TypeScript's `private`). The refresh rules come from the API code, not from a generic recipe:

- `POST api/auth/refresh` has `[Authorize]`, and `IdentityService.RefreshTokenAsync` rejects a refresh token that does not belong to the user in the access token. An **expired** access token fails authentication first (`ValidateLifetime = true`, 30 seconds of clock skew), so "wait for a 401, then refresh" does not work against this API.
- So the client refreshes **before** expiry: before each authenticated request it checks `expiredAtUtc` and refreshes when less than a minute is left.
- Concurrent requests share one refresh through a stored promise, so five parallel calls do not start five refreshes.
- Every refresh returns a new pair; always keep the newest refresh token.

```ts
async #refreshIfExpiring(): Promise<void> {
  const session = this.#session;
  if (!session || Date.parse(session.expiredAtUtc) - Date.now() > REFRESH_MARGIN_MS) return;
  this.#refreshing ??= this.refresh()
    .then((result) => result.ok)
    .finally(() => (this.#refreshing = null)); // concurrent callers share one refresh
  await this.#refreshing;
}
```

`logout()` calls `api/auth/revoke` and forgets the tokens even if the call fails, because a client that stays "logged in" after the user pressed Log out is worse than an unrevoked token that expires on its own. Where to keep tokens in a browser, and the cookie-based alternative, is covered in [Authentication and authorization](../../02-angular/23-authentication-and-authorization/notes.md).

## Step 6: Paging as an Async Iterator

`GET api/Task` is offset-paged (`page`, `pageSize`, `totalPages`). An async generator hides the paging loop, the TypeScript counterpart of returning `IAsyncEnumerable<T>` in C#:

```ts
async *allTasks(filter: Omit<TaskFilter, "page"> = {}): AsyncGenerator<TaskResponse, void, undefined> {
  for (let page = 1; ; page++) {
    const result = await this.listTasks({ ...filter, page });
    if (!result.ok) throw new Error(describeError(result.error));
    yield* result.value.tasks;
    if (page >= result.value.totalPages) return;
  }
}

for await (const task of client.allTasks({ pageSize: 1 })) titles.push(task.title);
```

## Running It

From the repository root in Git Bash, `source learning-site/scripts/local-env.sh` puts Node 24 on the PATH. Then:

```bash
node "Phase4-TypeScriptAndAngular/03-projects/01-typed-api-client/client.ts"
```

```text
Canned mode: a fake API answers with the real API's shapes
login, malformed email                 failed, validation 400: email: Invalid email format.
login, wrong password                  failed, message 401: Invalid email or password.
login                                  ok 200: access token valid for 15 min
create project                         ok 201: "Phase 4 notes"
create task, empty title               failed, validation 400: title: Title should be provided and cannot be empty
create task, bad date                  failed, validation 400: obj: The obj field is required. | dueDate: The JSON value could not be converted to System.DateOnly. Path: $.dueDate
create task                            ok 201: Write the client [InProgress, High]
create task again                      failed, message 409: A task with this name already exists
create second task                     ok 201: Test the client [Medium]
list tasks                             ok 200: 2 of 2, page 1/1
  (429 from the rate limiter)          waiting 5 s, then retrying
all pages (pageSize 1)                 2 tasks
set status Done                        ok 200: Done
tasks of a missing project             failed, problem 404: Bad request, Value not found (Project not found)
contract drift                         failed, invalid-response 200 at $.status: expected one of Todo | InProgress | Done, got "Archived"
refresh                                ok 200: new token pair stored
delete task                            ok 204: No Content
logout                                 ok 204: refresh token revoked
list tasks after logout                failed, unauthorized 401: Bearer
```

The `429` is not staged: the scenario sends its eleventh request within a few milliseconds, which empties the 10-token bucket, exactly as it would against the real API. The "bad date" line shows model binding failing before `ValidationFilter` runs: `obj` is the name of the action parameter that could not be bound.

**Live mode.** Start the API (see "Running the API" above), then set a test user's credentials. If login fails, the demo registers that user first; the password must pass the register validator (8+ characters with upper case, lower case, a digit and a symbol).

```bash
export TASK_API_EMAIL="<an email for a test user>"
export TASK_API_PASSWORD="<a password that passes the rules above>"
export TASK_API_URL="http://localhost:5287"   # optional, this is the default
node "Phase4-TypeScriptAndAngular/03-projects/01-typed-api-client/client.ts" --live
```

In PowerShell, set the variables with `$env:TASK_API_EMAIL = "..."`. Live mode skips the two failing logins and the contract-drift step, and adds a timestamp to names because the API rejects duplicate project and task names with `409`.

**Type-check** from the repository root:

```bash
node learning-site/node_modules/typescript/bin/tsc --noEmit --strict --target es2022 --lib es2022,dom --module nodenext --allowImportingTsExtensions --erasableSyntaxOnly "Phase4-TypeScriptAndAngular/03-projects/01-typed-api-client/client.ts"
```

`--allowImportingTsExtensions` permits `import ... from "./types.ts"` (Node needs the real extension), and `--erasableSyntaxOnly` proves Node can strip every type without a transform.

## Extensions to Try

- Replace the hand-written decoders with Zod schemas and `z.infer`, then compare the code size ([Runtime validation](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md)).
- Generate `types.ts` from the API's OpenAPI document and keep only the decoders by hand ([OpenAPI-generated clients](../../02-angular/26-openapi-generated-clients/notes.md)).
- Add `using`-based cleanup: a `Symbol.asyncDispose` method that calls `logout()`, so `await using client = ...` revokes the token at the end of a scope.
- Add an exponential-backoff retry for idempotent `GET`s that fail with a network error.

## Common Mistakes

- **Casting `response.json()` with `as T`.** The compiler is satisfied and nothing is checked; decode at the boundary instead.
- **Assuming one error shape.** This API alone has seven. A client that only reads `ProblemDetails` shows "undefined" for every `ValidationFilter` error.
- **Treating every 401 as "token expired".** A login failure is also a 401, but with an `{ errors }` body. Refreshing on it loops or logs the user out for a typo.
- **Refreshing only after a 401.** This API's refresh endpoint needs a valid access token, so a post-expiry refresh fails; refresh before `expiredAtUtc`.
- **Starting one refresh per concurrent request.** Share the in-flight refresh promise.
- **Forgetting `X-ClientId`.** Every header-less caller shares the `anonymous` bucket, so one noisy script rate-limits everybody.
- **Retrying non-idempotent requests after a 500 or timeout.** The write may already have happened. Retrying a `429` is safe because the limiter rejected the request before the controller ran.
- **Typing enum fields as `string`.** You lose compile-time checks and send values like `"high"` that the API's mapping rejects.
- **Using PascalCase keys** (`Title`) in request bodies or field lookups. The wire format is camelCase; only validation messages use C# property names.

## Key Takeaways

- TypeScript types describe the JSON; only runtime checks make them true. Decode every response at the boundary.
- A mapped type (`{ [K in keyof T]-?: Decoder<T[K]> }`) keeps decoders and interfaces in sync at compile time.
- Model errors as a discriminated union and convert raw shapes in exactly one function; consumers switch on `kind` with a `never` check.
- Returning `ApiResult<T>` mirrors the API's `Result<T>` and forces callers to handle failure before reading `value`.
- One generic `request<T>()` owns headers, timeouts, retries, decoding and error mapping; endpoint methods stay one line long.
- Read the server code before designing token refresh: this API needs a proactive refresh, not a 401-triggered one.
- Inject the transport so the client runs against a fake API in demos and tests.

## Interview Questions

### Junior (0–1 year)

**Q1. Why does `listTasks()` return `ApiResult<TaskListResponse>` instead of a `TaskListResponse` that throws on failure?**
Failures such as validation errors, 404 and 409 are expected outcomes, not bugs, so they are returned as data, just like the API's own `Result<T>`. The union `{ ok: true; value } | { ok: false; error }` forces the caller to check `ok` before reading `value`; the compiler rejects `result.value` otherwise. A thrown exception is invisible in the signature and easy to forget to catch. The client still throws for programming errors, and the paging generator converts a failure into an exception because `for await` has no other channel.

**Q2. What does the `X-ClientId` header do, and what happens without it?**
The API's global rate limiter partitions its token bucket (10 requests per 5 seconds) by that header. Each client id gets its own bucket. Without the header, the request falls into one shared `anonymous` bucket, so unrelated clients exhaust each other's quota and get `429`. The header is not authentication; it only decides which bucket is charged.

**Q3. Why are task statuses typed as `"Todo" | "InProgress" | "Done"` instead of `string` or an `enum`?**
The API sends enum names as strings (`Status.ToString()`), so a string literal union matches the wire format exactly and catches typos at compile time. A TypeScript `enum` adds runtime code that Node's type stripping cannot run and does not match JSON values any better. The `as const` array gives the decoder a runtime list of the same values.

**Q4. How does the client tell "wrong password" apart from "token expired"?**
Both are `401`, but the body differs. `AuthController` returns `{ errors: ["Invalid email or password."] }`, which `toApiError` maps to `kind: "message"`. The JWT middleware returns an empty body with a `WWW-Authenticate: Bearer` header (with `error="invalid_token"` for a bad or expired token), which maps to `kind: "unauthorized"`. Only the second should trigger a re-login or refresh.

**Q5. Why does the client read the response with `response.text()` instead of `response.json()`?**
Not every response is JSON. A `204` has no body, a `429` from this API is plain text, and a `401` from the JWT middleware is empty. `response.json()` would throw on all of them. Reading text once and parsing it only when it is non-empty handles every case, and the raw text is still available for the `http` fallback error.

### Mid-level (2–4 years)

**Q6. The API returns `200` with JSON that does not match `TaskResponse`. What happens?**
The decoder throws a `DecodeError` with the path of the bad value, for example `$.status: expected one of Todo | InProgress | Done, got "Archived"`. `request()` catches it and returns `{ ok: false, error: { kind: "invalid-response", status: 200, path, reason } }`. The bad data never reaches the UI, and the error message says exactly which field broke the contract, which makes the report actionable for the API team.

**Q7. What does `-?` do in `{ [K in keyof T]-?: Decoder<T[K]> }`, and why is it there?**
It removes the optional modifier from every property while mapping. Without it, an optional property such as `priority?` in a request type would make its decoder optional too, and you could forget it without a compile error. With `-?`, the decoder object must list every key of `T`; the value for an optional key is a `Decoder<X | undefined>`, so the optionality lives in the decoder, not in the shape.

**Q8. The API returns validation errors in two shapes. Where do they come from, and how does the client unify them?**
`ValidationFilter` runs FluentValidation and returns `{ message, instance, traceId, errors: [{ field, errors }] }` with C# property names. Before `ValidationFilter` runs, the automatic model-state check that `[ApiController]` adds rejects bodies it cannot bind (a missing non-nullable property, a date it cannot parse) with `ValidationProblemDetails`: `{ title, status, errors: { "$.dueDate": [...] }, traceId }`. `toApiError` converts both into `kind: "validation"` with `fieldErrors: Record<string, string[]>`, and `toFieldKey` normalises `"DueDate"` and `"$.dueDate"` to `"dueDate"`. A form layer then needs only one code path.

**Q9. Why does this client refresh the access token before it expires instead of after a 401?**
Because of how this API is written: `api/auth/refresh` carries `[Authorize]`, and the service checks that the refresh token belongs to the user in the access token. Once the access token has expired (beyond the 30 seconds of clock skew), the refresh call itself fails with 401. So the client checks `expiredAtUtc` before each authenticated request and refreshes inside a one-minute margin. An API whose refresh endpoint is anonymous, trusting only the refresh token, allows the reactive 401 pattern, which also covers clock drift and server-side revocation.

**Q10. Five requests start together and the token is about to expire. How do you avoid five refresh calls?**
Store the in-flight refresh as a promise (`this.#refreshing ??= this.refresh()...`) and make every caller await the same promise; clear it in `finally`. Only the first caller starts the HTTP call. This matters doubly with rotating refresh tokens: a second refresh would present a token that was just replaced, which a strict server treats as reuse and answers by revoking the whole token family.

**Q11. Why is a `429` safe to retry for a `POST`, while a `500` or a timeout is not?**
The rate limiter middleware rejects the request before routing reaches the controller, so nothing was written. A `500` may come from code that already saved data, and a timeout says nothing about whether the server finished. Retrying those can create duplicates unless the endpoint is idempotent or accepts an idempotency key. The client also waits for `Retry-After-Sec` before retrying, instead of hammering the limiter.

**Q12. How would you unit-test this client without the API?**
Inject a fake `transport` that returns `new Response(...)` objects, which is what `createFakeApi()` does. Tests can then assert the request (method, URL, headers such as `X-ClientId` and `Authorization`, body) and feed back every error shape, a malformed 200 body, a 429 followed by a 200, and a thrown network error. Fake timers control the refresh margin and the retry delay. The `toApiError` and decoder functions are pure, so most cases are plain function tests with no I/O.

### Senior (5+ years)

**Q13. A new API version adds the status `"Archived"`, and old clients fail to decode whole task lists. How do you handle forward compatibility?**
A strict decoder protects the UI from data it does not understand, but one unknown value now fails an entire page. The options are: decode strictly and fail (safe, brittle); decode unknown enum values into an explicit `"Unknown"` member that the UI renders neutrally (tolerant, but every switch must handle it); or skip only the bad items and report them (partial data, needs logging). On the server side, additive changes need versioning discipline: new enum values are breaking for clients that switch on them.

Recommendation: tolerate unknown values for display-only fields by mapping them to an explicit `unknown` case and sending telemetry, stay strict for fields the client acts on, and have the API version breaking contract changes, with the decoder's path-precise errors in the error reports.

**Q14. Would you keep this hand-written client, or generate one from the API's OpenAPI document?**
Hand-written code drifts from the C# DTOs silently, which is the problem the decoders only catch at runtime. A generator removes the drift for types and routes, but generated clients usually trust the response without a runtime check, often model every property as optional (because the C# DTOs are nullable), and know nothing about this API's three validation and error shapes or its refresh rules. The generator details are in [OpenAPI-generated clients](../../02-angular/26-openapi-generated-clients/notes.md).

Recommendation: generate the DTO types and route functions in the build, and keep a thin hand-written layer for what a generator cannot know: error mapping, token refresh, retries and the `X-ClientId` header. Add runtime decoding (generated schemas or a library such as Zod) at the boundary for the responses the UI depends on.

**Q15. Users report intermittent `429` errors in production even though traffic is low. How do you investigate?**
Start from the limiter's configuration rather than the traffic graph. This API chains a per-`X-ClientId` token bucket with a global concurrency limiter of 5, so two things can cause it: clients that send no `X-ClientId` (or the same hard-coded value), which all share one bucket, and any page that fires more than five requests at once, which trips the concurrency limit for everybody. Check the request headers in the logs, group 429s by client id and by endpoint, and look for bursts on page load.

Recommendation: send a stable per-installation client id (or partition by authenticated user id on the server), cap client-side concurrency (or batch endpoints) so a page never exceeds the server's parallel limit, honour `Retry-After` with jitter, and alert on the 429 rate per partition.

**Q16. The Angular app, a Node script and the test suite all need this client. How do you structure it for reuse?**
Keep the core framework-free: types, decoders, error mapping and the request logic take an injected transport and know nothing about Angular. The Node script and tests use `fetch` or a fake; the Angular app either supplies a transport built on `HttpClient` (so interceptors, `provideHttpClientTesting` and `withFetch` still apply) or uses the core's decoders and error mapping inside its own services. Publish it as a workspace library with its own tests, and make the contract types the only thing that changes when the API changes.

Recommendation: a framework-agnostic core package plus a thin Angular adapter. Do not bypass `HttpClient` inside the Angular app, because that loses interceptors and the Angular testing utilities.

> **Note:** Related questions answered elsewhere: [Runtime validation and API contracts](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md) (why types cannot check data at runtime, Zod vs Valibot) · [Async code and resource management](../../01-typescript/14-async-and-resource-management/notes.md) (typing `fetch`, `unknown` in `catch`) · [HTTP interceptors](../../02-angular/22-http-interceptors/notes.md) (the same concerns as Angular interceptors) · [Authentication and authorization](../../02-angular/23-authentication-and-authorization/notes.md) (where to store tokens).

## References

- [TypeScript Handbook: Generics](https://www.typescriptlang.org/docs/handbook/2/generics.html)
- [TypeScript Handbook: Mapped Types](https://www.typescriptlang.org/docs/handbook/2/mapped-types.html)
- [TypeScript Handbook: Narrowing (discriminated unions, exhaustiveness checking)](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [MDN: Using the Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch)
- [MDN: AbortSignal.timeout()](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static)
- [MDN: for await...of](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/for-await...of)
- [Microsoft Learn: Handle errors in ASP.NET Core controller-based web APIs](https://learn.microsoft.com/en-us/aspnet/core/web-api/handle-errors)
- [Microsoft Learn: Rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit)
- [Node.js: Modules: TypeScript (type stripping)](https://nodejs.org/api/typescript.html)
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457)
