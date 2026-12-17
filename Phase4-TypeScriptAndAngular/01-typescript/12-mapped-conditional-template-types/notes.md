# Mapped, Conditional and Template Literal Types

> TypeScript · Topic 12 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly; most of the demo is type-level, so `tsc --noEmit` is the real test)

Mapped, conditional and template literal types let you **compute** a type from other types. A mapped type builds an object type by looping over keys; a conditional type chooses between two types like an `if`; a template literal type builds string types by interpolation. Every utility type in [Topic 11](../11-utility-types/notes.md) is a one-line combination of these, and libraries use them to type APIs whose shapes depend on their inputs: a form library that knows your form's fields, an event bus that knows each event's payload, a router that reads parameter names out of a path string. C# has nothing comparable: its generics can be constrained, but a C# type cannot be computed from another type. This note builds the intuition step by step: mapped types and their modifiers, key remapping with `as`, conditional types and `infer`, distributive conditionals, and template literal types.

## Reading Type-Level Code

Type-level code is hard to read because it packs a small program into one line. It helps to translate each construct into the JavaScript you already know:

| Type-level construct | Read it as | Example |
| --- | --- | --- |
| Generic type alias `type F<T> = ...` | A function from types to a type | `type Box<T> = { value: T }` |
| Mapped type `{ [K in Keys]: ... }` | A `for...of` loop that builds an object | `{ [K in keyof T]: T[K] \| null }` |
| Key remapping `as` | Renaming or skipping keys inside the loop | ``as `get${Capitalize<K & string>}` `` |
| Conditional type `A extends B ? X : Y` | An `if`/ternary; `extends` means "is assignable to" | `T extends string ? "text" : "other"` |
| `infer X` | Pattern matching that captures a part, like destructuring | `T extends Promise<infer V> ? V : T` |
| Distribution over a union | `.map()` over the union's members | `ToArray<A \| B>` is `A[] \| B[]` |
| Template literal type | A template string, for types | `` `${Entity}:${Action}` `` |
| Recursive alias | A recursive function | `ParamNames<Rest>` calls itself |
| `never` | An empty union; "no result" | Removing a member means mapping it to `never` |

### Testing types without running anything

Most of this topic has no runtime output, so the demo tests types with two small helpers. `Expect<X>` only compiles when `X` is `true`, so every `type _x = Expect<...>` line is an assertion checked by `tsc`:

```ts
// Equal<A, B> is true only when A and B are identical, readonly and ? modifiers included.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type _m1 = Expect<Equal<Flags<"canEdit" | "canDelete">, { canEdit: boolean; canDelete: boolean }>>;
```

How `Equal` works is a compiler detail: it compares two generic function types, which TypeScript only treats as related when `A` and `B` are identical. The obvious alternative, checking that each type is assignable to the other, is too weak: `{ readonly a: string }` and `{ a: string }` are assignable both ways, and `any` is assignable to everything. The demo shows both. Type-testing libraries and the community "type challenges" use the same `Equal` trick. In the editor, hovering over a type alias shows its computed result, which is the quickest way to explore.

## Mapped Types

A mapped type loops over a union of keys and produces one property per key:

```ts
type Flags<Keys extends string> = { [K in Keys]: boolean };

const permissions: Flags<"canEdit" | "canDelete"> = { canEdit: true, canDelete: false };
console.log("1. flags:", permissions);
// → 1. flags: { canEdit: true, canDelete: false }
```

`K` is the loop variable; on each pass it holds one key, and the right-hand side may use it. Most mapped types loop over `keyof T` and read the original property type with an indexed access `T[K]` ([Topic 10](../10-type-operators/notes.md)):

```ts
type Nullable<T> = { [K in keyof T]: T[K] | null };   // same keys, each value may be null
type Methods<T> = { [K in keyof T]: () => T[K] };     // same keys, each value becomes a getter function
```

### Modifiers: `readonly` and `?`, added or removed

Inside a mapped type you can add or remove the two property modifiers. `+` adds (and is the default when you write no sign), `-` removes:

| Syntax | Effect | Built-in that uses it |
| --- | --- | --- |
| `readonly [K in keyof T]` | Add `readonly` | `Readonly<T>` |
| `-readonly [K in keyof T]` | Remove `readonly` | none built in; usually called `Mutable<T>` |
| `[K in keyof T]?` | Add `?` | `Partial<T>` |
| `[K in keyof T]-?` | Remove `?` (and the `undefined` it added) | `Required<T>` |

