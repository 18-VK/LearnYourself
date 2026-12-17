# Unions, Intersections and Literal Types

> TypeScript · Topic 5 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

A type describes a set of values. A **union** (`A | B`) is a value that may be any one of several types, an **intersection** (`A & B`) is a value that has all of several types at once, and a **literal type** (`"Done"`, `404`, `true`) is a type with exactly one value. Combined, they let you describe the states your data can really be in: a task status that can only be one of three strings, a request that is loading, loaded or failed, a save that succeeded with a task or failed with a status code. C# models the same things with enums and class hierarchies; TypeScript models them with plain objects and types, and checks that every case is handled. This note covers union and intersection types, string literal unions, discriminated unions, and exhaustiveness checks with `never`. The checks that narrow a union to one member (`typeof`, `in`, type guards) are in [Type narrowing](../06-type-narrowing/notes.md).

## Union types

A union type lists alternatives separated by `|`. A value of the union can be any of them:

```ts
type TaskKey = string | number;

function formatKey(key: TaskKey): string {
  return typeof key === "number" ? `#${key}` : key.toUpperCase();
}
console.log("1. union:", formatKey(42), "|", formatKey("abc-1"));
// → 1. union: #42 | ABC-1
```

Because the value could be either type, you can only use what **all** members have. Anything else needs a check first:

```ts
declare const key: string | number;
key.toUpperCase();
// ❌ Error: Property 'toUpperCase' does not exist on type 'string | number'.
//   Property 'toUpperCase' does not exist on type 'number'.
```

Inside `formatKey`, `typeof key === "number"` narrows `key` to `number` in one branch and to `string` in the other, which is why `key.toUpperCase()` compiles there. You have already used the most common union: `string | null`, a value that may be missing.

Where you put the `|` matters for arrays:

```ts
const mixed: (string | number)[] = [1, "a"]; // ✅ each element is a string or a number

const either: string[] | number[] = [1, "a"];
// ❌ Error: Type '(string | number)[]' is not assignable to type 'string[] | number[]'.
//   ...

declare const arr: string[] | number[];
arr.push(1);
// ❌ Error: Argument of type '1' is not assignable to parameter of type 'never'.
```

`string[] | number[]` is "either an array of strings or an array of numbers". The compiler does not know which, so `push` would have to accept something that is both a string and a number, and no such value exists (`never`). For a mixed list, use `(string | number)[]`.

## Intersection types

An intersection combines types with `&`. The value must satisfy all of them, so it has the properties of each:

```ts
interface TaskItem {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
}
type Audited = { createdAt: string; createdBy: string };
type AuditedTask = TaskItem & Audited;

const audited: AuditedTask = {
  id: "t-1",
  title: "Write notes",
  status: "Todo",
  priority: "High",
  createdAt: "2026-03-01",
  createdBy: "asha",
};
console.log("2. intersection:", Object.keys(audited).join(", "));
// → 2. intersection: id, title, status, priority, createdAt, createdBy
```

Use intersections to add properties to a type you don't own or don't want to change: audit fields, a view model that adds `isOverdue` to an API type (`TaskItem & { isOverdue: boolean }`), or a type plus a brand ([Interfaces and type aliases](../04-interfaces-and-type-aliases/notes.md)). When the parts conflict, the result is `never`, not an error:

```ts
type Impossible = string & number; // never: no value is both
const value: Impossible = "x";
// ❌ Error: Type '"x"' is not assignable to type 'never'.
```

The same happens to a property that is `string` on one side and `number` on the other. For object hierarchies, `interface ... extends` reports such conflicts at the declaration instead; see [Topic 4](../04-interfaces-and-type-aliases/notes.md).

### Thinking in sets

The names make sense once you think of a type as the set of values it allows:

| Type | Values it allows | Members you can use without a check |
| --- | --- | --- |
| `A \| B` | Every value of `A` plus every value of `B` (a bigger set) | Only members that `A` and `B` share |
| `A & B` | Only values that are both an `A` and a `B` (a smaller set) | Members of `A` and members of `B` |
| `never` | No values (the empty set) | Not applicable: no value exists |
| `unknown` | Every value | None, until you narrow it |

So a union is "wider" but lets you do less, and an intersection is "narrower" but lets you do more. It also explains two identities: `T | never` is just `T`, and `T & unknown` is just `T`.

## Literal types and literal unions

A **literal type** allows exactly one value: `"Done"`, `404`, `true`. On its own it is rarely useful; a union of literals is one of the most used tools in TypeScript, because it describes a fixed set of allowed values:

```ts
type TaskPriority = "Low" | "Medium" | "High";

