# Functions

> TypeScript · Topic 3 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

Functions are where most of the type annotations in a TypeScript codebase live. Local variables are inferred, but a parameter has nothing to infer from, so you write its type, and that signature becomes the contract every caller is checked against. TypeScript types the JavaScript function features you already know (optional and rest parameters, arrow functions, callbacks, `this`) and adds two of its own: **function types**, which play the role of C#'s `Func<>` and `Action<>` delegates, and **overloads**. This note covers parameter and return types, optional, default and rest parameters, function types, overloads, typing `this`, and why a callback typed to return `void` may still return a value. The JavaScript side is in [Functions](../../../Phase3-FrontEnd/03-javascript/05-functions/notes.md) and [this, call(), apply() and bind()](../../../Phase3-FrontEnd/03-javascript/10-this-call-apply-bind/notes.md).

## Parameter and return types

A parameter's type goes after its name, and the return type goes after the parameter list:

```ts
function add(a: number, b: number): number {
  return a + b;
}
console.log("1. add:", add(2, 3));
// → 1. add: 5

add(2);
// ❌ Error: Expected 2 arguments, but got 1.
add(1, 2, 3);
// ❌ Error: Expected 2 arguments, but got 3.
```

Plain JavaScript accepts both bad calls: a missing argument becomes `undefined` and an extra one is ignored. TypeScript checks the argument count, so every parameter is required unless you mark it optional (next section).

Parameters are never inferred from how the function is called. Without an annotation they would be `any`, and strict mode (`noImplicitAny`) reports that:

```ts
function scale(value, factor) {
  return value * factor;
}
// ❌ Error: Parameter 'value' implicitly has an 'any' type.
// ❌ Error: Parameter 'factor' implicitly has an 'any' type.
```

The one exception is **contextual typing**: when a function is written where a function type is expected, such as a callback, its parameters take their types from that slot (see "Function types" below).

### Return types: inferred, but worth writing on public functions

The compiler infers the return type from the `return` statements. That is fine for small local helpers, but an explicit return type catches mistakes inside the function instead of at every caller:

```ts
function label(n: number) {
  if (n > 0) {
    return "positive";
  }
} // inferred return type: string | undefined, so the forgotten branch leaks out to callers

function labelChecked(n: number): string {
  if (n > 0) {
    return "positive";
  }
}
// ❌ Error: Function lacks ending return statement and return type does not include 'undefined'.
```

Annotate the return type of exported functions, service methods and anything other people call: the signature is then a deliberate contract, and changing the body cannot silently change it.

| Return type | Meaning | Closest C# |
| --- | --- | --- |
| `string`, `number`, an object type, ... | The function returns a value of that type | Same |
| `void` | Returns nothing the caller should use (see "Callbacks that return `void`") | `void` |
| `never` | Never returns normally: always throws or loops forever | A method marked `[DoesNotReturn]` |
| `Promise<T>` | An `async` function that resolves to `T` ([Topic 14](../14-async-and-resource-management/notes.md)) | `Task<T>` |

## Optional, default and rest parameters

### Optional parameters

A `?` after the name makes a parameter optional. Inside the function its type includes `undefined`, so you must handle the missing case:

```ts
function greet(name: string, greeting?: string): string {
  return `${greeting ?? "Hello"}, ${name}`; // greeting: string | undefined
}
console.log("2. greet:", greet("Asha"), "|", greet("Asha", "Hi"));
// → 2. greet: Hello, Asha | Hi, Asha
```

Optional parameters must come after the required ones, because arguments are matched by position:

```ts
function bad(a?: number, b: number) {}
// ❌ Error: A required parameter cannot follow an optional parameter.
```

`greeting?: string` and `greeting: string | undefined` are not the same. The first can be left out; the second accepts `undefined` but must still be passed:

```ts
function needsArg(x: number | undefined) {}
needsArg();
// ❌ Error: Expected 1 arguments, but got 0.
needsArg(undefined); // ✅
```

### Default parameters

A default value makes the parameter optional for callers and gives it a definite type inside the function. The type is inferred from the default when you leave out the annotation:

```ts
type Priority = "Low" | "Medium" | "High";

function createTask(title: string, priority: Priority = "Medium", createdAt = new Date(0)): string {
  return `${title} (${priority}, ${createdAt.toISOString().slice(0, 10)})`;
}
// Callers see: (title: string, priority?: Priority, createdAt?: Date) => string

console.log("   createTask:", createTask("Write notes"), "|", createTask("Deploy", "High"));
// →    createTask: Write notes (Medium, 1970-01-01) | Deploy (High, 1970-01-01)
```

