# Object Types: Interfaces and Type Aliases

> TypeScript · Topic 4 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

Most values in a front end are objects: API responses, request bodies, settings, component state. An **object type** lists the properties such a value has and the type of each one, so the compiler can check every property access and every object you create. You name object types with an `interface` or a `type` alias. The biggest change for a C# developer is that these types are **structural**: any object with the right shape fits, with no `implements` and no shared base class, and the types vanish at runtime. This note covers object shapes, optional and `readonly` properties, index signatures, structural typing, excess property checks, extending types, declaration merging, and when to choose `interface` or `type`. The examples use the JSON shapes of the repo's Task API.

## Describing object shapes

An object type lists property names and their types, separated by `;` or `,`. You can write it inline, or give it a name with an `interface` or a `type` alias:

```ts
// Inline: fine for a one-off parameter
function label(t: { title: string | null; status: string | null }): string {
  return `${t.title ?? "(untitled)"} [${t.status ?? "?"}]`;
}

// Named with an interface
interface TaskResponse {
  id: string | null;
  projectId: string | null;
  title: string | null;
  description: string | null;
  status: string | null;
  priority: string | null;
  dueDate: string | null;
}

// Named with a type alias: the same shape, different syntax
type TaskSummary = {
  id: string | null;
  title: string | null;
};
```

`TaskResponse` mirrors the Task API's C# `TaskResponse` class as it arrives over the wire: ASP.NET Core writes property names in camelCase, `Guid?` and `DateTimeOffset?` become strings, and every property is nullable because the C# properties are. Mapping individual C# types is covered in [Basic types](../02-basic-types-and-inference/notes.md).

Once a value has an object type, every access is checked, and objects you create must have every required property:

```ts
const task: TaskResponse = {
  id: "00000000-0000-0000-0000-000000000001",
  projectId: null,
  title: "Write notes",
  description: null,
  status: "InProgress",
  priority: "High",
  dueDate: "2026-03-01T00:00:00+00:00",
};
console.log("1. shape:", label(task));
// → 1. shape: Write notes [InProgress]

task.titel;
// ❌ Error: Property 'titel' does not exist on type 'TaskResponse'. Did you mean 'title'?
```

Leaving out `dueDate` from the object literal would report `Property 'dueDate' is missing in type '{ ... }' but required in type 'TaskResponse'.`

An object type can also declare methods, either as `describe(): string` (method syntax) or `describe: () => string` (property syntax). The two are checked slightly differently; see [Functions](../03-functions/notes.md).

## Optional properties

A `?` after the property name means the property may be **missing**. Reading it gives `T | undefined`. That is different from a property that is always present but may be `null`:

```ts
interface TaskFilter {
  status?: string;
  priority?: string;
  page?: number;
  pageSize?: number;
}

function toQuery(filter: TaskFilter): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params.toString();
}
console.log("2. optional:", toQuery({ status: "Todo", page: 2 }));
// → 2. optional: status=Todo&page=2
console.log("   JSON keeps null, drops undefined:", JSON.stringify({ description: null, status: undefined }));
// →    JSON keeps null, drops undefined: {"description":null}
```

`TaskFilter` mirrors the API's `TaskFilterRequest`, where every filter can be left out. The difference matters because JSON has `null` but no `undefined`:

| Declaration | Object may be | Typical source |
| --- | --- | --- |
| `title: string` | `{ title: "x" }` | A required, non-null C# property |
| `title: string \| null` | `{ title: "x" }` or `{ title: null }` | A C# `string?` property: always serialized, possibly as `null` |
| `title?: string` | `{ title: "x" }` or `{}` | A field the client may omit, such as a filter or a PATCH body |
| `title?: string \| null` | Any of the above | An API that omits nulls (`JsonIgnoreCondition.WhenWritingNull`) |

