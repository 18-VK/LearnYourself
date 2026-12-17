# TypeScript Type Challenges

> Interview · Topic 1 · Demo: [challenges.ts](challenges.ts) · Check: from the repo root, `node learning-site/node_modules/typescript/bin/tsc --noEmit --strict --target es2022 --lib es2022,dom --module nodenext <path to challenges.ts>` (no output means every solution passes every test) · Run: `node challenges.ts` (Node 24)

A type challenge asks you to write a type, not a function: "implement `Pick` yourself", "make `DeepReadonly`", "list every dotted path of an object", "what type does this line have?". Interviewers use them to see whether you understand how the compiler thinks: mapped types, conditional types, `infer`, distribution over unions, and the odd cases (`any`, `never`, optional and `readonly` modifiers). This note shows how to test a type so you know your answer is right, then works through three levels of challenges and two rounds of "predict the compiler". Every solution in the note is in [challenges.ts](challenges.ts) with its tests. The tests run at compile time, so a clean `tsc` run means every answer is correct, and `// @ts-expect-error` lines prove that each quoted error is real.

## What Gets Asked and What It Tests

| Challenge kind | Example | What it tests |
| --- | --- | --- |
| Re-implement a built-in | `MyPick`, `MyOmit`, `MyReturnType` | Mapped types, `keyof`, constraints, `infer` |
| Recursive types | `DeepReadonly`, `Paths`, `MyAwaited` | Recursion, base cases, function and array edge cases |
| Tuple and string types | `First`, `Length`, `Getters` | Indexed access, variadic tuples, template literal types |
| Edge cases | `IsNever`, `IsAny`, `UnionToIntersection` | Distributive conditional types, `never` as the empty union |
| Predict the type | `items.filter(Boolean)` | How narrowing and inference really work |
| Predict the error | Excess properties, `never` exhaustiveness | Which rules the compiler applies, and where |

> **Note:** The syntax used here (mapped, conditional and template literal types) is taught in [Mapped, Conditional and Template Literal Types](../../01-typescript/12-mapped-conditional-template-types/notes.md), and the built-ins you re-implement are listed in [Utility Types](../../01-typescript/11-utility-types/notes.md). This note is the practice round.

## How to Approach a Type Challenge

1. **Write the tests first.** Two or three `Expect<Equal<...>>` lines, including one edge case (an optional property, a union, `never`, an empty tuple).
2. **Pick the tool.** Transform every key: mapped type. Choose by shape: conditional type. Pull a piece out: `infer`. Unknown depth: recursion. Build names: template literal type.
3. **Write the simplest version, then hover it** in the editor. Hovering a test alias shows what your type produced.
4. **Check the edges:** `readonly` and `?` modifiers, functions inside objects, arrays and tuples, unions (distribution), `any` and `never`.
5. **Say the trade-off out loud:** where your version differs from the built-in and why.

## Testing Types: `Equal` and `Expect`

A type test is a type that only compiles when your answer is right. You need two helpers:

```ts
// true only when X and Y are identical types (any, readonly and optional modifiers included)
export type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
export type NotEqual<X, Y> = true extends Equal<X, Y> ? false : true;
// Compiles only for `true`: a failing test is a compile error at the exact line
export type Expect<T extends true> = T;

type Level1 = [
  Expect<Equal<MyPartial<Todo>, Partial<Todo>>>,
  Expect<Equal<MyAwaited<Promise<Promise<number>>>, number>>,
];
```

`Equal` compares two generic function types. The compiler can only decide that `<T>() => T extends X ? 1 : 2` is assignable to the same shape with `Y` when it considers `X` and `Y` identical, which is stricter than "assignable both ways". A simpler test gets the edge cases wrong:

```ts
type NaiveEqual<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false;
type WhyNotNaive = [
  Expect<Equal<NaiveEqual<any, string>, true>>, // naive: any "equals" string
  Expect<Equal<NaiveEqual<{ readonly a: 1 }, { a: 1 }>, true>>, // naive: readonly is ignored
  Expect<Equal<Equal<any, string>, false>>, // Equal gets both right
  Expect<Equal<Equal<{ readonly a: 1 }, { a: 1 }>, false>>,
];
```

A failing test is a normal compile error, and `// @ts-expect-error` turns "this must fail" into a test too. If the next line compiles, tsc reports `Unused '@ts-expect-error' directive.`, so a negative test cannot pass by accident:

```ts
// @ts-expect-error Type 'false' does not satisfy the constraint 'true'.
type PartialIsNotTodo = Expect<Equal<MyPartial<Todo>, Todo>>;
```

| Tool | Proves | Use it for |
| --- | --- | --- |
| `Expect<Equal<A, B>>` | A and B are exactly the same type | Every positive test |
| `Expect<NotEqual<A, B>>` | They differ | Checking that a modifier or member was removed |
| `// @ts-expect-error` | The next line does not compile | Bad inputs, constraint violations, quoted errors |
| Hover in the editor | What a type evaluates to | Debugging while you write |

> **Note:** The idea is the same as a unit test in xUnit, but the "test run" is `tsc --noEmit`. Libraries keep files of type tests like these and compile them in CI.

## Level 1: Re-implement the Built-in Utility Types

All the solutions are in section 1 of [challenges.ts](challenges.ts), each tested against the built-in with `Equal`.

```ts
export type MyPartial<T> = { [K in keyof T]?: T[K] };
export type MyRequired<T> = { [K in keyof T]-?: T[K] };
export type MyReadonly<T> = { readonly [K in keyof T]: T[K] };
export type Mutable<T> = { -readonly [K in keyof T]: T[K] }; // not built in, but asked often
export type MyPick<T, K extends keyof T> = { [P in K]: T[P] };
export type MyOmit<T, K extends PropertyKey> = { [P in keyof T as P extends K ? never : P]: T[P] };
export type MyRecord<K extends PropertyKey, V> = { [P in K]: V };
export type MyExclude<T, U> = T extends U ? never : T; // distributes over a union T
export type MyExtract<T, U> = T extends U ? T : never;
export type MyNonNullable<T> = T & {};
export type MyReturnType<F extends (...args: any) => any> = F extends (...args: any) => infer R ? R : never;
export type MyParameters<F extends (...args: any) => any> = F extends (...args: infer P) => any ? P : never;
export type MyAwaited<T> = T extends PromiseLike<infer U> ? MyAwaited<U> : T; // recursive unwrapping
```

| Solution | The idea interviewers want you to say |
| --- | --- |
| `MyPartial`, `MyRequired`, `MyReadonly`, `Mutable` | A mapped type over `keyof T` is *homomorphic*: it keeps each property's modifiers. `?` / `readonly` add one, `-?` / `-readonly` remove one. |
| `MyPick` | `K extends keyof T` is part of the answer: it rejects unknown keys at the call site. |
| `MyOmit` | `as` remaps keys; mapping a key to `never` drops it. |
| `MyExclude`, `MyExtract` | A conditional type on a naked type parameter runs once per union member. |
| `MyNonNullable` | `{}` means "any value except `null` and `undefined`", so `T & {}` removes those two. The built-in is defined the same way. |
| `MyReturnType`, `MyParameters` | `infer` names a piece of a matched type so you can return it. |
| `MyAwaited` | Recursion until the base case: something that is not a promise. |

Constraints make bad input a compile error:

```ts
// @ts-expect-error Type '"nope"' does not satisfy the constraint 'keyof Todo'.
type BadPick = MyPick<Todo, "nope">;
// @ts-expect-error Type 'string' does not satisfy the constraint '(...args: any) => any'.
type BadReturn = MyReturnType<string>;
```

Two follow-ups come up often:

- **"Why does your `MyOmit` take `K extends PropertyKey` and not `keyof T`?"** To match the built-in. `Omit` is declared with `K extends keyof any`, so `Omit<Todo, "nope">` compiles and silently omits nothing. That is a real trade-off: it lets you omit keys from a union of object types, but it does not catch typos. A stricter `StrictOmit<T, K extends keyof T>` is a common team helper.
- **"Is your `MyAwaited` the same as `Awaited`?"** Not exactly. The built-in unwraps any object whose `then` method takes a callback, without requiring the full `PromiseLike` signature, and it has a special case for `null` and `undefined`. Saying where your version is simpler is a good answer, not a weak one.

## Level 2: Classic Challenges

### DeepReadonly and DeepPartial

```ts
// Recurse into objects and arrays, but leave functions alone
export type DeepReadonly<T> = T extends (...args: any[]) => any
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;
```

The function check comes first because a function type is also an `object`. Without it, a method is mapped like a plain object, and a function type has no keys, so `{ f: () => void }` turns into `{ readonly f: {} }` (checked with tsc). Arrays need no special branch: a homomorphic mapped type over an array type produces an array type, so `string[]` becomes `readonly string[]`. The tests prove it is deep:

```ts
function deepReadonlyIsDeep(frozen: DeepReadonly<Settings>): void {
  // @ts-expect-error Cannot assign to 'mode' because it is a read-only property.
  frozen.theme.mode = "dark";
  // @ts-expect-error Property 'push' does not exist on type 'readonly string[]'.
  frozen.tags.push("x");
}
```

`Map`, `Set` and `Date` are not handled: their methods still mutate. A production version adds branches that map `Map<K, V>` to `ReadonlyMap<K, V>` and `Set<T>` to `ReadonlySet<T>`. `DeepPartial` is the same recursion with `?` instead of `readonly`.

### Tuples

```ts
export type TupleToUnion<T extends readonly unknown[]> = T[number];
export type First<T extends readonly unknown[]> = T extends readonly [infer F, ...unknown[]] ? F : never;
export type Last<T extends readonly unknown[]> = T extends readonly [...unknown[], infer L] ? L : never;
export type Length<T extends readonly unknown[]> = T["length"];
// ["a", "b"] as const → { a: "a"; b: "b" }
export type TupleToObject<T extends readonly PropertyKey[]> = { [K in T[number]]: K };
```

- `T[number]` is "the type of any element", which for a tuple is the union of its members.
- `First<[]>` is `never` here. The shorter answer `T[0]` gives `undefined` for an empty tuple, which interviewers like to ask about.
- `T["length"]` is a literal (`3`) for a tuple and `number` for an array, because only a tuple's length is known.
- `readonly unknown[]` in the constraint accepts both normal and `as const` tuples.
- `TupleToObject` maps over `T[number]`, so each element becomes a key whose value is itself. Its constraint, `readonly PropertyKey[]`, rejects elements that cannot be keys: `TupleToObject<[[1, 2]]>` fails with `Type '[[1, 2]]' does not satisfy the constraint 'readonly PropertyKey[]'.`

### KeysOfType, Getters and template literal keys

```ts
// Keys whose value type is assignable to V
export type KeysOfType<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T];

// Key remapping plus template literal types
export type Getters<T> = { [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K] };
export type EventHandlers<E extends string> = { [K in E as `on${Capitalize<K>}`]: () => void };
```

`KeysOfType` maps each key to itself or `never`, then indexes with `[keyof T]` to collect the values as a union (`never` disappears from a union). The `-?` matters: without it an optional key keeps its `?`, its slot reads as `never | undefined`, and `KeysOfType<Todo, string>` becomes `"title" | undefined` instead of `"title"`. In `Getters`, `string & K` keeps only string keys, because `keyof T` may also contain `number` and `symbol`, and `Capitalize` accepts only strings.

### Paths: every dotted path into an object

