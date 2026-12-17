# Type Narrowing

> TypeScript · Topic 6 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

A variable of a union type such as `string | number` can only use the members that every part of the union has. **Narrowing** is how TypeScript works out a more specific type inside a block: after `if (typeof id === "number")`, the compiler knows `id` is a `number` in that branch and a `string` after it. You don't write casts; you write the same runtime checks you would write in JavaScript, and the compiler follows them. This note covers the checks TypeScript understands (`typeof`, truthiness, equality, `in`, `instanceof`), the control-flow analysis behind them, and the two ways to teach the compiler your own checks: type guards (`x is T`) and assertion functions (`asserts x is T`). Unions themselves, discriminated unions and exhaustiveness checks with `never` are in [Unions, intersections and literal types](../05-unions-intersections-literals/notes.md).

## What Narrowing Is

Every variable has a **declared type** (what you wrote, or what was inferred at the declaration). At each point in the code the compiler also tracks a **narrowed type**: the declared type minus everything the checks so far have ruled out.

```ts
function formatId(id: string | number): string {
  // id: string | number
  if (typeof id === "number") {
    return id.toString().padStart(5, "0"); // id: number
  }
  return id.toUpperCase(); // id: string (the number case returned above)
}

formatId(42);    // → "00042"
formatId("t-7"); // → "T-7"
```

Without the check, the call does not compile:

```ts
function pad(value: string | number) {
  return value.toUpperCase();
  // ❌ Error: Property 'toUpperCase' does not exist on type 'string | number'.
  //      Property 'toUpperCase' does not exist on type 'number'.
}
```

Narrowing exists because TypeScript types are erased: there is no runtime type information to ask for. The only way to know what a value is at runtime is a JavaScript check (`typeof`, `instanceof`, comparing a property), so TypeScript reads those checks instead of inventing a separate casting syntax.

## Narrowing With Built-in Checks

### `typeof`

`typeof` returns one of eight strings. TypeScript narrows on each of them:

| `typeof x` returns | Narrows to | Watch out for |
| --- | --- | --- |
| `"string"` | `string` | |
| `"number"` | `number` | `NaN` is a `number` too |
| `"bigint"` | `bigint` | |
| `"boolean"` | `boolean` | |
| `"symbol"` | `symbol` | |
| `"undefined"` | `undefined` | |
| `"function"` | callable types | |
| `"object"` | objects, arrays **and `null`** | `typeof null === "object"` is a JavaScript bug kept for compatibility |

The `null` case is the classic trap, and the compiler catches it:

```ts
function len(x: string[] | null) {
  if (typeof x === "object") {
    return x.length;
    // ❌ Error: 'x' is possibly 'null'.
  }
  return 0;
}
```

Fix it with `if (x !== null)` or `if (Array.isArray(x))`. `Array.isArray` narrows too; on an `unknown` value it gives `any[]`, so check the elements as well.

### Truthiness

`if (x)`, `!x`, `&&` and `||` narrow by removing the falsy part of a type. The falsy values are `false`, `0`, `-0`, `0n`, `""`, `NaN`, `null` and `undefined`. That is useful for `string | undefined`, and dangerous for numbers and strings where `0` and `""` are valid values:

```ts
// ❌ 0 is a real count, but !count treats it like "no value"
function itemsLabelBad(count: number | undefined): string {
  if (!count) return "no count";
  return `${count} items`;
}

// ✅ Check exactly the value you want to exclude
function itemsLabelGood(count: number | undefined): string {
  if (count === undefined) return "no count";
  return `${count} items`; // count: number
}

itemsLabelBad(0);  // → "no count"
itemsLabelGood(0); // → "0 items"
```

Both versions compile. The compiler narrows correctly in both; the bug is in the runtime logic, so no type error will warn you.

### Equality

`===`, `!==`, `==` and `!=` narrow both sides. Comparing with a literal narrows to that literal, and `== null` is the one place where loose equality is idiomatic: it matches both `null` and `undefined`.

```ts
function dueLabel(dueDate: string | null | undefined): string {
  if (dueDate == null) return "no due date";
  return `due ${dueDate.slice(0, 10)}`; // dueDate: string
}

dueLabel(null);                   // → "no due date"
dueLabel("2026-12-31T00:00:00Z"); // → "due 2026-12-31"
```

