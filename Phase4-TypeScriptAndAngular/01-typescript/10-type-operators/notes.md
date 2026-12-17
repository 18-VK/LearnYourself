# Type Operators

> TypeScript · Topic 10 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

Type operators build new types from existing types and values, so the same information is written once instead of being copied by hand. `keyof` turns an object type into the union of its property names; `typeof`, used in a type position, takes the type of a value; an **indexed access type** (`TaskResponse["status"]`) looks up the type of one property. The fourth subject, the `satisfies` operator, works on expressions rather than types: it checks a value against a type without changing the value's inferred type, and it is the one people most often confuse with a type annotation and with `as`. These operators are the building blocks for generics with `keyof` constraints ([Topic 9](../09-generics/notes.md)), utility types ([Topic 11](../11-utility-types/notes.md)) and mapped types ([Topic 12](../12-mapped-conditional-template-types/notes.md)). The closest C# feature is `nameof`, and only loosely.

## `keyof`

`keyof T` is the union of `T`'s property names as string literal types:

```ts
interface TaskResponse {
  id: string;
  title: string;
  status: "Todo" | "InProgress" | "Done";
  dueDate: string | null;
  tags: string[];
}

type TaskKey = keyof TaskResponse; // "id" | "title" | "status" | "dueDate" | "tags"

const k: TaskKey = "owner";
// ❌ Error: Type '"owner"' is not assignable to type 'keyof TaskResponse'.
```

On its own, `keyof` is rarely useful. Its value comes from constraining a parameter, so a function can only be called with keys that exist, and the result type can follow the key:

```ts
function pluck<K extends TaskKey>(items: TaskResponse[], key: K): TaskResponse[K][] {
  return items.map((item) => item[key]);
}

pluck(tasks, "title");   // → [ 'Write notes', 'Fix login' ]   (string[])
pluck(tasks, "dueDate"); // → [ null, '2026-12-31' ]           ((string | null)[])
pluck(tasks, "owner");
// ❌ Error: Argument of type '"owner"' is not assignable to parameter of type 'keyof TaskResponse'.
```

Renaming `title` in the interface now turns every `pluck(tasks, "title")` into a compile error, which a plain `key: string` parameter would not.

Three details worth knowing:

| `keyof` of | Result | Why |
| --- | --- | --- |
| An interface or object type | A union of its key literals | The normal case |
| A type with a string index signature (`{ [key: string]: number }`) | `string \| number` | JavaScript converts numeric keys to strings, so `obj[0]` is allowed too |
| `any` | `string \| number \| symbol` | Every possible key type |

`Object.keys(task)` returns `string[]`, not `(keyof TaskResponse)[]`, and that is deliberate. Typing is structural, so a value typed `TaskResponse` may be an object with **more** properties than the interface lists (any object with the right shape fits). Claiming that every runtime key is a `keyof TaskResponse` would be a lie.

## `typeof` in a Type Position

JavaScript's `typeof` is a runtime operator that returns a string such as `"object"`. TypeScript reuses the keyword in **type positions** (after `type X =`, after `:`, inside `<>`) to mean "the type of this value":

```ts
const appConfig = {
  apiUrl: "https://localhost:7060",
  retries: 3,
  features: { darkMode: true },
};

type AppConfig = typeof appConfig;
// { apiUrl: string; retries: number; features: { darkMode: boolean } }

const testConfig: AppConfig = { apiUrl: "http://localhost:5287", retries: 0, features: { darkMode: false } };

typeof appConfig; // → "object"  (in an expression, this is the JavaScript operator)
```

The compiler knows which one you mean from where it appears. The type-position `typeof` exists so a value can be the single source of truth: write the object once and derive its type, instead of maintaining an interface and an object that must agree.

It accepts only identifiers and property access (`typeof appConfig.features`), not arbitrary expressions:

```ts
function getUser() { return { id: 1, name: "Ana" }; }

type U = typeof getUser();
// ❌ Error: ';' expected.
```

For "the type that a function returns", combine `typeof` with the `ReturnType` utility type: `ReturnType<typeof getUser>` (see [Topic 11](../11-utility-types/notes.md)).

### `keyof typeof`

Combining the two gives the keys of an object **value**. Read it right to left: take the type of `appConfig`, then its keys.

```ts
type ConfigKey = keyof typeof appConfig; // "apiUrl" | "retries" | "features"

function readSetting<K extends ConfigKey>(key: K): AppConfig[K] {
  return appConfig[key];
}

readSetting("retries");  // → 3                    (number)
readSetting("features"); // → { darkMode: true }   ({ darkMode: boolean })
```