const p: TaskPriority = "Urgent";
// ❌ Error: Type '"Urgent"' is not assignable to type 'TaskPriority'.
```

These match the Task API's `TaskPriority` and `TaskItemStatus` enums, which it sends to the client as strings. Compared with typing the property as `string`, the union catches typos at compile time, gives autocomplete in the editor, and documents the allowed values in the type itself. Number and boolean literals work the same way:

```ts
type SaveError = { statusCode: 400 | 404 | 409; error: string };
const e: SaveError = { statusCode: 500, error: "x" };
// ❌ Error: Type '500' is not assignable to type '400 | 404 | 409'.
```

How literal types are inferred, and why `let` and object properties widen them to `string`, is in [Basic types and inference](../02-basic-types-and-inference/notes.md). The short version, as it affects unions: an object built without an annotation loses the literal type.

```ts
const obj = { status: "Todo" }; // status: string
let s: TaskStatus = obj.status;
// ❌ Error: Type 'string' is not assignable to type '"Todo" | "InProgress" | "Done"'.
```

Annotate the object (`const obj: { status: TaskStatus } = ...`) or use `satisfies` ([Type operators](../10-type-operators/notes.md)) so the literal type is kept.

### Keeping a runtime list and the type in sync

Types are erased, so a dropdown or a validation check needs the values as data too. Declare the array once with `as const` and derive the union from it:

```ts
const TASK_STATUSES = ["Todo", "InProgress", "Done"] as const;
type TaskStatus = (typeof TASK_STATUSES)[number]; // "Todo" | "InProgress" | "Done"
```

`typeof` in a type position and the `[number]` indexed access are explained in [Type operators](../10-type-operators/notes.md). One trap: you cannot ask the literal array whether it contains an arbitrary string, because `includes` expects one of its own literal values:

```ts
declare const raw: string;
TASK_STATUSES.includes(raw);
// ❌ Error: Argument of type 'string' is not assignable to parameter of type '"Todo" | "InProgress" | "Done"'.
```

The demo widens the array inside a type guard, which is the usual fix:

```ts
function isTaskStatus(value: string): value is TaskStatus {
  return (TASK_STATUSES as readonly string[]).includes(value);
}
console.log("3. literal union: Done ->", isTaskStatus("Done"), "| Complete ->", isTaskStatus(typo));
// → 3. literal union: Done -> true | Complete -> false
```

`typo` is a variable that the demo assigns `"Complete"` with `@ts-expect-error`, to stand in for bad data. Literal unions vs `enum` is the subject of [Enums and their alternatives](../07-enums-and-alternatives/notes.md).

## Discriminated unions

A **discriminated union** (also called a tagged union) is a union of object types that all have one property in common, the **discriminant**, with a different literal type in each member. Checking that one property tells the compiler which member you have, and with it which other properties exist.

The classic use is the state of a request:

```ts
type TasksState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; tasks: TaskItem[] }
  | { status: "error"; message: string };

function render(state: TasksState): string {
  switch (state.status) {
    case "idle":
      return "Nothing loaded yet";
    case "loading":
      return "Loading...";
    case "success":
      return `${state.tasks.length} task(s)`; // state.tasks exists only in this branch
    case "error":
      return `Failed: ${state.message}`;
    default:
      return assertNever(state); // explained in the next section
  }
}
console.log("4. discriminated union:", states.map(render).join(" | "));
// → 4. discriminated union: Nothing loaded yet | Loading... | 1 task(s) | Failed: HTTP 500
```

In the `"success"` case the compiler narrows `state` to `{ status: "success"; tasks: TaskItem[] }`, so `state.tasks` is allowed. Outside that case it is not:

```ts
if (state.status === "loading") return state.tasks;
// ❌ Error: Property 'tasks' does not exist on type '{ status: "loading"; }'.
```

### Why not boolean flags?

The common alternative is one object with flags and optional fields:

```ts
interface TasksStateFlags {
  isLoading: boolean;
  error?: string;
  tasks?: TaskItem[];
}
const contradictory: TasksStateFlags = { isLoading: true, error: "x", tasks: [] }; // compiles
```

One boolean and two optional fields allow eight combinations, and only four of them mean anything. Every consumer has to decide what "loading with an error and some tasks" means, and different components decide differently. The discriminated union allows exactly the four valid states, so the invalid ones cannot be built. This is often summed up as "make impossible states impossible", and it is the main reason to use discriminated unions for UI state, API results and messages.

### Result unions

The Task API's services return a `Result<T>` (`IsSuccess`, `Value`, `Error`, `StatusCode`) instead of throwing for expected failures. In TypeScript the same idea is a discriminated union with a boolean discriminant, and the compiler then stops you from reading the value of a failed result:

```ts
type SaveResult =
  | { ok: true; task: TaskItem }
  | { ok: false; statusCode: 400 | 404 | 409; error: string };

