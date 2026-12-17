# Basic Types and Type Inference

> TypeScript · Topic 2 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

TypeScript's basic types describe the values JavaScript already has: strings, numbers, booleans, `bigint`, symbols, `null`, `undefined`, arrays and objects. On top of those it adds types that exist only for the compiler: `any`, `unknown`, `never`, `void`, tuples and literal types. Most of the time you don't write these types at all, because the compiler **infers** them from the code. This note covers the primitive types and why there is only one `number`, `null` and `undefined` under strict mode, arrays and tuples, the four special types (with `any` and `unknown` compared to C#'s `dynamic` and `object`), how inference works, and literal types with `as const`. The JavaScript side of these values is in [Data types, var/let/const](../../../Phase3-FrontEnd/03-javascript/02-types-variables-hoisting/notes.md).

## Type annotations

A **type annotation** is `: Type` after a variable, parameter or return position. It tells the compiler what the value is allowed to be:

```ts
let title: string = "Write notes";
let done: boolean = false;
let estimate: number = 2.5;

title = 42;
// ❌ Error: Type 'number' is not assignable to type 'string'.
```

The annotation is checked at compile time and erased at runtime ([Topic 1](../01-why-typescript-and-setup/notes.md)). In practice you annotate function parameters and let inference handle most local variables (see "Type inference" below).

## Primitive types

| TypeScript type | Example value | `typeof` at runtime | Closest C# type |
| --- | --- | --- | --- |
| `string` | `"text"`, `` `Hi ${name}` `` | `"string"` | `string` |
| `number` | `42`, `3.14`, `NaN`, `Infinity` | `"number"` | `double` (and every other numeric type) |
| `boolean` | `true`, `false` | `"boolean"` | `bool` |
| `bigint` | `10n`, `BigInt("9007199254740993")` | `"bigint"` | `System.Numerics.BigInteger` |
| `symbol` | `Symbol("id")` | `"symbol"` | No equivalent |
| `undefined` | `undefined` | `"undefined"` | No equivalent (an unassigned value) |
| `null` | `null` | `"object"` (a historical bug) | `null` |

Demo line 3 prints `typeof` for each kind of value:

```ts
const samples: unknown[] = ["text", 42, true, 10n, Symbol("id"), undefined, null, [1, 2], { a: 1 }];
console.log("3. typeof:", samples.map((value) => typeof value).join(", "));
// → 3. typeof: string, number, boolean, bigint, symbol, undefined, object, object, object
```

Always use the lowercase names. `String`, `Number` and `Boolean` (capitalised) are the JavaScript wrapper objects, not the primitives:

```ts
let wrapper: String = "x";
let lower: string = wrapper;
// ❌ Error: Type 'String' is not assignable to type 'string'.
//   'string' is a primitive, but 'String' is a wrapper object. Prefer using 'string' when possible.
```

### One `number` type

JavaScript has a single numeric type: a 64-bit IEEE 754 floating-point value, the same format as C#'s `double`. There is no `int`, `long`, `float` or `decimal`. Integers are just numbers without a fractional part, and they are exact only up to `Number.MAX_SAFE_INTEGER` (2^53 − 1).

```ts
console.log("1. 0.1 + 0.2 =", 0.1 + 0.2);
// → 1. 0.1 + 0.2 = 0.30000000000000004
console.log("   7 / 2 =", 7 / 2, "| Math.trunc(7 / 2) =", Math.trunc(7 / 2));
// →    7 / 2 = 3.5 | Math.trunc(7 / 2) = 3
console.log("   MAX_SAFE_INTEGER =", Number.MAX_SAFE_INTEGER);
// →    MAX_SAFE_INTEGER = 9007199254740991
console.log("   2 ** 53 + 1 =", 2 ** 53 + 1, "(the + 1 is lost)");
// →    2 ** 53 + 1 = 9007199254740992 (the + 1 is lost)
```

| C# habit | TypeScript reality |
| --- | --- |
| `7 / 2` is `3` for `int` | `7 / 2` is `3.5`. Use `Math.trunc` or `Math.floor` for integer division |
| `decimal` for money | No decimal type. Store money as integer minor units (cents), or use a decimal library |
| `long` IDs | Exact only up to 2^53 − 1. Larger IDs must travel as strings (or be handled as `bigint`) |
| Overflow wraps or throws | Large values lose precision, and division by zero gives `Infinity` |
| `int.TryParse` | `Number("42")` gives `42`, `Number("abc")` gives `NaN`; check with `Number.isNaN` or `Number.isInteger` |

This matters for the JSON your ASP.NET Core API returns. `JSON.parse` turns every JSON number into a `number`:

```ts
JSON.parse('{"id": 9007199254740993}').id;   // → 9007199254740992 (silently wrong)
```

### `bigint`

`bigint` holds whole numbers of any size. Literals end in `n`. It never mixes with `number`: the compiler rejects it, and so does the runtime:

```ts
const big: bigint = 2n ** 53n + 1n;
console.log("2. bigint:", big, "| as string:", big.toString());
// → 2. bigint: 9007199254740993n | as string: 9007199254740993

const count: number = 3;
console.log(big + count);
// ❌ Error: Operator '+' cannot be applied to types 'bigint' and 'number'.
// At runtime: TypeError, "Cannot mix BigInt and other types, use explicit conversions"

console.log("   big + BigInt(count) =", big + BigInt(count));
// →    big + BigInt(count) = 9007199254740996n
```

`JSON.stringify` cannot serialize it (`TypeError: Do not know how to serialize a BigInt`), so `bigint` is rarely used for API data; IDs that may exceed 2^53 are usually sent as strings. `bigint` literals need `target` ES2020 or later.

### `symbol`

A `symbol` is a unique value, mostly used as an object key that cannot clash with other keys. Two symbols are never equal, even with the same description, and the compiler knows it:

```ts
const sym1 = Symbol("id");
const sym2 = Symbol("id");
console.log(sym1 === sym2);
// ❌ Error: This comparison appears to be unintentional because the types 'typeof sym1' and 'typeof sym2' have no overlap.
```

You will meet symbols mostly through `Symbol.iterator`; see [Symbols, iterators and generators](../../../Phase3-FrontEnd/03-javascript/13-symbols-iterators-generators/notes.md).

## `null` and `undefined`

JavaScript has two "no value" values: `undefined` (never assigned, missing property, missing argument) and `null` (deliberately empty). With `strict` on (which includes `strictNullChecks`), neither belongs to any other type. You must say when a value can be missing, exactly like nullable reference types in C# with `<Nullable>enable</Nullable>`:

```ts
let name: string = null;
// ❌ Error: Type 'null' is not assignable to type 'string'.

function findTitle(id: number): string | null {
  return id === 1 ? "Write notes" : null;
}

const found = findTitle(2);
console.log(found.length);
// ❌ Error: 'found' is possibly 'null'.

console.log(found?.length ?? 0);   // → 0   (optional chaining, then a default)
if (found !== null) {
  console.log(found.length);       // fine: the check narrowed string | null to string
}
```

| C# (nullable enabled) | TypeScript (strict) |
| --- | --- |
| `string?` | `string \| null` or `string \| undefined` |
| `x?.Length` | `x?.length` |
| `x ?? "default"` | `x ?? "default"` |
| `x!` (null-forgiving) | `x!` (non-null assertion, also unchecked) |
| Warning CS8602 | Error TS18047 / TS18048 |

The checks that turn `string | null` into `string` are [type narrowing](../06-type-narrowing/notes.md). Which of the two "empty" values to use in your own code is covered in [TypeScript for C# developers](../18-typescript-for-csharp-developers/notes.md).

## Arrays and tuples

An array type is written `T[]` or `Array<T>`; the two are identical. `readonly T[]` (or `ReadonlyArray<T>`) removes the methods that change the array:

```ts
const tags: string[] = ["api", "urgent"];
const scores: Array<number> = [90, 75];
const mixed: (string | number)[] = [1, "two"];   // parentheses matter: string | number[] is different

const frozen: readonly string[] = ["a"];
frozen.push("b");
// ❌ Error: Property 'push' does not exist on type 'readonly string[]'.
```

A **tuple** is an array with a fixed length and a known type at each position, like a C# `(string Name, int Age)` value tuple. At runtime it is an ordinary array:

```ts
const entry: [name: string, age: number] = ["Asha", 31];   // labels are documentation only
const [entryName, entryAge] = entry;
console.log("4. arrays:", tags, scores, "| tuple:", entryName, entryAge, "| length:", entry.length);
// → 4. arrays: [ 'api', 'urgent' ] [ 90, 75 ] | tuple: Asha 31 | length: 2

const pair: [string, number] = ["a", 1];
console.log(pair[2]);
// ❌ Error: Tuple type '[string, number]' of length '2' has no element at index '2'.

const point: [number, number] = [1, 2, 3];
// ❌ Error: Type '[number, number, number]' is not assignable to type '[number, number]'.
//   Source has 3 element(s) but target allows only 2.
```

Tuples can have optional elements (`[number, number?]`) and a rest element (`[string, ...number[]]`). Use them for short, positional data such as the `[value, setValue]` pairs some APIs return. For anything with more than two or three fields, an object with named properties is clearer.

## The special types: `any`, `unknown`, `never`, `void`

| Type | Meaning | What you can do with it | Use it for |
| --- | --- | --- | --- |
| `any` | "Don't check this" | Anything; every operation compiles | Almost never; temporary migration code |
| `unknown` | "Some value, not checked yet" | Nothing until you narrow it | Values from outside: `JSON.parse`, `catch`, user input |
| `never` | "This cannot happen" | Nothing; no value has this type | Functions that always throw, impossible branches |
| `void` | "Returns nothing useful" | Ignore it | Return type of functions with no `return` value |

### `any`: checking switched off

A value of type `any` can be used in any way, and the compiler reports nothing. It is also contagious: properties of an `any`, and results of calling it, are `any` too, so one `any` can switch off checking far from where it started.

```ts
const anything: any = "hello";
try {
  anything.toFixed(2);   // compiles
} catch (err) {
  console.log("5. any:", (err as Error).message);
}
// → 5. any: anything.toFixed is not a function
```

With `strict` on, the compiler refuses to *infer* `any` silently (`noImplicitAny`); you only get it by writing it, or from untyped libraries and `JSON.parse`.

### `unknown`: the safe top type

`unknown` also accepts any value, but you cannot use it until you prove what it is:

```ts
const parsed: unknown = JSON.parse('{"id": 7}');
parsed.id;
// ❌ Error: 'parsed' is of type 'unknown'.

function describe(value: unknown): string {
  if (typeof value === "string") return `string of length ${value.length}`;
  if (typeof value === "number") return `number ${value.toFixed(1)}`;
  if (Array.isArray(value)) return `array of ${value.length}`;
  return "something else";
}
console.log("6. unknown:", describe("hi"), "|", describe(3), "|", describe([1, 2, 3]), "|", describe(parsed));
// → 6. unknown: string of length 2 | number 3.0 | array of 3 | something else
```

### Compared with C# `dynamic` and `object`

| | C# `dynamic` | TypeScript `any` | C# `object` | TypeScript `unknown` |
| --- | --- | --- | --- | --- |
| Accepts any value | Yes | Yes | Yes | Yes |
| Member access compiles without a check | Yes | Yes | No | No |
| Checked at runtime | Yes: the runtime binder throws `RuntimeBinderException` | No: JavaScript just runs, giving `undefined` or a `TypeError` later | Casts are checked (`InvalidCastException`) | Your `typeof`/`in` checks are the only checks |
| How to get a usable type | Not needed | Not needed | `is`, `as`, pattern matching, cast | Narrowing (`typeof`, `instanceof`, `in`, type guards) |

Two differences matter. First, `dynamic` is late-bound but still type-safe at runtime, while `any` has no safety net at all: `anything.titel` is simply `undefined`. Second, the TypeScript `as` keyword is **not a cast**. `parsed as Task` only tells the compiler to trust you; nothing is checked at runtime, unlike `(Task)obj` in C#. Prefer `unknown` plus a real check over `any` or `as`.

### `void` and `never`

`void` is the return type of a function that does not return a value. Calling it gives `undefined`. `never` is the return type of a function that cannot return at all, because it always throws or loops forever:

```ts
function log(message: string): void {
  console.log("7. void:", message);
}
function fail(message: string): never {
  throw new Error(message);
}

const logged = log("returns undefined");
// → 7. void: returns undefined
console.log("   value of a void call:", logged);
// →    value of a void call: undefined
```

`never` is the empty type: no value can be assigned to it (`const x: never = 1` gives `Type '1' is not assignable to type 'never'.`). That property is what makes exhaustiveness checks work in [Unions and literal types](../05-unions-intersections-literals/notes.md). How `void` behaves in callback types is in [Functions](../03-functions/notes.md).

## Type inference

**Type inference** means the compiler works out a type from the code, so you don't have to write it. It is like C#'s `var`, but it applies in more places: variables, return types, array elements and callback parameters.

```ts
let count = 5;                          // number
const nums = [1, 2, 3];                 // number[]
const mixed = [1, "a", null];           // (string | number | null)[]
const point = { x: 1, y: 2 };           // { x: number; y: number }
function add(a: number, b: number) {    // return type inferred: number
  return a + b;
}
const words = ["a", "b"].map((w) => w.toUpperCase());   // w: string, result: string[]
let maybe = Math.random() > 0.5 ? "a" : null;            // string | null
```

The last-but-one line is **contextual typing**: `map` on a `string[]` expects a callback that takes a `string`, so `w` gets that type without an annotation. It is the reason callbacks in Angular and RxJS code rarely need annotations.

As with `var`, the type is fixed once inferred:

```ts
let count = 5;
count = "five";
// ❌ Error: Type 'string' is not assignable to type 'number'.
```

### When to annotate anyway

| Situation | Why annotate |
| --- | --- |
| Function parameters | They cannot be inferred; without a type they are an implicit `any` (an error under `strict`) |
| Return types of exported functions | Documents the contract and catches a wrong `return` inside the function, not at every caller |
| Empty arrays and variables declared without a value | `const ids = []` gives `never[]` or an implicit `any[]` error; write `const ids: number[] = []` |
| Values from `JSON.parse`, `fetch`, storage | They are `any`; give them `unknown` and check, or a declared type at a validated boundary |
| When the inferred type is wider than you mean | `let method = "GET"` is `string`; annotate `"GET" \| "POST"` if only those are valid |

Do not annotate what is obvious (`const count: number = 5`): it adds noise and the compiler already knows.

## Literal types and `as const`

A **literal type** is a type with exactly one value: `"GET"`, `42`, `true`. On their own they look odd, but unions of them are one of TypeScript's most used tools ([Topic 5](../05-unions-intersections-literals/notes.md)):

```ts
let direction: "up" | "down" = "up";
direction = "left";
// ❌ Error: Type '"left"' is not assignable to type '"up" | "down"'.
```

### Widening: `let` vs `const`

Inference picks a literal type only when the value cannot change. A `const` primitive keeps its literal type; a `let` (and an object property, which can be reassigned) is **widened** to the general type:

```ts
let method = "GET";          // string      (can be reassigned to any string)
const fixedMethod = "GET";   // "GET"       (can never change)
const options = { method: "GET", retries: 3 };   // { method: string; retries: number }
```

Widening causes a classic error when an object literal is passed on to something that expects a literal union (demo section 9):

```ts
function send(httpMethod: "GET" | "POST", url: string): string {
  return `${httpMethod} ${url}`;
}

const loose = { method: "GET", url: "/api/tasks" };
send(loose.method, loose.url);
// ❌ Error: Argument of type 'string' is not assignable to parameter of type '"GET" | "POST"'.
```

### `as const`

`as const` (a **const assertion**) tells the compiler to infer the narrowest type: every literal keeps its literal type, objects get `readonly` properties and arrays become `readonly` tuples. It is erased at runtime and changes no values:

```ts
const exact = { method: "GET", url: "/api/tasks" } as const;
// { readonly method: "GET"; readonly url: "/api/tasks" }
console.log("9. as const:", send(exact.method, exact.url));
// → 9. as const: GET /api/tasks
```

Its most useful form defines a list of allowed values once and derives the union type from it, so the runtime array and the type cannot drift apart:

```ts
const statuses = ["Todo", "InProgress", "Done"] as const;   // readonly ["Todo", "InProgress", "Done"]
type TaskStatus = (typeof statuses)[number];                // "Todo" | "InProgress" | "Done"

const current: TaskStatus = "InProgress";
console.log("   statuses:", statuses.join(" | "), "| current:", current);
// →    statuses: Todo | InProgress | Done | current: InProgress
```

The values match the Task API's `TaskItemStatus` enum, which the API sends as strings. `typeof statuses` and `[number]` are type operators explained in [Type operators](../10-type-operators/notes.md); `as const` objects as an enum replacement are in [Enums and alternatives](../07-enums-and-alternatives/notes.md).

> **Note:** `as const` only affects types. It does not freeze the object at runtime; use `Object.freeze` for that ([Objects](../../../Phase3-FrontEnd/03-javascript/09-objects-and-enums/notes.md)).

## Mapping C# DTO types to TypeScript

What `System.Text.Json` sends, with default settings, and the TypeScript type that describes it:

| C# property type | JSON value | TypeScript type |
| --- | --- | --- |
| `int`, `long`, `double`, `decimal` | number | `number` (watch `long` above 2^53 and `decimal` precision) |
| `bool` | `true` / `false` | `boolean` |
| `string`, `Guid` | string | `string` |
| `DateTime`, `DateTimeOffset`, `DateOnly` | ISO 8601 string | `string` (convert with `new Date(...)` when needed) |
| `enum` | number by default; string with `JsonStringEnumConverter` | `number` or a string literal union |
| `string?`, `int?` | value or `null` | `string \| null`, `number \| null` |
| `List<T>`, `T[]`, `IEnumerable<T>` | array | `T[]` |
| `byte[]` | base64 string | `string` |

A `DateTime` arrives as a string, not a `Date`. Declaring it as `Date` compiles (nothing checks it) and then fails when you call a `Date` method on it.

## Common Mistakes

- **Using `String`, `Number`, `Boolean`** instead of the lowercase primitives. The capitalised names are wrapper objects.
- **Assuming integer arithmetic.** `7 / 2` is `3.5`, and `0.1 + 0.2` is not `0.3`. Don't do money in floating point.
- **Parsing large `long` IDs as `number`.** Anything above 2^53 − 1 silently changes. Send such IDs as strings.
- **Reaching for `any`** to make an error go away. It spreads and hides real bugs. Use `unknown` and check the value.
- **Treating `as` as a cast.** `value as Task` checks nothing at runtime. A wrong assertion fails later, somewhere else.
- **Writing `string | number[]`** when you mean `(string | number)[]`.
- **Declaring empty arrays without a type** (`const ids = []`), which gives `never[]` or an implicit `any[]`.
- **Expecting `as const` to freeze an object.** It is compile-time only.
- **Typing API dates as `Date`.** JSON has no date type; they arrive as strings.

## Key Takeaways

- The primitives are `string`, `number`, `boolean`, `bigint`, `symbol`, `null` and `undefined`; always use the lowercase names.
- There is one `number` type, a double. Integers are exact only up to 2^53 − 1; `bigint` covers larger whole numbers but does not mix with `number` or JSON.
- With `strict`, `null` and `undefined` must be part of a type explicitly (`string | null`), like C# nullable reference types.
- `any` turns checking off and is worse than C# `dynamic`, because nothing checks at runtime. `unknown` is the safe choice: narrow it before use.
- `void` means "returns nothing useful"; `never` means "cannot happen" and has no values.
- Inference covers most local variables, return types and callback parameters. Annotate parameters, exported return types and empty values.
- `let` and object properties widen literals to their general type; `const` and `as const` keep the literal types.

## Interview Questions

### Junior (0–1 year)

**Q1. What are the primitive types in TypeScript?**

`string`, `number`, `boolean`, `bigint`, `symbol`, `null` and `undefined`, matching JavaScript's primitive values. They are written in lowercase; `String`, `Number` and `Boolean` are the wrapper object types and should not be used as annotations. Arrays, tuples and object types are built on top of these.

**Q2. TypeScript has only one `number` type. What does that mean for a C# developer?**

There is no `int`, `long`, `float` or `decimal`: every number is a 64-bit floating-point value like C#'s `double`. So `7 / 2` is `3.5`, `0.1 + 0.2` is `0.30000000000000004`, and integers are exact only up to `Number.MAX_SAFE_INTEGER` (2^53 − 1). Money should be stored as integer cents or handled with a decimal library, and large `long` IDs from an API should be sent as strings. `bigint` exists for arbitrary-size whole numbers, but it does not mix with `number`.

**Q3. What is the difference between `null` and `undefined` in a TypeScript type?**

They are separate types with separate values. `undefined` means "not assigned" (a missing property, a missing argument, a variable with no value); `null` means "deliberately empty". With `strictNullChecks` (part of `strict`), neither can be assigned to `string` or any other type unless the type says so, for example `string | null` or an optional property `title?: string`, which allows `undefined`.

**Q4. What is the difference between `any` and `unknown`?**

Both accept any value. `any` also allows any operation on the value, so the compiler stops checking it and the mistakes appear at runtime. `unknown` allows nothing until you narrow it with a check such as `typeof value === "string"`. Use `unknown` for data whose type you don't know yet (`JSON.parse` results, `catch` variables, user input) and avoid `any`.

**Q5. How do you type an array and a tuple?**

An array of one element type is `string[]` or `Array<string>`; a read-only one is `readonly string[]`. A tuple fixes the length and the type at each position: `[string, number]`, optionally with labels (`[name: string, age: number]`), optional elements (`[number, number?]`) or a rest element (`[string, ...number[]]`). At runtime both are ordinary arrays.

**Q6. What is type inference? Give an example.**

The compiler works out a type from the code without an annotation. `let count = 5` is inferred as `number`, `const nums = [1, 2, 3]` as `number[]`, and a function's return type from its `return` statements. Callback parameters are inferred from context: in `["a"].map(w => w.toUpperCase())`, `w` is a `string`. It is like C#'s `var`, but it also works for return types and lambdas.

### Mid-level (2–4 years)

**Q7. Compare TypeScript's `any` and `unknown` with C#'s `dynamic` and `object`.**

`any` and `dynamic` both switch off compile-time checking, but `dynamic` is still type-safe at runtime: the runtime binder throws `RuntimeBinderException` if the member doesn't exist. `any` has no runtime check at all; a wrong property is `undefined` and a wrong call is a `TypeError` later. `unknown` and `object` are both "top" types that need a check before use: in C# a cast or pattern match (`is`, `as`) that the runtime verifies, in TypeScript a narrowing check (`typeof`, `instanceof`, `in`, a type guard). The TypeScript `as` assertion is not a cast and checks nothing, so the safe pattern is `unknown` plus a real runtime check.

**Q8. What is the difference between `void` and `never`?**

`void` describes a function that returns no useful value; calling it still returns `undefined`. `never` describes something that cannot happen: a function that always throws or never finishes, or a variable in a branch the compiler has proved unreachable. No value can be assigned to `never`, which is why assigning a leftover union member to a `never` variable makes the compiler report an unhandled case.

**Q9. What is widening? Why does `const options = { method: "GET" }` fail when passed to a parameter of type `"GET" | "POST"`?**

Widening is inference choosing the general type (`string`) instead of the literal type (`"GET"`) for values that can change. A `const` string is `"GET"` because it can never change, but an object property can be reassigned, so `options.method` is inferred as `string`, which is not assignable to `"GET" | "POST"`. Fixes: annotate the object with a type that uses the union, write `{ method: "GET" } as const`, or pass the literal directly.

**Q10. What does `as const` do?**

It is a const assertion: the compiler infers the narrowest possible type. String and number literals keep their literal types, object properties become `readonly`, and arrays become `readonly` tuples. It is erased at runtime and does not freeze anything. Its common use is defining a list of allowed values once, `const statuses = ["Todo", "InProgress", "Done"] as const`, and deriving a union type from it with `(typeof statuses)[number]`.

**Q11. When should you write a type annotation instead of relying on inference?**

Always on function parameters, because they cannot be inferred. On exported functions' return types, so the contract is explicit and a wrong `return` is reported inside the function rather than at every caller. On empty arrays, variables declared without a value, and values that come from outside (`JSON.parse`, `fetch`), which would otherwise be `any` or `never[]`. And when inference is wider than intended. Elsewhere, let inference work; redundant annotations add noise without adding safety.

**Q12. Why can't you simply use `bigint` for 64-bit IDs coming from an ASP.NET Core API?**

`JSON.parse` turns every JSON number into a `number`, so an ID above 2^53 − 1 has already lost precision before your code sees it; declaring the property as `bigint` does not change what the parser produced. `JSON.stringify` also throws on `bigint` values. The robust fix is on the API side: serialize such IDs as strings (for example with `JsonNumberHandling.WriteAsString` or a string DTO property) and type them as `string` in TypeScript.

**Q13. How would you type the JSON for a C# DTO with `Guid`, `DateTimeOffset`, `decimal`, `string?` and an enum?**

`Guid` becomes `string`; `DateTimeOffset` becomes `string`, because JSON has no date type (convert with `new Date(value)` where you need date logic); `decimal` becomes `number`, accepting floating-point precision, or `string` if exact values matter; `string?` becomes `string | null`; and an enum becomes `number` by default, or a string literal union such as `"Low" | "Medium" | "High"` when the API sends names. Declaring dates as `Date` is a common bug, since nothing converts them.

### Senior (5+ years)

**Q14. A codebase has hundreds of `any` annotations and `as` assertions. How do you reduce them without stopping feature work?**

Measure first: count explicit `any`, `as` assertions and `@ts-ignore`, and track the number in CI so it can only go down. Then turn on lint rules that flag new ones (typescript-eslint has rules for explicit `any` and unsafe use of `any` values), and fix the sources rather than the symptoms: give `JSON.parse` and HTTP results `unknown` or a validated type at the boundary, add types for untyped libraries, and replace `as Foo` on external data with runtime checks. Work module by module, starting where bugs actually occur. Trade-off: a blanket ban stalls the team and leads to creative workarounds such as `as unknown as Foo`, while doing nothing lets `any` spread. Recommendation: block new `any` in CI immediately, fix the boundaries first, and pay down the rest gradually alongside feature work.

**Q15. Money amounts from the API are shown with rounding errors in some invoices. What is the cause, and what do you change?**

The C# side uses `decimal`, but JSON numbers become JavaScript `number` (a double) when parsed, and calculations on doubles (`0.1 + 0.2`, multiplying by quantities, summing lines) produce tiny errors that show up after rounding. Options: send amounts as integer minor units (cents) and only format them for display; send them as strings and use a decimal library for any arithmetic on the client; or, best, do no money arithmetic on the client at all and let the API return computed totals. Display formatting with `Intl.NumberFormat` is fine in all cases. Recommendation: keep money calculations on the server in `decimal`, send integer minor units or strings, and treat client-side money arithmetic as a code-review red flag.

**Q16. A production bug: the UI crashed with `Cannot read properties of null` on a property typed as `string`. How did that get past the compiler, and how do you prevent it?**

The type was a promise, not a fact. Common ways it happens: the property was declared `string` but the C# DTO is `string?` and the API sent `null`; a `!` non-null assertion or an `as` assertion overrode the check; the value came through `any` (for example `JSON.parse` or an untyped library); or `strictNullChecks` was off in part of the project. Fixes: make the TypeScript types match the C# nullability (generating them from the OpenAPI document helps), keep `strict` on everywhere, ban non-null assertions on external data, and validate API responses at the boundary. Recommendation: treat every value crossing the network as `unknown` until validated, and generate DTO types from the API contract so nullability cannot drift.

> **Note:** Related questions answered elsewhere: [Type narrowing](../06-type-narrowing/notes.md) (how checks turn `unknown` and unions into specific types), [Unions, intersections and literal types](../05-unions-intersections-literals/notes.md) (literal unions, exhaustiveness with `never`), [Enums and alternatives](../07-enums-and-alternatives/notes.md) (`as const` objects vs enums), [Type operators](../10-type-operators/notes.md) (`typeof` in types, `satisfies`), [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md) (`strictNullChecks`, `noUncheckedIndexedAccess`), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (validating JSON, generated types), [TypeScript for C# developers](../18-typescript-for-csharp-developers/notes.md) (`null` vs `undefined` in practice).

## References

- [TypeScript Handbook: Everyday Types](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)
- [TypeScript Handbook: Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [TypeScript Handbook: Object Types (tuple types)](https://www.typescriptlang.org/docs/handbook/2/objects.html)
- [TypeScript Handbook: Type Inference](https://www.typescriptlang.org/docs/handbook/type-inference.html)
- [TypeScript Handbook: More on Functions (void, never, unknown)](https://www.typescriptlang.org/docs/handbook/2/functions.html)
- [TypeScript: Do's and Don'ts](https://www.typescriptlang.org/docs/handbook/declaration-files/do-s-and-don-ts.html)
- [MDN: JavaScript data types and data structures](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Data_structures)
- [MDN: Number.MAX_SAFE_INTEGER](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/MAX_SAFE_INTEGER)
- [MDN: BigInt](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/BigInt)
- [Microsoft Learn: Using type dynamic (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/advanced-topics/interop/using-type-dynamic)
- [Microsoft Learn: Nullable reference types (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/nullable-references)