```ts
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type AllRequired<T> = { [K in keyof T]-?: T[K] };

type _m2 = Expect<Equal<Mutable<Pick<TaskItem, "createdAt">>, { createdAt: string }>>;
type _m3 = Expect<Equal<AllRequired<Pick<TaskItem, "dueDate">>, { dueDate: string }>>;
```

### Homomorphic mapped types keep modifiers

A mapped type of the form `{ [K in keyof T]: ... }` is called **homomorphic** ("same shape"): TypeScript knows it is transforming `T`, so it keeps each property's `readonly` and `?` unless you change them. `Nullable<T>` therefore keeps `createdAt` read-only:

```ts
type _m4 = Expect<Equal<Nullable<Pick<TaskItem, "createdAt">>, { readonly createdAt: string | null }>>;
```

Homomorphic mapped types also map arrays and tuples to arrays and tuples, rather than to objects with `length` and `push` keys, so `Readonly<[string, number]>` is `readonly [string, number]`. A mapped type over a plain union (`[K in "a" | "b"]`) has no source type, so there is nothing to keep.

## Key Remapping With `as`

Since TypeScript 4.1, an `as` clause after the key computes a **new key** for each property. It does two jobs: renaming keys, and dropping them by mapping them to `never`.

```ts
type Getters<T> = { [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K] };
type FormErrors<T> = { [K in keyof T as `${string & K}Error`]?: string };
type DataOnly<T> = { [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K] };

type _r1 = Expect<Equal<Getters<{ title: string; done: boolean }>, { getTitle: () => string; getDone: () => boolean }>>;
type _r2 = Expect<Equal<FormErrors<{ title: string }>, { titleError?: string }>>;
type _r3 = Expect<Equal<DataOnly<{ id: string; save(): void }>, { id: string }>>;
```

`string & K` is needed because `keyof T` may include `number` and `symbol` keys, and `Capitalize` only accepts strings. Without it:

```ts
type BadGetters<T> = { [K in keyof T as `get${Capitalize<K>}`]: () => T[K] };
// ❌ Error: Type 'K' does not satisfy the constraint 'string'.
```

The demo implements `Getters<T>` at runtime too. The function body cannot prove that its loop matches the type-level mapping, so it ends with a cast. That is normal: type-level code describes what the runtime code does, and the cast marks the one place where you, not the compiler, vouch for it.

```ts
function toGetters<T extends object>(source: T): Getters<T> {
  const result: Record<string, () => unknown> = {};
  for (const key of Object.keys(source) as (keyof T & string)[]) {
    result[`get${key.charAt(0).toUpperCase()}${key.slice(1)}`] = () => source[key];
  }
  return result as Getters<T>;
}

const getters = toGetters({ title: "Write notes", done: false });
console.log("2. getters:", getters.getTitle(), getters.getDone());
// → 2. getters: Write notes false

// @ts-expect-error Property 'getTitel' does not exist on type 'Getters<{ title: string; done: boolean; }>'. Did you mean 'getTitle'?
const typo = getters.getTitel;
```

## Conditional Types and `infer`

A conditional type picks one of two types:

```ts
type IsString<T> = T extends string ? true : false;
type _c1 = Expect<Equal<IsString<"Todo">, true>>;
```

`extends` here does not mean inheritance. It asks "is `T` assignable to `string`?", the same check the compiler makes for `const s: string = t`. Conditional types are most useful inside generics, where `T` is not known until the type is used.

### `infer`: capture part of a matched type

`infer X` declares a type variable inside the `extends` pattern. If the pattern matches, `X` holds whatever was in that position, and the true branch can use it. Think of destructuring: `const [first] = array` captures a value from a position in an array; `T extends (infer E)[]` captures the type in the element position.

```ts
type ElementType<T> = T extends readonly (infer E)[] ? E : T;
type UnwrapPromise<T> = T extends Promise<infer V> ? V : T;
type FirstArg<F> = F extends (first: infer A, ...rest: any[]) => any ? A : never;
type PageData<T> = T extends { data: infer D; totalCount: number } ? D : never;

type _c2 = Expect<Equal<ElementType<TaskItem[]>, TaskItem>>;
type _c3 = Expect<Equal<ElementType<string>, string>>;            // no match: the false branch
type _c4 = Expect<Equal<UnwrapPromise<Promise<TaskItem>>, TaskItem>>;
type _c5 = Expect<Equal<FirstArg<(id: string, page: number) => void>, string>>;
type _c6 = Expect<Equal<PageData<{ data: TaskItem[]; totalCount: number }>, TaskItem[]>>;
```