Choose the one that matches what the API actually sends. Declaring a property optional when the API always sends `null` hides nothing, but declaring it `string` when the API sends `null` is a lie the compiler cannot catch. The `exactOptionalPropertyTypes` option, which forbids assigning `undefined` to an optional property explicitly, is in [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md).

## `readonly` properties

`readonly` stops assignments to a property after the object is created:

```ts
interface Point {
  readonly x: number;
  readonly y: number;
}
const origin: Point = { x: 0, y: 0 };
origin.x = 5;
// ❌ Error: Cannot assign to 'x' because it is a read-only property.
```

Like every type annotation, `readonly` is erased. It is a compile-time promise, and the demo shows three ways around it:

```ts
// The demo runs the line above anyway (with @ts-expect-error):
console.log("3. readonly after a write:", origin);
// → 3. readonly after a write: { x: 5, y: 0 }

const alias: MutablePoint = origin; // allowed: readonly is not compared on assignment
alias.y = 7;
console.log("   changed through a mutable alias:", origin);
// →    changed through a mutable alias: { x: 5, y: 7 }

const frozen: Point = Object.freeze({ x: 1, y: 2 });
(frozen as MutablePoint).x = 9; // throws: the demo catches the error and prints its message
// →    Object.freeze at runtime: Cannot assign to read only property 'x' of object '#<Object>'
```

`MutablePoint` is the same shape without `readonly`. Assigning a `Point` to it compiles, because `readonly` does not affect assignability. Only `Object.freeze` stops the write at runtime (in strict-mode code, which every ES module is, it throws). `readonly` is also **shallow**: a `readonly tags: string[]` property cannot be reassigned, but `task.tags.push("x")` still works. For arrays use `readonly string[]` (or `ReadonlyArray<string>`), which removes the mutating methods:

```ts
const tags: readonly string[] = ["api"];
tags.push("x");
// ❌ Error: Property 'push' does not exist on type 'readonly string[]'.
```

C# `readonly` fields and `init` properties are enforced in compiled code. In TypeScript, treat `readonly` as documentation the compiler checks, not as protection. `Readonly<T>`, which makes every property readonly, is in [Utility types](../11-utility-types/notes.md).

## Index signatures

Sometimes the property names are not known in advance: counts per status, translations per key, errors per field. An **index signature** describes "any key of this type, with values of that type":

```ts
interface CountByStatus {
  [status: string]: number;
}
const counts: CountByStatus = {};
for (const t of [task, { ...task, status: "Done" }, { ...task, status: "Done" }]) {
  const key = t.status ?? "Unknown";
  counts[key] = (counts[key] ?? 0) + 1;
}
const todo = counts["Todo"]; // typed number, but the key is missing
console.log("4. index signature:", counts, "| counts.Todo:", todo);
// → 4. index signature: { InProgress: 1, Done: 2 } | counts.Todo: undefined
```

The last line shows the catch: the compiler types `counts["Todo"]` as `number`, but the key does not exist. The `noUncheckedIndexedAccess` option adds `| undefined` to every index read ([tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md)).

Rules worth knowing:

- **Keys** can be `string`, `number`, `symbol` or template literal patterns. Number keys are still strings at runtime (`Object.keys` returns strings).
- **Known properties must fit the index type.** Every named property is also "a string key", so its type must be assignable to the index signature's value type:

```ts
interface Bad {
  [key: string]: number;
  name: string;
}
// ❌ Error: Property 'name' of type 'string' is not assignable to 'string' index type 'number'.
```

- **`Record<string, number>`** is the type-alias form of the same idea, and `Record<"Todo" | "Done", number>` restricts the keys ([Utility types](../11-utility-types/notes.md)).

C#'s `Dictionary<string, int>` is serialized by System.Text.Json as a JSON object, so on the client it arrives as an index signature or `Record`, not as a `Map`. Use a `Map` when you need non-string keys, insertion order guarantees for all keys, or frequent adds and removes; convert at the boundary with `new Map(Object.entries(json))`, because `JSON.stringify(map)` gives `{}`.

## Structural typing

