# Async Code and Resource Management

> TypeScript · Topic 14 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly, including `using` and `await using`)

JavaScript's asynchronous model (promises, `async`/`await`, `fetch`) works the same in TypeScript; what TypeScript adds is types for it, and a few places where those types are weaker than they look. A `Promise<T>` says what value arrives but not what error might; `response.json()` returns `any`; a `catch` block receives `unknown`, because JavaScript can throw anything. The newest piece, `using` and `await using`, brings C#-style deterministic cleanup to JavaScript. This note covers typing promises and `async` functions, `Promise<T>` and `Awaited<T>`, typing `fetch` responses, `unknown` in `catch`, and `using` / `await using`, with C# `Task<T>` and `IDisposable` as the reference point. It builds on [Callbacks and Promises](../../../Phase3-FrontEnd/03-javascript/17-callbacks-and-promises/notes.md) and [async/await and the Fetch API](../../../Phase3-FrontEnd/03-javascript/18-async-await-and-fetch/notes.md), which explain how promises, the event loop and `fetch` behave at runtime.

## Typing Promises and `async` Functions

`Promise<T>` is the type of a promise that fulfills with a `T`. An `async` function always returns a promise, so its declared return type must be `Promise<...>`:

```ts
async function getTask(id: string): Promise<TaskItem> {
  await delay(10);
  if (id === "missing") throw new Error(`Task ${id} not found`);
  return { id, title: "Write the async note", status: "InProgress" };   // a TaskItem, wrapped for you
}

async function wrongReturnType(): string {
// ❌ Error: The return type of an async function or method must be the global Promise<T> type. Did you mean to write 'Promise<string>'?
  return "never called";
}
```

Inference works (`async () => 42` is `() => Promise<number>`), but write the return type on exported and public functions: it documents the contract and stops a refactor from silently changing it.

### `new Promise` needs a type argument

When you wrap a callback API, the compiler cannot infer what `resolve` will receive, so the promise becomes `Promise<unknown>`:

```ts
const p = new Promise((resolve) => setTimeout(resolve, 10));
const n: number = await p;
// ❌ Error: Type 'unknown' is not assignable to type 'number'.

const ok = new Promise<void>((resolve) => setTimeout(resolve, 10));   // ✅ say what it resolves with
```

### Combining promises keeps each type

`Promise.all` is typed with a mapped type ([Topic 12](../12-mapped-conditional-template-types/notes.md)), so each position keeps its own type:

```ts
// lib.es2015.promise.d.ts
all<T extends readonly unknown[] | []>(values: T): Promise<{ -readonly [P in keyof T]: Awaited<T[P]>; }>;
```

```ts
const [task, count] = await Promise.all([getTask("1"), countTasks()]);   // [TaskItem, number]
console.log("1. all:", task.title, "|", count, "tasks");
// → 1. all: Write the async note | 3 tasks
```

`Promise.allSettled` returns `PromiseSettledResult<T>[]`, a discriminated union on `status` ([Topic 5](../05-unions-intersections-literals/notes.md)): narrow on it before reading `value` or `reason`.

```ts
const results = await Promise.allSettled([getTask("1"), getTask("missing")]);
for (const result of results) {
  if (result.status === "fulfilled") console.log("1. fulfilled:", result.value.id);
  else console.log("1. rejected:", result.reason instanceof Error ? result.reason.message : result.reason);
}
// → 1. fulfilled: 1
// → 1. rejected: Task missing not found
```

### The holes in promise types

Three things are **not** checked, and each causes real bugs:

| Hole | Why | Defence |
| --- | --- | --- |
| A promise's **error** has no type | `Promise<T>` has one type parameter; anything can reject it | Narrow in `catch`; model expected failures as values (below) |
| `.catch((reason) => ...)` gets `reason: any` | The `lib` declaration says `onrejected?: (reason: any) => ...` | Annotate: `.catch((err: unknown) => ...)` |
| An `async` function fits where a `() => void` callback is expected | A function returning anything is assignable to one returning `void` | Lint with typescript-eslint's `no-misused-promises` and `no-floating-promises` |

The third hole is why `[1, 2].forEach(async (n) => { await save(n); })` compiles: `forEach` ignores the returned promises, so nobody waits for them and their rejections go unhandled. A promise nobody awaits or handles is called a **floating promise**.