This is the same pattern that [Enums and their alternatives](../07-enums-and-alternatives/notes.md) uses to turn an `as const` object into a union: `(typeof TaskPriority)[keyof typeof TaskPriority]`.

## Indexed Access Types

`T["key"]` is the type of property `key` on `T`. It uses bracket syntax with a **type** inside the brackets; dot syntax (`T.key`) is not allowed in types.

```ts
type Status = TaskResponse["status"];              // "Todo" | "InProgress" | "Done"
type IdOrTitle = TaskResponse["id" | "title"];      // string
type AnyValue = TaskResponse[keyof TaskResponse];   // string | string[] | null
type DarkMode = AppConfig["features"]["darkMode"];  // boolean
type Tag = TaskResponse["tags"][number];            // string: the element type of the array

type Missing = TaskResponse["owner"];
// ❌ Error: Property 'owner' does not exist on type 'TaskResponse'.
```

Indexing with `number` gives the element type of an array or tuple. With an `as const` array, that turns a list of values into a union, which is the standard way to keep a runtime list and a type in sync. The Task API seeds three roles:

```ts
const ROLES = ["Admin", "User", "Moderator"] as const;
type Role = (typeof ROLES)[number]; // "Admin" | "User" | "Moderator"

const guest: Role = "Guest";
// ❌ Error: Type '"Guest"' is not assignable to type '"Admin" | "User" | "Moderator"'.

ROLES.includes("Moderator"); // → true  (the list still exists at runtime)
```

The index must be a type. A `const` variable is a value, so you need `typeof` to use it:

```ts
const key = "status";

type T1 = TaskResponse[key];
// ❌ Error: 'key' refers to a value, but is being used as a type here. Did you mean 'typeof key'?

type T2 = TaskResponse[typeof key]; // "Todo" | "InProgress" | "Done"
```

Why use indexed access instead of writing `"Todo" | "InProgress" | "Done"` again? Because then the status union lives in one place. When the API adds a status and the interface changes, every `TaskResponse["status"]` follows.

## The `satisfies` Operator

There are three ways to connect a value to a type, and they do different things. Take this config type:

```ts
type Env = "development" | "production";
interface AppSettings {
  apiUrl: string;
  env: Env;
  retries?: number;
}
```

### 1. A type annotation: the variable becomes the type

```ts
const a1: AppSettings = { apiUrl: "https://localhost:7060", env: "development" };

a1.env;     // type: Env, the literal "development" is forgotten
a1.retries; // type: number | undefined, even though we know it is missing
```

The value is checked against `AppSettings` (missing properties, wrong types and unknown properties are errors), and from then on the variable **is** an `AppSettings`. Anything more precise that the compiler could have inferred from the literal is thrown away.

### 2. `as`: the compiler takes your word for it

```ts
const a4 = { apiUrl: "x", env: "development", retires: 3 } as AppSettings; // typo not reported
const a5 = { apiUrl: "x" } as AppSettings;                                // missing env not reported

const a7 = { apiUrl: 1 } as AppSettings;
// ❌ Error: Conversion of type '{ apiUrl: number; }' to type 'AppSettings' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.
```

A **type assertion** changes the type of the expression without checking the value. It only refuses conversions between types that cannot overlap at all, and even that can be forced with `x as unknown as T`. There is no excess-property check and no missing-property check: the demo's `{ path: "/projects" } as RouteInfo` compiles and its `title` is `undefined`.

### 3. `satisfies`: checked, but the inferred type is kept

```ts
const a2 = { apiUrl: "https://localhost:7060", env: "development" } satisfies AppSettings;

a2.env;     // type: "development"
a2.retries;
// ❌ Error: Property 'retries' does not exist on type '{ apiUrl: string; env: "development"; }'.

const a3 = { apiUrl: "x", env: "development", retires: 3 } satisfies AppSettings;
// ❌ Error: Object literal may only specify known properties, but 'retires' does not exist in type 'AppSettings'. Did you mean to write 'retries'?

const a6 = { apiUrl: "x" } satisfies AppSettings;
// ❌ Error: Type '{ apiUrl: string; }' does not satisfy the expected type 'AppSettings'.
//      Property 'env' is missing in type '{ apiUrl: string; }' but required in type 'AppSettings'.
```

`expr satisfies T` (TypeScript 4.9) checks the expression against `T` as strictly as an annotation does, then leaves the expression's own inferred type in place. `T` also acts as the context for inference, which is why `env` keeps its literal type `"development"` instead of widening to `string`.

### Side by side