C# interfaces are **nominal**: a class satisfies `IHasId` only if it declares `: IHasId`. TypeScript is **structural**: a value satisfies a type if it has the required properties with compatible types, whatever it is called and wherever it came from:

```ts
interface HasId {
  id: string | null;
}
function idOf(item: HasId): string {
  return item.id ?? "(none)";
}
class UserAccount {
  id: string;
  userName: string;
  constructor(id: string, userName: string) {
    this.id = id;
    this.userName = userName;
  }
}
console.log("7. structural:", idOf(task), "|", idOf(project), "|", idOf(new UserAccount("u-1", "asha")));
// → 7. structural: 00000000-0000-0000-0000-000000000001 | p-1 | u-1
```

A `TaskResponse`, a `Project` and a `UserAccount` all fit `HasId`, and none of them mentions it. Extra properties are fine. This is how JavaScript code already works ("duck typing"), so TypeScript describes it instead of fighting it.

| | C# interface | TypeScript interface or type |
| --- | --- | --- |
| Compatibility | Nominal: must be declared (`: IHasId`) | Structural: the shape decides |
| At runtime | Exists: `obj is IHasId`, reflection | Erased: no `instanceof`, use a type guard ([Type narrowing](../06-type-narrowing/notes.md)) |
| Typical use for DTOs | Classes and records | Interfaces or type aliases over plain JSON objects |
| Splitting a declaration | `partial interface` in one assembly | Declaration merging, even across libraries |
| `implements` | Required | Optional: a check that the class matches ([Classes](../08-classes/notes.md)) |

### Branded types: nominal IDs when you need them

Structural typing has one well-known cost: a `string` user ID fits wherever a `string` task ID is expected. A **branded type** adds a property that exists only in the type, so two kinds of ID no longer match:

```ts
type TaskId = string & { readonly __brand: "TaskId" };
type UserId = string & { readonly __brand: "UserId" };

declare const userId: UserId;
function loadTask(id: TaskId) {}

loadTask(userId);
// ❌ Error: Argument of type 'UserId' is not assignable to parameter of type 'TaskId'.
//   ...
loadTask("t-1");
// ❌ Error: Argument of type 'string' is not assignable to parameter of type 'TaskId'.
//   ...
```

At runtime a `TaskId` is still a plain string. You create one with an assertion (`id as TaskId`) in one place, usually where the API response is parsed or validated, and the compiler tracks it from there.

## Excess property checks

Structural typing allows extra properties, but there is one exception. When you write an object literal directly where a type is expected (a **fresh** object literal), any property the type doesn't know is an error, because it is almost always a typo:

```ts
interface CreateTaskRequest {
  title: string;
  description?: string;
  projectId?: string;
  dueDate: string;
  priority?: string;
}

const checked: CreateTaskRequest = { title: "Deploy", dueDate: "2026-03-01", priorty: "High" };
// ❌ Error: Object literal may only specify known properties, but 'priorty' does not exist in type 'CreateTaskRequest'. Did you mean to write 'priority'?
```

The check is limited to fresh literals. Once the object is stored in a variable first, ordinary structural rules apply, and the typo goes through:

```ts
const draft = { title: "Deploy", dueDate: "2026-03-01", priorty: "High" };
const request: CreateTaskRequest = draft; // no error: draft is not a fresh literal
console.log("8. typo sent to the API:", JSON.stringify(request), "| priority:", request.priority);
// → 8. typo sent to the API: {"title":"Deploy","dueDate":"2026-03-01","priorty":"High"} | priority: undefined
```

Spreading has the same effect: `const body: CreateTaskRequest = { ...draft };` compiles too. And the type error does not remove the property: the demo's `checked` object still contains `priorty` at runtime. System.Text.Json ignores unknown properties by default, so the API would save the task with no priority and report success.

To keep the check, annotate the object where you create it (`const draft: CreateTaskRequest = { ... }`), or use `satisfies CreateTaskRequest`, which checks a literal without changing its inferred type ([Type operators](../10-type-operators/notes.md)).

