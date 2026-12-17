# Generics

> TypeScript · Topic 9 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

**Generics** let one function, interface or class work with many types while keeping the type information: `first(tasks)` returns a `TaskResponse`, `first([10, 20])` returns a `number`, and one `PagedResult<T>` describes every paged endpoint of an API. A C# developer already knows the idea from `List<T>`, `Task<T>` and `where T : class`. The syntax is almost the same; the big difference is that TypeScript generics exist only at compile time, so there is no `typeof(T)`, no `new T()` and no reflection over `T` at runtime. This note covers generic functions, interfaces and classes, constraints with `extends` (including `keyof` constraints), default type arguments, how type arguments are inferred, and the patterns that replace runtime access to `T`. Utility types such as `Partial<T>` are in [Topic 11](../11-utility-types/notes.md), and mapped and conditional types in [Topic 12](../12-mapped-conditional-template-types/notes.md).

## Why Generics Exist

Without generics you either write one function per type or give up the types with `any`:

```ts
// ❌ any: the result type is lost, and mistakes compile
function firstAny(items: any[]): any {
  return items[0];
}
const f = firstAny(["a"]);
f.toFixed(2); // compiles, then throws: toFixed is not a function on a string

// ✅ a type parameter links the input type to the output type
function first<T>(items: T[]): T | undefined {
  return items[0];
}
```

`T` is a **type parameter**: a placeholder that is filled in with a **type argument** at each call. The function body is checked once, for every possible `T`, so it can only do what is valid for any type (here: index an array). The caller gets the precise type back.

## Generic Functions and Type Argument Inference

Most of the time you don't write the type argument; the compiler infers it from the arguments:

```ts
const firstTask = first(tasks);              // T = TaskResponse, result: TaskResponse | undefined
const firstNumber = first<number>([10, 20]); // T given explicitly → 10
```

Give it explicitly when there is nothing to infer from (an empty array, a value the function creates) or when inference picks something too wide. Arrow functions take type parameters too: `const first = <T,>(items: T[]): T | undefined => items[0];`. The trailing comma matters only in `.tsx` files, where `<T>` alone would be read as a JSX tag.

Explicit type arguments are all or nothing: when a function has two type parameters without defaults, giving one is an error, not partial inference.

```ts
function pair<A, B>(a: A, b: B): [A, B] { return [a, b]; }

pair<string>("a", 1);
// ❌ Error: Expected 2 type arguments, but got 1.
```

### When inference is too generous: `NoInfer`

Every argument that mentions `T` is a candidate for inference. Sometimes that produces a union you did not want:

```ts
function pickLoose<T extends string>(options: T[], initial: T): T {
  return options.includes(initial) ? initial : options[0]!;
}

pickLoose(["Low", "Medium", "High"], "Urgent");
// compiles: T is inferred as "Low" | "Medium" | "High" | "Urgent" → returns "Low"
```

The intent is that `options` decides `T` and `initial` must be one of them. TypeScript 5.4 added the intrinsic `NoInfer<T>` to say "don't infer from this position":

```ts
function pickStrict<T extends string>(options: T[], initial: NoInfer<T>): T {
  return initial;
}

pickStrict(["Low", "Medium", "High"], "Urgent");
// ❌ Error: Argument of type '"Urgent"' is not assignable to parameter of type '"Low" | "Medium" | "High"'.
```

### Keeping literal types: `const` type parameters

By default an array argument is inferred as `string[]`. A `const` type parameter (TypeScript 5.0) infers it as if the caller had written `as const`:

```ts
function routes<const T extends readonly string[]>(paths: T): T {
  return paths;
}

const r = routes(["/tasks", "/projects"]); // readonly ["/tasks", "/projects"]
```

The constraint decides the flavour: with `T extends readonly string[]` the result is the readonly tuple above; with `T extends string[]` it is the mutable tuple `["/tasks", "/projects"]`.

## Generic Interfaces and Type Aliases

Interfaces and type aliases take type parameters too. One definition can then describe every response of the same shape. The Task API returns paged lists and uses a C# `Result<T>` (`IsSuccess`, `Value`, `Error`, `StatusCode`) between services and controllers; the TypeScript versions look like this:

```ts
interface PagedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

interface ApiResult<T, E = string> {
  isSuccess: boolean;
  value?: T;
  error?: E;
  statusCode: number;
}

type Loadable<T> =
  | { state: "loading" }
  | { state: "loaded"; data: T }
  | { state: "error"; message: string };

const page: PagedResult<TaskResponse> = { items: tasks, page: 1, pageSize: 10, totalCount: 3 };
const notFound: ApiResult<TaskResponse> = { isSuccess: false, error: "Task not found", statusCode: 404 };
```