| | Annotation `const x: T = v` | `v as T` | `v satisfies T` |
| --- | --- | --- | --- |
| Checks that `v` fits `T` | Yes | No (only "could they overlap?") | Yes |
| Missing required properties | Error | Allowed | Error |
| Unknown (excess) properties | Error | Allowed | Error |
| Resulting type | `T` | `T` | The inferred type of `v` |
| Literal values and actual keys kept | No | No | Yes |
| Can lie | No | Yes | No |
| Typical use | Variables, parameters, return types | Telling the compiler something it can't see | Config objects, lookup tables, constants |

### Where `satisfies` shines: lookup tables

A `Record<string, X>` annotation loses the actual keys, so typos compile:

```ts
interface RouteInfo { path: string; title: string; roles?: Role[] }

const annotated: Record<string, RouteInfo> = {
  tasks: { path: "/tasks", title: "Tasks" },
};
annotated.taks; // compiles; → undefined at runtime

const routes = {
  tasks: { path: "/tasks", title: "Tasks" },
  admin: { path: "/admin", title: "Admin", roles: ["Admin"] },
} satisfies Record<string, RouteInfo>;

routes.taks;
// ❌ Error: Property 'taks' does not exist on type '{ tasks: { path: string; title: string; }; admin: { path: string; title: string; roles: "Admin"[]; }; }'. Did you mean 'tasks'?
routes.admin.roles.length; // → 1  (no "possibly undefined": the compiler knows admin has roles)
```

Every entry is still checked against `RouteInfo` (a wrong role or a missing `title` is an error), and the variable keeps its exact keys.

### `as const satisfies`

`as const` makes everything readonly and literal; `satisfies` then checks the result. Together they give validated constants with the most precise types:

```ts
const API_ROUTES = {
  login: "api/auth/login",
  refresh: "api/auth/refresh",
  tasks: "api/tasks",
} as const satisfies Record<string, `api/${string}`>;

type ApiRoute = (typeof API_ROUTES)[keyof typeof API_ROUTES];
// "api/auth/login" | "api/auth/refresh" | "api/tasks"
```

`` `api/${string}` `` is a template literal type (any string starting with `api/`); those are in [Topic 12](../12-mapped-conditional-template-types/notes.md). A route without the prefix would be a compile error.

### When not to use `satisfies`

Because the inferred type is kept, literal properties stay literal, and the variable can't take other values later:

```ts
const settings = { apiUrl: "https://localhost:7060", env: "development" } satisfies AppSettings;

settings.env = "production";
// ❌ Error: Type '"production"' is not assignable to type '"development"'.
```

For an object you intend to change, annotate it (`const settings: AppSettings = ...`). For function parameters and return types, annotations remain the right tool: they define a contract, not a check of one particular value.

## Comparison With C#

| TypeScript | C# | Difference |
| --- | --- | --- |
| `keyof TaskResponse` | `nameof(TaskResponse.Title)` | `nameof` gives one name as a string value; `keyof` gives the type of all names |
| `typeof appConfig` (type position) | No equivalent | Takes the type of a value at compile time |
| `typeof x` (expression) | `x.GetType()` | Both runtime, but JavaScript's returns one of eight strings |
| `typeof(T)` in C# | No equivalent | C# gets a runtime `Type`; TypeScript types are erased |
| `TaskResponse["status"]` | No equivalent | You would repeat the property's type |
| `v satisfies T` | Closest: assigning to a variable of type `T` and keeping the original | No direct equivalent |
| `v as T` | `(T)v` cast | A C# cast is checked at runtime and can throw; `as` is never checked |

A type-safe `nameof` is a one-liner in TypeScript, using `keyof` as a constraint:

```ts
function nameOf<T>(key: keyof T & string): string {
  return key;
}

nameOf<TaskResponse>("title"); // → "title"
nameOf<TaskResponse>("owner");
// ❌ Error: Argument of type '"owner"' is not assignable to parameter of type '"id" | "title" | "status" | "dueDate" | "tags"'.
```

## Common Mistakes

- **Annotating config and lookup objects with `Record<string, X>`.** The real keys are lost, so typos compile. Use `satisfies Record<string, X>`.
- **Using `as` to "type" an object literal.** It hides missing and misspelled properties. Annotate it or use `satisfies`.
- **Using `satisfies` on an object you will mutate.** Literal properties stay literal; annotate instead.
- **Expecting `Object.keys(obj)` to return `(keyof T)[]`.** Objects can have more keys than their type lists; cast only when you know the object is exactly the type.
- **Writing `T[key]` with a value.** Use `T[typeof key]`, or a literal type `T["status"]`.
- **Confusing the two `typeof`s.** In a type position it is the compile-time type; in an expression it is the runtime string.
- **Copying a union instead of deriving it.** `TaskResponse["status"]` or `(typeof ROLES)[number]` stays in sync; a copied literal union drifts.