### The weak type check

A type whose properties are all optional, such as an options object, is called a **weak type**. Almost any object would fit it, so TypeScript adds a separate check: the value must share at least one property with it, even when it is not a fresh literal:

```ts
interface ChartOptions {
  color?: string;
  width?: number;
}
const opts = { colour: "red" };
const chart: ChartOptions = opts;
// ❌ Error: Type '{ colour: string; }' has no properties in common with type 'ChartOptions'.
```

## Extending types

An interface can extend one or more other object types with `extends`. A type alias gets the same result with an **intersection** (`&`), which combines the properties of both types:

```ts
interface Entity {
  id: string;
}
interface Project extends Entity {
  name: string;
}
type TaskComment = Entity & { text: string };

const project: Project = { id: "p-1", name: "Docs" };
const comment: TaskComment = { id: "c-1", text: "Looks good" };
console.log("5. extends:", project, "| intersection:", comment);
// → 5. extends: { id: 'p-1', name: 'Docs' } | intersection: { id: 'c-1', text: 'Looks good' }
```

They behave differently when the two sides disagree. `extends` reports the conflict at the declaration; `&` quietly produces a property of type `never`, which no value can have, and the problem surfaces later, somewhere else:

```ts
interface BadProject extends Entity {
  id: number;
}
// ❌ Error: Interface 'BadProject' incorrectly extends interface 'Entity'.
//   Types of property 'id' are incompatible.
//     Type 'number' is not assignable to type 'string'.

type BadComment = Entity & { id: number }; // no error: id is string & number, which is never
```

The two styles mix freely: an interface can extend a type alias (if it is an object type), and an intersection can include interfaces. An interface cannot extend a union type, though: `An interface can only extend an object type or intersection of object types with statically known members.` Unions are in [Topic 5](../05-unions-intersections-literals/notes.md).

## Declaration merging

Two `interface` declarations with the same name in the same scope merge into one interface with the properties of both:

```ts
interface AppSettings {
  apiUrl: string;
}
interface AppSettings {
  retryCount: number;
}
const settings: AppSettings = { apiUrl: "https://localhost:7060", retryCount: 3 };
console.log("6. merged interface:", settings);
// → 6. merged interface: { apiUrl: 'https://localhost:7060', retryCount: 3 }
```

Type aliases cannot be reopened. A second `type Alias = ...` with the same name is `Duplicate identifier 'Alias'.`

You rarely merge your own interfaces on purpose. Merging exists so that code can **add to types declared elsewhere**: a library adds properties to another library's interface, or an app declares a property it put on `window`. Inside a module (any file with `import` or `export`), an `interface Window { ... }` declaration is local to that file and does not touch the global `Window`; you need `declare global { ... }`, which is covered in [Modules and declaration files](../13-modules-and-declaration-files/notes.md). The C# relative is `partial interface`, which is limited to one assembly; TypeScript merging works across files and packages, which is also its risk: an accidental name clash merges silently.

## `interface` or `type`?

For plain object shapes the two are almost interchangeable. The differences:

| | `interface` | `type` alias |
| --- | --- | --- |
| Object shapes | Yes | Yes |
| Unions, tuples, primitives, function types | No | Yes: `type Status = "Todo" \| "Done"` |
| Mapped and conditional types | No | Yes ([Topic 12](../12-mapped-conditional-template-types/notes.md)) |
| Extending | `extends`, conflicts reported | `&`, conflicts become `never` |
| Declaration merging | Yes | No: duplicate identifier |
| Assignable to `Record<string, unknown>` | No: interfaces get no implicit index signature | Yes: object literal types get an implicit index signature |
| `implements` in a class | Yes | Yes, if it is an object type |
| Name in error messages and tooltips | Always shown by name | Sometimes expanded into its full shape |