Two JavaScript rules carry over. The default is used when the argument is `undefined`, whether it was left out or passed explicitly, but not when it is `null`. And the default expression is evaluated on every call, so `createdAt = new Date()` gives each call the current time. C# is stricter here: an optional parameter's default must be a compile-time constant, so `DateTime created = DateTime.Now` does not compile.

### Rest parameters

A rest parameter collects the remaining arguments into an array, and its type is an array type:

```ts
function sum(...values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
console.log("   sum:", sum(), sum(1, 2, 3), sum(...[10, 20]));
// →    sum: 0 6 30
```

It is the counterpart of C#'s `params int[] values`, and like `params` it must be the last parameter.

### No named arguments: use an options object

TypeScript has no named arguments, so `search("api", undefined, 5)` is the only way to skip a positional parameter. Once a function has more than two or three optional settings, take a single object instead and destructure it with defaults:

```ts
function search({ term, page = 1, pageSize = 10 }: { term: string; page?: number; pageSize?: number }): string {
  return `term=${term}&page=${page}&pageSize=${pageSize}`;
}
console.log("3. options object:", search({ term: "api", pageSize: 5 }));
// → 3. options object: term=api&page=1&pageSize=5
```

The type goes after the whole pattern, not inside it. Inside a destructuring pattern, `name: other` means "rename", which surprises everyone once:

```ts
function draw({ shape: Shape, xPos: number = 100 }) {
  return shape;
}
// ❌ Error: Binding element 'Shape' implicitly has an 'any' type.
// ❌ Error: Cannot find name 'shape'. Did you mean 'Shape'?
```

For a larger options type, name it with an interface or type alias ([Topic 4](../04-interfaces-and-type-aliases/notes.md)).

| C# | TypeScript |
| --- | --- |
| `int page = 1` (constant defaults only) | `page = 1` (any expression, evaluated on each call) |
| `string? greeting = null` | `greeting?: string` |
| `params int[] values` | `...values: number[]` |
| Named arguments: `Search(term: "api", pageSize: 5)` | Options object: `search({ term: "api", pageSize: 5 })` |

## Function types

A **function type** describes a function's parameters and return type. It is how you type callbacks, event handlers and anything that takes or returns a function:

```ts
type BinaryOp = (a: number, b: number) => number; // like Func<double, double, double>
type Log = (message: string) => void; // like Action<string>

const multiply: BinaryOp = (x, y) => x * y; // x and y inferred from BinaryOp
const logLine: Log = (message) => console.log("4.", message);

function applyTwice(op: BinaryOp, start: number, value: number): number {
  return op(op(start, value), value);
}
logLine(`applyTwice(multiply, 2, 3) = ${applyTwice(multiply, 2, 3)}`);
// → 4. applyTwice(multiply, 2, 3) = 18
```

`multiply` has no annotations on `x` and `y`: contextual typing gives them `number` from `BinaryOp`. The same happens to every callback you pass to `map`, `filter` or an event listener, and the checks still apply: using a property the type does not have is an error.

Parameter names in a function type are required, even though only the types matter:

```ts
type Bad = (string) => void;
// ❌ Error: Parameter has a name but no type. Did you mean 'arg0: string'?
```

Without strict mode that line is not an error: it declares a parameter *named* `string` with type `any`.

| C# delegate | TypeScript function type |
| --- | --- |
| `Func<int, int, int>` | `(a: number, b: number) => number` |
| `Action<string>` | `(message: string) => void` |
| `Action` | `() => void` |
| `Predicate<T>` / `Func<T, bool>` | `(item: T) => boolean` |
| `Func<Task<User>>` | `() => Promise<User>` |
| A custom `delegate` declaration | A named `type` alias |

The big difference is that function types are **structural**. In C#, `Func<int, bool>` and `Predicate<int>` have the same signature but are different delegate types, and one cannot be assigned to the other. In TypeScript, any two function types with compatible parameters and return types are interchangeable, and parameter names don't matter. Generic function types such as `<T>(item: T) => T` are in [Generics](../09-generics/notes.md).

### Call signatures and construct signatures