Comparing two unions narrows both to what they have in common. If `a: string | number` and `b: string | boolean`, then inside `if (a === b)` both are `string`, because that is the only type they can share.

### The `in` operator

`"prop" in obj` narrows a union of object types to the members that have (or may have) that property. It is the natural check for JSON shapes, which have no class to test with `instanceof`. The Task API answers either with a task or, when validation fails, with `{ message, instance, traceId, errors }`:

```ts
interface TaskResponse {
  id: string;
  title: string;
  status: "Todo" | "InProgress" | "Done";
  dueDate: string | null;
}

interface ValidationFailure {
  message: string;
  traceId: string;
  errors: { field: string; errors: string[] }[];
}

function summarize(body: TaskResponse | ValidationFailure): string {
  if ("errors" in body) {
    return `invalid: ${body.errors.map((e) => e.field).join(", ")}`; // ValidationFailure
  }
  return `task ${body.title} (${body.status})`; // TaskResponse
}
// → "task Write notes (Todo)" or "invalid: Title"
```

Two rules to know:

- If a union member declares the property as **optional**, it stays in the true branch, because `in` can be true for it. With `Human { swim?(): void }` and `Fish { swim(): void }`, the branch `if ("swim" in a)` still has `a: Human | Fish`.
- On an `unknown` value already narrowed to `object`, `"id" in data` gives `object & Record<"id", unknown>`. You can read `data.id`, but it is `unknown` until you check it too. This is how you build a type guard step by step (see below).

### `instanceof`

`x instanceof C` narrows to `C`. It only works with things that exist at runtime: classes and constructor functions such as `Date`, `Error`, `Map`, or Angular's `HttpErrorResponse`. Interfaces and type aliases are erased, so they cannot be used:

```ts
interface Fish { swim(): void }
interface Bird { fly(): void }

function move(animal: Fish | Bird) {
  if (animal instanceof Fish) animal.swim();
  // ❌ Error: 'Fish' only refers to a type, but is being used as a value here.
}
```

Use `in`, a discriminant property, or a type guard for interfaces. `instanceof` also fails for objects created in another realm (an iframe, a Node `vm` context), which is why `Array.isArray` exists. A plain object parsed from JSON is never an instance of your class, even if it has the right shape.

## Control-Flow Analysis

The compiler does not look at a check in isolation. It follows every path through the function (**control-flow analysis**) and computes the type at each point.

### Early returns, assignments and the declared type

```ts
let id: string | number = "t-1";
typeof id; // id: string here (narrowed by the assignment)
id = 7;
typeof id; // id: number here

id = true;
// ❌ Error: Type 'boolean' is not assignable to type 'string | number'.
```

An assignment narrows to the assigned type, but it can never go outside the declared type. A `return`, `throw` or `continue` in one branch narrows everything after the `if`: that is why `formatId` above needs no `else`.

### Aliased conditions and `switch`

Since TypeScript 4.4, a check stored in a `const` still narrows. `switch (typeof x)` narrows each `case`, and since 5.3 `switch (true)` narrows each `case` condition:

```ts
function show(x: string | number) {
  const isText = typeof x === "string";
  if (isText) return x.toUpperCase(); // x: string
  return x.toFixed(2);                // x: number
}

function describe(x: unknown) {
  switch (true) {
    case typeof x === "string": return x.length;     // x: string
    case typeof x === "number": return x.toFixed(1); // x: number
  }
  return null;
}
```

Checking a **discriminant** property (`if (shape.kind === "circle")`) narrows the whole object, even after destructuring `const { kind } = shape`. That pattern, and making `switch` statements exhaustive with `never`, belongs to [Topic 5](../05-unions-intersections-literals/notes.md).

### Callbacks and closures

A callback can run later, after the variable has changed, so narrowing does not always carry into it:

```ts
function logFirst(items: string[]) {
  let current: string | undefined = items[0];
  if (current) {
    items.forEach(() => console.log(current.length));
    // ❌ Error: 'current' is possibly 'undefined'.
  }
  current = undefined; // a later assignment: the callback could see undefined
}
```

Without the last line it compiles: since TypeScript 5.4, narrowing is kept inside closures created after the **last assignment** to a `let`. `const` variables and parameters that are never reassigned always keep their narrowing. The fix is usually to copy the value into a `const` before the callback.