function describeSave(result: SaveResult): string {
  if (result.ok) return `saved ${result.task.id}`; // result.task exists only when ok is true
  return `HTTP ${result.statusCode}: ${result.error}`;
}
// → 7. result union: saved t-1 | HTTP 409: Title already exists
```

In C#, nothing stops code from reading `result.Value` when `IsSuccess` is `false`; here the property does not exist on the failure member.

The rules for a discriminant: it must be a property every member has, with a literal type (string, number, boolean, `null` or `undefined` literals) in each member. A property typed plain `string` does not discriminate anything.

## Exhaustiveness checks with `never`

A discriminated union is closed: the type lists every member. That lets the compiler check that a `switch` handles all of them. After the last `case`, every member has been narrowed away, so the variable's type in `default` is `never`. Passing it to a function that only accepts `never` compiles only while that stays true:

```ts
function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}
```

Now add a member to the union, `| { status: "cancelled" }`, without adding a `case`. The `default` branch is reachable again, with the new member's type, and the build fails at exactly the `switch` that needs updating:

```ts
default:
  return assertNever(state);
// ❌ Error: Argument of type '{ status: "cancelled"; }' is not assignable to parameter of type 'never'.
```

This is what makes discriminated unions safe to extend in a large codebase: the compiler lists every place that must handle the new case.

### Other ways to get the same check

| Technique | Code | Error when a member is added |
| --- | --- | --- |
| `assertNever` helper | `default: return assertNever(state);` | `Argument of type '{ status: "cancelled"; }' is not assignable to parameter of type 'never'.` |
| `satisfies never` | `default: state satisfies never; throw new Error();` | `Type '{ status: "cancelled"; }' does not satisfy the expected type 'never'.` |
| Return type, no `default` | `function render(state): string { switch ... }` | `Function lacks ending return statement and return type does not include 'undefined'.` |
| Lookup table | `const labels: Record<TaskStatus, string> = { ... }` | `Property 'Cancelled' is missing in type '{ ... }' but required in type 'Record<"Todo" \| "InProgress" \| "Done" \| "Cancelled", string>'.` |
| Lint rule | typescript-eslint `switch-exhaustiveness-check` | Reported by the linter, for any `switch` over a union |

The lookup table is often the simplest option when each case maps to a value. The demo uses one for status labels:

```ts
const statusLabels: Record<TaskStatus, string> = {
  Todo: "To do",
  InProgress: "In progress",
  Done: "Done",
};
console.log("6. lookup table:", TASK_STATUSES.map((s) => statusLabels[s]).join(", "));
// → 6. lookup table: To do, In progress, Done
```

### The runtime half

The check is only as good as the data. JSON from an API is not checked against your union, and a newer API version may send a status your build has never heard of. `assertNever` throws in that case, which turns silent wrong behaviour into a visible error:

```ts
const fromApi = JSON.parse('{ "status": "cancelled" }') as TasksState;
render(fromApi); // the demo catches the error
// → 5. assertNever at runtime: Unexpected value: {"status":"cancelled"}
```

Throwing is right for internal logic. In UI code that renders server data, a crash is usually worse than a fallback, so keep the compile-time check and degrade at runtime:

```ts
default: {
  const unexpected: never = state; // still a compile error when a member is added
  console.error("Unknown state", unexpected);
  return "Unknown status";
}
```

Validating the JSON when it arrives, so an unknown value is caught at the boundary, is covered in [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md).

## Compared with C#: record hierarchies and pattern matching

C# models the same idea with an abstract base record and one derived record per case, and matches them with a `switch` expression on the runtime type:

```csharp
public closed record class TasksState;            // C# 15: direct subtypes only in this assembly
public sealed record class Idle : TasksState;
public sealed record class Loading : TasksState;
public sealed record class Success(IReadOnlyList<TaskItem> Tasks) : TasksState;
public sealed record class Failed(string Message) : TasksState;

