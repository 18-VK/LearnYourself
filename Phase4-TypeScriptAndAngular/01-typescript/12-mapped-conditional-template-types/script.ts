// Topic 12: Mapped, conditional and template literal types
// Run: node script.ts   (most of this file is type-level code: tsc is the real test)
// Check: tsc --noEmit --strict --target es2022 --lib es2022,dom --module nodenext script.ts

export {}; // makes this file a module, so its names do not clash with DOM globals

// ---------------------------------------------------------------------------
// 0. A tiny type-level test kit
// ---------------------------------------------------------------------------
// Equal<A, B> is true only when A and B are identical, readonly and ? modifiers included.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
// Expect<X> compiles only when X is true, so each `type _x = Expect<...>` line is a test.
type Expect<T extends true> = T;

// A weaker check: mutual assignability. It cannot see readonly, and `any` passes everything.
type MutuallyAssignable<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type _k1 = Expect<MutuallyAssignable<{ readonly a: string }, { a: string }>>; // passes, wrongly
// @ts-expect-error Type 'false' does not satisfy the constraint 'true'.
type _k2 = Expect<Equal<{ readonly a: string }, { a: string }>>; // Equal sees the difference

interface TaskItem {
  id: string;
  title: string;
  done: boolean;
  dueDate?: string;
  readonly createdAt: string;
}

// ---------------------------------------------------------------------------
// 1. Mapped types: a loop over keys
// ---------------------------------------------------------------------------
type Flags<Keys extends string> = { [K in Keys]: boolean };
type Nullable<T> = { [K in keyof T]: T[K] | null };
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type AllRequired<T> = { [K in keyof T]-?: T[K] };
type Methods<T> = { [K in keyof T]: () => T[K] };

type _m1 = Expect<Equal<Flags<"canEdit" | "canDelete">, { canEdit: boolean; canDelete: boolean }>>;
type _m2 = Expect<Equal<Mutable<Pick<TaskItem, "createdAt">>, { createdAt: string }>>;
type _m3 = Expect<Equal<AllRequired<Pick<TaskItem, "dueDate">>, { dueDate: string }>>;
// Mapping over keyof T keeps the modifiers (a "homomorphic" mapped type):
type _m4 = Expect<Equal<Nullable<Pick<TaskItem, "createdAt">>, { readonly createdAt: string | null }>>;
type _m5 = Expect<Equal<Methods<Pick<TaskItem, "title">>, { title: () => string }>>;

const permissions: Flags<"canEdit" | "canDelete"> = { canEdit: true, canDelete: false };
console.log("1. flags:", permissions);
// → 1. flags: { canEdit: true, canDelete: false }

// ---------------------------------------------------------------------------
// 2. Key remapping with `as`: rename or drop keys
// ---------------------------------------------------------------------------
type Getters<T> = { [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K] };
type FormErrors<T> = { [K in keyof T as `${string & K}Error`]?: string };
type DataOnly<T> = { [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K] };

type _r1 = Expect<Equal<Getters<{ title: string; done: boolean }>, { getTitle: () => string; getDone: () => boolean }>>;
type _r2 = Expect<Equal<FormErrors<{ title: string }>, { titleError?: string }>>;
type _r3 = Expect<Equal<DataOnly<{ id: string; save(): void }>, { id: string }>>;

function toGetters<T extends object>(source: T): Getters<T> {
  const result: Record<string, () => unknown> = {};
  for (const key of Object.keys(source) as (keyof T & string)[]) {
    result[`get${key.charAt(0).toUpperCase()}${key.slice(1)}`] = () => source[key];
  }
  return result as Getters<T>; // the runtime loop cannot prove the type-level mapping: a cast is unavoidable
}

const getters = toGetters({ title: "Write notes", done: false });
console.log("2. getters:", getters.getTitle(), getters.getDone());
// → 2. getters: Write notes false

// @ts-expect-error Property 'getTitel' does not exist on type 'Getters<{ title: string; done: boolean; }>'. Did you mean 'getTitle'?
const typo = getters.getTitel; // reading a missing property gives undefined at runtime
void typo;

const formErrors: FormErrors<Pick<TaskItem, "title" | "dueDate">> = { titleError: "Title is required" };
console.log("2. form errors:", formErrors);
// → 2. form errors: { titleError: 'Title is required' }

// ---------------------------------------------------------------------------
// 3. Conditional types and infer: an `if` with pattern matching
// ---------------------------------------------------------------------------
type IsString<T> = T extends string ? true : false;
type ElementType<T> = T extends readonly (infer E)[] ? E : T;
type UnwrapPromise<T> = T extends Promise<infer V> ? V : T;
type FirstArg<F> = F extends (first: infer A, ...rest: any[]) => any ? A : never;
type PageData<T> = T extends { data: infer D; totalCount: number } ? D : never;
type NumericId<S> = S extends `${infer N extends number}` ? N : never;

