# Enums and Their Alternatives

> TypeScript · Topic 7 · Demo: [script.ts](script.ts) · Run: `node --experimental-transform-types script.ts` (enums are not erasable, so plain `node script.ts` refuses the file)

An **enum** gives names to a fixed set of values: task statuses, priorities, permission flags. C# developers reach for `enum` by habit, and TypeScript has the keyword, but it is unusual: almost everything else in TypeScript is erased at compile time, while an enum generates a real JavaScript object. That one difference explains most of this note. It covers numeric and string enums, `const enum`, what the compiler emits for each, why many codebases (and Node's built-in TypeScript support) avoid enums, the `erasableSyntaxOnly` option, and the two common replacements: string literal unions and `as const` objects. The examples use the Phase 2 Task API, whose C# enums `TaskPriority` (`Low`, `Medium`, `High`) and `TaskItemStatus` (`Todo`, `InProgress`, `Done`) reach the browser as strings.

## Numeric Enums

Members without an initializer count up from `0`, like a C# enum:

```ts
enum Priority {
  Low,    // 0
  Medium, // 1
  High,   // 2
}

Priority.High;        // → 2
Priority[2];          // → "High"  (reverse mapping)
Object.keys(Priority); // → [ '0', '1', '2', 'Low', 'Medium', 'High' ]
```

You can set any member's value (`Low = 1`), and later members continue from it. Two behaviours catch people out:

- **Reverse mapping.** A numeric enum maps names to values *and* values to names, so `Priority[2]` is `"High"`. That is why `Object.keys` returns six entries, not three. To list the names, filter: `Object.keys(Priority).filter((k) => isNaN(Number(k)))`.
- **Any `number` fits.** Since TypeScript 5.0 a literal outside the enum is rejected, but a value typed `number` is accepted, so a numeric enum variable can hold anything:

```ts
const q: Priority = 7;
// ❌ Error: Type '7' is not assignable to type 'Priority'.

const level: number = 42;
const p: Priority = level; // compiles
Priority[p];               // → undefined
```

If any member has a computed value (`A = "abc".length`), the enum stops being a union of its members and even `let x: E = 99` compiles. Keep members constant.

### Bit flags

The one job numeric enums still do well is a set of flags combined with bitwise operators, like C#'s `[Flags]`:

```ts
enum Permission {
  None = 0,
  Read = 1 << 0,
  Write = 1 << 1,
  Delete = 1 << 2,
  ReadWrite = Read | Write,
}

const granted = Permission.ReadWrite;
granted;                                // → 3
(granted & Permission.Write) !== 0;     // → true
(granted & Permission.Delete) !== 0;    // → false
```

## String Enums

Every member of a string enum needs an explicit string value, and there is no reverse mapping:

```ts
enum TaskStatus {
  Todo = "Todo",
  InProgress = "InProgress",
  Done = "Done",
}

TaskStatus.InProgress;     // → "InProgress"
Object.values(TaskStatus); // → [ 'Todo', 'InProgress', 'Done' ]
```

String enums are easier to debug than numbers (the value in the network tab says what it means), but they are **nominal**: TypeScript does not accept the plain string, even when it is exactly the member's value.

```ts
const fromJson: TaskStatus = "Done";
// ❌ Error: Type '"Done"' is not assignable to type 'TaskStatus'.

const converted = "Done" as TaskStatus; // compiles, and checks nothing
```

This is the main friction with APIs. The Task API sends `"status": "InProgress"`, so every response field typed as `TaskStatus` needs a cast (unchecked) or a conversion function. Literal unions, below, accept the string directly.

An enum can mix numbers and strings ("heterogeneous" enums). It compiles, but there is no good reason to write one.

## What an Enum Compiles To

Types disappear when TypeScript compiles, but an enum is a value. `tsc` turns the two enums above into this JavaScript:

```js
var Priority;
(function (Priority) {
    Priority[Priority["Low"] = 0] = "Low";
    Priority[Priority["Medium"] = 1] = "Medium";
    Priority[Priority["High"] = 2] = "High";
})(Priority || (Priority = {}));
var TaskStatus;
(function (TaskStatus) {
    TaskStatus["Todo"] = "Todo";
    TaskStatus["InProgress"] = "InProgress";
    TaskStatus["Done"] = "Done";
})(TaskStatus || (TaskStatus = {}));
```

Read the first assignment inside out: `Priority["Low"] = 0` sets the name-to-value entry and evaluates to `0`, then `Priority[0] = "Low"` adds the reverse entry. The `Priority || (Priority = {})` pattern lets several `enum Priority` declarations merge into one object.

Consequences:

- An enum costs bytes in the bundle, and the whole object ships even if you use one member.
- A tool cannot produce this output by deleting type annotations. It has to **generate** code, which is why enums are "non-erasable syntax".
- Generated code is what makes `Object.values(TaskStatus)` possible: an enum is the one TypeScript type you can iterate at runtime.

## `const enum`

A `const enum` has no runtime object. Each use is replaced by the value when `tsc` compiles:

```ts
const enum PageSize {
  Small = 10,
  Large = 50,
}

console.log(PageSize.Large);
// emitted JavaScript: console.log(50 /* PageSize.Large */);
```

That saves the object, but inlining needs the compiler to see the enum's declaration while it compiles the file that uses it. Tools that compile **one file at a time** (esbuild, swc, Babel, Node's type stripping, and `tsc` itself under `isolatedModules`) cannot do that:

| Situation | What happens |
| --- | --- |
| Plain `tsc`, whole program | Uses are inlined, the declaration emits nothing |
| `isolatedModules` on | The enum is emitted as a normal object (as with `preserveConstEnums`), and other files read it at runtime |
| A `declare const enum` from a `.d.ts`, with `isolatedModules` | `Cannot access ambient const enums when 'isolatedModules' is enabled.` |
| Plain `node` (type stripping) | Refused like any enum: `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` |

The TypeScript handbook lists these as "const enum pitfalls". For libraries the rule is simple: never publish a `const enum` in a `.d.ts` file. In application code a `const enum` now buys very little, because most builds use `isolatedModules`.

## Erasable Syntax and `erasableSyntaxOnly`

Most TypeScript syntax is **erasable**: delete the type annotations and you have valid JavaScript with the same behaviour. That is how Node 24 runs `.ts` files: it strips types and runs what is left, with no type checking and no code generation. A few older features are not erasable, because they generate runtime code. Node refuses them:

```text
SyntaxError [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]: TypeScript enum is not supported in strip-only mode
```

`node --experimental-transform-types script.ts` adds the code generation (and prints an `ExperimentalWarning`), which is why this note's demo needs it.

TypeScript 5.8 added the `erasableSyntaxOnly` compiler option to catch these features while you type, instead of when Node fails. With it on, each one is an error:

| Non-erasable syntax | Example | Erasable replacement |
| --- | --- | --- |
| `enum` and `const enum` | `enum Priority { Low }` | Literal union or `as const` object |
| Namespaces that contain values | `namespace Api { export const url = "/api"; }` | An ES module |
| Parameter properties | `constructor(private http: Http) {}` | Declare the field and assign it ([Topic 8](../08-classes/notes.md)) |
| `import x = require()` and `export =` | `import fs = require("fs");` | `import` / `export` |
| Angle-bracket assertions | `<string>value` | `value as string` |

```ts
enum Priority { Low, Medium, High }
// ❌ Error (with erasableSyntaxOnly): This syntax is not allowed when 'erasableSyntaxOnly' is enabled.
```

Namespaces that contain only types and `declare enum` declarations are still allowed: they produce no code. Turn the option on in projects that run TypeScript through type stripping (Node, or tools that compile file by file). An Angular app compiles with the full TypeScript compiler, so enums work there; the reasons to avoid them in Angular are the ones in the next section.

