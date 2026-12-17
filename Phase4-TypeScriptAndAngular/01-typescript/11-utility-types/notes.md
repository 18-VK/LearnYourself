# Utility Types

> TypeScript · Topic 11 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

Utility types are generic types built into TypeScript that turn one type into another: make every property optional, keep only some properties, remove some, make them read-only, and so on. They exist because real code needs many shapes of the same data. A task entity, the body you `POST` to create it, the body you `PATCH` to change it and the row you show in a list are all "a task", but each has different fields. In C# you write each of those DTO classes by hand and keep them in sync yourself. In TypeScript you can declare the entity once and **derive** the other shapes from it, so a renamed or retyped field updates every DTO at once and the compiler points at every place that breaks. This note covers `Partial`, `Required`, `Readonly`, `Pick`, `Omit`, `Record`, `Exclude`, `Extract`, `NonNullable`, `ReturnType`, `Parameters` and `Awaited`, shows how each one could be written by hand (the mechanics are [Topic 12](../12-mapped-conditional-template-types/notes.md)), and builds create, update and patch DTOs the way a backend developer would.

## The Entity Used in This Note

The demo models the task entity from the Phase 2 Task API (`Tasks.cs`), as it looks in JSON: `Guid` and `DateTimeOffset` values arrive as strings, and the C# enums `TaskItemStatus` and `TaskPriority` become string literal unions ([Topic 7](../07-enums-and-alternatives/notes.md) explains why).

```ts
type TaskStatus = "Todo" | "InProgress" | "Done";
type TaskPriority = "Low" | "Medium" | "High";

interface TaskItem {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string;   // ISO date string, as it arrives in JSON
  createdAt: string;
  updatedAt: string;
}
```

## Utility Types at a Glance

Every utility type is an ordinary type alias in TypeScript's own `lib.es5.d.ts`. The right-hand column is the real definition (or a simplified one), written with the mapped and conditional types of [Topic 12](../12-mapped-conditional-template-types/notes.md).

| Utility | What it does | Definition |
| --- | --- | --- |
| `Partial<T>` | Every property optional | `{ [P in keyof T]?: T[P] }` |
| `Required<T>` | Every property required | `{ [P in keyof T]-?: T[P] }` |
| `Readonly<T>` | Every property `readonly` | `{ readonly [P in keyof T]: T[P] }` |
| `Pick<T, K>` | Keep only the keys `K` | `{ [P in K]: T[P] }`, with `K extends keyof T` |
| `Omit<T, K>` | Drop the keys `K` | `Pick<T, Exclude<keyof T, K>>`, with `K extends keyof any` |
| `Record<K, V>` | An object with keys `K`, values `V` | `{ [P in K]: V }` |
| `Exclude<T, U>` | Drop union members assignable to `U` | `T extends U ? never : T` |
| `Extract<T, U>` | Keep union members assignable to `U` | `T extends U ? T : never` |
| `NonNullable<T>` | Drop `null` and `undefined` | `T & {}` |
| `ReturnType<F>` | A function type's return type | `F extends (...args: any) => infer R ? R : any` |
| `Parameters<F>` | A function type's parameters, as a tuple | `F extends (...args: infer P) => any ? P : never` |
| `Awaited<T>` | What `await` gives you for `T` | Recursive unwrap of promises (simplified below) |

Two groups are worth separating early:

- **Object utilities** (`Partial`, `Required`, `Readonly`, `Pick`, `Omit`, `Record`) work on the **properties** of an object type.
- **Union utilities** (`Exclude`, `Extract`, `NonNullable`) work on the **members** of a union. `Exclude<TaskItem, "id">` does not remove the `id` property; it returns `TaskItem` unchanged, because `TaskItem` is not assignable to `"id"`.

## Partial and Required

### `Partial<T>`: every property optional

`Partial<T>` adds `?` to every property. It is the natural type for a `PATCH` body, where the client sends only the fields that changed:

```ts
type ServerManaged = "id" | "createdAt" | "updatedAt";
type UpdateTaskDto = Omit<TaskItem, ServerManaged>;  // what a client may edit
type PatchTaskDto = Partial<UpdateTaskDto>;          // ...any subset of it

function patchTask(id: string, patch: PatchTaskDto): TaskResponse {
  const existing = store.get(id);
  if (!existing) throw new Error(`Task ${id} not found`);
  const updated: TaskItem = { ...existing, ...patch, updatedAt: "2026-12-17T11:00:00Z" };
  store.set(id, updated);
  return updated;
}

const patched = patchTask(created.id, { status: "InProgress" });
console.log("1. patched:", patched.status, "| title kept:", patched.title);
// → 1. patched: InProgress | title kept: Write the utility types note
```