This is exactly how the built-ins are written: `ReturnType<F>` is `F extends (...args: any) => infer R ? R : any`, and `Parameters<F>` infers the whole parameter list as a tuple. `infer` can also carry a constraint (TypeScript 4.7). Inside a template literal, a `number` constraint turns a string literal such as `"42"` into the number literal `42` (TypeScript 4.8):

```ts
type NumericId<S> = S extends `${infer N extends number}` ? N : never;
type _c7 = Expect<Equal<NumericId<"42">, 42>>;
type _c8 = Expect<Equal<NumericId<"abc">, never>>;
```

### Conditional return types need a cast in the implementation

A function can return a conditional type, so its result type depends on its argument:

```ts
function firstOrSelf<T>(value: T): ElementType<T> {
  return (Array.isArray(value) ? value[0] : value) as ElementType<T>;
}

console.log("3. firstOrSelf:", firstOrSelf(["a", "b"]), firstOrSelf(7));
// → 3. firstOrSelf: a 7
```

Inside the body, `T` is unresolved, so the compiler cannot decide which branch applies, and the `return` needs a cast. For a function with two or three input shapes, overloads ([Topic 3](../03-functions/notes.md)) are often clearer; conditional types earn their place when the relationship is general.

## Distributive Conditional Types

When the checked type is a **naked type parameter** (just `T`, not wrapped in anything) and you pass a union, the conditional type runs once per member and unions the results. That is called distribution:

```ts
type ToArray<T> = T extends unknown ? T[] : never;          // distributes
type ToArrayOnce<T> = [T] extends [unknown] ? T[] : never;  // [T] switches distribution off

type _d1 = Expect<Equal<ToArray<string | number>, string[] | number[]>>;
type _d2 = Expect<Equal<ToArrayOnce<string | number>, (string | number)[]>>;
type _d3 = Expect<Equal<ToArray<boolean>, false[] | true[]>>;   // boolean is true | false

// @ts-expect-error Type '(string | number)[]' is not assignable to type 'string[] | number[]'.
const notMixed: ToArray<string | number> = ["a", 1];
```

Distribution is what makes the union utilities work: `Exclude<T, U>` is `T extends U ? never : T`, so each member that matches `U` becomes `never`, and `never` disappears from a union. It is also how you apply an object utility to each member of a discriminated union, which [Topic 11](../11-utility-types/notes.md) needs for `Omit`:

```ts
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

type Shape = { kind: "circle"; radius: number } | { kind: "square"; side: number };
type KindOf<T> = T extends { kind: infer K } ? K : never;
type _d6 = Expect<Equal<KindOf<Shape>, "circle" | "square">>;
```

### The `never` surprise

`never` is the empty union. Distributing over an empty union runs the conditional zero times and gives `never`, not either branch:

```ts
type IsNever<T> = T extends never ? true : false;
type IsNeverFixed<T> = [T] extends [never] ? true : false;

type _d4 = Expect<Equal<IsNever<never>, never>>;   // not true, not false
type _d5 = Expect<Equal<IsNeverFixed<never>, true>>;
```

Wrapping both sides in a one-element tuple (`[T] extends [U]`) is the standard way to turn distribution off, whenever you want to treat a union as one type.

## Template Literal Types

Template literal types (TypeScript 4.1) use template string syntax to build string literal types. With unions in the placeholders, you get every combination:

```ts
type Entity = "task" | "project";
type Action = "created" | "deleted";
type EventName = `${Entity}:${Action}`;

type _t1 = Expect<Equal<EventName, "task:created" | "task:deleted" | "project:created" | "project:deleted">>;
```

Four intrinsic types change case: `Uppercase`, `Lowercase`, `Capitalize` and `Uncapitalize`. They are built into the compiler (their declarations say `intrinsic`), because they cannot be written with other types:

```ts
type _t2 = Expect<Equal<Uppercase<"get" | "post">, "GET" | "POST">>;
type _t3 = Expect<Equal<Uncapitalize<"TaskItem">, "taskItem">>;
```

### Patterns: `${number}`, `${string}`

A placeholder can hold a primitive type, which turns the template into a **pattern** that accepts many strings:

```ts
type CssLength = `${number}px` | `${number}rem`;
const width: CssLength = "12px";
// @ts-expect-error Type '"12"' is not assignable to type 'CssLength'.
const badWidth: CssLength = "12";
```