## `Promise<T>` Compared With C# `Task<T>`

| C# | TypeScript | Difference |
| --- | --- | --- |
| `Task<T>` | `Promise<T>` | Both start running when created ("hot") |
| `Task` | `Promise<void>` | |
| `ValueTask<T>` | none | No allocation-free variant |
| `Task.WhenAll(a, b)` | `Promise.all([a, b])` | TypeScript keeps a tuple of different types |
| `Task.WhenAny` | `Promise.race` / `Promise.any` | |
| `CancellationToken` | `AbortSignal` | Passed explicitly in both; `fetch` accepts `signal` |
| `task.Result`, `.Wait()` | none | JavaScript cannot block; only `await` or `.then` |
| `ConfigureAwait(false)` | none | One thread, no synchronization context |
| `catch (HttpRequestException ex)` | `catch (err)` with `err: unknown` | No typed catch clauses; narrow with `instanceof` |
| `async void` crashes the process on an exception | A floating promise's rejection is unhandled | Node exits on an unhandled rejection by default |

## `Awaited<T>`

`Awaited<T>` is the type that `await` produces for a `T`. It unwraps recursively, because `await` flattens nested promises, and it returns non-promise types unchanged:

```ts
type Loaded = Awaited<ReturnType<typeof getTask>>;   // TaskItem
type Nested = Awaited<Promise<Promise<number>>>;     // number
type Plain = Awaited<string>;                        // string
```

You need it in generic code, where `T` might itself be a promise. A function that awaits a `T` does not return `Promise<T>`:

```ts
async function settle<T>(value: T): Promise<Awaited<T>> {
  return await value;
}

const nested: Nested = await settle(Promise.resolve(Promise.resolve(42)));
console.log("2. awaited:", loaded.id, nested, plain);
// → 2. awaited: 2 42 already a value
```

With `Promise<T>` as the return type, `settle(Promise.resolve(42))` would claim to return `Promise<Promise<number>>`, a type no `await` ever produces. `Promise.all`'s declaration uses `Awaited` for the same reason. [Topic 11](../11-utility-types/notes.md) shows `Awaited` among the other utility types.

## Typing `fetch` Responses

`fetch` is typed in `lib.dom.d.ts`: it returns `Promise<Response>`, and `Response.json()` returns `Promise<any>`. `any` switches type-checking off for everything it touches:

```ts
const response = await fetch("/api/Task/42");
const data = await response.json();   // any
data.whatever.deep;                   // compiles; crashes at runtime
```

Three ways to type the result, from worst to best:

```ts
// ❌ A cast: the compiler believes you, nothing checks the data
const task = (await response.json()) as TaskItem;

// ❌ The same cast, hidden in a generic helper
async function getJsonUnsafe<T>(url: string): Promise<T> {
  const response = await fetch(url);
  return response.json();   // any is assignable to T
}

// ✅ Start from unknown, then check
const body: unknown = await response.json();
if (isTaskItem(body)) { /* body is TaskItem here */ }
```

The demo's helper does the checking, handles non-success status codes (which `fetch` does not reject on), and returns a discriminated union instead of throwing for expected failures:

```ts
interface ProblemDetails {   // ASP.NET Core's error body, as JSON
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  traceId?: string;
  errors?: Record<string, string[]>;
}

type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; problem: ProblemDetails | undefined };

async function getJson<T>(url: string, isT: (value: unknown) => value is T, fetcher: Fetcher = fetch): Promise<ApiResult<T>> {
  const response = await fetcher(url);
  const body: unknown = await response.json();
  if (!response.ok) {
    return { ok: false, status: response.status, problem: isObject(body) ? (body as ProblemDetails) : undefined };
  }
  if (!isT(body)) throw new Error(`Unexpected response shape from ${url}`);
  return { ok: true, data: body };
}
```

```ts
const missing = await getJson("/api/Task/7", isTaskItem, notFoundFetcher);
if (!missing.ok) console.log("3. failed:", missing.status, missing.problem?.title, "|", missing.problem?.detail);
// → 3. failed: 404 Not Found | No task at /api/Task/7
```

