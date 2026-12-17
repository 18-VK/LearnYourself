// TypeScript type challenges with type-level tests.
//
// Check:  node learning-site/node_modules/typescript/bin/tsc --noEmit --strict --target es2022 --lib es2022,dom
//           --module nodenext <this file>
//         No output means every solution passes every test, and every @ts-expect-error line really errors.
// Run:    node challenges.ts   (Node 24 strips the types and runs the few value-level demos at the bottom)

// =====================================================================================
// 0. The test helpers
// =====================================================================================

// true only when X and Y are identical types (any, readonly and optional modifiers included)
export type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
export type NotEqual<X, Y> = true extends Equal<X, Y> ? false : true;
// Compiles only for `true`: a failing test is a compile error at the exact line
export type Expect<T extends true> = T;

// Why not a simpler equality? It calls types equal that are not:
type NaiveEqual<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false;
type WhyNotNaive = [
  Expect<Equal<NaiveEqual<any, string>, true>>, // naive: any "equals" string
  Expect<Equal<NaiveEqual<{ readonly a: 1 }, { a: 1 }>, true>>, // naive: readonly is ignored
  Expect<Equal<Equal<any, string>, false>>, // Equal gets both right
  Expect<Equal<Equal<{ readonly a: 1 }, { a: 1 }>, false>>,
];

// The type every challenge below is tested with
interface Todo {
  title: string;
  description?: string;
  readonly done: boolean;
  tags: string[];
}

// =====================================================================================
// 1. Re-implement the built-in utility types
// =====================================================================================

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

type Level1 = [
  Expect<Equal<MyPartial<Todo>, Partial<Todo>>>,
  Expect<Equal<MyRequired<Todo>, Required<Todo>>>,
  Expect<Equal<MyReadonly<Todo>, Readonly<Todo>>>,
  Expect<Equal<Mutable<Readonly<Todo>>["done"], boolean>>,
  Expect<Equal<MyPick<Todo, "title" | "done">, Pick<Todo, "title" | "done">>>,
  Expect<Equal<MyOmit<Todo, "tags">, Omit<Todo, "tags">>>,
  Expect<Equal<MyRecord<"a" | "b", number>, Record<"a" | "b", number>>>,
  Expect<Equal<MyExclude<"a" | "b" | "c", "a">, "b" | "c">>,
  Expect<Equal<MyExtract<string | number | boolean, string | boolean>, string | boolean>>,
  Expect<Equal<MyNonNullable<string | null | undefined>, string>>,
  Expect<Equal<MyReturnType<() => Promise<Todo>>, Promise<Todo>>>,
  Expect<Equal<MyParameters<(id: string, page?: number) => void>, [id: string, page?: number]>>,
  Expect<Equal<MyAwaited<Promise<Promise<number>>>, number>>,
  Expect<Equal<MyAwaited<string>, string>>,
];

// Constraints are part of the answer: they reject bad input at the call site
// @ts-expect-error Type '"nope"' does not satisfy the constraint 'keyof Todo'.
type BadPick = MyPick<Todo, "nope">;
// @ts-expect-error Type 'string' does not satisfy the constraint '(...args: any) => any'.
type BadReturn = MyReturnType<string>;
// A wrong answer fails its test, which is how the helper reports a bug
// @ts-expect-error Type 'false' does not satisfy the constraint 'true'.
type PartialIsNotTodo = Expect<Equal<MyPartial<Todo>, Todo>>;

// =====================================================================================
// 2. Classic challenges
// =====================================================================================

// Recurse into objects and arrays, but leave functions alone
export type DeepReadonly<T> = T extends (...args: any[]) => any
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

export type DeepPartial<T> = T extends (...args: any[]) => any
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export type TupleToUnion<T extends readonly unknown[]> = T[number];
export type First<T extends readonly unknown[]> = T extends readonly [infer F, ...unknown[]] ? F : never;
export type Last<T extends readonly unknown[]> = T extends readonly [...unknown[], infer L] ? L : never;
export type Length<T extends readonly unknown[]> = T["length"];
// ["a", "b"] as const → { a: "a"; b: "b" }
export type TupleToObject<T extends readonly PropertyKey[]> = { [K in T[number]]: K };

// Keys whose value type is assignable to V
export type KeysOfType<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T];

// Key remapping plus template literal types
export type Getters<T> = { [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K] };
export type EventHandlers<E extends string> = { [K in E as `on${Capitalize<K>}`]: () => void };

// Every dotted path into a nested object (arrays are treated as leaves)
export type Paths<T> = T extends readonly unknown[]
  ? never
  : T extends object
    ? { [K in keyof T & string]: K | `${K}.${Paths<T[K]>}` }[keyof T & string]
    : never;