Other everyday patterns: `` `/api/${string}` `` for API paths, `` `#${string}` `` for colour codes, `` `${Lowercase<Method>} ${string}` `` for route keys.

### Template literals with key remapping

Combined with `as`, template literals turn a map of event names to payloads into a map of handler names to handler types:

```ts
interface TaskEvents {
  created: { id: string; title: string };
  statusChanged: { id: string; done: boolean };
}
type Handlers<E> = { [K in keyof E as `on${Capitalize<string & K>}`]?: (payload: E[K]) => void };

const handlers: Handlers<TaskEvents> = {
  onCreated: (e) => console.log("5. created:", e.title),       // e is { id: string; title: string }
  onStatusChanged: (e) => console.log("5. status changed:", e.id, e.done),
};
handlers.onCreated?.({ id: "1", title: "Write notes" });
// → 5. created: Write notes
```

### Parsing strings with `infer` and recursion

`infer` also works inside template literal patterns, which lets a type read structure out of a string. The demo extracts route parameter names from a path, recursing on the rest of the string:

```ts
type ParamNames<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;
type RouteParams<Path extends string> = { [K in ParamNames<Path>]: string };

type _t4 = Expect<Equal<RouteParams<"/api/Project/:projectId/Task/:taskId">, { projectId: string; taskId: string }>>;

function buildUrl<Path extends string>(path: Path, params: RouteParams<Path>): string {
  const values: Record<string, string> = params;
  return path.replace(/:(\w+)/g, (_match, name: string) => encodeURIComponent(values[name] ?? ""));
}

console.log("5. url:", buildUrl("/api/Task/:id/status", { id: "42" }), width);
// → 5. url: /api/Task/42/status 12px

// @ts-expect-error Argument of type '{}' is not assignable to parameter of type 'RouteParams<"/api/Task/:id/status">'.
buildUrl("/api/Task/:id/status", {});
```

`Path extends string` makes TypeScript infer the literal type of the argument (`"/api/Task/:id/status"`), not just `string`; with a plain `string` there is nothing to parse and `RouteParams` is `{}`.

### Limits

The compiler protects itself, and you will meet these two errors when type-level code grows:

| Error | Cause | Fix |
| --- | --- | --- |
| `Type instantiation is excessively deep and possibly infinite.` (TS2589) | Recursion too deep, e.g. a counter type recursing 2,000 times | Shallower recursion, or a simpler type |
| `Expression produces a union type that is too complex to represent.` (TS2590) | A template literal or mapped union with too many members, e.g. six digit placeholders (1,000,000 strings) | Use a pattern such as `${number}` instead of enumerating |

## When to Use Them, and C# Comparison

| Situation | Use type-level code? |
| --- | --- |
| A library or shared utility whose types depend on its inputs (forms, routers, event buses, API clients) | Yes: callers get precise types for free |
| Deriving DTO variants from one source type | Yes, through named, shallow utility types |
| One-off application code | Rarely; a written-out type is easier to read |
| Validating data at runtime | No: types are erased ([Topic 17](../17-runtime-validation-and-api-contracts/notes.md)) |

| Need | C# / .NET | TypeScript |
| --- | --- | --- |
| A class with every property nullable | Write a second class, or a source generator | `{ [K in keyof T]: T[K] \| null }` |
| Rename properties (`Title` → `GetTitle`) | Source generator or T4 template | Key remapping with `as` |
| Pick a type based on a type argument | Not possible; overloads or runtime `is` checks | Conditional types |
| Extract `T` from `Task<T>` | Reflection at runtime (`GetGenericArguments()`) | `infer` at compile time |
| Typed string formats | Runtime validation (regex, `[RegularExpression]`) | Template literal patterns, compile time only |

The deepest difference: C# source generators produce **code** at build time, which then exists at runtime. TypeScript's type-level code produces only **types**, which vanish when the code is compiled.

## Common Mistakes

- **Reading `extends` in a conditional type as inheritance.** It means "is assignable to", so `{ a: 1; b: 2 } extends { a: number }` is true.
- **Being surprised by distribution.** A naked `T` in `T extends ...` maps over a union. Wrap it, `[T] extends [U]`, when you want the union treated as one type.
- **Checking for `never` with `T extends never`.** It returns `never`. Use `[T] extends [never]`.
- **Using `Capitalize<K>` with `K` from `keyof T`.** Keys may be numbers or symbols; write `Capitalize<string & K>` or `K & string`.
- **Expecting the implementation to type-check without a cast.** A function returning a mapped or conditional type of an unresolved `T` usually needs one `as` in its body. Keep it in one place and test it.
- **Enumerating huge template literal unions.** Combinations multiply; use `${number}` or `${string}` patterns.
- **Writing clever types where a plain type would do.** Every reader, every hover and every error message pays for the cleverness.
- **Testing types only by hovering.** Use `Expect<Equal<...>>` and `@ts-expect-error` lines so that a refactor that changes a computed type fails the build.