```ts
// Every dotted path into a nested object (arrays are treated as leaves)
export type Paths<T> = T extends readonly unknown[]
  ? never
  : T extends object
    ? { [K in keyof T & string]: K | `${K}.${Paths<T[K]>}` }[keyof T & string]
    : never;

// Paths<Settings> → "theme" | "theme.mode" | "theme.accent" | "pageSize" | "onSave" | "tags"
```

This is the type behind typed `get(obj, "theme.accent")` helpers and form libraries. It breaks on recursive data such as a tree node that contains a tree node:

```ts
interface TreeNode {
  name: string;
  child: TreeNode;
}
// @ts-expect-error Type of property 'child' circularly references itself in mapped type '{ [K in "name" | "child"]: K | `${K}.${Paths<TreeNode[K]>}`; }'.
type TreePaths = Paths<TreeNode>;
```

The fix is a depth counter. A tuple of numbers acts as "minus one", and the recursion stops at zero:

```ts
type Prev = [never, 0, 1, 2, 3, 4, 5];
export type PathsUpTo<T, Depth extends number = 4> = Depth extends 0
  ? never
  : T extends readonly unknown[]
    ? never
    : T extends object
      ? { [K in keyof T & string]: K | `${K}.${PathsUpTo<T[K], Prev[Depth]>}` }[keyof T & string]
      : never;

// PathsUpTo<TreeNode, 2> → "name" | "child" | "child.name" | "child.child"
```

## Level 3: `never`, `any` and Unions

These are the questions that separate people who use conditional types from people who understand them.

```ts
// A naked T distributes over unions, and never is the empty union, so the result is never
type BadIsNever<T> = T extends never ? true : false;
// Wrapping both sides in a tuple turns distribution off
export type IsNever<T> = [T] extends [never] ? true : false;
// any is the only type for which 1 & T is still something 0 can extend
export type IsAny<T> = 0 extends 1 & T ? true : false;
// Distribution on purpose: one function type per member, then infer from a contravariant position
export type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never;
// Is T a union? Distribute T, compare each member with the whole union
export type IsUnion<T, Whole = T> = [T] extends [never] ? false : T extends unknown ? ([Whole] extends [T] ? false : true) : never;
```

| Expression | Result | Why |
| --- | --- | --- |
| `BadIsNever<never>` | `never` | Distribution over zero members produces zero results, which is `never` |
| `IsNever<never>` | `true` | `[T]` is not a naked type parameter, so there is no distribution |
| `IsAny<any>` / `IsAny<unknown>` | `true` / `false` | `1 & any` is `any`, which `0` extends; `1 & unknown` is `1`, which `0` does not |
| `UnionToIntersection<{ a: 1 } \| { b: 2 }>` | `{ a: 1 } & { b: 2 }` | Inferring one type for several parameter positions gives their intersection |
| `UnionToIntersection<string \| number>` | `never` | `string & number` has no values |
| `IsUnion<boolean>` | `true` | `boolean` is `true \| false` |
| `MyExclude<string \| number, any>` | `never` | Every member extends `any` |

Recursion is limited. A *tail-recursive* conditional type, where the recursive call is the whole branch, may go about 1,000 levels deep:

```ts
export type BuildTuple<N extends number, Acc extends unknown[] = []> = Acc["length"] extends N
  ? Acc
  : BuildTuple<N, [...Acc, unknown]>;
type DeepEnough = Expect<Equal<BuildTuple<999>["length"], 999>>;
// @ts-expect-error Type instantiation is excessively deep and possibly infinite.
type TooDeep = BuildTuple<1000>;
```

With TypeScript 6.0.3, a version where the recursive call sits inside a tuple (`[unknown, ...BuildTuple<...>]`, not tail position) failed the same way at only 100 levels. When a type hits this error, add a depth limit as in `PathsUpTo`, or restructure it so the recursive call is in tail position.

## Predict the Narrowed Type

Each line below is a test in section 4 of [challenges.ts](challenges.ts), so the answers were checked by tsc.