### Where control-flow analysis is unsound

Narrowing a **property** (`box.value`) is not undone by a function call, even if that call changes the property:

```ts
const box: { value: string | null } = { value: "a" };
function reset() { box.value = null; }

function read() {
  if (box.value !== null) {
    reset();
    return box.value.length; // compiles, then throws at runtime: value is null
  }
  return 0;
}
```

Throwing away every property narrowing after every call would make most code unusable, so the compiler accepts this gap on purpose. In real code it appears with shared mutable state (a service field changed by a method you call). Copy the property into a local `const` before calling anything.

## User-Defined Type Guards

When the built-in checks are not enough, write a function whose return type is a **type predicate**, `value is T`. A `true` result narrows the argument to `T`; `false` narrows it to "not `T`".

```ts
function isTaskResponse(value: unknown): value is TaskResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value && typeof value.id === "string" &&
    "title" in value && typeof value.title === "string" &&
    "status" in value &&
    (value.status === "Todo" || value.status === "InProgress" || value.status === "Done")
  );
}

const fromApi: unknown = JSON.parse('{"id":"t9","title":"Deploy","status":"Done","dueDate":null}');
if (isTaskResponse(fromApi)) {
  fromApi.title.toUpperCase(); // → "DEPLOY"  (fromApi: TaskResponse)
}
```

The compiler checks that `T` fits the parameter type (`function bad(x: string): x is number` gives `A type predicate's type must be assignable to its parameter's type.`), but it does **not** check that the body proves the claim. A guard that checks too little compiles and lies:

```ts
// ❌ Only checks id, but promises a whole TaskResponse
function isTaskLoose(value: unknown): value is TaskResponse {
  return typeof value === "object" && value !== null && "id" in value;
}

const partial: unknown = { id: 5 };
if (isTaskLoose(partial)) {
  typeof partial.title; // → "undefined", while the type says string
}
```

A type guard is an `as` cast with a runtime check attached: only as good as the check. For API responses with many fields, a schema library generates both the check and the type from one definition; that is [Topic 17](../17-runtime-validation-and-api-contracts/notes.md).

### Type guards and `filter`

`Array.prototype.filter` has an overload that accepts a type guard, so the result has the narrower element type. Since TypeScript 5.5 the compiler also **infers** a type predicate for simple arrow functions such as `x => x !== undefined`:

```ts
const maybeIds = ["t1", undefined, "t3"];

const ids = maybeIds.filter((x) => x !== undefined); // string[]
const viaBoolean = maybeIds.filter(Boolean);         // (string | undefined)[]
```

`filter(Boolean)` removes `undefined` at runtime but not from the type, and `x => !!x` does not infer a predicate either: a truthiness check would also drop `""`, so "false" does not mean "undefined". Write the explicit comparison, or an explicit guard `(x): x is string => x !== undefined`.

## Assertion Functions

An **assertion function** throws when a condition is false and otherwise narrows the rest of the scope. There are two forms:

```ts
// asserts value is T: narrows the argument
function assertDefined<T>(value: T, name: string): asserts value is NonNullable<T> {
  if (value === undefined || value === null) {
    throw new Error(`${name} is required`);
  }
}

// asserts condition: narrows whatever the condition proves
function assert(condition: unknown, message?: string): asserts condition {
  if (!condition) throw new Error(message);
}

function requireDueDate(task: TaskResponse): string {
  assertDefined(task.dueDate, "dueDate");
  return task.dueDate.slice(0, 4); // dueDate: string from here on
}
// requireDueDate on a task without a due date → throws "dueDate is required"
```

| | Type guard `x is T` | Assertion `asserts x is T` |
| --- | --- | --- |
| Returns | `boolean` | `void` (throws on failure) |
| Narrows | Inside the `if` | Everything after the call |
| Use when | Both outcomes are normal (is this a task or an error?) | Failure is a bug or bad input you refuse to handle |

One rule surprises people: the compiler must know a function is an assertion **before** it analyses the call, so it must be declared with an explicit type. An arrow function stored in an un-annotated `const` does not count:

```ts
const assertString = (v: unknown): asserts v is string => {
  if (typeof v !== "string") throw new Error("not a string");
};

function use(v: unknown) {
  assertString(v);
  // ❌ Error: Assertions require every name in the call target to be declared with an explicit type annotation.
  return v.length;
}
```

Use a `function` declaration, or annotate the constant: `const assertString: (v: unknown) => asserts v is string = ...`.

## Comparison With C# Pattern Matching

| TypeScript | C# | Difference |
| --- | --- | --- |
| `typeof x === "string"` | `x is string s` | C# asks the runtime for the real type; TypeScript checks a JavaScript value |
| `x instanceof HttpErrorResponse` | `ex is HttpRequestException` | Same idea; only classes exist at runtime in TypeScript |
| `"errors" in body` | No equivalent | C# types are nominal, so you test the type, not its properties |
| `if (x.kind === "circle")` | `switch` with type or property patterns | TypeScript narrows on a literal property value (see Topic 5) |
| `x == null` / `x != null` | `x is null` / `x is not null` | Both feed flow analysis of nullability |
| Type guard `value is T` | `bool TryParse(..., out T)`, `[NotNullWhen(true)]` | Both tell the compiler what a `true` result proves |
| Assertion `asserts value` | `ArgumentNullException.ThrowIfNull(x)` (its parameter is marked `[NotNull]`) | Both narrow the code after the call |

The C# nullable flow analysis (`string?` becoming `string` after `if (s is null) return;`) is the closest match: same idea, applied to every type instead of only to `null`. The important difference: a C# `is` check is answered by the runtime, so it cannot lie. A TypeScript type guard is answered by your own code.

## Common Mistakes

- **Using truthiness for numbers and strings.** `if (!count)` also rejects `0`, and `if (name)` rejects `""`. Compare with `undefined` or `null` explicitly.
- **Forgetting that `typeof null === "object"`.** Add `x !== null` to every `typeof x === "object"` check.
- **Using `instanceof` with an interface or a JSON object.** Interfaces don't exist at runtime, and `JSON.parse` never creates class instances. Use `in`, a discriminant or a type guard.
- **Writing a type guard that checks less than it promises.** The compiler trusts the predicate; a guard that only checks `id` lets `title: undefined` through as a `string`.
- **Expecting `filter(Boolean)` to remove `undefined` from the type.** Write `filter((x) => x !== undefined)`.
- **Trusting a narrowed property across a function call.** The compiler keeps `box.value` narrowed even if the call sets it to `null`. Copy it to a local `const` first.
- **Assertion functions as un-annotated arrow constants.** They fail with "Assertions require every name in the call target to be declared with an explicit type annotation."
- **Reaching for `as` instead of narrowing.** `value as TaskResponse` removes the error and the safety; a check keeps both.

## Key Takeaways

- Narrowing turns a wide declared type into a specific type inside a branch, using ordinary JavaScript checks.
- `typeof` for primitives (watch `null`), `===` / `== null` for literals and null, `in` for object shapes, `instanceof` for classes, `Array.isArray` for arrays.
- Control-flow analysis follows returns, throws and assignments; narrowing survives into closures only when the variable is not reassigned afterwards.
- Property narrowing is not reset by function calls: a deliberate unsound spot.
- A type guard (`x is T`) narrows inside an `if`; an assertion function (`asserts x is T`) narrows everything after the call. The compiler trusts both bodies without checking them.
- C# `is` asks the runtime; TypeScript narrowing asks your code, so the quality of your checks is the quality of your types.

## Interview Questions

### Junior (0–1 year)

**Q1. What is type narrowing in TypeScript?**
Narrowing is the compiler refining a variable's type inside a block based on a runtime check. A parameter declared as `string | number` is a `number` inside `if (typeof x === "number")` and a `string` after that branch returns. You write normal JavaScript checks; the compiler follows them with control-flow analysis, so no cast is needed.

**Q2. Which checks does TypeScript use to narrow a type?**
`typeof` (for primitives and functions), truthiness (`if (x)`, `&&`, `||`), equality (`===`, `!==`, `==`, `!=`, including `== null`), the `in` operator (for object shapes), `instanceof` (for classes), `Array.isArray`, assignments, discriminant property checks, user-defined type guards (`x is T`) and assertion functions (`asserts x`).