type _c1 = Expect<Equal<IsString<"Todo">, true>>;
type _c2 = Expect<Equal<ElementType<TaskItem[]>, TaskItem>>;
type _c3 = Expect<Equal<ElementType<string>, string>>;
type _c4 = Expect<Equal<UnwrapPromise<Promise<TaskItem>>, TaskItem>>;
type _c5 = Expect<Equal<FirstArg<(id: string, page: number) => void>, string>>;
type _c6 = Expect<Equal<PageData<{ data: TaskItem[]; totalCount: number }>, TaskItem[]>>;
type _c7 = Expect<Equal<NumericId<"42">, 42>>;
type _c8 = Expect<Equal<NumericId<"abc">, never>>;

function firstOrSelf<T>(value: T): ElementType<T> {
  return (Array.isArray(value) ? value[0] : value) as ElementType<T>;
}

console.log("3. firstOrSelf:", firstOrSelf(["a", "b"]), firstOrSelf(7));
// → 3. firstOrSelf: a 7

// ---------------------------------------------------------------------------
// 4. Distributive conditional types: a map over union members
// ---------------------------------------------------------------------------
type ToArray<T> = T extends unknown ? T[] : never; // distributes
type ToArrayOnce<T> = [T] extends [unknown] ? T[] : never; // [T] switches distribution off

type _d1 = Expect<Equal<ToArray<string | number>, string[] | number[]>>;
type _d2 = Expect<Equal<ToArrayOnce<string | number>, (string | number)[]>>;
type _d3 = Expect<Equal<ToArray<boolean>, false[] | true[]>>; // boolean is true | false

type IsNever<T> = T extends never ? true : false;
type IsNeverFixed<T> = [T] extends [never] ? true : false;
type _d4 = Expect<Equal<IsNever<never>, never>>; // never is an empty union: nothing to map over
type _d5 = Expect<Equal<IsNeverFixed<never>, true>>;

type Shape = { kind: "circle"; radius: number } | { kind: "square"; side: number };
type KindOf<T> = T extends { kind: infer K } ? K : never;
type _d6 = Expect<Equal<KindOf<Shape>, "circle" | "square">>;

const mixed: ToArray<string | number> = ["a", "b"]; // string[] | number[]: one type per array
// @ts-expect-error Type '(string | number)[]' is not assignable to type 'string[] | number[]'.
const notMixed: ToArray<string | number> = ["a", 1];
console.log("4. distributive:", mixed);
// → 4. distributive: [ 'a', 'b' ]

// ---------------------------------------------------------------------------
// 5. Template literal types: string interpolation at the type level
// ---------------------------------------------------------------------------
type Entity = "task" | "project";
type Action = "created" | "deleted";
type EventName = `${Entity}:${Action}`; // every combination

type _t1 = Expect<Equal<EventName, "task:created" | "task:deleted" | "project:created" | "project:deleted">>;
type _t2 = Expect<Equal<Uppercase<"get" | "post">, "GET" | "POST">>;
type _t3 = Expect<Equal<Uncapitalize<"TaskItem">, "taskItem">>;

type CssLength = `${number}px` | `${number}rem`;
const width: CssLength = "12px";
// @ts-expect-error Type '"12"' is not assignable to type 'CssLength'.
const badWidth: CssLength = "12";

// Template literals + key remapping: a typed handler map
interface TaskEvents {
  created: { id: string; title: string };
  statusChanged: { id: string; done: boolean };
}
type Handlers<E> = { [K in keyof E as `on${Capitalize<string & K>}`]?: (payload: E[K]) => void };

const handlers: Handlers<TaskEvents> = {
  onCreated: (e) => console.log("5. created:", e.title),
  onStatusChanged: (e) => console.log("5. status changed:", e.id, e.done),
};
handlers.onCreated?.({ id: "1", title: "Write notes" });
// → 5. created: Write notes
handlers.onStatusChanged?.({ id: "1", done: true });
// → 5. status changed: 1 true

// Parsing a string type with infer and recursion: route parameters
type ParamNames<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;
type RouteParams<Path extends string> = { [K in ParamNames<Path>]: string };

type _t4 = Expect<Equal<RouteParams<"/api/Project/:projectId/Task/:taskId">, { projectId: string; taskId: string }>>;
type _t5 = Expect<Equal<RouteParams<"/api/Task">, {}>>;

function buildUrl<Path extends string>(path: Path, params: RouteParams<Path>): string {
  const values: Record<string, string> = params;
  return path.replace(/:(\w+)/g, (_match, name: string) => encodeURIComponent(values[name] ?? ""));
}

console.log("5. url:", buildUrl("/api/Task/:id/status", { id: "42" }), width);
// → 5. url: /api/Task/42/status 12px

// @ts-expect-error Argument of type '{}' is not assignable to parameter of type 'RouteParams<"/api/Task/:id/status">'.
buildUrl("/api/Task/:id/status", {});

void notMixed;
void badWidth;