| Code | Type | Why |
| --- | --- | --- |
| `typeof x === "object"` with `x: string \| number \| null` | `null` | `typeof null` is `"object"` |
| `items.filter((i) => i !== null)` on `(number \| null)[]` | `number[]` | TypeScript 5.5 and later infer a type predicate from the arrow function |
| `items.filter(Boolean)` | `(number \| null)[]` | `Boolean` is not declared as a type guard |
| `const { kind } = shape; if (kind === "circle")` | `shape` narrows to the circle | Narrowing through a destructured `const` discriminant works |
| `Object.keys(shape)` | `string[]` | Objects may carry extra keys at runtime |
| `let label = "draft"` | `string` | `let` widens the literal; `const` would keep `"draft"` |
| `[1, "a"] as const` | `readonly [1, "a"]` | `as const` makes a readonly tuple of literals |

## Predict the Compiler Error

```ts
interface Point {
  x: number;
  y: number;
}
const fresh: Point = { x: 1, y: 2, z: 3 };
// ❌ Error: Object literal may only specify known properties, and 'z' does not exist in type 'Point'.
const withExtra = { x: 1, y: 2, z: 3 };
const notFresh: Point = withExtra; // ✅ no error: excess-property checks apply only to fresh literals
```

```ts
type Handlers = { asProperty: (x: string) => void; asMethod(x: string): void };
const handlers: Handlers = {
  asProperty: (x: "a") => {},
  // ❌ Error: Type '(x: "a") => void' is not assignable to type '(x: string) => void'.
  asMethod(x: "a") {}, // ✅ no error: method parameters stay bivariant even under strictFunctionTypes
};
```

```ts
function closures(param: string | undefined): void {
  if (param) setTimeout(() => console.log(param.length)); // ✅ param is never reassigned
  let local: string | undefined = param;
  if (local) {
    setTimeout(() => console.log(local.length));
    // ❌ Error: 'local' is possibly 'undefined'.
  }
  local = undefined; // the closure may run after this line
}
```

```ts
function area(shape: Shape): number {
  switch (shape.kind) {
    case "circle":
      return Math.PI * shape.radius ** 2;
    default: {
      const unhandled: never = shape;
      // ❌ Error: Type '{ kind: "square"; side: number; }' is not assignable to type 'never'.
      return unhandled;
    }
  }
}
```

The last one is the exhaustiveness check: assigning to `never` turns a forgotten union member into a compile error that names the missing case.

## Type-Level Code in Real Work

Challenges exaggerate, but the same tools show up in production code:

| Real use | Challenge it resembles |
| --- | --- |
| A typed API client where `get("/tasks/{id}")` knows the response type | `KeysOfType`, template literal keys |
| A typed form model or `get(obj, "theme.accent")` helper | `Paths` |
| Event maps such as `onClick` / `onFocus` props | `EventHandlers` |
| `DeepReadonly` state in a store | `DeepReadonly` |
| Exhaustive handling of an error union | The `never` check |

C# has nothing close to this. Its generics have constraints (`where T : class`) but no conditional or mapped types, so the C# answer to "derive a type from another type" is a source generator or hand-written DTOs. In TypeScript the derived type stays in sync with its source by construction.

## Run the Demo

The type tests run when you run `tsc`. `node challenges.ts` runs the small section 6, which uses the types at value level:

```text
pick: { title: 'Learn mapped types', done: false }
deepFreeze, nested object frozen: true
getters: Asha 31
getPath theme.accent: teal
area of a circle with radius 1: 3.14
all type tests are checked by tsc, not at runtime
```

## Common Mistakes