Generic types must always get their type arguments (or defaults): `const r: ApiResult = {}` fails with `Generic type 'ApiResult<T, E>' requires between 1 and 2 type arguments.` Only functions infer them.

## Generic Classes

A class's type parameters are available to every instance member:

```ts
class InMemoryRepository<T extends { id: string }> {
  #items = new Map<string, T>();

  add(item: T): void { this.#items.set(item.id, item); }
  get(id: string): T | undefined { return this.#items.get(id); }
  get count(): number { return this.#items.size; }
}

const repo = new InMemoryRepository<TaskResponse>();
tasks.forEach((t) => repo.add(t));
repo.get("t2")?.priority; // → "High"
```

Static members cannot use `T`: there is one class object at runtime shared by every `InMemoryRepository<X>`, so a static field has no single `T` to be.

```ts
class Repo<T> {
  static all: T[] = [];
  // ❌ Error: Static members cannot reference class type parameters.
}
```

C# is different here: `Repo<Task>` and `Repo<Project>` are separate closed types with separate static fields. Nothing like that exists in JavaScript.

## Constraints With `extends`

An unconstrained `T` can be anything, so the body can't use any of its members. A **constraint** (`T extends Shape`) limits the type arguments to subtypes of `Shape` and, in exchange, lets the body use `Shape`'s members:

```ts
function longest<T extends { length: number }>(a: T, b: T): T {
  return a.length >= b.length ? a : b;
}

longest("abc", "de");        // → "abc"
longest([1, 2], [3, 4, 5]);  // → [ 3, 4, 5 ]
longest(10, 20);
// ❌ Error: Argument of type 'number' is not assignable to parameter of type '{ length: number; }'.

new InMemoryRepository<{ name: string }>();
// ❌ Error: Type '{ name: string; }' does not satisfy the constraint '{ id: string; }'.
//      Property 'id' is missing in type '{ name: string; }' but required in type '{ id: string; }'.
```

Constraints are structural, like everything else: `T extends { id: string }` accepts any type with a string `id`, without implementing an interface.

### `keyof` constraints

A type parameter can be constrained by another one. The most common case is a key that must exist on an object:

```ts
function getProperty<T, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key];
}

const title = getProperty(task, "title"); // string
getProperty(task, "owner");
// ❌ Error: Argument of type '"owner"' is not assignable to parameter of type 'keyof TaskResponse'.

function sortBy<T>(items: readonly T[], key: keyof T): T[] {
  return [...items].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
}

sortBy(tasks, "title").map((t) => t.id); // → [ 't2', 't3', 't1' ]
```

`keyof T` is the union of `T`'s property names, and `T[K]` is the type of the property `K` (an indexed access type). Both operators are explained in [Type operators](../10-type-operators/notes.md). The return type `T[K]` is what makes `getProperty` better than `(obj: any, key: string) => any`: asking for `"title"` returns `string`, asking for `"priority"` returns the priority union.

## Default Type Arguments

A type parameter can have a default, used when the argument is not given and cannot be inferred:

```ts
interface ApiResult<T, E = string> { /* ... */ }

type R1 = ApiResult<TaskResponse>;            // E = string
type R2 = ApiResult<TaskResponse, string[]>;  // E = string[]
```

Rules: parameters with defaults must come last (`Required type parameters may not follow optional type parameters.`), and a default must satisfy the parameter's constraint. Defaults are how libraries add a type parameter without breaking existing code; Angular's `HttpClient` methods and RxJS types use them heavily.

## Generics Are Erased at Runtime

The compiled JavaScript for `first<T>` is `function first(items) { return items[0]; }`. Nothing about `T` survives, so anything that needs `T` as a value fails:

```ts
function create<T>(): T {
  return new T();
  // ❌ Error: 'T' only refers to a type, but is being used as a value here.
}

function isT<T>(x: unknown): boolean {
  return x instanceof T;
  // ❌ Error: 'T' only refers to a type, but is being used as a value here.
}
```

The fix is always the same: **pass the runtime piece in as a value.**

| You need | C# | TypeScript |
| --- | --- | --- |
| Create an instance | `new T()` with `where T : new()` | A constructor parameter: `create<T>(ctor: new () => T)` |
| Create with logic | `Activator.CreateInstance` | A factory parameter: `(make: () => T)` |
| Check the type of a value | `x is T` | A type guard parameter: `(isT: (x: unknown) => x is T)` |
| The type's name or metadata | `typeof(T).Name`, reflection | A key or token passed in (`"tasks"`), or a schema object |

