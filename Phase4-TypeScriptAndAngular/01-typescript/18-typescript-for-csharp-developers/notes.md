# TypeScript for C# Developers: Pitfalls

> TypeScript · Topic 18 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

TypeScript looks like C#. Both come from Microsoft, Anders Hejlsberg worked on both, and classes, interfaces, generics, `async`/`await` and access modifiers read almost the same. That resemblance is the trap: a C# developer reads TypeScript with C# rules and gets the wrong answer in exactly the places where the languages differ. TypeScript is a type checker over JavaScript, and its types describe shapes, not names; they vanish when the code runs; and the runtime underneath has its own rules for `null`, numbers, equality and `this`. This note collects those differences in one place, with a demo that prints what actually happens in each case: structural vs nominal typing, no runtime types or reflection, `null` vs `undefined`, the single `number` type, `==` vs `===`, `this`, overloads, compile-time-only `private`, and a few collection traps. Each section links to the topic that covers the feature in depth.

## The Differences at a Glance

| You expect (C#) | What TypeScript does | Section |
| --- | --- | --- |
| Two types with different names are different | Two types with the same shape are the same type | [Structural typing](#structural-vs-nominal-typing) |
| `GetType()`, `typeof(T)`, `is ITask`, reflection | Types are erased; only JavaScript values exist at runtime | [No runtime types](#no-runtime-types-or-reflection) |
| One `null` | `null` and `undefined`, which behave differently | [null and undefined](#null-and-undefined) |
| `int`, `long`, `decimal`, `double` | One `number` (a double), plus `bigint` | [One number type](#one-number-type) |
| `==` compares values sensibly; records compare by value | `==` converts types first; objects compare by reference | [Equality](#equality) |
| `this` is always the instance | `this` depends on how the function is called | [this](#this) |
| Several method bodies, picked at compile time | Several signatures, one body, dispatch written by you | [Overloads](#overloads) |
| `private` is enforced | `private` is checked only by the compiler; `#private` is enforced | [Access modifiers](#access-modifiers-are-compile-time-only) |
| `List<Dog>` is not a `List<Animal>`; LINQ is lazy | Arrays are covariant; array methods are eager | [Collections](#collections) |

## Structural vs Nominal Typing

C# is **nominal**: a value has a type because it was declared with that type's name. TypeScript is **structural**: a value fits a type if it has the right shape, whatever it was called ([Interfaces and type aliases](../04-interfaces-and-type-aliases/notes.md)). Most of the time this is convenient (any object with `id` and `title` can be passed where a `TaskSummary` is expected, with no `implements`). It hurts when two concepts share a shape:

```ts
type TaskIdPlain = string;
type ProjectIdPlain = string;
function getTaskPlain(id: TaskIdPlain): string {
  return `GET /api/Task/${id}`;
}
const someProjectId: ProjectIdPlain = 'project-7';
getTaskPlain(someProjectId); // compiles: both are just string
// →   wrong ID accepted: GET /api/Task/project-7
```

In C#, `Guid taskId` and `Guid projectId` have the same problem, and the fix there is a distinct type (`readonly record struct TaskId(Guid Value)`). The TypeScript equivalent is a **branded type**: intersect the base type with a property that exists only in the type system, so the two shapes differ:

```ts
type Brand<T, B extends string> = T & { readonly __brand: B };
type TaskId = Brand<string, 'TaskId'>;
type ProjectId = Brand<string, 'ProjectId'>;
const asTaskId = (value: string): TaskId => value as TaskId;

getTask(asProjectId('project-7'));
// ❌ Error: Argument of type 'ProjectId' is not assignable to parameter of type 'TaskId'.
getTask(asTaskId('task-42')); // →   branded ID: GET /api/Task/task-42
```

At runtime a `TaskId` is a plain string; the brand costs nothing. Create branded values in one place (where JSON is parsed or validated) so the `as` cast is not scattered through the code.

Classes are structural too. An object literal with the right fields is accepted where a class type is expected, but it is not an instance of the class:

```ts
class Money {
  amount = 0;
  currency = 'EUR';
}
const lookalike: Money = { amount: 5, currency: 'EUR' }; // compiles
lookalike instanceof Money; // → false
```

The exception: a class with a `private` or `protected` member is only compatible with itself and its subclasses (`Types have separate declarations of a private property 'secret'.`). That is the one place TypeScript behaves nominally.

## No Runtime Types or Reflection

Every type annotation, interface, type alias and generic type argument is removed before the code runs ([Why TypeScript](../01-why-typescript-and-setup/notes.md)). What remains is JavaScript, which knows only its own value types:

| C# | TypeScript at runtime |
| --- | --- |
| `obj.GetType()`, `typeof(T)` | `typeof value` returns one of `"string"`, `"number"`, `"bigint"`, `"boolean"`, `"symbol"`, `"undefined"`, `"object"`, `"function"` |
| `obj is ITask` | Not possible: `ITask` does not exist. Check the value instead (`'title' in obj`, a `kind` field) |
| `obj is TaskItem` (a class) | `obj instanceof TaskItem` works for classes, but not for plain objects from JSON |
| `typeof(T).GetProperties()` | Nothing. Generic `T` is gone, so a generic function cannot ask what `T` is |
| Attributes read with reflection | Decorator metadata, only where a decorator recorded it ([Decorators](../15-decorators/notes.md)) |
| `JsonSerializer.Deserialize<TaskItem>` creates a `TaskItem` with a real `DateTime` | `JSON.parse` creates plain objects; a date stays a string |

The demo shows the last row: after a JSON round trip, a `Date` comes back as a string, and the `as TaskItem` cast hides it (`→   after JSON, dueDate is a string | instanceof Date: false`). Converting is your job, ideally in a schema ([Runtime validation](../17-runtime-validation-and-api-contracts/notes.md)).

Erasure also explains an Angular surprise. In ASP.NET Core you register `services.AddScoped<ITaskApi, TaskApi>()` and inject `ITaskApi`. In Angular an interface cannot be a DI token, because there is nothing at runtime to look up:

```ts
interface ITaskApi {
  getAll(): string[];
}
const api = inject(ITaskApi);
// ❌ Error: 'ITaskApi' only refers to a type, but is being used as a value here.
```

Angular uses classes (which exist at runtime), abstract classes or an `InjectionToken` as keys instead ([Dependency injection](../../02-angular/11-dependency-injection-and-services/notes.md)).

## null and undefined

C# has one "no value". JavaScript has two, and they arrive from different places:

| | `undefined` | `null` |
| --- | --- | --- |
| Means | "Not set" | "Set to empty, on purpose" |
| Produced by | Unassigned variables, missing properties, missing arguments, functions without `return`, `array[99]` | JSON, DOM APIs (`getElementById`, `localStorage.getItem`), C# APIs sending `null` |
| In TypeScript types | Optional property `title?: string`, `string \| undefined` | `string \| null` |
| In `JSON.stringify` | The property is **dropped** | Kept as `null` |
| Triggers default parameter values | Yes | **No** |

The demo shows the two runtime differences that cause bugs:

```ts
JSON.stringify({ title: 'Draft', description: undefined, dueDate: null });
// → {"title":"Draft","dueDate":null}

function pageSizeOrDefault(size: number | null | undefined = 20) {
  return size;
}
pageSizeOrDefault(undefined); // → 20
pageSizeOrDefault(null);      // → null (the default does not apply)
```

The first matters for PATCH bodies: an `undefined` field is not sent at all, while `null` is sent and may clear the value on the server. Also prefer `??` over `||` for defaults: `||` replaces every falsy value, including `0` and `''` (`completed || 10` → `10` when `completed` is `0`; `completed ?? 10` → `0`).

Which one to use in your own code:

- Use `undefined` (optional properties, `?.`, `??`) for "absent" in your own models and parameters. It is what JavaScript produces by itself.
- Accept `null` where it comes from outside, such as DTOs from the C# API and DOM APIs, and type it as `| null` so the compiler makes you handle it.
- Do not use both for the same meaning in one type. To test for either, `value == null` is the one accepted use of `==` ([Type narrowing](../06-type-narrowing/notes.md)).

## One number Type

C# picks among `int`, `long`, `decimal` and `double`. JavaScript has one `number`, a 64-bit floating-point value like C#'s `double`, plus `bigint` for arbitrary-size integers ([Basic types](../02-basic-types-and-inference/notes.md) covers them in depth):

```ts
7 / 2;                        // → 3.5 (C# int division gives 3); use Math.trunc(7 / 2) → 3
0.1 + 0.2;                    // → 0.30000000000000004 (the same as C# double)
Number.MAX_SAFE_INTEGER + 2;  // → 9007199254740992 (integers above 2^53 - 1 lose precision)
const big = 9007199254740993n;
big + 1;
// ❌ Error: Operator '+' cannot be applied to types '9007199254740993n' and '1'.
```

There is no `decimal`: money needs integer minor units (cents), strings, or a decimal library.

## Equality

`==` converts its operands to a common type before comparing, with rules that surprise everyone. `===` compares without conversion. Use `===` (and `!==`) everywhere, except `value == null`:

| Expression | Result | Why |
| --- | --- | --- |
| `'' == 0` | `true` | `''` converts to `0` |
| `'0' == false` | `true` | Both convert to `0` |
| `null == undefined` | `true` | Special rule |
| `null === undefined` | `false` | Different values |
| `NaN === NaN` | `false` | Use `Number.isNaN(x)` |

TypeScript blocks some of these when it can see the types (`'' == 0` gives `This comparison appears to be unintentional because the types 'string' and 'number' have no overlap.`), but not when values are `unknown`, `any` or unions, as in the demo.

The bigger difference for C# developers is **objects**. There is no `Equals` override and no record value equality: `===` on objects and arrays compares references.

```ts
const a = { id: 1 };
const b = { id: 1 };
a === b; // → false (a C# record would compare by value)
```

The same applies to `Set` and `Map` keys: a `Map` keyed by `{ projectId, status }` objects never finds an entry for a new object with the same values. Use a primitive key (`${projectId}:${status}`), or compare a field such as `id`. Strings, like in C#, compare by value.

## this

In C#, `this` inside a method is always the instance, and a delegate created from a method (`Func<int> increment = counter.Increment;`) carries its target object. In JavaScript, `this` is decided by **how the function is called**. Call it as `obj.method()` and `this` is `obj`; take the method off the object and call it alone, and `this` is `undefined` ([Phase 3: this, call, apply and bind](../../../Phase3-FrontEnd/03-javascript/10-this-call-apply-bind/notes.md)):

```ts
class Counter {
  count = 0;
  increment(): number {
    return ++this.count;
  }
  incrementArrow = (): number => ++this.count; // an arrow function captures this
}

const counter = new Counter();
const detached = counter.increment; // compiles
detached();
// →   detached method: Cannot read properties of undefined (reading 'count')
const detachedArrow = counter.incrementArrow;
detachedArrow(); // →   detached arrow function: 1
```

This happens whenever a method is passed as a callback: `setTimeout(this.refresh, 5000)`, `addEventListener('click', this.onClick)`, `.subscribe(this.handle)`. The caller decides what `this` is: `undefined` for a plain call in class code (classes are always strict mode), the element for `addEventListener`, `window` for `setTimeout` in a browser. It is never your component, so `this.http` and similar fields are `undefined`. TypeScript does not report it unless the method declares a `this` parameter ([Functions](../03-functions/notes.md)). Fix it with an arrow function at the call site (`setTimeout(() => this.refresh(), 5000)`), an arrow-function property, or `.bind(this)`.

## Overloads

C# overloads are separate methods; the compiler picks one from the static types of the arguments. TypeScript overloads are several **signatures** over **one** implementation, and the implementation must work out at runtime which case it is in ([Functions](../03-functions/notes.md)):

```ts
function formatValue(value: number): string;
function formatValue(value: Date): string;
function formatValue(value: number | Date): string {
  // One function at runtime: the "overload resolution" is this check, written by you.
  return typeof value === 'number' ? value.toFixed(2) : value.toISOString().slice(0, 10);
}

formatValue(3.14159);        // → 3.14
formatValue(task.dueDate);   // → 2026-12-31
declare const either: number | Date;
formatValue(either);
// ❌ Error: No overload matches this call.
```

Consequences: the runtime check can only test what exists at runtime, so two overloads that take different interfaces with similar shapes cannot be told apart; the implementation signature is not callable from outside, which is why the union argument fails; and overloads cannot differ only by return type. A union parameter (`value: number | Date`) or two differently named functions are often simpler.

## Access Modifiers Are Compile-Time Only

`private`, `protected`, `public` and `readonly` are erased with the other types. The compiler stops `account.balance`, but the field is an ordinary property at runtime ([Classes](../08-classes/notes.md)):

```ts
class Account {
  private balance = 100;
  #pin = '1234';
}
const account = new Account();

account.balance;
// ❌ Error: Property 'balance' is private and only accessible within class 'Account'.
account['balance'];        // → 100 (bracket access compiles)
JSON.stringify(account);   // → {"balance":100}
```

`private` fields show up in `JSON.stringify`, `Object.keys`, the debugger and logs. JavaScript's own `#pin` is enforced by the runtime: it cannot be read from outside the class at all, and serialization skips it. Use `#` for anything that must stay private at runtime, such as a token held by a service. `readonly` likewise stops only assignments the compiler sees; `Object.freeze` enforces immutability at runtime.

## Collections

```ts
[10, 9, 1].sort();                   // → [ 1, 10, 9 ] (default sort compares as strings)
[10, 9, 1].sort((x, y) => x - y);    // → [ 1, 9, 10 ]

for (const key in ['api', 'ui']) {}  // key is '0', then '1': indexes, as strings
for (const tag of ['api', 'ui']) {}  // tag is 'api', then 'ui': C#'s foreach
```

Arrays are **covariant**: a `Dog[]` can be assigned to an `Animal[]`, and the compiler then lets you push a `Cat` into what is really the dog array:

```ts
const dogs: Dog[] = [new Dog()];
const animals: Animal[] = dogs; // compiles
animals.push(new Cat());
for (const dog of dogs) dog.bark();
// →   a Cat in Dog[]: dog.bark is not a function
```

C# arrays are covariant too, but the runtime throws `ArrayTypeMismatchException` on the bad store, and `List<T>` is invariant, so `List<Animal> animals = dogs;` does not compile. Expose `readonly Animal[]` when a function only reads.

Two more differences from LINQ and dictionaries:

- **Array methods are eager.** `tasks.filter(...).map(...)` runs immediately and builds a new array at each step. LINQ's `Where(...).Select(...)` is deferred until enumerated. For lazy pipelines, use generators or iterator helpers (`tasks.values().filter(...).map(...)`), available in current runtimes.
- **Object keys are strings.** `Object.keys({ 1: 'one' })` returns `['1']`. Use a `Map` when keys are numbers or objects.

## Common Mistakes

- **Assuming different type names make different types.** `TaskId` and `ProjectId` aliases of `string` are interchangeable; brand them if mixing them up is a real risk.
- **Using `instanceof` or a cast on JSON.** Parsed JSON is plain objects; `instanceof` is `false` and `as` checks nothing.
- **Expecting dates to survive JSON.** They come back as strings; convert them at the boundary.
- **Treating `null` and `undefined` as the same.** `undefined` disappears from JSON and triggers defaults; `null` does neither.
- **Using `||` for defaults.** It replaces `0` and `''`. Use `??`.
- **Comparing objects with `===` or using them as `Map` keys.** Both compare references.
- **Passing methods as callbacks.** `this` is lost; use an arrow function.
- **Writing C#-style overloads with different bodies.** There is one body; write the runtime dispatch yourself or use a union.
- **Relying on `private` to hide data at runtime.** It appears in JSON and logs. Use `#private`.
- **Calling `sort()` without a comparer, or using `for...in` on arrays.** Both behave differently from C#.
- **Injecting an interface in Angular.** Interfaces do not exist at runtime; use a class or an `InjectionToken`.

## Key Takeaways

- TypeScript types describe shapes, not names. Use branded types when two same-shaped concepts must not mix.
- Types do not exist at runtime: no reflection, no `typeof(T)`, no interface checks. Check values, and validate external data.
- `undefined` is "not set", `null` is "explicitly empty"; they differ in JSON, defaults and `??`/`||` behaviour.
- There is one `number` type (a double) and no `decimal`.
- Use `===`. Objects, arrays and `Map` keys compare by reference.
- `this` depends on the call site; arrow functions capture it.
- Overloads are signatures over one implementation that you dispatch yourself.
- `private` and `readonly` are compile-time only; `#private` and `Object.freeze` are enforced at runtime.
- Arrays are covariant, `sort()` sorts strings by default, `for...in` gives keys, and array methods are eager.

## Interview Questions

### Junior (0–1 year)

**Q1. A function expects a `TaskId` (an alias of `string`) and you pass a `ProjectId`. It compiles. Why, and how do you prevent it?**

Type aliases do not create new types, and TypeScript compares types by structure: both are `string`, so they are the same type. To make them incompatible, brand them: `type TaskId = string & { readonly __brand: 'TaskId' }`. A `ProjectId` then fails with "Argument of type 'ProjectId' is not assignable to parameter of type 'TaskId'". At runtime the value is still a plain string. It is the TypeScript version of wrapping a `Guid` in a C# `record struct TaskId`.

**Q2. Should you use `null` or `undefined` in your own code?**

Pick one meaning for each. A common convention is `undefined` for "absent" in your own models (optional properties, `?.`, `??`), because JavaScript produces it everywhere by itself, and `null` only where it comes from outside: JSON from the C# API and DOM APIs. Type the outside values as `| null` so the compiler forces a check, and avoid types where both `null` and `undefined` mean the same thing.

**Q3. Why does `JSON.parse(JSON.stringify(task))` give you a task whose `dueDate` is a string?**

JSON has no date type, so `JSON.stringify` writes the `Date` as an ISO string, and `JSON.parse` returns plain objects with that string. Nothing uses the `TaskItem` type to convert it back, because the type does not exist at runtime. In C#, `JsonSerializer.Deserialize<TaskItem>` knows the target type and creates a `DateTime`. In TypeScript, convert explicitly, ideally in a schema transform at the boundary.

**Q4. Why does `{ id: 1 } === { id: 1 }` return `false`, and how do you compare objects?**

`===` on objects compares references: two separately created objects are never equal, whatever their contents. There are no records with value equality and no `Equals` to override. Compare a key field (`a.id === b.id`), write a comparison function for the fields that matter, or use primitive keys (strings, numbers) when you need lookups in a `Set` or `Map`.

**Q5. Why does `[10, 9, 1].sort()` return `[1, 10, 9]`?**

Without a comparer, `sort` converts elements to strings and compares them as text, so `"10"` comes before `"9"`. Pass a comparer for numbers: `sort((a, b) => a - b)`. Note also that `sort` changes the array in place; `toSorted` returns a new one.

### Mid-level (2–4 years)

**Q6. In ASP.NET Core you inject `ITaskApi`. Why can't you do the same in Angular?**

Angular's injector looks up providers by a runtime key. A C# interface exists at runtime as a type the container can use as a key; a TypeScript interface is erased, so `inject(ITaskApi)` fails with "'ITaskApi' only refers to a type, but is being used as a value here." Use a class as the token (often an abstract class that plays the role of the interface), or an `InjectionToken<ITaskApi>` created as a value.

**Q7. How do TypeScript overloads differ from C# overloads?**

In C#, each overload is a separate method with its own body, and the compiler chooses one from the arguments' static types. In TypeScript, overloads are a list of signatures followed by one implementation; at runtime there is one function, and its body must inspect the arguments (`typeof`, `instanceof`, a property) to decide what to do. The implementation signature is hidden from callers, so passing a union that matches no single overload fails, and overloads cannot be distinguished by types that look the same at runtime.

**Q8. In a component, `setTimeout(this.refresh, 5000)` fails with `Cannot read properties of undefined (reading 'get')` inside `refresh`. Why does C# not have this problem, and how do you fix it?**

In C#, a method group converted to a delegate captures its target object. In JavaScript, `this` is set by the call: `this.refresh` passes the function alone, and `setTimeout` calls it with its own choice of `this` (`window` in a browser), not the component. Inside `refresh`, `this.http` is therefore `undefined`, and `this.http.get(...)` throws. Fix it with an arrow function at the call site (`setTimeout(() => this.refresh(), 5000)`), by declaring `refresh` as an arrow-function property, or with `this.refresh.bind(this)`.

**Q9. TypeScript let you add a `Cat` to a `Dog[]` through an `Animal[]` variable. Why, and what does C# do?**

TypeScript treats arrays as covariant: `Dog[]` is assignable to `Animal[]`, which is convenient but unsound, because `Animal[]` allows `push(new Cat())` into what is really the dog array. C# arrays are also covariant but check stores at runtime (`ArrayTypeMismatchException`), and `List<T>` is invariant, so the assignment does not compile. In TypeScript, accept `readonly Animal[]` in functions that only read, which makes the unsafe write impossible.

**Q10. What do you use in TypeScript where C# would use reflection?**

You design the runtime information in instead of reading it from types. Discriminant fields (`kind: 'task'`) tell union members apart. Schemas (Zod, Valibot) describe shapes as values and validate data. Classes and `InjectionToken`s act as runtime keys for DI. Keys passed as values (`keyof T` plus a property name string) replace `GetProperty`. Decorator metadata can record information on classes. Code generation (from OpenAPI, for example) replaces runtime discovery.

**Q11. A service stores the access token in a `private accessToken` field, and the token appears in an error log. Why didn't `private` prevent it?**

`private` is a compile-time check only. At runtime the field is an ordinary property, so `JSON.stringify(service)`, `console.log(service)` or an error reporter that serializes objects includes it, and bracket access (`service['accessToken']`) even compiles. Use a JavaScript `#accessToken` field, which the runtime hides from outside code and from `JSON.stringify`, and avoid logging whole objects.

**Q12. A C# developer writes `tasks.filter(isOpen).map(toRow).slice(0, 10)` expecting LINQ-like deferred execution. What actually happens?**

Each array method runs immediately and creates a new array: `filter` walks all tasks, `map` converts every open task, and only then does `slice` take ten. LINQ's `Where(...).Select(...).Take(10)` is lazy and would stop after ten results. For large inputs, reorder (`slice` first when possible), use a loop that stops early, or use iterator helpers or generators, which are lazy.

### Senior (5+ years)

**Q13. You lead a team of C# developers starting their first Angular project. What do you put in place to prevent C#-style mistakes?**

Make the compiler and linter carry the knowledge. Enable `strict` plus `noUncheckedIndexedAccess`, and typescript-eslint rules such as `no-explicit-any`, `eqeqeq` (with the `null` exception), `no-floating-promises`, `require-array-sort-compare` and `no-for-in-array`. Agree conventions: `undefined` for absent values in your own models, `#private` for secrets, arrow functions for callbacks, branded IDs at the API boundary, and validated, converted DTOs (dates as `Date`) at the HTTP layer. Run a short session on this note's differences and review the first features closely. Recommendation: strict compiler settings and lint rules first (they catch most of these automatically), then a small written convention list, then targeted code review during the first weeks.

**Q14. Should a large Angular codebase brand its IDs (`TaskId`, `ProjectId`) or keep plain strings?**

Branding catches a whole class of bugs (passing the wrong ID to an API call or route) at zero runtime cost. The costs: every ID must be created through a function or a cast at the boundary, generated API types use plain `string` and need mapping, templates and route parameters produce plain strings, and over-branding (emails, names) adds friction without much benefit. Recommendation: brand the identifiers of your main entities, create them in one place (the API layer, where responses are validated and route parameters are read), and keep other strings plain.

**Q15. A cache in an Angular service, `Map<{ projectId: string; status: string }, TaskRow[]>`, never returns a hit, so every filter change calls the API again. How do you debug and fix it?**

The symptom is a hit rate of zero, which you can confirm by logging `cache.size` growing with every request. `Map` compares object keys by reference, and each filter change creates a new key object, so no lookup ever matches, and the map also leaks memory because old keys are never reused. C# developers expect value equality from records or tuples. Fix it with a primitive key (`${projectId}:${status}`), or a nested `Map` per field, and bound the cache size or let entries expire. Recommendation: use primitive keys for maps and sets, add a size limit, and add a unit test that two equal filters hit the same entry.

> **Note:** Related questions answered elsewhere: [Why TypeScript, and setup](../01-why-typescript-and-setup/notes.md) (type erasure, `instanceof` with interfaces), [Basic types and type inference](../02-basic-types-and-inference/notes.md) (the `number` type, `bigint` for 64-bit IDs, money rounding), [Functions](../03-functions/notes.md) (typing `this`, writing overloads), [Interfaces and type aliases](../04-interfaces-and-type-aliases/notes.md) (structural typing, excess property checks), [Type narrowing](../06-type-narrowing/notes.md) (`== null`, `typeof` and `in` checks), [Classes](../08-classes/notes.md) (`private` vs `#private`, parameter properties), [Dependency injection](../../02-angular/11-dependency-injection-and-services/notes.md) (`InjectionToken`).

## References

- [TypeScript for the Java/C# Programmer (TypeScript Handbook)](https://www.typescriptlang.org/docs/handbook/typescript-in-5-minutes-oop.html)
- [Type Compatibility (TypeScript Handbook)](https://www.typescriptlang.org/docs/handbook/type-compatibility.html)
- [More on Functions: overloads and `this` (TypeScript Handbook)](https://www.typescriptlang.org/docs/handbook/2/functions.html)
- [Classes: member visibility (TypeScript Handbook)](https://www.typescriptlang.org/docs/handbook/2/classes.html)
- [MDN: Equality comparisons and sameness](https://developer.mozilla.org/docs/Web/JavaScript/Equality_comparisons_and_sameness)
- [MDN: this](https://developer.mozilla.org/docs/Web/JavaScript/Reference/Operators/this)
- [MDN: Private elements (`#`)](https://developer.mozilla.org/docs/Web/JavaScript/Reference/Classes/Private_properties)
- [MDN: Array.prototype.sort()](https://developer.mozilla.org/docs/Web/JavaScript/Reference/Global_Objects/Array/sort)
- [Microsoft Learn: Covariance and contravariance in generics](https://learn.microsoft.com/dotnet/standard/generics/covariance-and-contravariance)