- **Testing with mutual assignability.** `NaiveEqual` says `any` equals `string` and ignores `readonly`. Use the `Equal` helper.
- **Forgetting that a naked type parameter distributes.** `T extends never` with `never` gives `never`, and `T extends string` with a union runs once per member. Wrap both sides in `[ ]` to turn distribution off.
- **Treating functions as plain objects in recursive types.** Check for a function before `T extends object`, or methods turn into `{}`.
- **Dropping the constraint.** `MyPick<T, K>` without `K extends keyof T` does not compile (`T[P]` needs `P` to be a key). The constraint is part of the answer.
- **Leaving `?` on a key-filtering mapped type.** Use `-?` before indexing with `[keyof T]`, or `undefined` leaks into the key union.
- **Unbounded recursion on recursive data.** Add a depth counter, or keep the recursive call in tail position.
- **Writing clever types where a plain interface would do.** A type nobody can read is a maintenance cost. Name intermediate types and add tests.

## Key Takeaways

- Write type tests first: `Expect<Equal<A, B>>` for positive cases and `// @ts-expect-error` for negative ones. A clean `tsc --noEmit` run is the test run.
- Mapped types transform keys, conditional types choose by shape, `infer` extracts, recursion handles depth, and template literal types build names.
- Homomorphic mapped types keep `?` and `readonly`, and `-?` / `-readonly` remove them.
- A conditional type on a naked type parameter distributes over unions. `[T] extends [X]` stops that, and it is the key to `IsNever`.
- Know the limits: functions are objects, `Omit` accepts any key, recursion stops at about 1,000 tail-recursive levels, and recursive data needs a depth limit.
- In an interview, say where your version differs from the built-in. That shows more understanding than a perfect copy.

## Interview Questions

### Junior (0–1 year)

**Q1. How do you check that a type you wrote is correct?**

Write tests that only compile when the type is right. The usual helpers are `Equal<X, Y>`, which is `true` only for identical types, and `Expect<T extends true>`, which fails to compile for `false`. Then `Expect<Equal<MyPick<Todo, "title">, Pick<Todo, "title">>>` is a test, and `tsc --noEmit` runs it. For cases that must fail, put `// @ts-expect-error` on the line above; if that line compiles, tsc reports an unused directive. Hovering a type in the editor shows what it evaluates to while you work.

**Q2. Implement `Pick` yourself. Why does the second parameter need a constraint?**

`type MyPick<T, K extends keyof T> = { [P in K]: T[P] }`. The constraint does two jobs. It lets the body compile, because `T[P]` is only valid when `P` is a key of `T`; without it tsc reports `Type 'P' cannot be used to index type 'T'.` And it moves errors to the call site: `MyPick<Todo, "nope">` fails with `Type '"nope"' does not satisfy the constraint 'keyof Todo'.` A constraint on a type parameter is the type-level version of validating a function's arguments.

**Q3. Implement `ReturnType` and `Parameters` without the built-ins.**

Match the function shape in a conditional type and let `infer` capture the part you want: `F extends (...args: any) => infer R ? R : never` for the return type, and `F extends (...args: infer P) => any ? P : never` for the parameters, which come back as a labelled tuple such as `[id: string, page?: number]`. Constrain `F` to `(...args: any) => any` so that `MyReturnType<string>` is rejected instead of quietly returning `never`.

**Q4. How do you get the union of a tuple's members, its first element and its length?**

`T[number]` indexes the tuple with any number, which gives the union of its members. `T extends readonly [infer F, ...unknown[]] ? F : never` gives the first element, and is `never` for an empty tuple (the shortcut `T[0]` gives `undefined` there). `T["length"]` is a literal such as `3` for a tuple and `number` for a plain array. Constrain `T` to `readonly unknown[]` so that `as const` tuples are accepted.

**Q5. Turn `["tesla", "model 3"] as const` into `{ tesla: "tesla"; "model 3": "model 3" }`.**

`type TupleToObject<T extends readonly PropertyKey[]> = { [K in T[number]]: K }`. `T[number]` turns the tuple into the union `"tesla" | "model 3"`, and the mapped type creates one property per member whose value is the key itself. The constraint matters twice: `readonly` accepts the `as const` tuple, and `PropertyKey` rejects elements that cannot be keys, so `TupleToObject<[[1, 2]]>` fails with `Type '[[1, 2]]' does not satisfy the constraint 'readonly PropertyKey[]'.`