The TypeScript handbook's heuristic is "use `interface` until you need to use features from `type`". Many teams follow it for object shapes and use `type` for unions and computed types; others use `type` everywhere for consistency. Either is fine if the codebase is consistent; typescript-eslint's `consistent-type-definitions` rule enforces whichever you pick.

## Empty and general object types

| Type | Accepts | Use it for |
| --- | --- | --- |
| `{}` | Any value except `null` and `undefined`, including `0` and `""` | Almost never; it does not mean "an object" |
| `object` | Any non-primitive: objects, arrays, functions | "Some object", when you don't care about its shape |
| `Record<string, unknown>` | Objects with string keys and values of any type | A JSON object you will inspect |
| `unknown` | Anything | Values from outside, before validation |

```ts
const anything: {} = 0; // compiles
const nothing: {} = null;
// ❌ Error: Type 'null' is not assignable to type '{}'.
```

## Common Mistakes

- **Declaring a nullable API property as `string`.** If the C# property is `string?`, the JSON can contain `null`. Type it `string | null`, or the compiler will trust a value that isn't there.
- **Using `?` and `| null` interchangeably.** `?` means "may be missing"; `| null` means "present, may be null". JSON serialization treats them differently.
- **Relying on `readonly` for safety.** It is erased, shallow, and lost when the object is assigned to a mutable type. Use `Object.freeze` or copies when mutation must be impossible.
- **Trusting index reads.** `counts["Todo"]` is typed `number` even when the key is missing. Turn on `noUncheckedIndexedAccess` or check with `in`.
- **Expecting excess property checks everywhere.** They apply only to fresh object literals. A variable or a spread lets typos through.
- **Writing a class for an API DTO.** `JSON.parse` and `HttpClient` return plain objects, so class methods are missing and `instanceof` is `false`. Use an interface or type alias.
- **Intersecting conflicting types.** `A & B` with incompatible properties produces `never` without an error at the declaration.
- **Declaring `interface Window` inside a module and expecting it to merge.** Module-level declarations are local; use `declare global`.
- **Using `{}` to mean "an object".** It accepts numbers and strings. Use `object` or a specific shape.

## Key Takeaways

- An object type lists properties and their types; name it with `interface` or `type`.
- Types are structural: any value with the required properties fits, extra properties are allowed, and nothing exists at runtime.
- `?` means "may be missing"; `| null` means "may be null". Match what the API really sends.
- `readonly` is a compile-time check only, and it is shallow.
- Index signatures and `Record` describe dictionaries; reads are not checked for missing keys unless `noUncheckedIndexedAccess` is on.
- Excess property checks catch typos in fresh object literals only.
- `extends` reports conflicts; `&` turns them into `never`.
- Interfaces merge; type aliases can express unions and computed types. Pick one convention and enforce it.

## Interview Questions

### Junior (0–1 year)

**Q1. What is an interface in TypeScript, and how is it different from a C# interface?**

It is a named object type: a list of properties and methods with their types. Unlike a C# interface, it is structural, so any object with the required members satisfies it without declaring `implements`, and it is erased at compile time, so you cannot check `instanceof` or reflect on it at runtime. In TypeScript, interfaces are mostly used to describe data, such as API responses, rather than to define contracts for classes.

**Q2. What is the difference between `title?: string` and `title: string | null`?**

`title?: string` means the property may be missing; reading it gives `string | undefined`. `title: string | null` means the property is always present, but its value may be `null`. For API types, follow the JSON: a C# `string?` property is serialized as `"title": null`, so it is `string | null`; a field the client can omit, such as a filter, is optional.

**Q3. What does `readonly` on a property do? Is it enforced at runtime?**

It makes the compiler reject assignments to that property after the object is created: `Cannot assign to 'x' because it is a read-only property.` It is not enforced at runtime, because types are erased, and it is shallow: the object a `readonly` property points to can still be changed. For runtime protection, use `Object.freeze`.

**Q4. What is an index signature, and when do you use one?**