A function in JavaScript is also an object, so it can have properties. An object type with a **call signature** describes both:

```ts
type Formatter = {
  (value: number): string; // call signature: note ':' instead of '=>'
  currency: string;
};
const formatPrice = ((value: number) => `${value.toFixed(2)} ${formatPrice.currency}`) as Formatter;
formatPrice.currency = "EUR";
console.log("   call signature:", formatPrice(19.5));
// →    call signature: 19.50 EUR
```

A **construct signature** describes something called with `new`, such as a class passed as a value: `type Ctor = new (name: string) => { name: string };`. Classes are in [Topic 8](../08-classes/notes.md).

### Fewer parameters are fine, more are not

A function that takes fewer parameters than the type allows is assignable, because JavaScript simply ignores extra arguments. A function that needs more is not, because the caller will never pass them:

```ts
const first: BinaryOp = (a) => a; // ✅ ignores the second argument

const tooMany: BinaryOp = (a: number, b: number, c: number) => a + b + c;
// ❌ Error: Type '(a: number, b: number, c: number) => number' is not assignable to type 'BinaryOp'.
//   Target signature provides too few arguments. Expected 3 or more, but got 2.
```

This rule is why `array.forEach(item => ...)` compiles even though `forEach` passes three arguments. It is also why a classic JavaScript bug gets past the compiler:

```ts
console.log("8. map(parseInt):", ["10", "10", "10"].map(parseInt));
// → 8. map(parseInt): [ 10, NaN, 2 ]
console.log("   map(s => parseInt(s, 10)):", ["10", "10", "10"].map((s) => parseInt(s, 10)));
// →    map(s => parseInt(s, 10)): [ 10, 10, 10 ]
```

`map` calls its callback with `(value, index, array)`. `parseInt(string, radix?)` accepts two parameters, so the type check passes, and the index becomes the radix: base 0 means "decide for me" (10), base 1 is invalid (`NaN`), and "10" in base 2 is 2. Wrap library functions in an arrow function that passes exactly the arguments you mean.

### Avoid the `Function` type

`Function` accepts any function, and calls through it are not checked: `fn("x")` compiles and returns `any`. Write the real signature instead; typescript-eslint's `no-unsafe-function-type` rule reports uses of `Function`.

### Methods vs function properties

There are two ways to declare a function member, and strict mode checks them differently:

```ts
interface Animal { name: string }
interface Dog extends Animal { bark(): void }

interface WithMethod { handle(a: Animal): void } // method syntax
interface WithProp { handle: (a: Animal) => void } // property syntax

const dogOnly = (d: Dog) => d.bark();
const m: WithMethod = { handle: dogOnly }; // compiles, then m.handle({ name: "cat" }) crashes
const p: WithProp = { handle: dogOnly };
// ❌ Error: Type '(d: Dog) => void' is not assignable to type '(a: Animal) => void'.
//   Types of parameters 'd' and 'a' are incompatible.
//     Property 'bark' is missing in type 'Animal' but required in type 'Dog'.
```

A handler that only accepts dogs cannot stand in for one that must accept any animal. That is **contravariance**, the same rule as C#'s `Action<in T>`: an `Action<Animal>` can be used as an `Action<Dog>`, not the reverse. The `strictFunctionTypes` option (part of `strict`) enforces it for function types, but method syntax is exempt for backward compatibility. Prefer property syntax for callback members in your own types so the check applies.

## Overloads

JavaScript has no overloading: a function has one body. TypeScript lets you declare several **overload signatures** for that one body, so callers get precise types for each way of calling it:

```ts
function toDate(isoText: string): Date; // overload 1
function toDate(year: number, month: number, day: number): Date; // overload 2
function toDate(first: string | number, month?: number, day?: number): Date { // implementation
  if (typeof first === "string") return new Date(first);
  return new Date(Date.UTC(first, (month ?? 1) - 1, day ?? 1));
}
console.log("5. overloads:", toDate("2026-03-01T00:00:00Z").toISOString(), "|", toDate(2026, 3, 1).toISOString());
// → 5. overloads: 2026-03-01T00:00:00.000Z | 2026-03-01T00:00:00.000Z

toDate(2026, 3);
// ❌ Error: No overload expects 2 arguments, but overloads do exist that expect either 1 or 3 arguments.
```

The rules:

- **Callers see only the overloads.** The implementation signature (the one with the body) is not callable from outside, so `toDate("x", 3)` is an error even though the implementation would accept it.
- **The implementation must be compatible with every overload.** Otherwise: `This overload signature is not compatible with its implementation signature.`
- **The body does the dispatching.** There is only one body at runtime, so it has to inspect its arguments with `typeof`, `Array.isArray` or similar ([Type narrowing](../06-type-narrowing/notes.md)).
- **Order matters.** The compiler picks the first overload that matches, so put the more specific signatures first.

### Prefer a union when only the type differs

Overloads cannot be called with a value whose type is a union of the overloads' parameter types:

```ts
function len(s: string): number;
function len(arr: unknown[]): number;
function len(x: string | unknown[]): number {
  return x.length;
}

declare const value: string | number[];
len(value);
// ❌ Error: No overload matches this call.
//   ...
```

One signature, `function len(x: string | unknown[]): number`, accepts both values and the union. The TypeScript team's own guidance is the same: use a union or an optional parameter when the overloads differ only in one parameter's type or in a trailing parameter. Overloads earn their place when the **return type depends on the arguments** or the argument lists differ in shape, as in `toDate`. The DOM's `document.createElement` is an example: `createElement("canvas")` returns `HTMLCanvasElement`, while an unknown tag name returns `HTMLElement`.

| | C# method overloads | TypeScript overloads |
| --- | --- | --- |
| Bodies | One per overload | One for all of them |
| Chosen | At compile time, and that body runs | At compile time for type checking only; the single body decides at runtime |
| At runtime | Separate methods in IL | Signatures erased; one JavaScript function |
| Union argument | Not applicable | Fails unless one overload accepts the whole union |

## Typing `this`