The Task API's `UpdateTaskRequest` is the C# version of the same idea: a separate class where every property is nullable.

`Partial` has two traps:

- **It is shallow.** Only the top-level properties become optional. A nested object keeps its required properties.
- **Optional means "may be `undefined`".** Without `exactOptionalPropertyTypes` ([Topic 16](../16-tsconfig-and-strict-mode/notes.md)), `{ description: undefined }` is a valid `Partial`, and spreading it overwrites the stored value:

```ts
const fromForm: PatchTaskDto = { title: "New title", description: undefined };
const afterTrap = patchTask(created.id, fromForm);
console.log("1. description after spreading undefined:", afterTrap.description);
// → 1. description after spreading undefined: undefined
```

### `Required<T>`: every property required

`Required<T>` removes `?` (the `-?` modifier). It also removes the `undefined` that the `?` added. The typical use is an options object: callers pass `Partial` options, and after merging with defaults you hold a fully populated object:

```ts
interface ClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  retries?: number;
}

const defaults: Required<ClientOptions> = { baseUrl: "https://localhost:7060", timeoutMs: 10_000, retries: 2 };

function resolveOptions(options: ClientOptions): Required<ClientOptions> {
  return { ...defaults, ...options };
}

console.log("2. resolved:", resolveOptions({ retries: 0 }));
// → 2. resolved: { baseUrl: 'https://localhost:7060', timeoutMs: 10000, retries: 0 }
```

This is the TypeScript version of binding `IOptions<T>` and filling defaults in the options class: inside the client, no code needs `?? 10_000`.

## Readonly

`Readonly<T>` marks every property `readonly`, so assignments fail to compile. Use it for data the code must not mutate: API responses held in a cache, state in a store, configuration.

```ts
type TaskResponse = Readonly<TaskItem>;

// @ts-expect-error Cannot assign to 'title' because it is a read-only property.
patched.title = "changed on the client";
console.log("1. Readonly is compile-time only:", patched.title);
// → 1. Readonly is compile-time only: changed on the client
```

The demo shows the limits. `readonly` is checked only by the compiler; the JavaScript that runs has no idea, so with the error suppressed the assignment happens. It is also shallow: `Readonly<{ tags: string[] }>` stops you replacing `tags` but not calling `tags.push()`. `Object.freeze()` adds the runtime check (its return type is `Readonly<T>`), but it is shallow too. Arrays have their own read-only form, `readonly string[]` (or `ReadonlyArray<string>`), which removes `push`, `splice` and the other mutating methods.

| C# | TypeScript |
| --- | --- |
| `init` accessors, `record` types | `readonly` properties, `Readonly<T>` |
| `IReadOnlyList<T>` | `readonly T[]` / `ReadonlyArray<T>` |
| Enforced by the runtime too (`init` only runs during construction) | Compile time only; `Object.freeze` for a shallow runtime check |

## Pick and Omit

`Pick<T, K>` keeps the listed keys; `Omit<T, K>` keeps everything except them. Choose the one that makes the list shorter and the intent clearer: `Pick` for small projections, `Omit` for "everything except the server-managed fields".

```ts
type CreateTaskDto = Omit<TaskItem, ServerManaged | "status">;  // a new task always starts as Todo
type TaskSummary = Pick<TaskItem, "id" | "title" | "status">;   // list rows
```

`CreateTaskDto` ends up with `projectId`, `title`, `description`, `priority` and `dueDate`: the same fields as the Task API's `CreateTaskRequest`. Object literals get excess property checks, so a client cannot invent an id:

```ts
// @ts-expect-error Object literal may only specify known properties, and 'id' does not exist in type 'CreateTaskDto'.
const createWithId: CreateTaskDto = { ...create, id: "client-made-up-id" };
```

### `Omit` does not check its keys

`Pick` requires `K extends keyof T`, so a typo fails. `Omit` only requires `K extends keyof any` (any `string | number | symbol`), so a typo silently removes nothing:

```ts
type Typo = Omit<TaskItem, "createdat">;   // compiles, and createdAt is still there
type P = Pick<TaskItem, "createdat">;
// ❌ Error: Type '"createdat"' does not satisfy the constraint 'keyof TaskItem'.
```

`Omit` is loose on purpose, so that you can omit keys from a generic `T` whose keys are not known yet. In application code, a stricter version catches typos (the demo's `MyOmit`):

```ts
type StrictOmit<T, K extends keyof T> = Omit<T, K>;
```

### `Omit` on a union collapses it

`keyof (A | B)` is only the keys that **both** members share, so `Omit` over a discriminated union keeps only the common properties and loses the member-specific ones:

```ts
type Shape =
  | { kind: "circle"; radius: number; label: string }
  | { kind: "square"; side: number; label: string };

type Unlabelled = Omit<Shape, "label">;   // { kind: "circle" | "square" }: radius and side are gone
```

The fix applies `Omit` to each member separately, using a distributive conditional type from [Topic 12](../12-mapped-conditional-template-types/notes.md):

```ts
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Unlabelled2 = DistributiveOmit<Shape, "label">;
// { kind: "circle"; radius: number } | { kind: "square"; side: number }
```

## Record

`Record<K, V>` describes an object whose keys are `K` and whose values are `V`. It has two quite different uses.

**With a literal union as `K`, it is an exhaustive lookup table.** Every key must be present, so adding a status to `TaskStatus` turns every incomplete table into a compile error:

```ts
const statusLabels: Record<TaskStatus, string> = {
  Todo: "To do",
  InProgress: "In progress",
  Done: "Done",
};

// @ts-expect-error Property 'Done' is missing in type '{ Todo: string; InProgress: string; }' but required in type 'Record<TaskStatus, string>'.
const incompleteLabels: Record<TaskStatus, string> = { Todo: "To do", InProgress: "In progress" };
```

A C# `Dictionary<TaskItemStatus, string>` cannot promise that; a missing key is a `KeyNotFoundException` at runtime.

**With `string` as `K`, it is a dictionary**, equivalent to the index signature `{ [key: string]: V }`. ASP.NET Core's `ValidationProblemDetails.errors` has exactly this shape:

```ts
const errors: Record<string, string[]> = { Title: ["'Title' must not be empty."] };
console.log("3. errors for Title:", errors["Title"]);
// → 3. errors for Title: [ "'Title' must not be empty." ]
```

Reading a missing key returns `undefined` at runtime, but the type says `string[]`. `noUncheckedIndexedAccess` ([Topic 16](../16-tsconfig-and-strict-mode/notes.md)) adds `| undefined` to such reads. For data that is added and removed at runtime, a `Map<K, V>` is often the better tool: it has `has`, `size`, any key type and no prototype keys.

## Exclude, Extract and NonNullable

These three filter the **members of a union**.

```ts
type OpenStatus = Exclude<TaskStatus, "Done">;   // "Todo" | "InProgress"

type TaskEvent =
  | { type: "created"; task: TaskItem }
  | { type: "statusChanged"; id: string; status: TaskStatus }
  | { type: "deleted"; id: string };

type DeletedEvent = Extract<TaskEvent, { type: "deleted" }>;   // { type: "deleted"; id: string }
```

- `Exclude<T, U>` drops every member of `T` that is assignable to `U`.
- `Extract<T, U>` keeps only those members. With a discriminated union ([Topic 5](../05-unions-intersections-literals/notes.md)), `Extract<TaskEvent, { type: "deleted" }>` picks one event's type, ready for a handler's parameter.
- `NonNullable<T>` removes `null` and `undefined`. Its definition is `T & {}`: `{}` means "any value except `null` and `undefined`", so the intersection drops exactly those two.

```ts
type MaybeAssignee = string | null | undefined;
type Assignee = NonNullable<MaybeAssignee>;   // string

const fromApi: MaybeAssignee[] = ["ann", null, "raj", undefined];
const assignees: Assignee[] = fromApi.filter((a) => a != null);   // TS 5.5+ infers the type guard
console.log("4. assignees:", assignees);
// → 4. assignees: [ 'ann', 'raj' ]
```

Before TypeScript 5.5 the `filter` above returned `MaybeAssignee[]`, and you had to write the guard yourself: `.filter((a): a is Assignee => a != null)` ([Topic 6](../06-type-narrowing/notes.md)).

## ReturnType, Parameters and Awaited

These three read types **out of functions**, which is useful when a library returns an object type it does not export, or when a wrapper must accept exactly the same arguments as the function it wraps.

```ts
function createTaskStore() {
  const tasks: TaskItem[] = [];
  return {
    add(task: TaskItem): number {
      return tasks.push(task);
    },
    count: () => tasks.length,
  };
}

type TaskStore = ReturnType<typeof createTaskStore>;
// { add(task: TaskItem): number; count: () => number }
```

`ReturnType` takes a function **type**, so you need `typeof` to get the type of the function value ([Topic 10](../10-type-operators/notes.md)):

```ts
type WrongStore = ReturnType<createTaskStore>;
// ❌ Error: 'createTaskStore' refers to a value, but is being used as a type here. Did you mean 'typeof createTaskStore'?
```

`Parameters<F>` gives the parameter list as a labelled tuple. A wrapper typed with it stays correct when the wrapped function gains a parameter:

```ts
function searchTasks(term: string, page = 1, pageSize = 10): string {
  return `GET api/Task?search=${term}&page=${page}&pageSize=${pageSize}`;
}

type SearchArgs = Parameters<typeof searchTasks>;   // [term: string, page?: number, pageSize?: number]

function logged(...args: SearchArgs): string {
  const url = searchTasks(...args);
  console.log("5. calling", url);
  return url;
}

logged("notes", 2);
// → 5. calling GET api/Task?search=notes&page=2&pageSize=10
```

`Parameters<F>[0]` is the first parameter's type. For classes, `ConstructorParameters<typeof C>` and `InstanceType<typeof C>` do the same for constructors. With an overloaded function, `ReturnType` and `Parameters` see only the **last** overload.

`Awaited<T>` is the type that `await` produces. `ReturnType` of an `async` function is a `Promise`, so the two are combined to get the resolved value:

```ts
async function loadTask(id: string): Promise<TaskSummary> {
  return { id, title: "Loaded", status: "Done" };
}

type Loaded = Awaited<ReturnType<typeof loadTask>>;   // TaskSummary, not Promise<TaskSummary>
```

`Awaited` unwraps recursively (`Awaited<Promise<Promise<number>>>` is `number`) and handles any object with a callable `then` method, not only `Promise`. A simplified version is `type MyAwaited<T> = T extends PromiseLike<infer U> ? MyAwaited<U> : T`. [Topic 14](../14-async-and-resource-management/notes.md) uses it with real async code.

## Building DTO Variants From One Entity

Put together, a backend developer's usual set of contracts for one resource looks like this:

```ts
type ServerManaged = "id" | "createdAt" | "updatedAt";

type CreateTaskDto = Omit<TaskItem, ServerManaged | "status">;  // POST api/Task
type UpdateTaskDto = Omit<TaskItem, ServerManaged>;             // PUT: replace every editable field
type PatchTaskDto = Partial<UpdateTaskDto>;                     // PATCH: only what changed
type TaskSummary = Pick<TaskItem, "id" | "title" | "status">;   // list rows
type TaskResponse = Readonly<TaskItem>;                         // what the client must not mutate
```

| Need | C#: written by hand | TypeScript: derived |
| --- | --- | --- |
| Create body | `CreateTaskRequest` class | `Omit<TaskItem, ServerManaged \| "status">` |
| Patch body | `UpdateTaskRequest` with every property nullable | `Partial<UpdateTaskDto>` |
| List row | `TaskSummaryResponse` plus an AutoMapper map | `Pick<TaskItem, "id" \| "title" \| "status">` |
| Exhaustive lookup | `Dictionary<TaskItemStatus, string>`, checked at runtime | `Record<TaskStatus, string>`, checked at compile time |
| Immutable view | `record` / `init` | `Readonly<TaskItem>` |
| "Whatever this method returns" | Must be a named type | `ReturnType<typeof fn>` |

When a derived type shows up in many places, give it a name with an interface. Hovers then show `CreateTaskDto` instead of the expanded `Omit<...>`, and the interface can add fields of its own:

```ts
interface CreateTaskDto extends Omit<TaskItem, ServerManaged | "status"> {}
```

Deriving is not always right. The front end's `TaskItem` should mirror the **API's response contract**, not the database entity, and request DTOs can legitimately differ from responses (a `dueDate` sent as a date-only string, a `projectId` that is required on create but never changes). When the shapes diverge, write the type out. When the API publishes an OpenAPI document, generating the types from it is better still ([Topic 17](../17-runtime-validation-and-api-contracts/notes.md)).

## Writing Them Yourself

Each utility type is a few characters of mapped or conditional type. The demo writes its own versions and uses them in place of the built-ins; [Topic 12](../12-mapped-conditional-template-types/notes.md) explains every piece of syntax.

```ts
type MyPartial<T> = { [K in keyof T]?: T[K] };
type MyReadonly<T> = { readonly [K in keyof T]: T[K] };
type MyPick<T, K extends keyof T> = { [P in K]: T[P] };
type MyExclude<T, U> = T extends U ? never : T;
type MyOmit<T, K extends keyof T> = MyPick<T, MyExclude<keyof T, K>>;   // stricter than Omit
type MyRecord<K extends PropertyKey, V> = { [P in K]: V };
type MyReturnType<F> = F extends (...args: never[]) => infer R ? R : never;

const myPatch: MyPartial<UpdateTaskDto> = { priority: "Low" };
const myCreate: MyOmit<TaskItem, ServerManaged | "status"> = create;
```

Read `{ [K in keyof T]?: T[K] }` as a loop: "for every key `K` of `T`, add an optional property `K` whose type is the type of `T[K]`". Read `T extends U ? never : T` as an `if` that runs once for each member of a union.

## Common Mistakes

- **Using `Exclude` to remove a property.** `Exclude` filters union members; `Exclude<TaskItem, "id">` is just `TaskItem`. Use `Omit` for properties.
- **Trusting `Omit` to catch typos.** `Omit<TaskItem, "createdat">` compiles and removes nothing. Use `Pick`, or a `StrictOmit<T, K extends keyof T>`.
- **Using `Omit` on a discriminated union.** It keeps only the shared keys. Use a distributive version.
- **Expecting `Partial` or `Readonly` to go deep.** Both change only the top level. Nested objects and arrays are untouched.
- **Treating `Readonly` as protection.** It is erased at compile time; nothing stops mutation at runtime.
- **Spreading a `Partial` that contains `undefined`.** `{ ...existing, ...patch }` overwrites fields with `undefined`. Build the patch from changed fields only, or enable `exactOptionalPropertyTypes`.
- **`ReturnType<myFunction>` without `typeof`.** Utility types take types, not values.
- **Nesting utilities until nobody can read the type.** `Readonly<Partial<Omit<Pick<...>>>>` is a puzzle in every hover and error message. Name the intermediate steps or write the type out.

## Key Takeaways

- Utility types derive new types from existing ones, so one entity type can produce its create, update, patch and response DTOs, and a change to the entity reaches all of them.
- Object utilities (`Partial`, `Required`, `Readonly`, `Pick`, `Omit`, `Record`) change properties; union utilities (`Exclude`, `Extract`, `NonNullable`) filter union members.
- `Record<Union, V>` is an exhaustive lookup checked at compile time; `Record<string, V>` is a plain dictionary.
- `ReturnType`, `Parameters` and `Awaited` read types out of functions; pass them `typeof fn`.
- They are all shallow, compile-time only, and defined in `lib.es5.d.ts` with mapped and conditional types.
- `Omit` does not check its keys, and it collapses unions; know when to use a strict or distributive version.

## Interview Questions

### Junior (0–1 year)

**Q1. What are utility types, and why use them instead of writing each DTO interface by hand?**
Utility types are built-in generic types that compute a new type from an existing one, such as `Partial<T>` or `Pick<T, K>`. Deriving `CreateTaskDto`, `PatchTaskDto` and `TaskSummary` from one `TaskItem` means there is a single source of truth: rename or retype a field in `TaskItem` and every derived DTO changes with it, and the compiler reports every place that no longer fits. Hand-written copies drift apart silently, which is what happens with parallel C# DTO classes.

**Q2. What is the difference between `Partial<T>` and `Required<T>`?**
`Partial<T>` makes every property optional (adds `?`); `Required<T>` makes every property required (removes `?` and the `undefined` it implied). `Partial` suits patch bodies and options that callers may leave out; `Required` suits the result after defaults have been applied, so the code that uses it never checks for missing values.

**Q3. When do you use `Pick`, and when `Omit`?**
Both produce an object type with some of `T`'s properties. `Pick<T, K>` lists the properties to keep, so it suits small projections such as a list row. `Omit<T, K>` lists the properties to drop, so it suits "everything except the server-managed fields". Pick whichever list is shorter and states the intent. Remember that `Pick` checks its keys against `keyof T` and `Omit` does not.

**Q4. What does `Record<K, V>` give you, and how is `Record<"a" | "b", number>` different from `Record<string, number>`?**
`Record<K, V>` is an object type with keys `K` and values `V`. With a union of literal keys, every key is required, so the object is an exhaustive lookup table: adding a member to the union makes every incomplete table a compile error. With `string` keys it is an open dictionary, the same as `{ [key: string]: number }`, and reading a missing key gives `undefined` at runtime even though the type says `number`.

**Q5. What is the difference between `Exclude` and `Omit`?**
`Exclude<T, U>` removes **members of a union**: `Exclude<"Todo" | "Done", "Done">` is `"Todo"`. `Omit<T, K>` removes **properties of an object type**: `Omit<TaskItem, "id">` is `TaskItem` without `id`. Mixing them up compiles without an error but does nothing: `Exclude<TaskItem, "id">` returns `TaskItem` unchanged.

**Q6. How do you get the type of what a function returns, when the library does not export that type?**
Use `ReturnType<typeof fn>`. `typeof fn` turns the function value into its type, and `ReturnType` extracts the return type. For an `async` function, wrap it in `Awaited`: `Awaited<ReturnType<typeof loadTask>>` gives the resolved value instead of the `Promise`. `Parameters<typeof fn>` does the same for the argument list.

### Mid-level (2–4 years)

**Q7. Why does `Omit<TaskItem, "createdat">` compile, and how do you protect yourself against such typos?**
`Omit` is declared as `Omit<T, K extends keyof any>`, so `K` may be any string, number or symbol, not only a key of `T`. That lets library code omit keys from a generic type before its keys are known. The cost is that a typo removes nothing and raises no error. Use `Pick` when the list of kept keys is short, or define `type StrictOmit<T, K extends keyof T> = Omit<T, K>` for application code, so a wrong key is reported as `does not satisfy the constraint 'keyof TaskItem'`.

**Q8. Why is `Readonly<T>` not enough to make state immutable?**
It is shallow and compile-time only. Shallow: nested objects and arrays inside a `Readonly<T>` can still be changed (`state.tags.push("x")` compiles). Compile-time only: the `readonly` modifier is erased, so any `as any`, untyped JavaScript or library call can still mutate the object. For deep compile-time protection you need a recursive type plus `readonly` arrays; for runtime protection, `Object.freeze` (also shallow, so it must be applied recursively) or a library that produces immutable updates.

**Q9. What goes wrong with `Omit` on a discriminated union, and how do you fix it?**
`Omit<A | B, K>` is defined as `Pick<A | B, Exclude<keyof (A | B), K>>`, and `keyof (A | B)` contains only the keys that both members share. So `Omit` of a union of shapes keeps the shared `kind` and drops every member-specific property, and narrowing on `kind` no longer gives you `radius` or `side`. The fix is to apply `Omit` to each member: `type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never`, which relies on conditional types distributing over unions.

**Q10. How would you model a PATCH body where a missing field means "leave it" and `null` means "clear it"?**
`Partial<T>` only expresses "may be missing". Add `null` explicitly for the fields that can be cleared, for example `Partial<{ [K in keyof UpdateTaskDto]: UpdateTaskDto[K] | null }>`, or list the clearable fields by hand. Then make sure the difference survives the trip: `JSON.stringify` drops properties whose value is `undefined` but keeps `null`, so `{ title: "a", description: undefined, dueDate: null }` is sent as `{"title":"a","dueDate":null}`. The server must also see the difference: a C# DTO with `string?` properties binds a missing property and an explicit `null` to the same `null`, so the Task API's `UpdateTaskRequest` cannot tell "clear" from "unchanged". JSON Patch, JSON Merge Patch or per-field "is set" flags solve that on the server side.

**Q11. What is `Awaited<T>`, and why is it not simply `T extends Promise<infer U> ? U : T`?**
`Awaited<T>` is the type that `await` produces. It differs from the simple version in two ways. It is recursive: `Awaited<Promise<Promise<number>>>` is `number`, just as `await` flattens nested promises. And it unwraps any **thenable** (an object with a callable `then` method), not only the global `Promise`, because `await` does too. Use it whenever generic code must describe the result of awaiting a value of type `T`.

**Q12. A list of results is typed `(Task | null)[]`. How do you filter out the nulls and get `Task[]`?**
`items.filter((t) => t !== null)`. Since TypeScript 5.5 the compiler infers that the callback is a type predicate and returns `Task[]`. In older versions, or when the check is too complex to infer, write the predicate yourself: `.filter((t): t is NonNullable<typeof t> => t != null)`. `NonNullable<T>` removes `null` and `undefined` from a type; it is defined as `T & {}`.

### Senior (5+ years)

**Q13. Should front-end DTO types be derived from one entity type with utility types, or written out explicitly? What are the trade-offs in a large codebase?**
Deriving keeps related types in sync and removes boilerplate, but it couples every DTO to one source type. That is right when the API really returns that entity and the variants are mechanical (create omits server fields, patch is partial). It goes wrong when the front end mirrors the back end's **database** entity instead of its **API contract**, when request and response shapes differ for good reasons, or when four nested utilities make every hover unreadable. Explicit interfaces document the contract and give clear error messages, but drift unless something checks them. Recommendation: generate the contract types from the API's OpenAPI document where one exists; derive only mechanical variants from those generated types with shallow, named utilities (`interface CreateTaskDto extends Omit<...> {}`); write a type out by hand as soon as it stops being a mechanical variant.

**Q14. Hover tooltips in your project show types like `Readonly<Partial<Omit<Pick<...>>>>`, error messages are unreadable, and the editor is slow. What do you change?**
Utility types are cheap one at a time, but deep stacks of them, especially over large unions or generic types, cost the compiler and the reader. Steps: name intermediate types (`type PatchTaskDto = Partial<UpdateTaskDto>`) and use `interface X extends ... {}` where a type is used widely, so hovers show a name; stop at two levels of nesting; prefer a written-out type when the derivation is more complex than the result; and measure before optimising, with `tsc --extendedDiagnostics` (check time and instantiation counts) and `tsc --generateTrace <dir>` to find the expensive types. Recommendation: treat types as code with a readability budget; a derived type that needs a comment to explain is usually better written out.

**Q15. In production, a "rename task" action sometimes clears the task's description and due date. The front end sends a PATCH typed as `Partial<UpdateTaskDto>`. How do you debug it and prevent it?**
Start from the request, not the code: capture the request body in the browser's network panel or in the API's logs. The usual finding is that the form produced a full object with `undefined`, `null` or `""` for the fields the user did not touch, and either the server treated them as "set to empty" or the client's own optimistic update spread them over the cached task with `{ ...task, ...patch }`. `Partial` cannot catch this, because `undefined` is a valid value for an optional property. Fixes: build the patch from the form's dirty fields only; turn on `exactOptionalPropertyTypes` so `undefined` can no longer be written into an optional property by accident; decide what `null` means and document it; add a test for "patch one field leaves the others unchanged" on both client and API. Recommendation: send only changed fields, and make the server's merge rules for missing versus `null` explicit in the contract.

> **Note:** Related questions answered elsewhere: [TypeScript type challenges](../../04-interview/01-typescript-type-challenges/notes.md) (implementing `Partial`, `Pick`, `DeepReadonly` and similar types yourself), [Mapped, conditional and template literal types](../12-mapped-conditional-template-types/notes.md) (how mapped and conditional types work, `infer`, distribution), [Async code and resource management](../14-async-and-resource-management/notes.md) (`Awaited` with async functions), [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md) (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`).

## References

- [TypeScript Handbook: Utility Types](https://www.typescriptlang.org/docs/handbook/utility-types.html)
- [TypeScript Handbook: Mapped Types](https://www.typescriptlang.org/docs/handbook/2/mapped-types.html)
- [TypeScript Handbook: Conditional Types](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html)
- [TypeScript Handbook: Object Types (readonly properties)](https://www.typescriptlang.org/docs/handbook/2/objects.html)
- [TypeScript 5.5 release notes: inferred type predicates](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-5.html)
- [MDN: Object.freeze()](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/freeze)
- [Microsoft Learn: Handle errors in ASP.NET Core APIs (ProblemDetails and ValidationProblemDetails)](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling-api)