`ApiResult<T>` is the TypeScript version of the Task API's `Result<T>` (`IsSuccess`, `Value`, `Error`, `StatusCode`), with one improvement: because `ok` is a literal type, the compiler only lets you read `data` after checking `ok`. The demo passes a stub `fetcher` that returns `new Response(...)` with status 404, and uses a `data:` URL for the success case, so it runs without a network or a server.

Hand-written type guards such as `isTaskItem` get long for real DTOs. A schema library (Zod, Valibot) or types generated from the API's OpenAPI document does this at scale ([Topic 17](../17-runtime-validation-and-api-contracts/notes.md)). Angular's `HttpClient.get<T>()` ([Topic 20](../../02-angular/20-httpclient/notes.md)) has the same limitation as `getJsonUnsafe`: the `<T>` is an unchecked assertion about the server's JSON.

## `unknown` in `catch`

JavaScript can throw any value: an `Error`, a string, an object, `undefined`. So under `strict` (through `useUnknownInCatchVariables`, TypeScript 4.4), the variable in `catch (err)` is `unknown`, and you must narrow it before use ([Topic 6](../06-type-narrowing/notes.md)):

```ts
try {
  throw "a plain string";
} catch (err) {
  const message: string = err.message;
  // ❌ Error: 'err' is of type 'unknown'.
  console.log("4.", describeError(err));
  // → 4. non-Error value thrown: "a plain string"
}
```

You cannot annotate the catch variable with a specific type either, because nothing guarantees it:

```ts
try { /* ... */ } catch (err: Error) { }
// ❌ Error: Catch clause variable type annotation must be 'any' or 'unknown' if specified.
```

One narrowing function keeps this manageable:

```ts
function describeError(err: unknown): string {
  if (err instanceof DOMException && err.name === "TimeoutError") return `timeout (${err.message})`;
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return `non-Error value thrown: ${JSON.stringify(err)}`;
}
```

Cancellation errors are `DOMException`s identified by their `name`: `AbortSignal.timeout(ms)` rejects with a `TimeoutError`, `controller.abort()` with an `AbortError`. A `DOMException` is also an `instanceof Error`, so check for it before the generic `Error` case:

```ts
await delay(1_000, AbortSignal.timeout(20));   // like Task.Delay(1000, token)
// → 4. timeout (The operation was aborted due to timeout)
```

To add context without losing the original error, pass it as `cause` (ES2022; needs `lib` `es2022` or later):

```ts
const wrapped = new Error("Loading the task page failed", { cause: err });
console.log("4. wrapped:", wrapped.message, "| cause:", describeError(wrapped.cause));
// → 4. wrapped: Loading the task page failed | cause: Error: Task missing not found
```

`cause` is typed `unknown` too, for the same reason. It is the equivalent of C#'s `InnerException`.

## `using` and `await using`

### What they do

`using` declares a variable whose value is **disposed** when the enclosing block ends, whether it ends normally, with `return`, or with an exception. A value is disposable when it has a `[Symbol.dispose]()` method (the `Disposable` interface). `await using` also accepts values with `[Symbol.asyncDispose]()` (`AsyncDisposable`) and awaits the disposal. This is JavaScript's Explicit Resource Management proposal; TypeScript has supported the syntax since 5.2.

```ts
function openScope(name: string): Disposable {
  console.log(`5. open ${name}`);
  return {
    [Symbol.dispose]() {
      console.log(`5. close ${name}`);
    },
  };
}

{
  using outer = openScope("outer");
  using inner = openScope("inner");
  console.log("5. work with", typeof outer, typeof inner);
} // disposed here, in reverse order
// → 5. open outer
// → 5. open inner
// → 5. work with object object
// → 5. close inner
// → 5. close outer
```

The value must be disposable, or `null` / `undefined` (which are skipped):

```ts
using notDisposable = { close() {} };
// ❌ Error: The initializer of a 'using' declaration must be either an object with a '[Symbol.dispose]()' method, or be 'null' or 'undefined'.
```

### `await using` for asynchronous cleanup

```ts
interface Connection extends AsyncDisposable {
  query(sql: string): Promise<number>;
}

async function countOpenTasks(): Promise<number> {
  await using db = await openConnection("tasks-db");
  return db.query("SELECT COUNT(*) FROM Tasks WHERE Status <> 'Done'");
} // the disconnect is awaited before the returned promise resolves

console.log("6. open tasks:", await countOpenTasks());
// → 6. connect tasks-db
// → 6. disconnect tasks-db
// → 6. open tasks: 2
```