In JavaScript, `this` is decided by how a function is called, not where it is defined. A method called through its object gets that object; the same function called on its own gets `undefined` in strict-mode code (see [Losing `this` in callbacks](../../../Phase3-FrontEnd/03-javascript/10-this-call-apply-bind/notes.md#losing-this-in-callbacks)). Strict mode (`noImplicitThis`) refuses to guess:

```ts
function readCount() {
  return this.count;
}
// ❌ Error: 'this' implicitly has type 'any' because it does not have a type annotation.
```

You type `this` with a fake first parameter named `this`. It is erased from the JavaScript, callers never pass it, and the compiler checks every call site:

```ts
interface Counter {
  count: number;
  increment(this: Counter): number;
}
const counter: Counter = {
  count: 0,
  increment() {
    this.count += 1; // this: Counter
    return this.count;
  },
};
counter.increment();
console.log("6. this:", counter.increment());
// → 6. this: 2

const detached = counter.increment;
detached();
// ❌ Error: The 'this' context of type 'void' is not assignable to method's 'this' of type 'Counter'.
```

The demo calls `detached()` anyway (with `@ts-expect-error`) to show what the compiler prevented, then fixes it with `call`:

```ts
// →    detached call at runtime: Cannot read properties of undefined (reading 'count')
console.log("   bound call:", detached.call(counter));
// →    bound call: 3
```

The opposite declaration, `this: void`, states that a callback must not rely on `this`, for example in a library type such as `(this: void, event: Event) => void`. Arrow functions cannot declare a `this` parameter: they capture `this` from the surrounding code. That is why class code passes callbacks as arrow functions or as arrow-function class fields ([Classes](../08-classes/notes.md)).

## Callbacks that return `void`

A function type whose return type is `void` accepts functions that return a value. The value is not removed, but the caller's type says to ignore it:

```ts
const collected: number[] = [];
[1, 2, 3].forEach((n) => collected.push(n)); // push returns a number; forEach expects void
const onSaved: () => void = () => 42;
const result = onSaved(); // typed void: you can't use it as a number
console.log("7. void callbacks:", collected, "| onSaved() returned", result);
// → 7. void callbacks: [ 1, 2, 3 ] | onSaved() returned 42

const doubled: number = result * 2;
// ❌ Error: The left-hand side of an arithmetic operation must be of type 'any', 'number', 'bigint' or an enum type.
```

This exists so that ordinary code compiles: `forEach(n => collected.push(n))` should not fail just because `push` returns the new length. C# has a similar allowance: `Action a = () => list.Remove(x);` compiles although `Remove` returns `bool`.

The allowance is only for function **types**. A function **declaration** that states `: void` may not return a value:

```ts
function noValue(): void {
  return 1;
}
// ❌ Error: Type 'number' is not assignable to type 'void'.
```

### The trap: `async` callbacks where `void` is expected

An `async` function returns a `Promise`, and by the rule above a `Promise` is happily ignored:

```ts
declare function save(id: string): Promise<void>;

const callbacks: Array<() => void> = [];
callbacks.push(async () => {
  throw new Error("lost"); // compiles; nobody awaits this promise
});

["a", "b"].forEach(async (id) => {
  await save(id); // forEach does not wait: the loop ends before the saves do
});
```

Nothing awaits the promise, so its rejection is unhandled: the browser logs it in the console, and Node by default stops the process. C# has the same trap with `async void`: an `async` lambda passed to an `Action` parameter, as in `list.ForEach(async x => ...)`, cannot be awaited either. The fixes are the same in both languages: use a loop with `await` (`for (const id of ids) await save(id);`) or `await Promise.all(ids.map(save))`, and type callbacks that may be asynchronous as `() => void | Promise<void>` and await them. typescript-eslint's `no-misused-promises` rule reports promise-returning functions passed where a `void` return is expected. Typing promises is covered in [Topic 14](../14-async-and-resource-management/notes.md).

## Common Mistakes

- **Leaving parameters unannotated.** Without `strict` they become `any` silently, and every call to the function goes unchecked. Keep `noImplicitAny` on.
- **Confusing `x?: T` with `x: T | undefined`.** The first can be omitted; the second must be passed, even if only as `undefined`.
- **Expecting a default to apply for `null`.** Defaults apply only for `undefined`. An API that sends `null` bypasses them.
- **Writing types inside a destructuring pattern.** `{ shape: Shape }` renames `shape` to `Shape`. Put the type after the whole pattern.
- **Passing a method as a callback.** `setTimeout(counter.increment, 0)` loses `this`. Use an arrow function, `bind`, or a `this` parameter so the compiler catches it.
- **Passing `async` functions where `void` is expected.** `forEach(async ...)` and event emitters never await the promise, so errors are lost and work finishes out of order.
- **Passing library functions straight to `map`.** `map(parseInt)` compiles and returns `NaN`. Wrap the call in an arrow function.
- **Using `Function` or `(...args: any[]) => any` as a type.** Both switch off checking of arguments and results.

## Key Takeaways

- Annotate every parameter; let the compiler infer local variables; annotate the return type of anything exported.
- Optional (`?`), default (`= value`) and rest (`...values: T[]`) parameters are typed versions of the JavaScript features. Use an options object instead of named arguments.
- Function types such as `(a: number, b: number) => number` replace `Func<>` and `Action<>`, but they are structural, and callbacks get their parameter types from them by contextual typing.
- A function with fewer parameters is assignable to a function type; one with more is not.
- Overloads are several signatures for one body. Prefer unions unless the return type depends on the arguments.
- `this` is set by the call. A `this` parameter types it and lets the compiler reject detached calls.
- A `void`-returning function type accepts any return value, which is convenient for `forEach` and dangerous for `async` callbacks.

## Interview Questions

### Junior (0–1 year)

**Q1. How do you type a function's parameters and return value? Do you have to write the return type?**

Parameters take a type after the name, `function add(a: number, b: number): number`, and the return type goes after the parameter list. Parameters must be annotated (unless the function is a callback whose type comes from context), because the compiler does not infer them from calls. The return type is inferred from the `return` statements, so it is optional, but writing it on exported functions makes the contract explicit and reports a wrong or missing `return` inside the function instead of at the callers.

**Q2. What is the difference between an optional parameter and a default parameter?**

`greeting?: string` makes the parameter optional; inside the function its type is `string | undefined` and you handle the missing case yourself. `priority: Priority = "Medium"` also makes it optional for callers, but inside the function it always has a value, because the default fills in for `undefined`. Unlike C#, the default can be any expression and is evaluated on each call.

**Q3. What are rest parameters, and how do you type them?**

A rest parameter, `...values: number[]`, collects the remaining arguments into an array. Its type is always an array or tuple type. It is the TypeScript version of C#'s `params int[] values`, and it must be the last parameter. You call it with separate arguments, `sum(1, 2, 3)`, or by spreading an array, `sum(...numbers)`.

**Q4. How do you write the type of a function? What is the C# equivalent?**

With an arrow-style function type: `type BinaryOp = (a: number, b: number) => number;` or `type Log = (message: string) => void;`. They correspond to `Func<double, double, double>` and `Action<string>`. Parameter names are required in the type but do not affect compatibility. Unlike C# delegates, function types are structural, so two different aliases with the same shape are interchangeable.

**Q5. TypeScript has no named arguments. How do you design a function with many optional settings?**

Take one options object and destructure it with defaults: `function search({ term, page = 1, pageSize = 10 }: SearchOptions)`. Callers write `search({ term: "api", pageSize: 5 })`, which reads like named arguments, can skip any setting, and lets you add new settings later without breaking calls. Positional optional parameters force callers to pass `undefined` to skip one.

### Mid-level (2–4 years)

**Q6. How do overloads work in TypeScript, and how do they differ from C# overloads?**

You write several signatures without bodies, followed by one implementation whose signature is compatible with all of them. Callers see only the overload signatures; the implementation signature is hidden. The compiler picks the first matching overload to type-check a call, but at runtime there is one JavaScript function, so the body must examine its arguments to decide what to do. In C# each overload has its own body and the compiler binds the call to one of them.

**Q7. When should you use a union type or an optional parameter instead of overloads?**

When the signatures differ only in one parameter's type, or only by a trailing parameter. Overloads cannot be called with a union value: `len(value)` with `value: string | number[]` fails with "No overload matches this call", while a single `len(x: string | unknown[])` accepts it. Use overloads when the return type depends on which arguments were passed (`createElement("canvas")` returns `HTMLCanvasElement`) or the argument lists have different shapes.

**Q8. Why can a callback typed `() => void` return a value, when a function declared `(): void` cannot?**

For function types, `void` means "the caller ignores the result", so any return value is allowed; this lets `forEach(n => list.push(n))` compile even though `push` returns a number. A declaration's `: void` annotation describes that function's own body, so `return 1` is an error there. The result of calling a `() => void` value is typed `void`, so you can't accidentally use it.

**Q9. A function with fewer parameters can be passed where more are expected. Why is that allowed, and what bug does it allow?**

JavaScript ignores extra arguments, so a callback that uses only the first argument is safe; requiring every callback to declare `(value, index, array)` would be noise. The bug is the opposite case: a function that has an optional second parameter receives an argument it was not meant to get. `["10", "10", "10"].map(parseInt)` passes the index as `parseInt`'s radix and returns `[10, NaN, 2]`. The fix is to wrap it: `map(s => parseInt(s, 10))`.

**Q10. What is a `this` parameter, and when do you use it?**

A fake first parameter, `increment(this: Counter): number`, that declares what `this` must be. It is erased from the output and callers don't pass it, but the compiler checks each call: calling a detached method reports "The 'this' context of type 'void' is not assignable to method's 'this' of type 'Counter'". Use it for functions written for object literals or callback APIs that set `this`, and use `this: void` to say a callback must not use `this`. With `noImplicitThis` (part of `strict`), an untyped `this` in a standalone function is an error.

**Q11. What does `strictFunctionTypes` check, and why are methods treated differently?**

It checks function parameters contravariantly: a `(d: Dog) => void` handler is not assignable to `(a: Animal) => void`, because callers may pass any animal. This is the same rule as C#'s `Action<in T>`. Members written in method syntax, `handle(a: Animal): void`, are still checked bivariantly for compatibility with existing code such as the built-in array types, so the unsafe assignment compiles. Declaring callback members with property syntax, `handle: (a: Animal) => void`, gets the stricter check.

### Senior (5+ years)

**Q12. `async` handlers passed to an event emitter typed `() => void` sometimes fail silently in production. Why does the compiler allow it, and how do you prevent it?**

A `() => void` function type accepts any return value, including a `Promise`, so the emitter calls the handler and drops the promise. A rejection then becomes an unhandled rejection: logged in a browser console, or fatal in Node by default, and never seen by the code that should handle it. Ordering also breaks, because the emitter does not wait. This is the TypeScript form of C#'s `async void`. Options: type the callback as `() => void | Promise<void>` and await or catch the result in the emitter; catch inside every handler; or enforce it with typescript-eslint's `no-misused-promises` and `no-floating-promises`. Recommendation: turn on both lint rules in CI, and make any API that accepts callbacks that may be asynchronous declare and await the `Promise` return.

**Q13. You are designing the public API of a shared TypeScript library function. When do you choose overloads, a union parameter, an options object, or generics?**

A union parameter is the simplest and works when the return type does not depend on the input. Overloads are worth their cost when different argument shapes return different types, but each one is a separate contract to document and keep compatible, and callers holding a union value cannot use them. An options object scales best for optional settings and lets you add settings without breaking callers. Generics fit when the output type follows the input type ([Generics](../09-generics/notes.md)), and they often replace a growing list of overloads. Recommendation: start with one signature that takes required arguments plus an options object, use generics when output follows input, and add overloads only for a small, stable set of shapes such as `createElement`.

**Q14. An event bus in an existing codebase types every handler as `Function` and every payload as `any`. What problems does that cause, and how would you migrate it?**

No call is checked: handlers can be registered with the wrong parameters, payload property names can drift between publisher and subscriber, and renames are invisible to the compiler, so bugs show up as `undefined` at runtime. To migrate, define a map from event names to payload types and type the methods against it, for example `on<K extends keyof Events>(name: K, handler: (payload: Events[K]) => void)` ([Type operators](../10-type-operators/notes.md)). Introduce it beside the old API, move one event at a time, and then remove the untyped overload. Recommendation: migrate incrementally behind a typed facade, and add `no-unsafe-function-type` and a ban on `any` payloads so the untyped style cannot come back.

**Q15. A production error reads "Cannot read properties of undefined (reading 'count')" in code that passes a class method as a callback. How do you find and prevent this class of bug?**

The method was passed without its object, as in `setTimeout(this.tick, 1000)` or `items.forEach(this.handle)`, so `this` is `undefined` when it runs. Find it from the stack trace: the failing method was called by a timer, an array method or an event, not through its object. Fix it with an arrow function at the call site (`() => this.tick()`), an arrow-function class field, or `bind`. To prevent it, keep `strict` on so `noImplicitThis` applies, declare `this` parameters on functions that depend on `this`, and enable typescript-eslint's `unbound-method` rule, which reports class methods referenced without being called. Recommendation: use the lint rule in CI and prefer arrow functions for every callback in class code, including Angular components.

> **Note:** Related questions answered elsewhere: [Type narrowing](../06-type-narrowing/notes.md) (type guards `x is T` and assertion functions), [Classes](../08-classes/notes.md) (methods, arrow-function fields and `this` in classes), [Generics](../09-generics/notes.md) (generic functions and type argument inference), [Utility types](../11-utility-types/notes.md) (`ReturnType` and `Parameters`), [Async code and resource management](../14-async-and-resource-management/notes.md) (typing `async` functions and promises), [TypeScript for C# developers](../18-typescript-for-csharp-developers/notes.md) (overloads and `this` among the other pitfalls), [Functions (JavaScript)](../../../Phase3-FrontEnd/03-javascript/05-functions/notes.md) (declarations, expressions, arrow functions and closures).

## References

- [TypeScript Handbook: More on Functions](https://www.typescriptlang.org/docs/handbook/2/functions.html)
- [TypeScript Handbook: Type Compatibility (comparing two functions)](https://www.typescriptlang.org/docs/handbook/type-compatibility.html)
- [TypeScript: Do's and Don'ts (callbacks and overloads)](https://www.typescriptlang.org/docs/handbook/declaration-files/do-s-and-don-ts.html)
- [TSConfig reference: strictFunctionTypes](https://www.typescriptlang.org/tsconfig/#strictFunctionTypes)
- [TSConfig reference: noImplicitThis](https://www.typescriptlang.org/tsconfig/#noImplicitThis)
- [MDN: Default parameters](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/Default_parameters)
- [MDN: Rest parameters](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/rest_parameters)
- [MDN: this](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/this)
- [typescript-eslint: no-misused-promises](https://typescript-eslint.io/rules/no-misused-promises/)
- [typescript-eslint: unbound-method](https://typescript-eslint.io/rules/unbound-method/)
- [Microsoft Learn: Delegates (C# programming guide)](https://learn.microsoft.com/en-us/dotnet/csharp/programming-guide/delegates/)
- [Microsoft Learn: Named and optional arguments (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/programming-guide/classes-and-structs/named-and-optional-arguments)
- [Microsoft Learn: Covariance and contravariance in generics](https://learn.microsoft.com/en-us/dotnet/standard/generics/covariance-and-contravariance)