## Key Takeaways

- `keyof T` is the union of `T`'s keys; use it to constrain parameters to real property names.
- `typeof value` in a type position gives the value's type, so a value can be the single source of truth; `keyof typeof value` gives its keys.
- `T["prop"]` looks up a property's type; `T[number]` gives the element type of an array, and with `as const` turns a list into a union.
- An annotation checks a value and makes the variable that type; `as` changes the type without checking; `satisfies` checks and keeps the precise inferred type.
- Use annotations for contracts and mutable variables, `satisfies` for constant data, and `as` rarely, for facts the compiler cannot see.

## Interview Questions

### Junior (0–1 year)

**Q1. What does `keyof` do?**
It produces the union of an object type's property names as string literal types: for `interface Task { id: string; title: string }`, `keyof Task` is `"id" | "title"`. It is mostly used to constrain parameters (`key: keyof Task`) so that only real property names compile, and renaming a property in the interface turns every stale string into an error.

**Q2. What is the difference between `typeof` in a type and `typeof` in an expression?**
In an expression, `typeof x` is the JavaScript operator: it runs at runtime and returns a string such as `"object"` or `"number"`. In a type position (`type C = typeof appConfig`), it is TypeScript's type query: it runs at compile time and gives the full static type of the value, then disappears. The compiler tells them apart by where they appear.

**Q3. What is an indexed access type?**
A type that looks up the type of a property by name: `TaskResponse["status"]` is `"Todo" | "InProgress" | "Done"`. You can index with a union of keys, with `keyof T` to get all value types, or with `number` to get an array's element type (`TaskResponse["tags"][number]` is `string`). It avoids repeating types that are already defined elsewhere.

**Q4. What does `keyof typeof obj` mean?**
Read it right to left: `typeof obj` takes the type of the value `obj`, and `keyof` takes the keys of that type. For a config object `{ apiUrl, retries, features }` it gives `"apiUrl" | "retries" | "features"`. It is used to build key unions from objects that exist at runtime, such as `as const` lookup objects.

**Q5. What does the `satisfies` operator do?**
`value satisfies Type` checks that the value matches the type (with the same missing and excess property errors as an annotation), but leaves the variable with its own inferred, more precise type. Added in TypeScript 4.9, it lets you validate a config object or lookup table without losing its literal values and exact keys.

### Mid-level (2–4 years)

**Q6. Compare `const x: T = value`, `value as T` and `value satisfies T`.**
The annotation checks the value against `T` and then the variable's type is `T`; literal values and the actual keys of a `Record` are forgotten. `as T` is an assertion: it changes the type without checking the value, does not report missing or unknown properties, and only refuses conversions between types that cannot overlap (`Conversion of type ... may be a mistake ...`), which `as unknown as T` bypasses. `satisfies T` checks like an annotation, but the expression keeps its inferred type, so `routes.taks` is an error and `env` stays `"development"`. Use annotations for contracts and mutable variables, `satisfies` for constant data, and `as` only for facts the compiler cannot see.

**Q7. Why does `Object.keys(task)` return `string[]` and not `(keyof TaskResponse)[]`?**
Because TypeScript is structural: a value of type `TaskResponse` can be any object that has at least those properties, for example a response that also contains `projectId`. At runtime `Object.keys` returns every key, so typing the result as `keyof TaskResponse` would include keys the type does not know about. If you know the object has exactly those keys (you built it yourself), a local cast is acceptable.

**Q8. How do you get a union type from a list of values, and keep the list available at runtime?**
Declare the list `as const` so the elements keep their literal types, then index the type with `number`: `const ROLES = ["Admin", "User", "Moderator"] as const; type Role = (typeof ROLES)[number];`. The array still exists at runtime for dropdowns and validation (`ROLES.includes(value)`), and the union can never drift from it.

**Q9. Why does this assignment fail?**

```ts
const settings = { apiUrl: "https://localhost:7060", env: "development" } satisfies AppSettings;
settings.env = "production";
```

`satisfies` keeps the inferred type, and because `AppSettings["env"]` is a union of literals, the compiler infers `env` as the literal `"development"`. The property's type is therefore `"development"`, and `"production"` is rejected: `Type '"production"' is not assignable to type '"development"'.` For an object you plan to modify, use an annotation (`const settings: AppSettings = ...`) so the property has the wider `Env` type.