`await using` is only allowed where `await` is (in `async` functions and module top level). It falls back to `[Symbol.dispose]()` when a value has no async version.

### When disposal throws: `SuppressedError`

If the block throws and then disposal throws too, neither error is lost. JavaScript throws a `SuppressedError` whose `error` is the disposal error and whose `suppressed` is the original one:

```ts
try {
  using failing = { [Symbol.dispose]() { throw new Error("dispose failed"); } };
  throw new Error("body failed");
} catch (err) {
  if (err instanceof SuppressedError) {
    console.log("5.", err.name, "| error:", describeError(err.error), "| suppressed:", describeError(err.suppressed));
  }
  // → 5. SuppressedError | error: Error: dispose failed | suppressed: Error: body failed
}
```

### `DisposableStack`: many cleanups, one owner

`DisposableStack` (and `AsyncDisposableStack`) collects cleanups and disposes them in reverse order when it is disposed. `use(value)` adds a disposable, `defer(fn)` adds a plain callback, `adopt(value, fn)` pairs a non-disposable value with its cleanup, and `move()` transfers everything to a new stack (useful in a constructor that must clean up if a later step fails).

```ts
{
  using cleanup = new DisposableStack();
  cleanup.defer(() => console.log("6. unsubscribe from task events"));
  cleanup.use(openScope("toolbar"));
  console.log("6. page active");
}
// → 5. open toolbar
// → 6. page active
// → 5. close toolbar
// → 6. unsubscribe from task events
```

### What you need to run and compile it

| Piece | Requirement |
| --- | --- |
| Running natively | Node 24 runs `using`, `await using`, `DisposableStack` and `SuppressedError` (the demo). For browsers, check MDN's compatibility table before relying on native support |
| Types | `lib` must include `esnext.disposable` (or `esnext`). With `--lib es2022` the errors are `Cannot find global type 'Disposable'.` and `Property 'dispose' does not exist on type 'SymbolConstructor'.` |
| Syntax | With `target` below `esnext` (including `es2025`), `tsc` rewrites `using` into helper code; with `esnext` it emits `using` as written |
| Down-levelled code | Still needs `Symbol.dispose` at runtime; the helper throws `Symbol.dispose is not defined.` without it. Older browsers need a polyfill |

The demo's type-check command therefore adds a lib:

```bash
tsc --noEmit --strict --target es2022 --lib es2022,esnext.disposable,dom --module nodenext script.ts
```

### Compared with C# `IDisposable`

| C# | TypeScript |
| --- | --- |
| `IDisposable.Dispose()` | `Disposable`: `[Symbol.dispose](): void` |
| `IAsyncDisposable.DisposeAsync()` returning `ValueTask` | `AsyncDisposable`: `[Symbol.asyncDispose](): PromiseLike<void>` |
| `using var x = ...;` | `using x = ...;` |
| `await using var x = ...;` | `await using x = ...;` |
| `using (var x = ...) { }` statement | No statement form; put the declaration in a block `{ using x = ...; }` |
| Reverse-order disposal at the end of scope | Same |
| An exception from `Dispose` replaces the original exception | `SuppressedError` keeps both |
| No built-in composite (Rx has `CompositeDisposable`) | `DisposableStack` / `AsyncDisposableStack` |
| Finalizers as a safety net | `FinalizationRegistry` exists but gives no guarantees; never rely on it for cleanup |

In front-end code the resources are timers, event listeners, subscriptions, locks and test fixtures. Angular has its own cleanup hooks (`DestroyRef`, `takeUntilDestroyed`), which are the right tool inside components; `using` fits function-scoped work such as a test that opens and closes a fake server.

## Common Mistakes