## Alternatives: Literal Unions and `as const` Objects

### A string literal union

The lightest option is a union of string literal types (from [Topic 5](../05-unions-intersections-literals/notes.md)):

```ts
type TaskStatusName = "Todo" | "InProgress" | "Done";

const plain: TaskStatusName = "Done"; // ✅ a plain string literal is accepted
```

It is erased completely, matches the JSON the API sends, works with narrowing and exhaustiveness checks, and needs no import to write a value. What it lacks is a runtime list. When you need one (a `<select>`, validation), write the values once in an `as const` array and derive the type from it:

```ts
const TASK_STATUSES = ["Todo", "InProgress", "Done"] as const;
type TaskStatusName = (typeof TASK_STATUSES)[number]; // "Todo" | "InProgress" | "Done"

function isTaskStatus(value: string): value is TaskStatusName {
  return (TASK_STATUSES as readonly string[]).includes(value);
}

isTaskStatus("InProgress"); // → true
isTaskStatus("Blocked");    // → false
```

`(typeof TASK_STATUSES)[number]` reads as "the type of any element of this array"; the `typeof` and indexed access operators are explained in [Type operators](../10-type-operators/notes.md). The `readonly string[]` widening is needed because `includes` on a tuple of literals only accepts those literals.

### An `as const` object

If you like the `TaskPriority.High` style, use a frozen-in-the-type object and a type with the same name:

```ts
const TaskPriority = {
  Low: "Low",
  Medium: "Medium",
  High: "High",
} as const;
type TaskPriority = (typeof TaskPriority)[keyof typeof TaskPriority]; // "Low" | "Medium" | "High"

function label(priority: TaskPriority): string {
  return priority === TaskPriority.High ? "urgent" : "normal";
}

label(TaskPriority.High);  // → "urgent"
label("Low");              // → "normal"  (the plain string is accepted)
Object.keys(TaskPriority); // → [ 'Low', 'Medium', 'High' ]
```

A value and a type may share a name because they live in different namespaces; TypeScript picks the right one from the position. The object is ordinary JavaScript, so it survives type stripping.

### Comparison

| | `enum` (string) | Literal union | `as const` object |
| --- | --- | --- | --- |
| Erasable (runs under Node type stripping) | No | Yes | Yes |
| Runtime object to iterate | Yes | No (add an `as const` array) | Yes |
| Accepts a plain string such as `"Done"` | No (nominal) | Yes | Yes |
| Named access (`X.Done`) | Yes | No | Yes |
| Bundle cost | An object per enum | None | An object |
| Rename a value with an IDE refactor | Easy | Every literal | Easy for the member, literals elsewhere |

### Why many codebases prefer unions

- **Data arrives as strings.** JSON from an API, query strings, `localStorage` and form values are strings. A union accepts them after a check; a string enum needs a cast at every boundary.
- **Erasable.** Unions and `as const` objects work with Node's type stripping and `erasableSyntaxOnly`, and they follow the "TypeScript is JavaScript plus types" model.
- **No surprises.** No reverse mapping, no "any number fits", no `const enum` pitfalls.
- **Lighter imports.** A component can write `"Done"` without importing the enum.

Enums still make sense for bit flags, for numeric protocol values, and in codebases that already use them consistently. You will also meet them in libraries: Angular's `ChangeDetectionStrategy` and `ViewEncapsulation` are enums, and you use them as `ChangeDetectionStrategy.OnPush` whatever style your own code follows.

## Comparison With C# Enums

| | C# `enum` | TypeScript `enum` | TypeScript literal union |
| --- | --- | --- | --- |
| Runtime existence | A value type with an underlying integer | A JavaScript object | None |
| Out-of-range values | `(Priority)42` is legal | A `number` variable is accepted; a literal is rejected | Rejected |
| Name of a value | `priority.ToString()` → `"High"` | `Priority[2]` → `"High"` (numeric only) | The value is the name |
| Parse a string | `Enum.Parse<TaskPriority>(s, ignoreCase: true)` | Hand-written lookup | A type guard |
| List the values | `Enum.GetValues<TaskPriority>()` | `Object.values(...)` (filter numeric keys) | An `as const` array |
| Flags | `[Flags]` + `HasFlag` | Bitwise operators | Not suited |