### Mid-level (2–4 years)

**Q6. Why is "assignable in both directions" not good enough as a type equality test?**

Assignability has deliberate holes. `any` is assignable to and from everything, so a naive check says `any` equals `string`, and a solution that accidentally returns `any` passes every test. `readonly` does not affect assignability, so `{ readonly a: 1 }` and `{ a: 1 }` look equal and a `Mutable` that does nothing would pass. The `Equal` helper compares two generic functions, `<T>() => T extends X ? 1 : 2`, which the compiler only relates when `X` and `Y` are identical. Use that helper, and add one test with `any` and one with modifiers to every challenge.

**Q7. Implement `DeepReadonly`. Which edge cases do you handle?**

Recurse with a mapped type, `{ readonly [K in keyof T]: DeepReadonly<T[K]> }`, for objects, and return primitives unchanged. Functions must be checked first because they are objects too; otherwise a method becomes `{}`. Arrays work without a special branch, since a mapped type over an array gives a readonly array. `Map`, `Set` and `Date` are not covered, because their methods mutate; a complete version maps them to `ReadonlyMap` and `ReadonlySet`. Mention that the type freezes nothing at runtime: pair it with `Object.freeze` if you need that.

**Q8. Implement `Omit` without using `Pick` or `Exclude`.**

Use key remapping: `type MyOmit<T, K extends PropertyKey> = { [P in keyof T as P extends K ? never : P]: T[P] }`. A key mapped to `never` is dropped, and because the mapping is still over `keyof T`, the `readonly` and `?` modifiers survive, so the result equals the built-in `Omit`. Say which constraint you chose: `PropertyKey` matches the built-in, while `K extends keyof T` catches typos at the cost of flexibility.

**Q9. Write `KeysOfType<T, V>`, the keys of `T` whose values are assignable to `V`.**

Map each key to itself or `never`, then index the mapped type with `[keyof T]` to collect the values: `{ [K in keyof T]-?: T[K] extends V ? K : never }[keyof T]`. `never` vanishes from the union, leaving the matching keys. The `-?` is important. Without it, an optional key keeps its `?`, its slot reads as `never | undefined`, and the result for the `Todo` interface becomes `"title" | undefined`; code that then uses the key as an index fails to compile.

**Q10. Implement `IsAny<T>` and `IsUnion<T>`.**

`IsAny<T> = 0 extends 1 & T ? true : false`: intersecting `1` with any normal type gives `1` or `never`, which `0` does not extend, but `1 & any` is `any`, which it does. `IsUnion` uses distribution on purpose: `[T] extends [never] ? false : T extends unknown ? ([Whole] extends [T] ? false : true) : never`, with a second parameter `Whole = T` that keeps the undistributed union. Inside the distribution `T` is one member; if the whole union is not assignable to that single member, there was more than one. Test the edges: `IsUnion<never>` is `false` and `IsUnion<boolean>` is `true`.

**Q11. Write a type that lists every dotted path in a nested object. What are its limits?**

Recurse over string keys and build template literals: `` { [K in keyof T & string]: K | `${K}.${Paths<T[K]>}` }[keyof T & string] ``, with arrays treated as leaves. It powers typed helpers such as `get(obj, "theme.accent")`. Its limits: the union grows quickly with wide objects, which slows the editor; recursive data such as a tree fails with "circularly references itself"; and deep recursion hits "Type instantiation is excessively deep and possibly infinite." A depth counter (a tuple used as "minus one") fixes the last two.

**Q12. Your recursive type fails with "Type instantiation is excessively deep and possibly infinite." What does that mean in a challenge, and how do you fix it?**