- **`new Promise(...)` without a type argument.** The result is `Promise<unknown>`. Write `new Promise<void>(...)` or `new Promise<TaskItem>(...)`.
- **Trusting `response.json()`.** It returns `any`. Put the result into `unknown` and validate it, or use generated types plus a schema.
- **Hiding a cast in a generic helper.** `getJson<T>()` that returns `response.json()` checks nothing; the `<T>` is a guess about the server.
- **Reading `err.message` in `catch` without narrowing.** `err` is `unknown`, and it might be a string. Use one `describeError(err: unknown)` helper.
- **Leaving `.catch((reason) => ...)` unannotated.** `reason` is `any`; write `(err: unknown)`.
- **Passing an `async` function as a `void` callback.** `forEach`, event emitters and `setTimeout` ignore the promise; its rejection goes unhandled. Use `for...of` with `await`, or `Promise.all`.
- **Declaring `Promise<T>` as the return type of a generic function that awaits a `T`.** Use `Promise<Awaited<T>>`.
- **Using `using` without `esnext.disposable` in `lib`, or in browsers without `Symbol.dispose`.** Add the lib, and a polyfill for older browsers.
- **Expecting `using` to dispose when the variable is reassigned or goes out of use.** Disposal happens only when the block ends; `using` variables are constant.

## Key Takeaways

- An `async` function returns `Promise<T>`; annotate public ones, and give `new Promise` a type argument.
- `Promise<T>` types the value, never the error; expected failures are best returned as a discriminated union such as `ApiResult<T>`.
- `Awaited<T>` is the type `await` produces; generic async code returns `Promise<Awaited<T>>`.
- `fetch().json()` is `any`: treat it as `unknown` and validate it before use.
- `catch (err)` is `unknown` under `strict`; narrow with `instanceof Error`, `DOMException` names, and keep originals with `cause`.
- `using` / `await using` dispose resources at the end of a block, in reverse order, keeping both errors in a `SuppressedError`; they need `esnext.disposable` types, and Node 24 runs them natively.

## Interview Questions

### Junior (0–1 year)

**Q1. What is the return type of an `async` function, and why can't you declare `async function f(): string`?**
An `async` function always returns a promise: a `return value` fulfills it and a `throw` rejects it. So its return type must be `Promise<T>`, where `T` is the type of the returned value, here `Promise<string>`. TypeScript reports `The return type of an async function or method must be the global Promise<T> type.` and suggests the fix.

**Q2. What is `Promise<T>`, and how does it compare with C#'s `Task<T>`?**
Both represent an operation that completes later with a `T`, both start running as soon as they are created, and both are consumed with `await`. Differences: JavaScript cannot block on a promise (there is no `.Result`), there is no `ConfigureAwait` because there is one thread and no synchronization context, cancellation uses `AbortSignal` instead of `CancellationToken`, and a promise's rejection reason has no type. `Promise.all` corresponds to `Task.WhenAll`, `Promise.race`/`any` to `Task.WhenAny`.

**Q3. Why is the variable in `catch (err)` typed `unknown`, and how do you work with it?**
JavaScript can throw any value, not only `Error` objects, so the compiler cannot know its type. Under `strict` (`useUnknownInCatchVariables`) it is `unknown`, which forces you to check before use: `err instanceof Error` for a message and stack, `err instanceof DOMException` and `err.name` for `AbortError` or `TimeoutError`, and a fallback for anything else. Annotating it as `catch (err: Error)` is not allowed.

**Q4. What does `response.json()` return in TypeScript, and why is that a problem?**
`Promise<any>`. The JSON could be anything, so the DOM types cannot do better, but `any` disables checking for every property you touch: `data.whatever.deep` compiles and crashes at runtime. Assign the result to an `unknown` variable and validate it with a type guard or a schema before treating it as a DTO.

**Q5. What do `using` and `await using` do?**
They declare a variable whose value is disposed automatically when the block ends, normally or through an exception, like C#'s `using var`. `using` calls `[Symbol.dispose]()`; `await using` calls and awaits `[Symbol.asyncDispose]()`. Several declarations in one block are disposed in reverse order. They suit anything that must be released: connections, file handles, locks, timers, subscriptions.

### Mid-level (2–4 years)

**Q6. What is `Awaited<T>`, and when do you need it?**
It is the type that `await` produces: it unwraps promises (and other thenables) recursively and leaves other types unchanged, so `Awaited<Promise<Promise<number>>>` is `number`. You need it in two places: to get the resolved type of an async function, `Awaited<ReturnType<typeof getTask>>`, and in generic code where `T` might itself be a promise, so a function that awaits a `T` returns `Promise<Awaited<T>>`, not `Promise<T>`. `Promise.all`'s declaration uses it for each element.