```ts
function create<T>(ctor: new () => T): T {
  return new ctor();
}

class TaskDraft {
  title = "New task";
}

create(TaskDraft).title; // → "New task"  (T inferred as TaskDraft)
```

Angular follows the same rule. `inject(TaskService)` receives the class itself, a runtime value, and that is why an interface cannot be injected directly (Angular uses an `InjectionToken` instead).

### A type argument on a parse function is a cast

A generic whose type parameter appears only in the return type cannot be checked: the caller picks `T`, and the function body cannot verify it.

```ts
function parseUnchecked<T>(json: string): T {
  return JSON.parse(json); // JSON.parse returns any, so this compiles
}

const lie = parseUnchecked<TaskResponse>('{"id": 5}');
typeof lie.id; // → "number", while the type says string
```

`HttpClient.get<TaskResponse>(url)` in Angular works the same way: the type argument describes what you expect, not what the server sent. To make it real, pass a validator (`(raw: unknown) => raw is T`, or a schema) and let the function check before returning `T`; the demo's `parseChecked` does this. Validation libraries are in [Topic 17](../17-runtime-validation-and-api-contracts/notes.md).

## Comparison With C# Generics

| | C# | TypeScript |
| --- | --- | --- |
| Runtime | Reified: `List<int>` is a real type; `typeof(T)` works | Erased: `T` does not exist in the JavaScript |
| `new T()` | With `where T : new()` | Not possible; pass a constructor or factory |
| Constraints | `where T : class`, `struct`, `new()`, base class, interfaces | `T extends` any type: object shapes, unions, `keyof X`, other type parameters |
| Constraint matching | Nominal: T must implement or derive | Structural: T must have the shape |
| Static members per closed type | Yes (`Repo<Task>.Count` differs from `Repo<Project>.Count`) | No; statics can't use `T` |
| Default type arguments | No | Yes (`<T, E = string>`) |
| Partial explicit arguments | No | No (all or nothing, unless defaults fill the rest) |
| Variance | `out T` / `in T` on interfaces and delegates | Computed structurally; optional `in` / `out` annotations |
| Overloading by arity | `Result` and `Result<T>` can coexist | One name per type; use defaults instead |

The practical summary: everything you do with generics at compile time carries over, and everything that relies on the runtime knowing `T` must be redesigned around values.

## Common Mistakes

- **A type parameter that appears only once.** `function log<T>(value: T): void` gains nothing over `(value: unknown)`. A type parameter should connect two places (an input and the output, or two inputs).
- **Return-type-only generics.** `get<T>(): T` is a cast with nicer syntax. Accept a validator, or name it honestly (`as T` at the call site).
- **`as T` inside a generic body** to silence an error. The error usually means the function is not correct for every `T`; tighten the constraint instead.
- **Expecting `T` at runtime.** `new T()`, `instanceof T`, `typeof T`: pass a constructor, factory or guard.
- **Constraints that are too loose or too tight.** `T extends object` allows arrays and functions; `T extends TaskResponse` when the function only reads `id` blocks other entities. Constrain to what the body uses.
- **Letting inference widen a union.** Use `NoInfer<T>` on the parameters that should be checked, not used for inference.
- **Writing `<T>` arrow functions in `.tsx` files.** Write `<T,>` or `<T extends unknown>`.

## Key Takeaways

- A type parameter links types across a signature: what goes in determines what comes out.
- Type arguments are usually inferred from function arguments; types (interfaces, aliases, classes) need them written or defaulted.
- `extends` constrains a type parameter and lets the body use the constraint's members; `K extends keyof T` with `T[K]` is the pattern for type-safe property access.
- `NoInfer<T>` blocks inference from a position; `const` type parameters keep literal types.
- Generics are erased: no `new T()`, `typeof(T)` or `instanceof T`. Pass constructors, factories, guards or schemas as values.
- A generic that only appears in the return type is an unchecked cast, including `HttpClient.get<T>()`.

## Interview Questions

### Junior (0–1 year)

**Q1. What are generics, and why not just use `any`?**
Generics let a function, interface or class take type parameters, so the same code works for many types while the compiler still tracks the specific type at each use: `first(tasks)` returns `TaskResponse | undefined`, `first([1, 2])` returns `number | undefined`. With `any`, the result type is lost and every mistake compiles; `firstAny(["a"]).toFixed(2)` passes the compiler and fails at runtime.