`{ [key: string]: number }` describes an object whose keys are not known in advance, with values of one type, like a `Dictionary<string, int>`. Use it, or the equivalent `Record<string, number>`, for lookups such as counts per status or validation errors per field. Reading a key that doesn't exist returns `undefined` even though the type says `number`, unless `noUncheckedIndexedAccess` is on.

**Q5. Does an object need `implements` to match an interface?**

No. TypeScript checks the shape: an object literal, a class instance or a value from `JSON.parse` matches an interface if it has the required properties with compatible types. Extra properties are allowed, except in fresh object literals, where they are reported as probable typos. A class may still write `implements` to have the compiler check it against the interface where the class is declared.

### Mid-level (2–4 years)

**Q6. What are the differences between `interface` and `type`, and which do you use?**

Both describe object shapes and can be extended and implemented. Only a type alias can name a union, tuple, primitive, function type, mapped type or conditional type. Only an interface supports declaration merging. `extends` reports conflicting properties, while `&` silently turns them into `never`. A type alias of an object type is assignable to `Record<string, unknown>`, and an interface is not, because interfaces get no implicit index signature. I follow the handbook's heuristic, interfaces for object shapes and type aliases for everything else, and enforce one convention with a lint rule.

**Q7. What is declaration merging, and when is it useful?**

Interfaces with the same name in the same scope merge into one. It exists to extend types declared elsewhere: adding a property to a library's interface or to a global such as `Window` (with `declare global` from inside a module). The risk is that an accidental name clash also merges silently. Type aliases never merge; a second one with the same name is a duplicate identifier error.

**Q8. What is an excess property check, and why doesn't it catch a typo when you assign a variable?**

When an object literal is written directly where a type is expected, properties the type doesn't declare are reported, because they are probably typos: `Object literal may only specify known properties, but 'priorty' does not exist in type 'CreateTaskRequest'.` The check applies only to such fresh literals. A value from a variable or a spread is checked structurally, where extra properties are allowed, so the typo goes through. Annotating the object where it is created, or using `satisfies`, keeps the check.

**Q9. Two types both have an `id` property, one `string` and one `number`. What happens if you combine them with `extends` and with `&`?**

`interface B extends A { id: number }` is an error at the declaration: `Interface 'B' incorrectly extends interface 'A'.` An intersection `A & { id: number }` compiles, but `id` becomes `string & number`, which is `never`, so no value can ever be created and the error appears later at some unrelated assignment. That difference is one reason to prefer `extends` for object hierarchies.

**Q10. Should API DTOs be interfaces or classes in TypeScript?**

Interfaces or type aliases. `JSON.parse`, `fetch` and Angular's `HttpClient` return plain objects; giving them a class type does not create instances, so methods are missing, `instanceof` is `false`, and constructors and defaults never run. A type describes the data without pretending it was constructed. If behaviour is needed, write functions that take the DTO, or map the DTO to a class explicitly at the boundary.

**Q11. What do `{}`, `object` and `Record<string, unknown>` mean as types?**

`{}` means any value except `null` and `undefined`, including numbers and strings, so it is rarely what people intend. `object` means any non-primitive value. `Record<string, unknown>` means an object with string keys whose values you must check before use, which fits a JSON object you are about to inspect. A gotcha: an interface is not assignable to `Record<string, unknown>`, because only type aliases get an implicit index signature.

### Senior (5+ years)

**Q12. Structural typing lets a user ID be passed where a task ID is expected, and both are strings. How do you get nominal safety, and what does it cost?**

Use branded types: `type TaskId = string & { readonly __brand: "TaskId" }`. The brand exists only in the type, so a `UserId` or a plain string is rejected where a `TaskId` is expected, while at runtime the value is still a string. The cost is that values must be branded somewhere, with an assertion or a validation function, and generated API clients return plain strings, so you need a mapping layer at the boundary. Recommendation: brand the few ID types that are easy to mix up and appear in many function signatures, apply the brand in one place where responses are parsed, and don't brand every string.