**Q7. How does TypeScript type `await Promise.all([getUser(), getTasks()])` and `Promise.allSettled`?**
`Promise.all` takes the array as a tuple type and maps it with `{ -readonly [P in keyof T]: Awaited<T[P]> }`, so the result is `[User, TaskItem[]]` and destructuring gives each variable its own type. `Promise.allSettled` returns `PromiseSettledResult<T>[]`, a union of `{ status: "fulfilled"; value: T }` and `{ status: "rejected"; reason: any }`; you narrow on `status` before reading `value`, and `reason` still needs narrowing like a catch variable.

**Q8. Is a helper like `getJson<T>(url): Promise<T> { return (await fetch(url)).json(); }` type-safe?**
No. `json()` returns `any`, and `any` is assignable to `T`, so the generic parameter is an unchecked promise about the server's response; if the API changes a field or returns an error body, the code fails somewhere far from the cause. A safe helper checks `response.ok`, treats the body as `unknown`, validates it (a type guard, a schema, or generated validators) and returns a typed success or failure. Angular's `HttpClient.get<T>()` has the same property: the `<T>` is an assertion, not a check.

**Q9. `Promise<T>` has no error type. How do you model expected failures, such as 404 or validation errors, in a typed way?**
Return them as values instead of rejecting: a discriminated union such as `{ ok: true; data: T } | { ok: false; status: number; problem?: ProblemDetails }`. The caller must check `ok` before reading `data`, and the compiler enforces it. Keep rejections for unexpected failures (network down, bugs), which are handled centrally. This is the same split the Phase 2 Task API uses, where services return `Result<T>` for business outcomes and `GlobalExceptionMiddleware` handles exceptions.

**Q10. A `using` block throws, and then `[Symbol.dispose]()` throws too. What happens, and how is that different from C#?**
JavaScript throws a `SuppressedError` whose `error` property holds the disposal error and whose `suppressed` property holds the original error; with several resources, the errors nest. Nothing is lost, so logging must unwrap the chain. In C#, `using` compiles to `try`/`finally`, and an exception thrown from `Dispose` replaces the original exception, which is lost unless you catch it yourself.

**Q11. What do you need in `tsconfig.json` to use `using`, and does the result run in every browser?**
The types (`Disposable`, `Symbol.dispose`, `DisposableStack`, `SuppressedError`) come from `lib` `esnext.disposable` (or `esnext`); without it the compiler reports `Cannot find global type 'Disposable'.` The syntax compiles at any `target`: below `esnext`, `tsc` rewrites it into helper functions. But the helpers still look up `Symbol.dispose` at runtime and throw `Symbol.dispose is not defined.` where it is missing, so browsers without native support need a polyfill for `Symbol.dispose` and, if used, `DisposableStack`.

**Q12. Why does TypeScript let you pass an `async` function where a `() => void` callback is expected, and what bugs does that cause?**
A function type returning `void` means "the caller ignores the return value", and any function is assignable to it, including one that returns a promise. So `items.forEach(async (i) => await save(i))`, an `async` event handler, or an `async` callback to a library compiles, but the caller never awaits the promise: work runs unordered, the code after it does not wait, and a rejection becomes an unhandled rejection (which ends a Node process by default). typescript-eslint's `no-misused-promises` and `no-floating-promises` rules catch these with type information; the fixes are `for...of` with `await`, `Promise.all`, or an explicit `void promise.catch(handle)` when fire-and-forget is intended.

### Senior (5+ years)

**Q13. A code review finds `any` entering the codebase at async boundaries: `response.json()`, `.catch` reasons, `JSON.parse`, untyped message events. How do you close those holes across a large team?**
These are the places where the platform's types say `any` because the data really is unknown, and `any` spreads silently through everything it is assigned to. Steps: route all HTTP through one client layer that turns bodies into `unknown` and validates them (generated schemas or validators from the OpenAPI document), so feature code never calls `json()`; enable `strict` (including `useUnknownInCatchVariables`) and the typescript-eslint type-aware rules `no-unsafe-assignment`, `no-unsafe-member-access`, `no-unsafe-return`, `no-floating-promises` and `no-misused-promises`; provide shared helpers (`describeError`, `parseJson(text): unknown`) so the right thing is also the easy thing; and track the remaining `any` count in CI so it only goes down. Recommendation: make `unknown` plus validation the only path from the network into typed code, and let lint rules enforce it rather than code review.