**Q2. How does TypeScript decide what `T` is in a call, and when do you write it yourself?**
It infers `T` from the arguments whose parameter types mention `T`: `first(tasks)` infers `T = TaskResponse` from `items: T[]`. Write it explicitly when there is nothing to infer from (`new Map<string, Task>()`, an empty array, `signal<Task | null>(null)`), or when inference produces a type that is too wide or too narrow.

**Q3. What does `T extends { length: number }` mean?**
It is a constraint: `T` can be any type that has a numeric `length` property, such as `string`, arrays or `{ length: 3 }`. In return, the function body may use `.length` on values of type `T`. Passing a number fails with `Argument of type 'number' is not assignable to parameter of type '{ length: number; }'.` Because typing is structural, no interface has to be implemented.

**Q4. What is a default type argument?**
A type used when the caller gives no type argument and none can be inferred: `interface ApiResult<T, E = string>` lets you write `ApiResult<TaskResponse>` and get `E = string`. Parameters with defaults must come after required ones. Libraries use defaults to add type parameters without breaking existing code. C# has no equivalent.

**Q5. How would you type a paged API response that works for tasks and projects?**
With a generic interface: `interface PagedResult<T> { items: T[]; page: number; pageSize: number; totalCount: number }`, then `PagedResult<TaskResponse>` and `PagedResult<ProjectResponse>`. One definition covers every paged endpoint, and a function such as `loadPage<T>(url: string): Promise<PagedResult<T>>` can serve all of them.

**Q6. Why can't you write `new T()` in TypeScript?**
Types are erased when TypeScript compiles to JavaScript, so inside the function there is no value called `T` to construct; the compiler reports `'T' only refers to a type, but is being used as a value here.` Pass the constructor as a value instead, `function create<T>(ctor: new () => T): T { return new ctor(); }`, or pass a factory function.

### Mid-level (2–4 years)

**Q7. Explain this signature: `function getProperty<T, K extends keyof T>(obj: T, key: K): T[K]`.**
`T` is inferred from the object. `K` is constrained to `keyof T`, the union of `T`'s property names, so passing a key that doesn't exist is a compile error. The return type `T[K]` is an indexed access type: the type of the property named by `K`. So `getProperty(task, "title")` returns `string`, `getProperty(task, "priority")` returns `"Low" | "Medium" | "High"`, and `getProperty(task, "owner")` does not compile.

**Q8. Why is `function parse<T>(json: string): T` considered a disguised cast?**
`T` appears only in the return type, so the caller chooses it and nothing inside the function can check it: `JSON.parse` returns `any`, which is assignable to any `T`. `parse<TaskResponse>('{"id": 5}')` compiles and returns an object whose `id` is a number. Angular's `HttpClient.get<T>()` has the same property. Make it honest by requiring a validator or schema parameter, so the function checks the data before claiming `T`.

**Q9. What problem does `NoInfer<T>` solve?**
When `T` appears in several parameters, each argument is an inference candidate, so a wrong argument can widen `T` instead of producing an error. In `pick(options: T[], initial: T)`, calling `pick(["Low", "High"], "Urgent")` infers `T` as `"Low" | "High" | "Urgent"`. Declaring `initial: NoInfer<T>` (TypeScript 5.4+) makes only `options` decide `T`, so `"Urgent"` is rejected. Before 5.4, the workaround was a second type parameter constrained by the first.

**Q10. What is a `const` type parameter?**
Since TypeScript 5.0, `function routes<const T extends readonly string[]>(paths: T)` infers the argument as if the caller had written `as const`: `routes(["/tasks", "/projects"])` gives `readonly ["/tasks", "/projects"]` instead of `string[]`. It is useful for APIs that build types from literal configuration (route tables, event names, column definitions). A `readonly` array constraint gives a readonly tuple; a mutable one gives a mutable tuple.

**Q11. A C# method uses `typeof(T)` to pick a URL for each entity type. How do you write the TypeScript version?**
Pass the runtime information explicitly, because `T` does not exist at runtime. Options: a parameter with the resource name or URL (`list<T>(resource: "tasks" | "projects")`), a map from keys to types (`interface Resources { tasks: TaskResponse; projects: ProjectResponse }` with `list<K extends keyof Resources>(key: K): Promise<Resources[K][]>`), or a descriptor object that carries both the URL and a validator. The keyed map is usually the cleanest: the key is a runtime string and also drives the return type.