## Key Takeaways

- A mapped type is a loop over keys; `keyof T` loops over another type's keys and keeps its modifiers.
- `+`/`-` with `readonly` and `?` add or remove modifiers; `as` renames keys or drops them (map to `never`).
- A conditional type is an `if` on assignability; `infer` captures part of a matched type.
- Conditional types distribute over unions when `T` is naked; `[T] extends [U]` turns that off; `never` distributes to `never`.
- Template literal types build string types, enumerate combinations, describe patterns, and can be parsed with `infer`.
- Type-level code is compile-time only and has a readability cost; use it for shared APIs and test it like code.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a mapped type? Give an example.**
A mapped type builds an object type by looping over a union of keys: `{ [K in Keys]: Type }`. The most common form loops over another type's keys, `{ [K in keyof T]: T[K] | null }`, which produces a copy of `T` where every property may also be `null`. `Partial`, `Required`, `Readonly`, `Pick` and `Record` are all mapped types.

**Q2. In `T extends U ? X : Y`, what does `extends` mean?**
It asks whether `T` is assignable to `U`, the same check as assigning a value of type `T` to a variable of type `U`. If it is, the result is `X`, otherwise `Y`. It has nothing to do with class inheritance: `{ id: string; title: string } extends { id: string }` is true because the object has at least the required properties.

**Q3. What are template literal types? Give a practical example.**
They are string literal types built with template string syntax. `` type EventName = `${"task" | "project"}:${"created" | "deleted"}` `` produces all four combinations. With a primitive in the placeholder they describe patterns, such as `` `${number}px` `` for CSS lengths, so `"12px"` is accepted and `"12"` is rejected at compile time.

**Q4. What do `-?` and `-readonly` do in a mapped type?**
They remove the optional and `readonly` modifiers from every property. `{ [K in keyof T]-?: T[K] }` is how `Required<T>` is written; `{ -readonly [K in keyof T]: T[K] }` is the usual `Mutable<T>`. Without a sign, or with `+`, the modifier is added: `{ readonly [K in keyof T]: T[K] }` is `Readonly<T>`.

**Q5. What does `as` do inside a mapped type?**
It computes a new key for each property (key remapping, TypeScript 4.1). You can rename keys, for example `` as `get${Capitalize<string & K>}` `` turns `title` into `getTitle`, or drop keys by mapping them to `never`, for example `as T[K] extends Function ? never : K` to remove methods.

### Mid-level (2–4 years)

**Q6. What does `infer` do? Give two uses.**
`infer X` declares a type variable inside the `extends` pattern of a conditional type; when the pattern matches, `X` holds the type found in that position. `T extends Promise<infer V> ? V : T` extracts a promise's value type; `T extends readonly (infer E)[] ? E : T` extracts an array's element type; `ReturnType` and `Parameters` are written the same way. It also works in template literals, for example `` S extends `${infer Head}/${infer Rest}` `` splits a string type.

**Q7. What is a distributive conditional type, and how do you prevent distribution?**
When the checked type is a naked type parameter and a union is passed in, the conditional type is applied to each member separately and the results are unioned: `ToArray<string | number>` gives `string[] | number[]`, not `(string | number)[]`. That is what makes `Exclude` and `Extract` work. To treat the union as one type, wrap both sides in a tuple: `[T] extends [unknown] ? T[] : never`.

**Q8. Why does `type IsNever<T> = T extends never ? true : false` give `never` for `IsNever<never>`?**
`never` is the empty union, and a distributive conditional type runs once per union member. With zero members it runs zero times, and the union of zero results is `never`. Writing `[T] extends [never] ? true : false` disables distribution, so the check runs once and returns `true`.

**Q9. What is a homomorphic mapped type, and why does it matter?**
A mapped type over `keyof T`, such as `{ [K in keyof T]: ... }`. TypeScript knows it transforms `T`, so it preserves each property's `readonly` and `?` modifiers, and it maps arrays and tuples to arrays and tuples. A mapped type over an arbitrary union of keys, such as `{ [K in "a" | "b"]: ... }`, has no source type and preserves nothing. That is why `Partial<T>` keeps a `readonly` property read-only.