**Q14. How would you design cancellation through the layers of a front-end app (component, service, API client), compared with `CancellationToken` in ASP.NET Core?**
Use the same pattern as .NET: every async function that does I/O or waits takes an optional `signal?: AbortSignal` as its last parameter (or in an options object) and passes it down, ending at `fetch(url, { signal })`, just as a `CancellationToken` flows from the controller action to EF Core. Combine signals with `AbortSignal.any([callerSignal, AbortSignal.timeout(ms)])` for deadlines, check `signal.throwIfAborted()` between steps, and treat `AbortError` and `TimeoutError` as expected outcomes (do not show an error toast for a navigation that cancelled a request). In Angular, the component's lifetime (`DestroyRef`) or RxJS unsubscription is the usual source of the abort; `using` with a `DisposableStack` helps in plain TypeScript services that own several resources. Recommendation: make `signal` part of every async API's signature from the start, because adding it later means touching every layer.

**Q15. A long-running Node service written in TypeScript slowly leaks connections and timers, and sometimes leaves them open after errors. How would you use `using` / `await using` to fix it, and what are the adoption risks?**
First find what leaks: count open handles and connections over time, and check every acquire for a matching release on every path, especially early `return`s and exceptions. Most leaks come from hand-written `try`/`finally` blocks that were never written or that release only on the happy path. Make each resource type implement `Disposable` or `AsyncDisposable`, then acquire it with `await using` (or add it to an `AsyncDisposableStack` when ownership spans several steps), so release happens on every exit path in reverse order, and disposal errors arrive as `SuppressedError` instead of hiding the original failure. Risks: the runtime must support it (Node 24 does natively; browser builds need `Symbol.dispose` and possibly a polyfill), `lib` needs `esnext.disposable`, logging must unwrap `SuppressedError`, and the team must learn that `using` disposes at block end, not when the variable is last used. Recommendation: adopt it first for server-side resources with clear lifetimes (connections, file handles, locks, test fixtures), keep framework lifecycles (Angular's `DestroyRef`) for UI code, and add a lint rule or review checklist that flags manual acquire/release pairs.

> **Note:** Related questions answered elsewhere: [Callbacks and Promises](../../../Phase3-FrontEnd/03-javascript/17-callbacks-and-promises/notes.md) (promise states, combinators, writing `Promise.all`), [async/await and the Fetch API](../../../Phase3-FrontEnd/03-javascript/18-async-await-and-fetch/notes.md) (sequential vs parallel `await`, timeouts, retries, race conditions in search boxes), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (Zod, Valibot and generated types), [HttpClient](../../02-angular/20-httpclient/notes.md) (Angular's typed HTTP calls), [Signals and RxJS together](../../02-angular/14-signals-and-rxjs-interop/notes.md) (`takeUntilDestroyed` and leaks).

## References

- [TypeScript Handbook: Everyday Types (functions returning promises)](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)
- [TypeScript Handbook: Utility Types (Awaited)](https://www.typescriptlang.org/docs/handbook/utility-types.html)
- [TypeScript 4.4 release notes: useUnknownInCatchVariables](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-4.html)
- [TypeScript 5.2 release notes: using declarations and explicit resource management](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-2.html)
- [TypeScript TSConfig reference: lib](https://www.typescriptlang.org/tsconfig/#lib)
- [MDN: Resource management (using, await using)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Resource_management)
- [MDN: DisposableStack](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DisposableStack)
- [MDN: SuppressedError](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SuppressedError)
- [MDN: Response.json()](https://developer.mozilla.org/en-US/docs/Web/API/Response/json)
- [MDN: AbortSignal.timeout()](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static)
- [Microsoft Learn: Task asynchronous programming model in C#](https://learn.microsoft.com/en-us/dotnet/csharp/asynchronous-programming/task-asynchronous-programming-model)
- [Microsoft Learn: Implement a Dispose method](https://learn.microsoft.com/en-us/dotnet/standard/garbage-collection/implementing-dispose)
- [Microsoft Learn: Implement a DisposeAsync method](https://learn.microsoft.com/en-us/dotnet/standard/garbage-collection/implementing-disposeasync)