**Q12. When is a type parameter unnecessary?**
When it appears only once in the signature. `function log<T>(value: T): void` is the same as `(value: unknown): void`, and `function len<T extends string>(s: T): number` is the same as `(s: string): number`. A type parameter earns its place by relating two positions: an input to the output, or two inputs to each other. Extra type parameters make signatures harder to read and error messages longer for no gain.

### Senior (5+ years)

**Q13. You are designing the data-access layer for an Angular app that talks to an ASP.NET Core API with 40 resources. A generic base service, per-resource services, or generated clients?**
A generic `CrudService<T>` removes repetition for uniform endpoints, but real APIs are not uniform: custom actions (`PATCH api/tasks/{id}/status`), different filters and different error shapes push the base class towards many overridable hooks, and every `get<T>` is still an unchecked cast. Hand-written per-resource services are explicit and easy to read, but repetitive and drift from the backend. Clients generated from the OpenAPI document give exact request and response types for all 40 resources and update with the backend, at the cost of a build step and generated code you don't control. Recommendation: generate the DTO types and low-level calls, wrap them in thin hand-written services per feature where the app needs behaviour (caching, signals), and keep generics for small, truly uniform helpers such as `PagedResult<T>` and a `Loadable<T>` state type.

**Q14. Type-checking in a large codebase has become slow, and some error messages are pages long. Generic helper types are suspected. How do you investigate, and what do you change?**
Measure first: `tsc --extendedDiagnostics` shows time spent in checking and counts of types and instantiations, and `tsc --generateTrace <dir>` records where the checker spends its time, which can be viewed in a trace viewer. Typical causes are deeply recursive or conditional generic types, large unions multiplied through generics, and inference that has to try many overloads. Fixes: give explicit annotations to exported functions so the checker does not re-infer huge types, replace clever recursive types with simpler ones, name intermediate types (interfaces are cached better than large anonymous intersections), and split the code into project references. Recommendation: treat type-level code like runtime code, with a budget: measure, simplify the hot spots, and prefer readable types over maximally precise ones.

**Q15. You port a C# generic repository that relies on `where T : new()` and reflection over `typeof(T)` to TypeScript. How do you redesign it?**
Everything that came from the runtime knowing `T` must become an explicit value. Construction becomes a constructor or factory parameter (`new () => T` or `() => T`); the reflection-based table or URL name becomes a descriptor object passed in at registration (`{ resource: "tasks", validate: isTask }`); type checks become guards or schemas. Register descriptors in one place, keyed by a string union, so lookups are both type-safe and available at runtime. Recommendation: make the descriptor the single source of truth, derive the TypeScript types from it (or from a schema) rather than declaring them twice, and resist recreating reflection with decorators and metadata unless a framework requires it.

**Q16. How do you decide how generic to make a shared library API?**
Every type parameter is a promise that the function is correct for all types satisfying the constraint, and it lengthens every signature and error message the library's users read. Make an API generic when callers genuinely use it with several types and the type parameter connects input to output (`groupBy<T, K>`). Keep it concrete when there are one or two real uses, when generics would need casts inside, or when the only gain is "it might be useful later". Prefer constraints that describe what the body uses, defaults for rarely changed parameters, and `NoInfer` where inference would surprise callers. Recommendation: start concrete, generalise when a second real use appears, and review the hover type and error message of every public generic signature as part of the API review.

> **Note:** Related questions answered elsewhere: [Type operators](../10-type-operators/notes.md) (`keyof`, `typeof` and indexed access types), [Utility types](../11-utility-types/notes.md) (`Partial`, `Pick`, `ReturnType` and others), [Mapped, conditional and template literal types](../12-mapped-conditional-template-types/notes.md) (`infer`, distributive conditionals), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (schema validation), [HttpClient](../../02-angular/20-httpclient/notes.md) (typed requests).

## References

- [TypeScript Handbook: Generics](https://www.typescriptlang.org/docs/handbook/2/generics.html)
- [TypeScript Handbook: Keyof type operator](https://www.typescriptlang.org/docs/handbook/2/keyof-types.html)
- [TypeScript 5.0 release notes: `const` type parameters](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html)
- [TypeScript 5.4 release notes: the `NoInfer` utility type](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-4.html)
- [TypeScript 4.7 release notes: optional variance annotations](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-7.html)
- [TypeScript wiki: Performance](https://github.com/microsoft/TypeScript/wiki/Performance)
- [Microsoft Learn: Generic type parameters (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/programming-guide/generics/generic-type-parameters)
- [Microsoft Learn: Constraints on type parameters (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/programming-guide/generics/constraints-on-type-parameters)