The compiler limits how deep it instantiates types so that it always terminates. A tail-recursive conditional type, where the recursive call is the entire branch, is allowed about 1,000 levels (`BuildTuple<999>` compiles, `BuildTuple<1000>` does not), while a recursive call nested inside another type hits the limit far sooner. Fixes, in order: move the recursive call into tail position by carrying the result in an accumulator parameter; add a depth counter so recursion stops early; or ask whether the challenge really needs unbounded depth. In an interview, saying that the limit exists and showing the accumulator version is the expected answer.

### Senior (5+ years)

**Q13. How does `UnionToIntersection` work, and where would you use it?**

`(U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never`. The first conditional distributes, producing a union of functions, one per member. Then `infer I` has to find one parameter type that fits all of them. Parameters are contravariant, so the only type that fits is the intersection of the members. It is used to merge a union of config objects or plugin APIs into one type. Know its quirks: `string | number` becomes `never`, and so does `boolean`, because `true & false` has no values. Recommendation: use it inside a library behind a named helper with tests, and do not expose it in application code, where an explicit interface is clearer.

**Q14. How do you keep a shared library's public types from breaking silently across releases and TypeScript upgrades?**

Write type tests for the public API: `Expect<Equal<...>>` for what callers should get and `// @ts-expect-error` for what must stay an error, in a test file that CI compiles with `tsc --noEmit`. A change that widens a return type or accepts a bad key then fails the build. Compile the tests with the options your consumers use (with `strict` on, and with any stricter flags you support), and against the oldest and newest TypeScript versions you support, because a new compiler can change inference or error locations. Recommendation: make type tests part of the definition of done for every exported generic type, and review any change to them as a possible breaking change.

**Q15. A typed form helper built on `Paths<T>` makes the editor slow on a model with 300 fields. What do you do?**

First confirm the cause: `tsc --extendedDiagnostics` shows the instantiation count, and `tsc --generateTrace <dir>` shows which types cost the most. `Paths` over a wide, deep model produces a union of thousands of string literals that is rebuilt wherever the helper is used. Options: cap the depth with a counter; compute `Paths<Model>` once into a named exported type so it is cached; split the model so each form section has its own smaller path type; or accept a plain `string` at a boundary and check it at runtime. Recommendation: keep the typed helper for small and medium models with a depth limit, and for very large models generate path constants (or split the model) rather than computing the union in the type checker.

> **Note:** Related questions answered elsewhere: [Mapped, Conditional and Template Literal Types](../../01-typescript/12-mapped-conditional-template-types/notes.md) (what mapped types, `infer`, `as` and `-?` do; distributive conditional types; why `IsNever` needs `[T]`; when type-level code is worth it; finding slow types), [Utility Types](../../01-typescript/11-utility-types/notes.md) (when to use each built-in, why `Omit` accepts typos, `Awaited`, filtering out `null`), [Type Operators](../../01-typescript/10-type-operators/notes.md) (`keyof`, indexed access, why `Object.keys` returns `string[]`), [Type Narrowing](../../01-typescript/06-type-narrowing/notes.md) (type guards and narrowing rules), [tsconfig and Strict Mode](../../01-typescript/16-tsconfig-and-strict-mode/notes.md) (`strictFunctionTypes` and method bivariance).

## References

- [TypeScript Handbook: Conditional Types](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html)
- [TypeScript Handbook: Mapped Types](https://www.typescriptlang.org/docs/handbook/2/mapped-types.html)
- [TypeScript Handbook: Template Literal Types](https://www.typescriptlang.org/docs/handbook/2/template-literal-types.html)
- [TypeScript Handbook: Indexed Access Types](https://www.typescriptlang.org/docs/handbook/2/indexed-access-types.html)
- [TypeScript: Utility Types](https://www.typescriptlang.org/docs/handbook/utility-types.html)
- [TypeScript wiki: Performance](https://github.com/microsoft/TypeScript/wiki/Performance)
- [type-challenges (community collection of challenges)](https://github.com/type-challenges/type-challenges)