The Task API decides the wire format: its AutoMapper profile maps `TaskItemStatus` and `TaskPriority` to strings with `.ToString()` in responses, and parses request strings with `Enum.Parse<TaskPriority>(src.Priority, true)`. So the client sees `"status": "InProgress"` and `"priority": "High"`, and the natural TypeScript type is `"Todo" | "InProgress" | "Done"`. With the default `System.Text.Json` settings and no such mapping, an ASP.NET Core API would send enums as numbers instead (`"priority": 2`); `JsonStringEnumConverter` switches them to names. Agree on names, not numbers: a number only makes sense if both sides keep the member order forever.

## Common Mistakes

- **Iterating a numeric enum with `Object.keys` or `Object.values`.** You get the reverse-mapping entries too: six entries for three members.
- **Trusting a numeric enum type to hold a valid member.** Any `number` variable is accepted; validate values that come from outside.
- **Casting API strings to a string enum (`s as TaskStatus`).** The cast checks nothing; an unknown value from the server flows through as if it were valid.
- **Publishing a `const enum` from a library** or relying on `const enum` inlining with esbuild, swc, Babel or `isolatedModules`.
- **Writing an enum in a file Node runs directly.** Node stops with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`; use a union or `as const` object, or `--experimental-transform-types`.
- **Sending numeric enum values between C# and TypeScript.** Reordering or inserting a member on either side silently changes meaning. Send names.
- **Declaring the union and the values list separately.** Derive the type from the `as const` array or object so the two cannot drift.

## Key Takeaways

- A TypeScript enum is one of the few features that generates runtime code: an object (with a reverse mapping for numeric members).
- String enums are nominal, so plain strings from JSON need a cast or a conversion; numeric enums accept any `number`.
- `const enum` inlines values only when the whole program is compiled together; avoid it in libraries and with per-file compilers.
- `erasableSyntaxOnly` (TypeScript 5.8) flags enums, value namespaces, parameter properties, `import =` / `export =` and angle-bracket assertions: everything that type stripping cannot run.
- A string literal union is the default replacement; add an `as const` array or object when you need the values at runtime, and derive the type from it.
- Match the API: the Task API sends enum names as strings, so model them as string literal unions.

## Interview Questions

### Junior (0–1 year)

**Q1. What kinds of enums does TypeScript have?**
Numeric enums, whose members count up from `0` unless you give them values; string enums, where every member has an explicit string value; heterogeneous enums that mix both (legal but pointless); and `const enum`, whose uses are inlined at compile time. Numeric and string enums produce a runtime object; a `const enum` normally does not.

**Q2. What is a reverse mapping?**
For numeric members, the generated object maps names to values and values back to names, so `Priority.High` is `2` and `Priority[2]` is `"High"`. String members get no reverse mapping. A side effect is that `Object.keys` on a numeric enum returns both the names and the numeric keys.

**Q3. Is a TypeScript enum erased at compile time like an interface?**
No. An interface disappears, but an enum compiles to a JavaScript object built by an immediately invoked function. That is why you can call `Object.values(TaskStatus)`, why the enum adds to the bundle, and why Node's type stripping refuses enums with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. Only `const enum` (under whole-program compilation) leaves no object behind.

**Q4. Why does `const s: TaskStatus = "Done"` fail when `TaskStatus.Done` is `"Done"`?**
String enums are nominal: only the enum's own members are assignable to the enum type, so the compiler reports `Type '"Done"' is not assignable to type 'TaskStatus'.` The fix is `TaskStatus.Done`, a checked conversion function, or a string literal union type, which accepts `"Done"` directly.

**Q5. How would you represent a fixed set of string values without an enum?**
With a string literal union, `type TaskStatusName = "Todo" | "InProgress" | "Done"`. If you also need the values at runtime, put them in an `as const` array and derive the type: `type TaskStatusName = (typeof TASK_STATUSES)[number]`. For `X.Member` style access, use an `as const` object and `(typeof X)[keyof typeof X]`.

### Mid-level (2–4 years)

**Q6. What is a `const enum`, and why is it risky?**
A `const enum` is inlined: `PageSize.Large` becomes `50` in the emitted code, and the enum emits nothing. Inlining requires the compiler to read the declaration while compiling each file that uses it. Per-file compilers (esbuild, swc, Babel, Node's type stripping, `tsc` with `isolatedModules`) can't, so the enum is emitted as a regular object instead, and an ambient `declare const enum` from a `.d.ts` file becomes an error: `Cannot access ambient const enums when 'isolatedModules' is enabled.` Libraries must not export them; applications gain little from them.

**Q7. What is `erasableSyntaxOnly`, and why was it added?**
A compiler option added in TypeScript 5.8 that reports `This syntax is not allowed when 'erasableSyntaxOnly' is enabled.` for every construct that needs code generation rather than type removal: enums, namespaces with values, parameter properties, `import x = require()`, `export =` and angle-bracket assertions. It exists because Node now runs `.ts` files by stripping types, and other tools work the same way. With the option on, the editor flags code that would fail there, before you run it.

**Q8. Why can a variable typed as a numeric enum hold `42`? How does C# compare?**
Numeric enums are assignable from `number` so that bitwise flag combinations (`Read | Write`) type-check. Since TypeScript 5.0, assigning an out-of-range literal (`const p: Priority = 7`) is an error, but a value typed `number` is still accepted, so `Priority[p]` can be `undefined`. C# is similar: `(Priority)42` is legal and `Enum.IsDefined` exists to check it. In both languages, validate enum values that come from outside the program.

**Q9. How do you list the members of an enum at runtime?**
For a string enum, `Object.values(TaskStatus)` gives the values and `Object.keys` the names. For a numeric enum both include the reverse mapping, so filter: `Object.keys(Priority).filter((k) => isNaN(Number(k)))` for the names. If you need the list often, an `as const` array is clearer: it is the list, and the type is derived from it.

**Q10. The Task API's C# `TaskItemStatus` enum appears in responses as `"InProgress"`. How do you type it in the Angular client?**
As `type TaskItemStatus = "Todo" | "InProgress" | "Done"`, backed by an `as const` array if the UI needs the list. The API's mapping profile calls `.ToString()`, so the wire values are the member names, and a union accepts the parsed JSON without casts. Do not model it as a numeric enum: the numbers never appear on the wire. If the backend switched to `System.Text.Json`'s default enum handling, it would send numbers, which is a contract change worth refusing; keep `JsonStringEnumConverter` or the explicit mapping.

**Q11. What is the difference between a string enum and an `as const` object with the same members?**
Both give `X.Member` access and a runtime object. The enum is its own nominal type and is non-erasable. The `as const` object is plain JavaScript; its type is derived with `(typeof X)[keyof typeof X]`, a union of string literals, so plain strings such as `"High"` are accepted and it works with type stripping. The object has no special features (no reverse mapping, no declaration merging), which is usually what you want.

### Senior (5+ years)

**Q12. Your team proposes banning `enum` in a large Angular codebase. Is it worth it, and how would you migrate?**
The benefits are real but moderate: no casts at API boundaries, no numeric-enum unsoundness, erasable code that runs under Node's type stripping and fast per-file tools, and a single idiom. The cost is churn across many files and some lost conveniences (reverse mapping, IDE rename of a value). Migrate by replacing each string enum with an `as const` object of the same name plus a same-named union type: most uses of `X.Member` keep compiling, and the remaining errors show where code depended on nominal typing. Keep numeric flag enums if they exist. Enforce it afterwards with `erasableSyntaxOnly` or a lint rule, otherwise new enums reappear. Recommendation: stop adding enums now, convert opportunistically when touching a file, and do a dedicated sweep only for enums that sit on API boundaries, where the casts hide real bugs.

**Q13. After switching a build to esbuild, values from a shared library's enum are `undefined` at runtime, or the build fails with an ambient const enum error. What is happening, and how do you fix it?**
The library's `.d.ts` files declare a `const enum`, and its JavaScript contains no object for it, because the library author relied on `tsc` inlining the values into consumers. esbuild (like `isolatedModules`) compiles each file alone, so it cannot inline values from another package's declarations; it emits a property read on an object that does not exist, or `tsc` reports `Cannot access ambient const enums when 'isolatedModules' is enabled.` Short term, replace the usages with literal values or a local `as const` object, or use the library's runtime export if it has one. Long term, ask the library to publish regular enums or `as const` objects (or build with `preserveConstEnums`). Recommendation: treat a `const enum` in a public `.d.ts` as a library bug, and turn on `isolatedModules` in your own libraries so you can never ship one.

**Q14. The backend team adds a `Blocked` member to `TaskItemStatus`. The Angular app was not updated, and a task list page starts throwing. How should the front end handle enum values that evolve on the server?**
Closed unions model what the client knows today, not what the server may send tomorrow. A `switch` with a `never` exhaustiveness check is great at compile time, but at runtime an unknown string falls through every case, and code that maps statuses to labels or icons returns `undefined`. Design for it: validate the field at the API boundary and map unknown values to an explicit fallback (`"Unknown"`) or reject the record with a logged warning; render a neutral badge instead of crashing; and generate the client types from the API's OpenAPI document so a new member becomes a compile error in the next build instead of a runtime surprise. On the backend, treat adding an enum member as a contract change that ships after the clients can handle it. Recommendation: exhaustive checks for compile-time completeness plus a runtime fallback at the boundary, with generated types to keep the union current.

**Q15. When is a numeric enum still the right choice?**
When the numbers themselves are the contract: bit flags combined with `|` and tested with `&`, a binary protocol or hardware register, or numeric codes defined by an external system. There the reverse mapping helps logging, and the `number` compatibility is what makes flag combinations type-check. Everywhere the values are labels (statuses, roles, priorities), strings are clearer on the wire and in logs. Recommendation: numeric enums only for flags and externally defined numeric codes, string literal unions for everything else.

> **Note:** Related questions answered elsewhere: [Basic types and type inference](../02-basic-types-and-inference/notes.md) (`as const` and literal types), [Unions, intersections and literal types](../05-unions-intersections-literals/notes.md) (exhaustiveness checks with `never`), [Classes](../08-classes/notes.md) (parameter properties under `erasableSyntaxOnly`), [Type operators](../10-type-operators/notes.md) (`keyof typeof`), [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md) (`isolatedModules` and other options), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (validating API values).

## References

- [TypeScript Handbook: Enums](https://www.typescriptlang.org/docs/handbook/enums.html)
- [TypeScript 5.0 release notes: enum overhaul](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html)
- [TypeScript 5.8 release notes: `--erasableSyntaxOnly`](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-8.html)
- [TSConfig reference: erasableSyntaxOnly](https://www.typescriptlang.org/tsconfig/#erasableSyntaxOnly)
- [TSConfig reference: isolatedModules](https://www.typescriptlang.org/tsconfig/#isolatedModules)
- [TSConfig reference: preserveConstEnums](https://www.typescriptlang.org/tsconfig/#preserveConstEnums)
- [Node.js: Modules: TypeScript](https://nodejs.org/api/typescript.html)
- [Microsoft Learn: Enumeration types (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/builtin-types/enum)
- [Microsoft Learn: How to customize property names and values with System.Text.Json (enums as strings)](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/customize-properties)
- [Angular API: ChangeDetectionStrategy](https://angular.dev/api/core/ChangeDetectionStrategy)