**Q3. Why doesn't `typeof x === "object"` rule out `null`?**
Because `typeof null` returns `"object"`. This is a bug from the first version of JavaScript that cannot be fixed without breaking the web. TypeScript models it correctly: after `typeof x === "object"`, a `string[] | null` is still possibly `null`, and using it gives `'x' is possibly 'null'.` Add `x !== null`.

**Q4. Why can't you write `value instanceof MyInterface`?**
`instanceof` is a runtime operator that walks the prototype chain looking for a constructor's `prototype`. Interfaces and type aliases are erased during compilation, so there is nothing to compare against; the compiler reports `'MyInterface' only refers to a type, but is being used as a value here.` Use `in`, a discriminant property or a type guard instead.

**Q5. What is wrong with `if (!count) return;` when `count` is `number | undefined`?**
It narrows the type correctly, but it also returns when `count` is `0`, because `0` is falsy (as are `""`, `NaN` and `0n`). The compiler cannot warn you, since the logic error is at runtime. Write `if (count === undefined) return;` to exclude only the missing value.

**Q6. What does `x == null` check, and why is it acceptable when `==` is usually avoided?**
Loose equality with `null` is true for exactly two values: `null` and `undefined`. That is the common "no value" check, and TypeScript narrows `x` to exclude both. Most style guides (and ESLint's `eqeqeq` rule with its `null: "ignore"` option) allow this one use of `==`. Everywhere else, use `===`.

### Mid-level (2–4 years)

**Q7. What is a user-defined type guard, and what is its main risk?**
A function whose return type is a type predicate, such as `function isTask(v: unknown): v is TaskResponse`. When it returns `true`, the argument is narrowed to `TaskResponse` at the call site. The risk is that the compiler only checks that `TaskResponse` fits the parameter type; it never checks that the body proves the claim. A guard that tests only `"id" in v` still narrows to a full `TaskResponse`, and the missing fields show up as `undefined` at runtime. Keep guards next to the type, test them, or generate them with a schema library.

**Q8. What is the difference between a type guard and an assertion function?**
A type guard returns a boolean and narrows inside the `if` it is used in; both outcomes are normal. An assertion function (`asserts value is T` or `asserts condition`) returns `void`, throws when the check fails, and narrows every statement after the call. Use guards to branch (task or validation error?) and assertions for invariants where failure means a bug or bad input (a required config value, a test precondition). Assertion functions must be called through a name with an explicit type, otherwise the compiler reports `Assertions require every name in the call target to be declared with an explicit type annotation.`

**Q9. Why does `items.filter(Boolean)` leave `undefined` in the array type, and how do you fix it?**
`Boolean` is typed as a function returning `boolean`, not as a type predicate, so `filter` uses its ordinary overload and keeps the element type. Since TypeScript 5.5 the compiler infers a predicate for simple arrows such as `x => x !== undefined`, so `items.filter((x) => x !== undefined)` gives `string[]`. It does not infer one for `x => !!x`, because a `false` result would not prove the value is `undefined` (it could be `""`). For older compilers, write the guard explicitly: `(x): x is string => x !== undefined`.

**Q10. Why does this fail to compile, and how do you fix it?**

```ts
function logFirst(items: string[]) {
  let current: string | undefined = items[0];
  if (current) {
    items.forEach(() => console.log(current.length));
  }
  current = undefined;
}
```

The callback might run at a time when `current` has been reassigned, and there is a later assignment in the function, so the compiler drops the narrowing inside the closure: `'current' is possibly 'undefined'.` Since TypeScript 5.4 narrowing is kept in closures created after the last assignment, so removing the last line also fixes it. The usual fix is to copy the narrowed value into a `const` (`const value = current;`) and use that in the callback.

**Q11. When does `"prop" in obj` fail to narrow a union?**
When more than one member of the union may have the property. If one interface declares `swim?: () => void` (optional) and another `swim: () => void`, both stay in the true branch, because the optional one can have the property too. It also does not check the property's value or type: `"errors" in body` is true for `{ errors: undefined }`. Use a required discriminant property (`kind`, `type`) for unions you design yourself.

**Q12. Can a narrowed type be wrong at runtime even without `any` or `as`? Give an example.**
Yes. Narrowing of a property is not reset by function calls: after `if (box.value !== null)`, a call to `reset()` that sets `box.value = null` does not undo the narrowing, so `box.value.length` compiles and throws. Other sources are lying type guards and index access without `noUncheckedIndexedAccess` (`arr[10]` is typed as the element type even when it is `undefined`). Copying a property into a local `const` before calling other code avoids the first one.

**Q13. How do you narrow an `unknown` JSON value to a usable object, step by step?**
Check `typeof value === "object" && value !== null` to get `object`, then `"id" in value` to get `object & Record<"id", unknown>`, then check the property itself (`typeof value.id === "string"`). Each step narrows a little further, and wrapping the chain in a type guard function makes it reusable. Past a handful of fields, a schema library is less error-prone than hand-written chains; see [Topic 17](../17-runtime-validation-and-api-contracts/notes.md).

### Senior (5+ years)

**Q14. A codebase has dozens of hand-written type guards for API responses, and they keep drifting from the ASP.NET Core DTOs. What are the options and trade-offs?**
Hand-written guards cost nothing at runtime beyond the checks, but each one is a second definition of the type that nobody keeps in sync: when the backend adds a required field, the type changes and the guard silently does not. Options: (1) keep guards but test each against recorded API responses, which catches drift late and needs discipline; (2) a schema library (Zod, Valibot) that defines the check once and infers the type from it, so they cannot disagree, at the cost of a dependency and some bundle size; (3) types generated from the API's OpenAPI document plus validation at the boundary, which also catches backend changes at build time. Recommendation: generate types from the OpenAPI document, validate untrusted responses at one boundary layer with schemas, and keep hand-written guards for small internal unions only.

**Q15. Production logs show `Cannot read properties of undefined (reading 'toUpperCase')` on a value the compiler typed as `string`. How do you find out why?**
The type was wrong at runtime, so look for the places where the compiler was told something instead of checking it. In order of likelihood: an `as` cast or a generic like `http.get<Task>()` on data the server shaped differently (a renamed or nullable field); a type guard that checks fewer fields than it promises; `any` flowing in from a library or `JSON.parse`; an index access such as `items[0]` without `noUncheckedIndexedAccess`; a narrowed property invalidated by a call. Reproduce with the real payload from the logs or the network tab, then follow the value back to the point where it entered the typed world. Recommendation: fix the specific boundary, then make the class of bug harder: turn on `noUncheckedIndexedAccess`, lint against `as` and `any` (`@typescript-eslint/no-unsafe-*`), and validate API responses at runtime.

**Q16. When would you design an API around assertion functions, and when around returned results or type guards?**
Assertion functions are good for invariants: things that cannot be false unless there is a bug or a misconfiguration, such as a required environment value at startup, an element that the template guarantees, or test preconditions. They keep the main path flat. They are a poor fit for expected failures such as a 404 or invalid user input, because throwing hides the failure from the type signature, and every caller has to remember a `try`. There, return a discriminated union (`{ ok: true; value } | { ok: false; error }`) or use a type guard and branch, the same split the Task API makes between `Result<T>` for expected outcomes and `GlobalExceptionMiddleware` for unexpected ones. Recommendation: assertions for invariants and startup checks, results or guards for anything a user or the network can cause.

> **Note:** Related questions answered elsewhere: [Unions, intersections and literal types](../05-unions-intersections-literals/notes.md) (discriminated unions, exhaustiveness checks with `never`), [Async code and resource management](../14-async-and-resource-management/notes.md) (`unknown` in `catch`), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (schema libraries), [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md) (`noUncheckedIndexedAccess`).

## References

- [TypeScript Handbook: Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [TypeScript 4.4 release notes: control-flow analysis of aliased conditions](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-4.html)
- [TypeScript 5.4 release notes: preserved narrowing in closures](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-4.html)
- [TypeScript 5.5 release notes: inferred type predicates](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-5.html)
- [TypeScript 3.7 release notes: assertion functions](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-7.html)
- [MDN: typeof](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/typeof)
- [MDN: in](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/in)
- [MDN: instanceof](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/instanceof)
- [Microsoft Learn: Pattern matching (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/fundamentals/functional/pattern-matching)
- [Microsoft Learn: Attributes for null-state static analysis (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/attributes/nullable-analysis)