// The same with a depth limit, so recursive data (a tree node that contains a tree node) still compiles.
// Depth is the maximum number of segments in a path.
type Prev = [never, 0, 1, 2, 3, 4, 5];
export type PathsUpTo<T, Depth extends number = 4> = Depth extends 0
  ? never
  : T extends readonly unknown[]
    ? never
    : T extends object
      ? { [K in keyof T & string]: K | `${K}.${PathsUpTo<T[K], Prev[Depth]>}` }[keyof T & string]
      : never;

interface TreeNode {
  name: string;
  child: TreeNode;
}

interface Settings {
  theme: { mode: "light" | "dark"; accent: string };
  pageSize: number;
  onSave: () => void;
  tags: string[];
}

const CARS = ["tesla", "model 3"] as const;

type Level2 = [
  Expect<
    Equal<
      DeepReadonly<{ a: { b: string[]; f: () => void } }>,
      { readonly a: { readonly b: readonly string[]; readonly f: () => void } }
    >
  >,
  Expect<Equal<DeepPartial<{ a: { b: number } }>, { a?: { b?: number } }>>,
  Expect<Equal<TupleToUnion<["a", 1, true]>, "a" | 1 | true>>,
  Expect<Equal<First<[3, 2, 1]>, 3>>,
  Expect<Equal<First<[]>, never>>,
  Expect<Equal<Last<readonly ["x", "y"]>, "y">>,
  Expect<Equal<Length<readonly ["a", "b", "c"]>, 3>>,
  Expect<Equal<TupleToObject<typeof CARS>, { tesla: "tesla"; "model 3": "model 3" }>>,
  Expect<Equal<KeysOfType<Settings, string>, never>>,
  Expect<Equal<KeysOfType<Todo, string>, "title">>,
  Expect<Equal<KeysOfType<Settings, Function>, "onSave">>,
  Expect<Equal<Getters<{ name: string; age: number }>, { getName: () => string; getAge: () => number }>>,
  Expect<Equal<EventHandlers<"click" | "focus">, { onClick: () => void; onFocus: () => void }>>,
  Expect<Equal<Paths<Settings>, "theme" | "theme.mode" | "theme.accent" | "pageSize" | "onSave" | "tags">>,
  Expect<Equal<PathsUpTo<Settings>, Paths<Settings>>>,
  Expect<Equal<PathsUpTo<TreeNode, 2>, "name" | "child" | "child.name" | "child.child">>,
];

// @ts-expect-error Type of property 'child' circularly references itself in mapped type '{ [K in "name" | "child"]: K | `${K}.${Paths<TreeNode[K]>}`; }'.
type TreePaths = Paths<TreeNode>;

// @ts-expect-error Type '[[1, 2]]' does not satisfy the constraint 'readonly PropertyKey[]'.
type NestedTuple = TupleToObject<[[1, 2]]>;

// DeepReadonly really is deep (a function, so these lines are only type-checked, never run)
function deepReadonlyIsDeep(frozen: DeepReadonly<Settings>): void {
  // @ts-expect-error Cannot assign to 'mode' because it is a read-only property.
  frozen.theme.mode = "dark";
  // @ts-expect-error Property 'push' does not exist on type 'readonly string[]'.
  frozen.tags.push("x");
}

// =====================================================================================
// 3. Edge cases: never, any, unions
// =====================================================================================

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

type Level3 = [
  Expect<Equal<BadIsNever<never>, never>>, // the surprise
  Expect<Equal<IsNever<never>, true>>,
  Expect<Equal<IsNever<undefined>, false>>,
  Expect<Equal<IsAny<any>, true>>,
  Expect<Equal<IsAny<unknown>, false>>,
  Expect<Equal<UnionToIntersection<{ a: 1 } | { b: 2 }>, { a: 1 } & { b: 2 }>>,
  Expect<Equal<IsUnion<string | number>, true>>,
  Expect<Equal<IsUnion<string>, false>>,
  Expect<Equal<IsUnion<never>, false>>,
  Expect<Equal<MyExclude<string | number, any>, never>>,
  Expect<NotEqual<unknown, any>>,
];

// Recursion has limits. A tail-recursive conditional type (the recursive call is the whole branch)
// is allowed about 1,000 levels; deeper than that is an error.
export type BuildTuple<N extends number, Acc extends unknown[] = []> = Acc["length"] extends N
  ? Acc
  : BuildTuple<N, [...Acc, unknown]>;
type DeepEnough = Expect<Equal<BuildTuple<999>["length"], 999>>;
// @ts-expect-error Type instantiation is excessively deep and possibly infinite.
type TooDeep = BuildTuple<1000>;

