# Decorators

> TypeScript · Topic 15 · Demo: [script.ts](script.ts) · Run: compile with `tsc`, then run the output with Node (Node cannot run decorators yet; commands in [Running the demo](#running-the-demo))

A decorator is a function you attach to a class or a class member with `@name`. It runs once, when the class is defined, receives the thing it decorates, and can replace it, wrap it, or record information about it for other code to read later. Decorators exist so that cross-cutting behaviour (logging, binding `this`, validation, routing, dependency injection) can be declared next to the code it applies to, instead of being repeated inside every method. A C# developer reads `@Component({...})` as an attribute, and the syntax invites that, but the model is different: an attribute is passive metadata that does nothing until someone reflects on it, while a decorator is code that executes. TypeScript also has **two** decorator systems: the standard one (TC39, the JavaScript proposal) and the older `experimentalDecorators` that Angular, NestJS and TypeORM grew up on. This note covers both, the five places you can put a standard decorator (class, method, getter/setter, field, accessor), the context object, metadata, and how Angular's compiler reads its decorators at build time and removes them from the output.

## Decorators vs C# Attributes

| | C# attribute | TypeScript decorator |
| --- | --- | --- |
| What it is | A class deriving from `Attribute`, stored as metadata in the assembly | A plain function |
| When it runs | Its constructor runs only when code calls `GetCustomAttributes` (reflection) | When the class definition is evaluated, once per class |
| Can it change behaviour? | Not by itself. A framework must read it (MVC reads `[HttpGet]`, EF reads `[Key]`) | Yes. It can return a replacement method, class or field initializer |
| Where it can go | Assemblies, types, members, parameters, return values | Classes and class members only. Parameters only in the legacy mode. Never on plain functions |
| Read later by | Reflection | `Symbol.metadata` (standard) or the `reflect-metadata` library (legacy) |
| Compile-time reading | Source generators (`[LoggerMessage]`, `[JsonSerializable]`) | The Angular compiler (see [How Angular Uses Decorators](#how-angular-uses-decorators)) |

The closest C# equivalent of a decorator that *changes* behaviour is not an attribute but an aspect-oriented tool or a proxy (Castle DynamicProxy, an MVC action filter wrapping the action). The closest equivalent of what Angular does with its decorators is a Roslyn source generator: a build step that reads attributes and writes code.

## Two Decorator Systems

TypeScript 5.0 added support for the standard decorators proposal. Before that, TypeScript had its own implementation of an earlier draft, switched on with the `experimentalDecorators` compiler option. Both still exist, and the option decides which one your project compiles:

| | Standard decorators | `experimentalDecorators` (legacy) |
| --- | --- | --- |
| Enabled by | Default (the option is off) | `"experimentalDecorators": true` in `tsconfig.json` |
| Signature | `(value, context)` | `(target, propertyKey, descriptor)` for methods |
| Parameter decorators | No (`Decorators are not valid here.`) | Yes, e.g. `constructor(@Inject(TOKEN) api)` |
| Type metadata (`emitDecoratorMetadata`) | No | Yes, with the `reflect-metadata` polyfill |
| Metadata | `context.metadata` and `Symbol.metadata` (TypeScript 5.2+) | `Reflect.defineMetadata` from `reflect-metadata` |
| Accessor decorators (wrap `get`/`set`/`init` of an `accessor` field) | Yes | No (called as a property decorator) |
| Used by | New libraries, your own code | Angular (its CLI template turns the option on), NestJS, TypeORM, class-validator, InversifyJS |

A function written for one system does not fit the other. Under `experimentalDecorators`, a standard method decorator fails because TypeScript calls it with the legacy arguments:

```ts
// tsconfig: "experimentalDecorators": true
function std(method: (...args: never[]) => unknown, context: ClassMethodDecoratorContext) {
  return method;
}

class Y {
  @std go(): void {}
  // ❌ Error: Unable to resolve signature of method decorator when called as an expression.
  //   Argument of type 'Y' is not assignable to parameter of type '(...args: never[]) => unknown'.
}
```

> **Note:** The rest of this note uses standard decorators unless it says otherwise. Use them in your own code. Use the legacy form only when a framework requires it, and then follow the framework's documentation, because the option applies to the whole project.

## Running the Demo

Decorators are not erasable syntax: they turn into function calls, so Node's type stripping cannot run them. Node 24 stops at the first `@`:

```text
$ node script.ts
  @logged
  ^

SyntaxError: Invalid or unexpected token
```

Compile with `tsc` instead, into a folder outside the repo, and run the JavaScript. From the `15-decorators` folder in Git Bash (or any Unix shell):

```bash
# npx -p typescript fetches the compiler if it is not installed
npx -p typescript tsc script.ts --target es2022 --lib esnext,dom --outDir /tmp/ts15
node /tmp/ts15/script.js
```

Each flag has a reason:

| Flag | Why |
| --- | --- |
| `--target es2022` | No JavaScript engine runs decorators natively yet. With an older target, `tsc` rewrites them into helper calls (`__esDecorate`, `__runInitializers`). With `--target esnext` it leaves the `@` syntax in the output and Node fails again |
| `--lib esnext,dom` | `esnext` includes `esnext.decorators`, which declares `Symbol.metadata` for section 6. `dom` declares `console`, since there is no `@types/node` in the repo |
| `--outDir /tmp/ts15` | Keeps the compiled `.js` out of the repo |

The demo prints six labelled sections. The output is quoted next to each example below.

## Method Decorators

A method decorator receives the original method and a context object. If it returns a function, that function replaces the method. This is the decorator pattern from object-oriented design, applied by the language:

```ts
function logged<This, Args extends unknown[], R>(
  method: (this: This, ...args: Args) => R,
  context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => R>,
) {
  const name = String(context.name);
  return function (this: This, ...args: Args): R {
    console.log(`  enter ${name}(${args.join(', ')})`);
    const result = method.call(this, ...args);
    console.log(`  exit ${name} with ${String(result)}`);
    return result;
  };
}

class PriceCalculator {
  @logged
  total(price: number, quantity: number): number {
    return price * quantity;
  }
}

console.log('  result:', new PriceCalculator().total(250, 3));
// →   enter total(250, 3)
// →   exit total with 750
// →   result: 750
```

The generic parameters `This`, `Args` and `R` keep the replacement type-safe: it takes the same arguments and returns the same type as the original. The replacement must be a regular `function`, not an arrow function, so that `this` is the instance it is called on ([Phase 3: `this`, call, apply and bind](../../../Phase3-FrontEnd/03-javascript/10-this-call-apply-bind/notes.md)).

A decorator only accepts the targets its signature allows. `logged` declares `ClassMethodDecoratorContext`, so putting it on a field fails, and decorators are never allowed on plain functions:

```ts
class X {
  @logged name = 'x';
  // ❌ Error: Unable to resolve signature of property decorator when called as an expression.
}

@logged
function f() {}
// ❌ Error: Decorators are not valid here.
```

## When Decorators Run, and in What Order

Decorators run when the class is defined, not when an instance is created or a method is called. With several decorators on one member, the expressions after `@` (here, calls to a decorator **factory**, a function that returns a decorator) are evaluated top to bottom, and the decorators they return are applied bottom to top, like nested calls `first(second(run))`:

```ts
function trace(label: string) {
  console.log(`  evaluate @trace('${label}')`);
  return function (_method: unknown, context: ClassMethodDecoratorContext): void {
    console.log(`  apply @trace('${label}') to ${String(context.name)}`);
  };
}

class OrderDemo {
  @trace('first')
  @trace('second')
  run(): void {}
}

new OrderDemo();
new OrderDemo();
// →   evaluate @trace('first')
// →   evaluate @trace('second')
// →   apply @trace('second') to run
// →   apply @trace('first') to run
// →   class defined, no instance created yet
// →   two instances created, nothing more was printed
```

Member decorators are applied before the class decorator. That is why a class decorator can read what member decorators recorded (the routing example in [Metadata](#metadata) depends on it).

## The Context Object

Every standard decorator receives a context as its second argument. Its type depends on what is decorated (`ClassMethodDecoratorContext`, `ClassFieldDecoratorContext`, and so on, declared in TypeScript's `lib.decorators.d.ts`):

| Property | Meaning |
| --- | --- |
| `kind` | `"class"`, `"method"`, `"getter"`, `"setter"`, `"field"` or `"accessor"` |
| `name` | The member's name (a `string` or `symbol`), or the class name |
| `static`, `private` | Whether the member is `static`, or a `#private` member (members only) |
| `access` | `get` / `set` / `has` functions that read the member on any instance (members only) |
| `addInitializer(fn)` | Registers code to run for each new instance (members) or once after the class is defined (classes) |
| `metadata` | An object shared by all decorators of the class, exposed later as `Class[Symbol.metadata]` |

What each kind receives and may return:

| Kind | First argument | May return |
| --- | --- | --- |
| Class | The class | A replacement class |
| Method | The method | A replacement method |
| Getter / setter | The getter or setter function | A replacement getter or setter |
| Field | `undefined` (fields have no value until an instance exists) | An initializer function `(initial) => newInitial` |
| Accessor | `{ get, set }` of the generated storage | `{ get?, set?, init? }` |

## Field and Accessor Decorators

A field decorator cannot see or wrap the field, because the field does not exist until the constructor runs. What it can do is return an **initializer**: a function that receives the initial value for each new instance and returns the value to store:

```ts
function trimmed<This>(_value: undefined, _context: ClassFieldDecoratorContext<This, string>) {
  return (initial: string): string => initial.trim();
}

class TaskDraft {
  @trimmed title = '   Write the decorators note   ';
}

console.log(`  title: "${new TaskDraft().title}"`);
// →   title: "Write the decorators note"
```

The initializer runs once, at construction. Later assignments (`draft.title = '  x  '`) are not trimmed. To intercept every assignment, use an **auto-accessor**: the `accessor` keyword (TypeScript 4.9+, part of the same proposal) turns a field into a private storage slot plus a generated getter and setter, and an accessor decorator can wrap that pair:

```ts
function range(min: number, max: number) {
  return function <This>(
    target: ClassAccessorDecoratorTarget<This, number>,
    context: ClassAccessorDecoratorContext<This, number>,
  ): ClassAccessorDecoratorResult<This, number> {
    const check = (value: number): number => {
      if (value < min || value > max) {
        throw new RangeError(`${String(context.name)} must be between ${min} and ${max}, got ${value}`);
      }
      return value;
    };
    return {
      init: (initial) => check(initial),
      set(value) {
        target.set.call(this, check(value));
      },
    };
  };
}

class TaskProgress {
  @range(0, 100) accessor percent = 0;
}

const progress = new TaskProgress();
progress.percent = 40;
console.log('  percent:', progress.percent);
// →   percent: 40
try {
  progress.percent = 140;
} catch (error) {
  console.log('  caught:', (error as Error).message);
}
// →   caught: percent must be between 0 and 100, got 140
```

This is the closest thing to a C# property with validation in its setter, declared once and reused. `range` is also a decorator factory: `@range(0, 100)` calls it with arguments, and the function it returns is the decorator.

## `addInitializer`

`addInitializer` registers a function that runs for every new instance, with `this` set to that instance. The classic use is binding methods, so a method passed as a callback keeps its `this`:

```ts
function bound<This extends object, Args extends unknown[], R>(
  method: (this: This, ...args: Args) => R,
  context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => R>,
): void {
  context.addInitializer(function (this: This) {
    Object.defineProperty(this, context.name, { value: method.bind(this) });
  });
}

class Counter {
  count = 0;

  @bound
  increment(): number {
    return ++this.count;
  }
}

const counter = new Counter();
const increment = counter.increment; // detached, as when passed to addEventListener
increment();
console.log('  count after a detached call:', counter.count);
// →   count after a detached call: 1
```

Without `@bound`, the detached call would throw, because `this` would be `undefined` inside `increment`. In a C# delegate the target object travels with the method, so this problem does not exist there.

## Class Decorators

A class decorator receives the class itself. It can register the class somewhere, or return a replacement class (usually a subclass):

```ts
const registry = new Map<string, new () => object>();

function register(name: string) {
  return function (value: new () => object, _context: ClassDecoratorContext): void {
    registry.set(name, value);
  };
}

@register('email')
class EmailNotifier {
  send(message: string): string { return `email: ${message}`; }
}

const Notifier = registry.get('email')!;
console.log(new Notifier() instanceof EmailNotifier); // → true
```

A decorator can change what the class does at runtime, but **not its type**. If a class decorator returns a subclass with an extra field, TypeScript still types instances as the original class:

```ts
function withCreatedAt<T extends new (...args: any[]) => object>(value: T, _context: ClassDecoratorContext<T>) {
  return class extends value {
    createdAt = '2026-01-01';
  };
}

@withCreatedAt
class TaskEntity {
  title = 'a';
}

new TaskEntity().createdAt;
// ❌ Error: Property 'createdAt' does not exist on type 'TaskEntity'.
```

So decorators that add members are a poor fit for TypeScript. Use them to wrap or record, and add members with ordinary inheritance or composition.

## Metadata

Attributes in C# are useful because a framework can read them later. Standard decorators get the same ability from **decorator metadata** (TypeScript 5.2+): every decorator of a class receives the same `context.metadata` object, and after the class is defined that object is available as `TheClass[Symbol.metadata]`. The demo builds a tiny router the way ASP.NET Core reads `[Route]` and `[HttpGet]`:

```ts
type Route = { verb: 'GET' | 'POST'; path: string; handler: string };

function controller(prefix: string) {
  return function (_class: unknown, context: ClassDecoratorContext): void {
    context.metadata.prefix = prefix;
  };
}

function route(verb: Route['verb'], path: string) {
  return function (_method: unknown, context: ClassMethodDecoratorContext): void {
    const routes = (context.metadata.routes ??= []) as Route[];
    routes.push({ verb, path, handler: String(context.name) });
  };
}

@controller('api/task')
class TaskApiController {
  @route('GET', '{id}')
  getById(): void {}

  @route('POST', '')
  create(): void {}
}

printRouteTable(TaskApiController); // reads TaskApiController[Symbol.metadata]
// →   GET /api/task/{id} -> getById
// →   POST /api/task -> create
```

`Symbol.metadata` is new, and Node 24 does not define it yet. The compiled code only creates the metadata object when the symbol exists, so the demo's first statement adds it (the usual polyfill):

```ts
(Symbol as { metadata?: symbol }).metadata ??= Symbol('Symbol.metadata');
```

Without that line, `context.metadata` is `undefined` and section 6 throws. If a decorator that records metadata works in one environment and fails in another, check this first.

## Legacy Decorators (`experimentalDecorators`)

You will meet the legacy form in Angular, NestJS and ORM code. A method decorator receives the prototype, the member name and the property descriptor, and changes the descriptor in place:

```ts
// tsconfig: "experimentalDecorators": true
function log(target: object, propertyKey: string, descriptor: PropertyDescriptor): void {
  const original = descriptor.value as (...args: unknown[]) => unknown;
  descriptor.value = function (this: unknown, ...args: unknown[]) {
    console.log(`call ${propertyKey}`);
    return original.apply(this, args);
  };
}
```

Two legacy features have no standard equivalent, and they are why frameworks have not all moved:

- **Parameter decorators.** `constructor(@Inject(API_URL) url: string)` attaches information to a constructor parameter. Standard decorators reject it with `Decorators are not valid here.`
- **`emitDecoratorMetadata`.** With this option, `tsc` writes the parameter and property types into the output (`__metadata("design:paramtypes", [String])`), and a DI container reads them with `reflect-metadata` to know what to inject. This is the only way TypeScript types survive to runtime, and it only records what the compiler could see (an interface becomes `Object`).

## How Angular Uses Decorators

Angular's class decorators (`@Component`, `@Directive`, `@Pipe`, `@Injectable`, `@NgModule`) carry configuration, much like `[ApiController]` and `[Route]`. Angular does not run them in the browser. Its ahead-of-time (AOT) compiler, `ngc`, which the Angular CLI runs on every build, reads the decorator arguments as data, compiles the template into JavaScript, and replaces the decorator with static fields on the class. Given this component:

```ts
import { Component, input } from '@angular/core';

@Component({
  selector: 'app-task-card',
  template: `<h3>{{ title() }}</h3>`,
})
export class TaskCard {
  readonly title = input.required<string>();
}
```

the compiler emits (shortened):

```js
export class TaskCard {
    title = input.required(/* ... */);
    static ɵfac = function TaskCard_Factory(__ngFactoryType__) { return new (__ngFactoryType__ || TaskCard)(); };
    static ɵcmp = /*@__PURE__*/ i0.ɵɵdefineComponent({ type: TaskCard, selectors: [["app-task-card"]],
        inputs: { title: [1, "title"] }, decls: 2, vars: 1,
        template: function TaskCard_Template(rf, ctx) { /* create <h3>, then update its text from ctx.title() */ } });
}
```

What this shows:

- **The decorator is gone.** `ɵfac` (a factory) and `ɵcmp` (the component definition, with the compiled template) replace it. An `@Injectable` class gets `ɵfac` and `ɵprov` the same way. These `ɵ` names are internal and change between versions; the point is that the work happens at build time. The compiler option `annotationsAs` controls this, and its default is to replace decorators with static fields, which helps tree-shaking.
- **A copy of the metadata survives only in development builds**, inside an `ngDevMode` check, for tooling. Production builds drop it.
- **The arguments must be known at build time.** The compiler evaluates them without running your app. Literals, `const` values and references to classes work. A value computed at runtime does not:

```ts
function buildTemplate(): string {
  return Math.random() > 0.5 ? '<p>A</p>' : '<p>B</p>';
}

@Component({ selector: 'app-dynamic', template: buildTemplate() })
export class Dynamic {}
// ❌ Error: NG1010: template must be a string
//   Value could not be determined statically.
```

Because Angular's compiler handles its own decorators, Angular does not need `emitDecoratorMetadata` or `reflect-metadata`: it reads constructor parameter types from the source. The CLI's workspace template still sets `"experimentalDecorators": true`, which keeps legacy forms such as constructor parameter decorators (`@Inject()`, `@Optional()`) compiling.

Modern Angular has also replaced most of its **member** decorators with functions, which are easier to type and work with signals:

| Legacy decorator | Modern function or option | Covered in |
| --- | --- | --- |
| `@Input()`, `@Output()` | `input()`, `output()`, `model()` | [Inputs and outputs](../../02-angular/05-inputs-and-outputs/notes.md) |
| `@ViewChild()`, `@ContentChild()` | `viewChild()`, `contentChild()` | [Lifecycle and view queries](../../02-angular/07-lifecycle-and-view-queries/notes.md) |
| `@HostBinding()`, `@HostListener()` | The `host` property of `@Component` / `@Directive` | [Directives](../../02-angular/09-directives/notes.md) |
| `constructor(@Inject(TOKEN) x)`, `@Optional()` | `inject(TOKEN)`, `inject(TOKEN, { optional: true })` | [Dependency injection](../../02-angular/11-dependency-injection-and-services/notes.md) |

The class decorators remain. In a new Angular codebase you write decorators, but you rarely write your own.

## When to Write Your Own Decorator

Decorators fit behaviour that wraps many methods the same way (logging, timing, `@bound`), declarative registration that your own code reads back (routes, commands), and validating `accessor` values. They fit poorly when they must add members (the type does not change), when a reader needs to see the logic at the call site, or when Angular already offers a function for the job (`input()`, `inject()`, interceptors). A higher-order function (`const total = logged(rawTotal)`) does the same job as a method decorator without a class, a compiler option or a build step. Prefer it unless the decorator form makes the code clearly easier to read.

## Common Mistakes

- **Expecting a decorator to run per call or per instance.** The decorator runs once, when the class is defined. Only the function it returns (or an `addInitializer` callback) runs per call or per instance.
- **Running decorator code with `node file.ts`.** Type stripping cannot handle decorators. Compile with `tsc` (or a bundler that supports them) and run the output.
- **Mixing the two systems.** A standard decorator in a project with `experimentalDecorators: true` fails with "Unable to resolve signature of ... decorator", and a legacy one without the option fails with the same error ("The runtime will invoke the decorator with 2 arguments, but the decorator expects 3."). Check the option before copying a decorator from a blog post.
- **Expecting a field decorator to see the value.** It receives `undefined`; return an initializer, or use `accessor` to intercept every assignment.
- **Expecting a class decorator to add members to the type.** Runtime gets them; TypeScript does not.
- **Forgetting the `Symbol.metadata` polyfill.** Without it, `context.metadata` is `undefined` in Node and older browsers.
- **Computing Angular decorator arguments at runtime.** `template: buildTemplate()` fails with NG1010. Use literals, constants or a `templateUrl`.
- **Writing `@Input()` and `@Output()` in new Angular code.** Use `input()` and `output()`; the decorators are the legacy API.

## Key Takeaways

- A decorator is a function that runs once when the class is defined. It can wrap, replace or record; an attribute in C# can only be read.
- TypeScript has standard decorators (default since 5.0) and legacy `experimentalDecorators`. The compiler option picks one for the whole project.
- Standard decorators go on classes, methods, getters, setters, fields and `accessor` fields, never on parameters or plain functions. Each gets `(value, context)`.
- Decorator expressions are evaluated top to bottom and applied bottom to top. Member decorators are applied before class decorators.
- `context.addInitializer` runs code per instance; `context.metadata` plus `Symbol.metadata` let other code read what decorators recorded.
- Decorators change runtime behaviour, never the static type.
- Angular's compiler reads `@Component` and friends at build time, compiles them into static fields and removes them. Their arguments must be statically known.
- In modern Angular, member decorators are legacy: use `input()`, `output()`, `viewChild()`, `inject()` and `host`.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a decorator in TypeScript?**

A decorator is a function applied to a class or a class member with the `@` syntax. It runs when the class is defined, receives the decorated thing and a context object, and can return a replacement (a wrapped method, a new initializer, a subclass) or record information for later. It is the language's built-in way to apply the decorator pattern declaratively.

**Q2. How is a decorator different from a C# attribute?**

A C# attribute is metadata. Nothing happens until some code reads it through reflection, and its constructor runs only then. A decorator is executable code that runs when the class is defined and can change what the class does by itself. Decorators can only go on classes and class members (plus parameters in the legacy mode), while attributes can go on parameters, return values and assemblies.

**Q3. When does a decorator run?**

Once, when the class definition is evaluated, which is usually when its module is first imported. Creating instances or calling methods does not run the decorator again. Per-call behaviour comes from the replacement function the decorator returned, and per-instance behaviour from `addInitializer` or a field initializer.

**Q4. What can you decorate with standard decorators?**

Classes, methods, getters, setters, fields and auto-accessors (`accessor` fields), both static and instance, including `#private` members. Not constructor or method parameters, and not standalone functions, variables or interfaces. The compiler reports `Decorators are not valid here.` for those.

**Q5. What is a decorator factory?**

A function that takes configuration and returns a decorator. `@route('GET', '{id}')` calls `route` with the arguments, and the function it returns is the actual decorator. Angular's `@Component({ ... })` is a factory in this sense. Without arguments you write `@logged`, which applies `logged` directly.

### Mid-level (2–4 years)

**Q6. What is the difference between standard decorators and `experimentalDecorators`?**

They implement different versions of the proposal. Standard decorators (TypeScript 5.0+) receive `(value, context)`, support `accessor` fields, `addInitializer` and `context.metadata`, but have no parameter decorators and no `emitDecoratorMetadata`. Legacy decorators receive `(target, key, descriptor)`, support parameter decorators and type metadata through `reflect-metadata`. The `experimentalDecorators` option selects one for the whole project, and decorator functions written for one do not compile under the other.

**Q7. In what order are several decorators applied?**

On one declaration, the expressions after `@` are evaluated top to bottom, and the resulting decorators are applied bottom to top, so `@a @b method` behaves like `a(b(method))`. Across a class, member decorators are applied before the class decorator, which lets a class decorator read what member decorators recorded in `context.metadata`.

**Q8. A field decorator receives `undefined` as its value. How do you change a field's value with it?**

Fields do not exist until an instance is constructed, so there is nothing to receive at definition time. The decorator returns an initializer function `(initial) => newValue`, which runs for each new instance. It only affects the initial value. To intercept every later assignment, declare the field with `accessor` and use an accessor decorator, which can wrap the generated `get` and `set` and transform `init`.

**Q9. What is `addInitializer` used for?**

It registers a callback that runs for each new instance (for member decorators) or once after the class is defined (for class decorators). The common example is `@bound`, which binds a method to the instance in the initializer so it keeps `this` when passed as a callback. It is also used to register instances with a container or start observing something per instance.

**Q10. Can a decorator add a property to a class type?**

At runtime, yes: a class decorator can return a subclass with extra members. In the type system, no. TypeScript keeps the declared class type, so `instance.addedProp` is a compile error ("Property ... does not exist on type ..."). Use inheritance, a mixin function whose return type includes the new members, or composition when the type must change.

**Q11. What does `emitDecoratorMetadata` do, and why does Angular not need it?**

With legacy decorators, it makes `tsc` emit the design-time types of decorated members (`design:type`, `design:paramtypes`, `design:returntype`) so a DI container can read them at runtime with `reflect-metadata`. NestJS and InversifyJS rely on it. Angular's AOT compiler reads constructor parameter types directly from the TypeScript source at build time and writes the factory (`ɵfac`) itself, so it needs neither the option nor the polyfill. It also only works for real classes: an interface parameter is recorded as `Object`.

**Q12. Does Angular's `@Component` decorator run in the browser?**

Not in an AOT build, which is the default. The Angular compiler reads the decorator's arguments at build time, compiles the template into a function, and replaces the decorator with static fields (`ɵcmp`, `ɵfac`). That is why the arguments must be statically analyzable: `template: buildTemplate()` fails with `NG1010: template must be a string ... Value could not be determined statically.` A development-only copy of the metadata is kept for tooling and removed in production builds.

### Senior (5+ years)

**Q13. A team proposes `@Cache()`, `@Retry()` and `@Log()` decorators for all Angular service methods. What do you weigh before agreeing?**

The benefits are less repetition and the behaviour declared next to the method. The costs: the behaviour is hidden from the call site; the decorators depend on the project's decorator mode, so a switch away from `experimentalDecorators` (or a library that needs it) breaks them; method decorators do not compose naturally with methods that return Observables or signals (a `@Retry` that wraps the method call does not retry the HTTP request inside the returned Observable); and they are harder to test in isolation than plain functions. Angular already has a pipeline for most of these concerns: retry and logging of HTTP calls belong in interceptors, caching in the service or a resource with explicit invalidation. Recommendation: use interceptors and RxJS operators (`retry`, `shareReplay`) for HTTP concerns, keep decorators for small, synchronous, well-understood wrappers such as `@bound` or timing in a library, and write them as standard decorators with tests.

**Q14. Your project must use one library that requires `experimentalDecorators` and another that ships standard decorators. What are the options?**

The option is global to a compilation, so one project cannot compile both styles. Options: keep `experimentalDecorators` (the Angular default) and use the library's legacy entry point if it has one; isolate the code that uses the other library in a separate TypeScript project (a library or package with its own `tsconfig.json`) and consume its compiled output, which no longer contains decorator syntax; or replace one library with a function-based API. Check the bundler too, because esbuild, SWC and Babel each need their own decorator setting matching `tsc`. Recommendation: in Angular apps stay on the CLI's settings and pick libraries that support them; isolate anything else in its own project rather than fight the global flag.

**Q15. A route-registration decorator works in unit tests but in production `context.metadata` is `undefined` and the app crashes on startup. How do you debug it?**

Compare the two environments: which compiler transformed the decorators (tsc, esbuild, SWC), with which settings, and whether `Symbol.metadata` exists at runtime. Decorator metadata needs `Symbol.metadata`, which many runtimes do not define yet; the compiled helpers only create the metadata object when the symbol exists. Tests often load a setup file with polyfills that the production entry point does not, or a test transformer uses a different decorator mode. Reproduce by building the production bundle and running it locally, then check for the polyfill and the decorator options in every tool's configuration. Recommendation: put the `Symbol.metadata` polyfill in the application's real entry point, align decorator settings across tsc, the bundler and the test runner, and add a startup test that loads the production bundle.

> **Note:** Related questions answered elsewhere: [Classes](../08-classes/notes.md) (fields, accessors, `#private`), [Component inputs and outputs](../../02-angular/05-inputs-and-outputs/notes.md) (`@Input()` vs `input()`), [Dependency injection and services](../../02-angular/11-dependency-injection-and-services/notes.md) (`inject()` vs constructor injection), [Upgrading Angular](../../02-angular/42-upgrading-angular/notes.md) (migrating decorators to signal inputs and queries), [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md) (compiler options in general).

## References

- [Decorators (TypeScript Handbook)](https://www.typescriptlang.org/docs/handbook/decorators.html)
- [TypeScript 5.0 release notes: Decorators](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html)
- [TypeScript 5.2 release notes: Decorator Metadata](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-2.html)
- [TypeScript 4.9 release notes: Auto-Accessors in Classes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html)
- [tsconfig reference: `experimentalDecorators`](https://www.typescriptlang.org/tsconfig/#experimentalDecorators) and [`emitDecoratorMetadata`](https://www.typescriptlang.org/tsconfig/#emitDecoratorMetadata)
- [TC39 decorators proposal](https://github.com/tc39/proposal-decorators)
- [Angular compiler options (`annotationsAs`)](https://angular.dev/reference/configs/angular-compiler-options)
- [Ahead-of-time (AOT) compilation (angular.dev)](https://angular.dev/tools/cli/aot-compiler)
- [Attributes and reflection (C#), Microsoft Learn](https://learn.microsoft.com/dotnet/csharp/advanced-topics/reflection-and-attributes/)