static string Render(TasksState state) => state switch
{
    Idle => "Nothing loaded yet",
    Loading => "Loading...",
    Success s => $"{s.Tasks.Count} task(s)",
    Failed f => $"Failed: {f.Message}",
};
```

With an ordinary `abstract` base the compiler treats the hierarchy as open, since another derived type can be added later, so it cannot know the list is complete: the `switch` gets warning CS8509 ("The switch expression does not handle all possible values of its input type (it is not exhaustive).") until you add a discard arm such as `_ => throw new UnreachableException()`. The `closed` modifier, new in C# 15, fixes the set of direct subtypes, and a `switch` that handles each of them needs no discard arm. A TypeScript union is closed by construction.

| | TypeScript discriminated union | C# record hierarchy |
| --- | --- | --- |
| How a case is identified | A literal property value (`status: "success"`) | The runtime type (`Success s`) |
| Is the set of cases closed? | Always: the union lists them | Only with `closed` (C# 15); otherwise open |
| Exhaustiveness | `never` checks, `Record`, lint rule | Compiler warning CS8509 on `switch` expressions |
| At runtime | Plain objects; the discriminant is ordinary data | Real types; `is` and `switch` ask the runtime |
| Over JSON | The discriminant is just a property | A type discriminator property, written by System.Text.Json's polymorphism attributes |

> **Note:** C# 15 also adds **union types**: "a value that can be one of several case types", declared as `public union Pet(Cat, Dog, Bird);`. That is the closest C# feature to a TypeScript union, but each case is still a real .NET type checked at runtime, not a shape. This note uses the record hierarchy because it works in every C# version the repo's projects target. See [What's new in C# 15](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-15).

To send such a hierarchy to an Angular client, System.Text.Json (.NET 7 and later) writes a discriminator property when the declared type is the base type. Name it to match your TypeScript union:

```csharp
[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]
[JsonDerivedType(typeof(EmailNotification), "email")]
[JsonDerivedType(typeof(PushNotification), "push")]
public abstract record Notification(string Message);
public sealed record EmailNotification(string Message, string Subject) : Notification(Message);
public sealed record PushNotification(string Message, string DeviceId) : Notification(Message);
```

```ts
type AppNotification =
  | { kind: "email"; message: string; subject: string }
  | { kind: "push"; message: string; deviceId: string };