**Q10. What is `keyof` of a type with a string index signature, and why?**
`keyof { [key: string]: number }` is `string | number`, not just `string`. JavaScript converts numeric property keys to strings (`obj[0]` and `obj["0"]` are the same property), so a string index signature also accepts numeric keys, and `keyof` reflects that. With a number index signature, `keyof` is `number`.

**Q11. Why can't you write `typeof getUser()` in a type, and what do you write instead?**
The type-position `typeof` only accepts an identifier or a property access path, not a call or any other expression; the parser stops with `';' expected.` To get the return type, take the function's type and extract the return type with the `ReturnType` utility type: `ReturnType<typeof getUser>`. For a function returning a promise, wrap it in `Awaited<...>`.

### Senior (5+ years)

**Q12. A codebase uses `as` for config objects, test fixtures and API mocks, and bugs keep slipping through. What policy would you introduce?**
Each `as` on an object literal turns off the missing and excess property checks, so a fixture missing a new required field still compiles and the test exercises an impossible object; the same happens to config after a rename. The policy: annotations for variables, parameters and return types; `satisfies` for constant data such as configs, route tables and fixtures; `as` only after a runtime check the compiler cannot follow, or for DOM and library gaps, with a comment. Enforce it with `@typescript-eslint/consistent-type-assertions` (its `objectLiteralTypeAssertions: "never"` option forbids `{ ... } as T`) and review any `as unknown as`. Factory functions for test data (`makeTask(overrides)`) remove most of the remaining need. Recommendation: ban assertions on object literals by lint rule, use `satisfies` for data and factories for fixtures, and treat each remaining `as` as a code-review question.

**Q13. Should the Angular client derive types from runtime constants (roles, routes, permissions) or declare types first?**
Deriving (`as const` plus `typeof` / `keyof` / `[number]`) gives a single source of truth: the runtime list for menus, guards and validation can never disagree with the type. Its weaknesses: the type is only as good as the constant, hover output can get long, and if the real source of truth is the backend (the Task API seeds `Admin`, `User`, `Moderator`), the constant is still a copy of server data. Declaring interfaces first reads better at boundaries and in documentation, but needs a separate runtime list kept in sync. Recommendation: for values the client owns (routes, UI options), derive types from `as const` objects checked with `satisfies`; for values the server owns (roles, statuses, DTO shapes), generate them from the OpenAPI document and validate at runtime, so the backend stays the source of truth.

**Q14. Exported types built from long chains of `typeof`, `keyof` and indexed access make editor tooltips and error messages unreadable, and type-checking slower. How do you keep a large codebase's public types manageable?**
Derived types are expanded wherever they are displayed, so an exported constant with a large inferred type shows its whole structure in every error, and the compiler recomputes it for each use. At module boundaries, give exports explicit, named types (an interface or a named alias), and keep derivation inside the module. Interfaces are displayed by name and cached by the compiler, while large anonymous object types are shown expanded. TypeScript 5.5's `isolatedDeclarations` option enforces explicit types on exports, which also lets other tools generate declaration files without type-checking. Measure with `tsc --extendedDiagnostics` before and after. Recommendation: derive freely inside a module, name the types that cross module boundaries, and consider `isolatedDeclarations` for shared libraries.

> **Note:** Related questions answered elsewhere: [Basic types and type inference](../02-basic-types-and-inference/notes.md) (`as const` and literal types), [Type narrowing](../06-type-narrowing/notes.md) (checks that replace `as`), [Generics](../09-generics/notes.md) (`K extends keyof T`), [Utility types](../11-utility-types/notes.md) (`ReturnType`, `Pick`, `Record`), [Mapped, conditional and template literal types](../12-mapped-conditional-template-types/notes.md) (`[K in keyof T]`, template literal types).

## References

- [TypeScript Handbook: Keyof type operator](https://www.typescriptlang.org/docs/handbook/2/keyof-types.html)
- [TypeScript Handbook: Typeof type operator](https://www.typescriptlang.org/docs/handbook/2/typeof-types.html)
- [TypeScript Handbook: Indexed access types](https://www.typescriptlang.org/docs/handbook/2/indexed-access-types.html)
- [TypeScript 4.9 release notes: the `satisfies` operator](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html)
- [TypeScript Handbook: Everyday types (type assertions)](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)
- [TypeScript 5.5 release notes: isolated declarations](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-5.html)
- [typescript-eslint: consistent-type-assertions](https://typescript-eslint.io/rules/consistent-type-assertions/)
- [MDN: typeof](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/typeof)
- [Microsoft Learn: nameof expression (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/operators/nameof)