// =====================================================================================
// 4. Predict the narrowed type
// =====================================================================================

type Shape = { kind: "circle"; radius: number } | { kind: "square"; side: number };

function predictNarrowing(x: string | number | null, items: (number | null)[], shape: Shape): void {
  if (typeof x === "object") {
    const t: Expect<Equal<typeof x, null>> = true; // typeof null === "object"
  }
  const kept = items.filter((i) => i !== null);
  const t1: Expect<Equal<typeof kept, number[]>> = true; // inferred type predicate (TypeScript 5.5+)
  const truthy = items.filter(Boolean);
  const t2: Expect<Equal<typeof truthy, (number | null)[]>> = true; // Boolean is not a type guard
  const { kind } = shape;
  if (kind === "circle") {
    const t3: Expect<Equal<typeof shape, { kind: "circle"; radius: number }>> = true; // destructured discriminant
  }
  const keys = Object.keys(shape);
  const t4: Expect<Equal<typeof keys, string[]>> = true; // not (keyof Shape)[]: objects may have extra keys
  let label = "draft";
  const t5: Expect<Equal<typeof label, string>> = true; // let widens the literal
  const tuple = [1, "a"] as const;
  const t6: Expect<Equal<typeof tuple, readonly [1, "a"]>> = true;
}

// =====================================================================================
// 5. Predict the compiler error
// =====================================================================================

interface Point {
  x: number;
  y: number;
}
// @ts-expect-error Object literal may only specify known properties, and 'z' does not exist in type 'Point'.
const fresh: Point = { x: 1, y: 2, z: 3 };
const withExtra = { x: 1, y: 2, z: 3 };
const notFresh: Point = withExtra; // no error: excess-property checks apply only to fresh literals

type Handlers = { asProperty: (x: string) => void; asMethod(x: string): void };
const handlers: Handlers = {
  // @ts-expect-error Type '(x: "a") => void' is not assignable to type '(x: string) => void'.
  asProperty: (x: "a") => {},
  asMethod(x: "a") {}, // no error: method parameters stay bivariant even under strictFunctionTypes
};

function closures(param: string | undefined): void {
  if (param) setTimeout(() => console.log(param.length)); // fine: param is never reassigned
  let local: string | undefined = param;
  if (local) {
    // @ts-expect-error 'local' is possibly 'undefined'.
    setTimeout(() => console.log(local.length)); // the closure may run after the reassignment below
  }
  local = undefined;
}

function area(shape: Shape): number {
  switch (shape.kind) {
    case "circle":
      return Math.PI * shape.radius ** 2;
    default: {
      // @ts-expect-error Type '{ kind: "square"; side: number; }' is not assignable to type 'never'.
      const unhandled: never = shape;
      return unhandled;
    }
  }
}

// =====================================================================================
// 6. Value-level demos that use the types (these lines run under Node)
// =====================================================================================

function pick<T, K extends keyof T>(source: T, ...keys: K[]): MyPick<T, K> {
  const result = {} as MyPick<T, K>;
  for (const key of keys) result[key] = source[key];
  return result;
}

function deepFreeze<T>(value: T): DeepReadonly<T> {
  if (typeof value === "object" && value !== null) {
    for (const nested of Object.values(value)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value as DeepReadonly<T>;
}

function makeGetters<T extends Record<string, unknown>>(source: T): Getters<T> {
  const result: Record<string, () => unknown> = {};
  for (const key of Object.keys(source)) {
    result[`get${key.charAt(0).toUpperCase()}${key.slice(1)}`] = () => source[key];
  }
  return result as Getters<T>;
}

function getPath<T>(source: T, path: Paths<T>): unknown {
  return path.split(".").reduce<unknown>((current, key) => (current as Record<string, unknown>)[key], source);
}

const todo: Todo = { title: "Learn mapped types", done: false, tags: ["ts"] };
const settings: Settings = { theme: { mode: "light", accent: "teal" }, pageSize: 25, onSave: () => {}, tags: [] };

console.log("pick:", pick(todo, "title", "done"));
const frozenSettings = deepFreeze(settings);
console.log("deepFreeze, nested object frozen:", Object.isFrozen(frozenSettings.theme));
const user = makeGetters({ name: "Asha", age: 31 });
console.log("getters:", user.getName(), user.getAge());
console.log("getPath theme.accent:", getPath(settings, "theme.accent"));
console.log("area of a circle with radius 1:", area({ kind: "circle", radius: 1 }).toFixed(2));
console.log("all type tests are checked by tsc, not at runtime");