**Q10. How would you type a handler map so that handler names and payload types follow from an events interface?**
Map over the events interface with key remapping and a template literal: `` { [K in keyof E as `on${Capitalize<string & K>}`]?: (payload: E[K]) => void } ``. Given `interface TaskEvents { created: { id: string; title: string } }`, the result has an optional `onCreated(payload: { id: string; title: string })`. Adding an event to the interface adds a handler slot; misspelling a handler name is an excess property error.

**Q11. How can a type read parameter names out of a route string such as `"/api/Task/:id/status"`?**
Use a recursive conditional type with `infer` in a template literal pattern: if the path matches `` `${string}:${infer Name}/${infer Rest}` ``, the result is `Name | ParamNames<Rest>`; otherwise, if it matches `` `${string}:${infer Name}` ``, it is `Name`; otherwise `never`. A mapped type `{ [K in ParamNames<Path>]: string }` turns the names into a params object. The function must take `Path extends string` so the argument's literal type is inferred; a value typed as plain `string` cannot be parsed.

### Senior (5+ years)

**Q12. When is advanced type-level code worth it in an application codebase, and when is it a liability?**
It is worth it where many call sites benefit from one precise definition: a shared API client, form or routing helper, an event bus, or DTO variants derived from a contract. Callers get autocompletion and compile errors without writing types themselves. It becomes a liability when it is local to one feature, when only its author can read it, when error messages point deep inside a type instead of at the caller's mistake, or when it slows the editor. Mitigations: keep the clever type in one module with a simple exported name, test it with `Expect<Equal<...>>` and `@ts-expect-error` cases, and document the intended usage, not the mechanics. Recommendation: allow type-level code in shared infrastructure with tests and an owner; in feature code, prefer explicit types and simple generics.

**Q13. The editor is slow and `tsc` takes minutes in a large Angular repo. You suspect expensive types. How do you find and fix them?**
Measure first: `tsc --noEmit --extendedDiagnostics` reports check time, memory and the number of type instantiations; `tsc --generateTrace <dir>` writes a trace that shows which files and which types take the time (the TypeScript wiki's Performance page explains how to read it). Typical culprits are template literal types that enumerate large unions, deep recursive conditional types, large unions of object types compared against each other, and utility types applied to huge generated types. Fixes: replace enumerations with patterns (`${number}`), extract complex inline types into named aliases and interfaces (the compiler can cache relationships between named types), add explicit return types to exported functions so the compiler does not re-infer them, and split giant generated types. Recommendation: put a check-time budget in CI, look at `--extendedDiagnostics` when it grows, and require type-level code to pass the same review as runtime code.

**Q14. A shared helper returns a conditional type, and its implementation is full of `as` casts. A colleague proposes overloads instead. How do you decide?**
A conditional return type expresses a general rule ("an array gives its element, anything else gives itself") and composes with generic callers, but the implementation cannot narrow `T`, so every return needs a cast, and a wrong cast is a silent bug. Overloads list each input-output pair explicitly, the implementation signature is checked against them, and error messages name the overload that failed; they do not compose when the caller is itself generic over the input. Recommendation: use overloads for two or three fixed input shapes; use a conditional type when the rule must work for any `T` or for generic callers, keep the single cast in one place, and cover it with type tests and runtime unit tests.

> **Note:** Related questions answered elsewhere: [Utility types](../11-utility-types/notes.md) (each built-in utility type, DTO variants, `Omit` on unions), [TypeScript type challenges](../../04-interview/01-typescript-type-challenges/notes.md) (writing `DeepReadonly`, `Partial` and similar types yourself, predicting computed types), [Type operators](../10-type-operators/notes.md) (`keyof`, `typeof`, indexed access).

## References

- [TypeScript Handbook: Creating Types from Types](https://www.typescriptlang.org/docs/handbook/2/types-from-types.html)
- [TypeScript Handbook: Mapped Types](https://www.typescriptlang.org/docs/handbook/2/mapped-types.html)
- [TypeScript Handbook: Conditional Types](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html)
- [TypeScript Handbook: Template Literal Types](https://www.typescriptlang.org/docs/handbook/2/template-literal-types.html)
- [TypeScript 4.1 release notes: key remapping and template literal types](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-1.html)
- [TypeScript 4.7 release notes: `extends` constraints on `infer`](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-7.html)
- [TypeScript wiki: Performance](https://github.com/microsoft/TypeScript/wiki/Performance)