```

The default discriminator name is `$type`. When the client sends such an object back, put the discriminator first: by default the deserializer expects it at the start of the JSON object, unless `AllowOutOfOrderMetadataProperties` is enabled.

## Common Mistakes

- **Using a member that only some union members have.** Narrow first, with a discriminant check, `typeof` or `in`.
- **Modelling state with boolean flags and optional fields.** They allow contradictory combinations. Use a discriminated union.
- **Losing literal types to widening.** `const obj = { status: "Todo" }` has `status: string`. Annotate the object or use `satisfies`.
- **Calling `includes` with a `string` on an `as const` array.** Widen the array to `readonly string[]` inside a type guard.
- **A `default` branch that hides new cases.** `default: return "";` compiles forever, so a new member is never noticed. Put a `never` check in `default`.
- **Trusting JSON to match the union.** The compiler checks your code, not the server's data. Handle unknown values at runtime and validate at the boundary.
- **Intersecting incompatible types.** `string & number` and conflicting properties become `never` without an error at the declaration.
- **Writing `string[] | number[]` for a mixed list.** That is "one or the other". A mixed list is `(string | number)[]`.
- **Using a non-literal discriminant.** A `status: string` property does not narrow anything. Each member needs its own literal type.

## Key Takeaways

- `A | B` is one of several types; you can use only what all members share until you narrow it.
- `A & B` has all members of both types; conflicting parts become `never`.
- Literal unions such as `"Low" | "Medium" | "High"` describe fixed sets of values and catch typos at compile time.
- Derive a union from an `as const` array when you also need the values at runtime.
- Discriminated unions model states, results and messages so that invalid combinations cannot be built.
- A `never` check in `default`, a `Record` lookup table or the lint rule makes the compiler list every place a new case must be handled.
- Exhaustiveness is a compile-time guarantee; data from the server still needs a runtime fallback.
- The C# equivalent is a record hierarchy with `switch` pattern matching; it is closed only with C# 15's `closed` modifier.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a union type? What can you do with a value of type `string | number`?**

A union means the value can be any one of the listed types. Without further checks you can only use what all members share, for example `toString()`. To call `toUpperCase()` you first narrow the value, for example with `typeof value === "string"`, and inside that branch the compiler treats it as a `string`.

**Q2. What is an intersection type, and when would you use one?**

`A & B` describes a value that is both an `A` and a `B`, so it has the properties of both. It is used to add properties to an existing type without changing it, such as `TaskItem & { isOverdue: boolean }` for a view model, or to combine small reusable types. If the parts conflict, for example `string & number`, the result is `never`.

**Q3. What is a string literal union, and why use it instead of `string`?**

A union of specific strings, such as `type TaskPriority = "Low" | "Medium" | "High"`. Only those values are allowed, so a typo like `"Urgent"` is a compile error, the editor autocompletes the options, and the type documents the allowed values. A plain `string` accepts anything.

**Q4. What is a discriminated union?**

A union of object types that share one property with a different literal value in each member, such as `status: "loading"` or `status: "success"`. Checking that property, usually in a `switch`, narrows the value to one member, so properties that exist only on that member, such as `tasks`, become available in that branch.

**Q5. What does `never` mean, and how is it used in exhaustiveness checks?**

`never` is the type with no values. After a `switch` has handled every member of a union, the value's type in `default` is `never`. Assigning it to a `never` parameter or variable therefore compiles only while every case is handled; adding a member to the union makes that line an error, which points you to the `switch` you must update.

### Mid-level (2–4 years)

**Q6. Why does a union of object types let you access fewer properties, while an intersection lets you access more?**

Think of types as sets of values. A union allows values of either type, a bigger set, so the compiler can only allow members that every value is guaranteed to have. An intersection allows only values that are both types, a smaller set, and every such value has the members of both. So the union is wider but more restrictive to use, and the intersection is narrower but has more members.

**Q7. How do you model the loading, success and error states of an API call, and why not use boolean flags?**

As a discriminated union: `{ status: "idle" } | { status: "loading" } | { status: "success"; tasks: TaskItem[] } | { status: "error"; message: string }`. Each state carries only its own data, and a `switch` on `status` narrows to it. Flags such as `isLoading`, `error?` and `tasks?` allow contradictory combinations like "loading with an error and data", and every consumer has to guess what they mean. The union makes those states impossible to construct.

**Q8. How do you keep a list of allowed values available at runtime and a literal union type in sync?**

Declare the values once, `const TASK_STATUSES = ["Todo", "InProgress", "Done"] as const;`, and derive the type, `type TaskStatus = (typeof TASK_STATUSES)[number];`. The array feeds dropdowns and validation, and the type can never drift from it. The known trap is that `TASK_STATUSES.includes(someString)` does not compile, because `includes` expects one of the literals; widen the array to `readonly string[]` inside a type guard such as `isTaskStatus(value): value is TaskStatus`.

**Q9. Which ways are there to make the compiler check that every case of a union is handled?**

A `never` check in `default` (an `assertNever(value)` helper, `value satisfies never`, or `const x: never = value`), which reports the exact member that is missing. A function with a declared return type and no `default`, which reports only that the function lacks a return. A `Record<Union, Value>` lookup table, which reports the missing key. And typescript-eslint's `switch-exhaustiveness-check` rule, which covers every `switch` without extra code. The `never` check or the lint rule is the usual choice for `switch` statements, and a `Record` for value mappings.

**Q10. What is the difference between `(string | number)[]` and `string[] | number[]`?**

The first is one array whose elements may each be a string or a number. The second is either an array of only strings or an array of only numbers; the compiler doesn't know which, so it cannot let you `push` anything: the parameter type becomes `never`. Use the first for mixed lists, and the second only when the whole array really is one kind or the other.

**Q11. How do you exchange a discriminated union with an ASP.NET Core API?**

On the server, model it as a base type with derived types and mark the base with `[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]` and one `[JsonDerivedType(typeof(...), "...")]` per case (.NET 7 and later); the default discriminator name is `$type`. Polymorphic serialization applies when the declared type is the base type. On the client, write the matching union with the same discriminator values. When sending JSON back, put the discriminator first, because the deserializer expects it at the start of the object unless `AllowOutOfOrderMetadataProperties` is turned on. Generating the TypeScript types from the OpenAPI document keeps both sides aligned.

### Senior (5+ years)

**Q12. The API added a `"Cancelled"` task status, and the UI showed an empty badge in production. How do you make this kind of change fail at build time and degrade safely at runtime?**

At build time: derive the status union from the API contract (generated types, or one `as const` list), and make every place that maps statuses exhaustive, with `Record<TaskStatus, ...>` lookup tables and `never` checks in `switch` defaults, plus the `switch-exhaustiveness-check` lint rule. Once the contract includes `"Cancelled"`, the build lists every badge, filter and label that needs updating. At runtime, an older client will still meet values it doesn't know, so validate at the boundary and give UI code a logged fallback ("Unknown status") instead of a blank or a crash. Recommendation: generated contract types plus exhaustive mappings for the compile-time half, and boundary validation with a visible fallback and logging for the runtime half.

**Q13. Compare TypeScript discriminated unions with C# record hierarchies and pattern matching. What does each guarantee?**

TypeScript identifies the case by a literal property value on a plain object, the union is always closed, and exhaustiveness is checked against the listed members; but nothing exists at runtime, so a wrong discriminant from JSON is not caught unless you validate. C# identifies the case by the runtime type, so `is` and `switch` cannot be fooled by data, but an ordinary hierarchy is open, and a `switch` expression needs a discard arm to avoid CS8509 unless the base is marked `closed` (C# 15). Over the wire, C# needs polymorphism attributes to write a discriminator, which then maps directly onto the TypeScript union. Recommendation: model the same cases on both sides with the same discriminator values, use `closed` hierarchies in C# where the language version allows it, and validate JSON on the client so the TypeScript guarantee also holds at runtime.

**Q14. For a large front end, would you model expected failures as thrown exceptions or as returned result unions?**

Exceptions are untyped in TypeScript (`catch` gives `unknown`), easy to forget, and invisible in signatures, but they need no ceremony and propagate automatically, which suits unexpected failures. Result unions such as `{ ok: true; task } | { ok: false; statusCode; error }` put expected failures in the type, force callers to handle them, and narrow cleanly, at the cost of more code at each call site and the need to convert at boundaries such as HTTP calls. This mirrors the Task API, whose services return `Result<T>` for business outcomes and leave unexpected errors to the global exception middleware. Recommendation: result unions for expected, domain-level outcomes such as validation, conflict and not found, and exceptions for programming errors and infrastructure failures, handled centrally.

**Q15. A state store models 150 action types as one union. Type-checking has become slow, and error messages list every member. What do you do?**

Large unions are expensive: assignability checks compare against each member, and removing duplicate members is quadratic, which the TypeScript team's performance guidance calls out (it recommends base types over large unions). The error messages are long for the same reason. Options: split the union per feature, so each reducer or handler deals with a small union; type handlers against a map from action names to payloads instead of one flat union; and use `interface` declarations for the members so they are named in messages. Measure with `tsc --extendedDiagnostics` before and after. Recommendation: keep unions small and local to the code that switches over them, and use a feature-level map or base type where the full set is needed.

> **Note:** Related questions answered elsewhere: [Type narrowing](../06-type-narrowing/notes.md) (`typeof`, `in`, `instanceof`, type guards and assertion functions), [Enums and their alternatives](../07-enums-and-alternatives/notes.md) (`enum` vs literal unions and `as const` objects), [Type operators](../10-type-operators/notes.md) (`typeof`, indexed access and `satisfies`), [Utility types](../11-utility-types/notes.md) (`Exclude`, `Extract`, and `Omit` on unions), [Mapped, conditional and template literal types](../12-mapped-conditional-template-types/notes.md) (distributive conditional types and template literal unions), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (validating that JSON matches a union).

## References

- [TypeScript Handbook: Everyday Types (union and literal types)](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)
- [TypeScript Handbook: Narrowing (discriminated unions and exhaustiveness checking)](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [TypeScript Handbook: Object Types (intersection types)](https://www.typescriptlang.org/docs/handbook/2/objects.html)
- [TypeScript wiki: Performance](https://github.com/microsoft/TypeScript/wiki/Performance)
- [typescript-eslint: switch-exhaustiveness-check](https://typescript-eslint.io/rules/switch-exhaustiveness-check/)
- [Microsoft Learn: Pattern matching (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/fundamentals/functional/pattern-matching)
- [Microsoft Learn: switch expression (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/operators/switch-expression)
- [Microsoft Learn: closed modifier (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/closed)
- [Microsoft Learn: Serialize properties of derived classes with System.Text.Json](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/polymorphism)