**Q13. Your team argues about `interface` vs `type`. How do you settle it for a large codebase?**

Separate the cases where only one works (unions and computed types need `type`; augmentation needs `interface`) from the cases of taste. On object shapes there are two practical arguments for interfaces: `extends` reports conflicts where intersections produce `never`, and the TypeScript team's performance guidance recommends interfaces over intersections, because interface relationships are cached while intersections are re-checked. Interfaces also show by name in errors. Recommendation: interfaces for object shapes, `type` for everything else, enforced by typescript-eslint's `consistent-type-definitions` and applied with its autofix so the debate does not come back in code review.

**Q14. A misspelled property in a request body was silently ignored by the API, and tasks were saved without a priority. Why didn't the compiler catch it, and how do you prevent it on both sides?**

The body was built in a variable or with a spread and assigned to `CreateTaskRequest` later, so no excess property check ran; structurally, an object with an extra `priorty` and no `priority` is a valid `CreateTaskRequest` because `priority` is optional. On the server, System.Text.Json ignores unknown properties by default, so the request succeeded. Client fixes: type the object where it is created or use `satisfies`, generate request types from the OpenAPI document, and make fields required when the API needs them. Server fix: reject unknown members with `JsonUnmappedMemberHandling.Disallow` (.NET 8 and later) and validate that required values are present. Recommendation: do both; the server check also protects you from every other client.

**Q15. An ASP.NET Core endpoint returns a `Dictionary<string, int>`. Do you type it as an index signature, a `Record`, or a `Map`, and why?**

System.Text.Json serializes it as a JSON object, so the parsed value is a plain object: an index signature or `Record<string, number>` describes it honestly, and a `Map` type would be wrong until you convert it. If the keys are a fixed set, such as task statuses, `Record<Status, number>` documents and checks them, though missing keys are still possible at runtime. Turn on `noUncheckedIndexedAccess` so reads are `number | undefined`. Convert to a `Map` (`new Map(Object.entries(json))`) only when the client needs non-string keys or frequent updates, and convert back with `Object.fromEntries` before sending. Recommendation: `Record` with the narrowest key type at the API boundary, plus `noUncheckedIndexedAccess`, and a `Map` only inside client logic that benefits from it.

> **Note:** Related questions answered elsewhere: [Unions, intersections and literal types](../05-unions-intersections-literals/notes.md) (unions, intersections and discriminated unions), [Classes](../08-classes/notes.md) (`implements` and class shapes), [Type operators](../10-type-operators/notes.md) (`keyof`, indexed access and `satisfies`), [Utility types](../11-utility-types/notes.md) (`Partial`, `Readonly`, `Pick`, `Omit`, `Record`), [Modules and declaration files](../13-modules-and-declaration-files/notes.md) (global augmentation with `declare global`), [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md) (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (validating JSON, generating types from OpenAPI), [TypeScript for C# developers](../18-typescript-for-csharp-developers/notes.md) (structural vs nominal typing in practice).

## References

- [TypeScript Handbook: Object Types](https://www.typescriptlang.org/docs/handbook/2/objects.html)
- [TypeScript Handbook: Everyday Types (interfaces and type aliases)](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)
- [TypeScript Handbook: Declaration Merging](https://www.typescriptlang.org/docs/handbook/declaration-merging.html)
- [TypeScript Handbook: Type Compatibility](https://www.typescriptlang.org/docs/handbook/type-compatibility.html)
- [TypeScript wiki: Performance](https://github.com/microsoft/TypeScript/wiki/Performance)
- [typescript-eslint: consistent-type-definitions](https://typescript-eslint.io/rules/consistent-type-definitions/)
- [MDN: Object.freeze()](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/freeze)
- [MDN: Map](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map)
- [Microsoft Learn: Interfaces (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/fundamentals/types/interfaces)
- [Microsoft Learn: Handle unmapped members during deserialization](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/missing-members)
