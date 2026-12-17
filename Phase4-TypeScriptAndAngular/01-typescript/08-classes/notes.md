# Classes

> TypeScript · Topic 8 · Demo: [script.ts](script.ts) · Run: `node --experimental-transform-types script.ts` (parameter properties are not erasable, so plain `node script.ts` refuses the file)

TypeScript classes are JavaScript classes with types added. The runtime model (prototypes, `constructor`, `extends`, `super`, fields, `#private`, `static`) is the one from [Prototypes and classes](../../../Phase3-FrontEnd/03-javascript/11-prototypes-and-classes/notes.md); this note covers what TypeScript layers on top: typed fields and the rules for initializing them, parameter properties, the `public` / `private` / `protected` modifiers and how they differ from JavaScript's `#private`, `readonly`, `abstract`, `implements` and `override`. The theme to keep in mind: most of these keywords exist only at compile time. A C# developer expects `private` and `abstract` to be enforced by the runtime; in TypeScript, only the JavaScript parts are.

## Fields and Constructors

A TypeScript class declares its fields with types. Under `strict` mode (`strictPropertyInitialization`), every field must be assigned either where it is declared or in the constructor:

```ts
class TaskItem {
  id: string;
  title: string;
  done = false;     // type inferred as boolean
  dueDate?: string; // optional: may stay undefined

  constructor(id: string, title: string) {
    this.id = id;
    this.title = title;
  }
}

class Broken {
  name: string;
  // ❌ Error: Property 'name' has no initializer and is not definitely assigned in the constructor.
}
```

Ways to satisfy the rule, from best to worst:

| Fix | When |
| --- | --- |
| Initialize in the declaration (`done = false`) | There is a sensible default |
| Assign in the constructor | The value comes from a constructor argument |
| Make it optional (`dueDate?: string`) | "Not set" is a real state the code must handle |
| Definite assignment assertion (`name!: string`) | Something outside the constructor sets it (a framework, an `init()` method) and you accept the risk |

The `!` silences the check and nothing else: reading the field before it is set gives `undefined` with a non-optional type.

### Field semantics: fields are defined, not assigned

With `target` ES2022 or later, TypeScript emits fields as real JavaScript class fields (the `useDefineForClassFields` option, on by default for those targets). A field initializer runs **after** `super()` returns and **before** the rest of the constructor body. Two consequences matter in practice:

```ts
class Base {
  constructor() { this.init(); }
  init(): void {}
}

class Derived extends Base {
  value?: string;   // re-defined as undefined after Base's constructor ran init()
  override init(): void { this.value = "set"; }
}

new Derived().value; // → undefined

class Fixed extends Base {
  declare value?: string; // `declare`: type only, emits no field
  override init(): void { this.value = "set"; }
}

new Fixed().value; // → "set"
```

The second consequence, field initializers that read parameter properties, is in the next section. Older code compiled with `useDefineForClassFields: false` assigned fields inside the constructor instead, so upgrading the target can change behaviour.

## Parameter Properties

Writing a field, a constructor parameter and an assignment for every dependency is repetitive. A **parameter property** does all three: put an access modifier or `readonly` on a constructor parameter.

```ts
class TaskApiClient {
  constructor(
    private readonly baseUrl: string,
    public retries = 3,
  ) {}

  url(path: string): string {
    return `${this.baseUrl}/api/${path}`;
  }
}

const client = new TaskApiClient("https://localhost:7060");
client.url("tasks");  // → "https://localhost:7060/api/tasks"
Object.keys(client); // → [ 'baseUrl', 'retries' ]
```

`tsc` (target ES2022) generates the field declarations and assignments:

```js
class TaskApiClient {
    baseUrl;
    retries;
    constructor(baseUrl, retries = 3) {
        this.baseUrl = baseUrl;
        this.retries = retries;
    }
    url(path) { return `${this.baseUrl}/api/${path}`; }
}
```

Because the compiler must generate code, parameter properties are **not erasable**. Node's type stripping refuses them (`TypeScript parameter property is not supported in strip-only mode`), and `erasableSyntaxOnly` reports them (see [Enums and their alternatives](../07-enums-and-alternatives/notes.md)). The erasable version declares the field and assigns it yourself.

The ordering trap: parameter properties are assigned in the constructor, which runs after field initializers. A field that reads one gets `undefined`, and the compiler catches it:

```ts
class Svc {
  url = this.cfg.baseUrl;
  // ❌ Error: Property 'cfg' is used before its initialization.
  constructor(private cfg: { baseUrl: string }) {}
}
```

Older Angular code used parameter properties for dependency injection: `constructor(private http: HttpClient) {}`. Modern Angular uses a field with `inject()` instead (`private http = inject(HttpClient);`), which avoids both the ordering trap and the non-erasable syntax; see [Dependency injection and services](../../02-angular/11-dependency-injection-and-services/notes.md).

### Parameter properties vs C# primary constructors

They look alike, and the comparison in the index is a fair first approximation, but they are not the same thing:

| | TypeScript parameter property | C# 12 primary constructor (class) | C# record primary constructor |
| --- | --- | --- | --- |
| Syntax | `constructor(private readonly url: string) {}` | `class Svc(string url) { }` | `record TaskDto(string Title);` |
| Creates a member | Yes, a real property with the modifier you wrote | No, a captured parameter in scope for the class body | Yes, a public `init` property |
| Visible outside | If `public` | Never | Yes |
| Read-only | If `readonly` | No: the parameter can be reassigned | `init`-only |
| Shows in serialization | Yes, even when `private` | No | Yes |

## Access Modifiers vs JavaScript `#private`

TypeScript has three access modifiers. `public` is the default. `private` allows access only inside the class; `protected` also allows subclasses. All three are **checked by the compiler and erased**: at runtime the member is an ordinary property.

JavaScript has its own privacy: a name starting with `#` is a private field, enforced by the runtime. TypeScript supports both, and the demo shows the difference:

```ts
class TokenStore {
  private refreshToken = "r-123";
  #accessToken = "a-456";

  static isTokenStore(value: object): value is TokenStore {
    return #accessToken in value; // brand check: only real instances have #accessToken
  }
}

const store = new TokenStore();
store.refreshToken;
// ❌ Error: Property 'refreshToken' is private and only accessible within class 'TokenStore'.

store["refreshToken"];   // → "r-123"  (bracket access is a deliberate escape hatch)
JSON.stringify(store);   // → {"refreshToken":"r-123"}
Object.keys(store);      // → [ 'refreshToken' ]

store.#accessToken;
// ❌ Error: Property '#accessToken' is not accessible outside class 'TokenStore' because it has a private identifier.
```

| | TypeScript `private` | JavaScript `#private` |
| --- | --- | --- |
| Enforced by | The compiler only | The JavaScript engine |
| Reachable via `obj["x"]`, `as any`, plain JavaScript | Yes | No |
| In `JSON.stringify`, `Object.keys`, spread | Yes | No |
| Subclass may declare the same name | No (`Types have separate declarations of a private property 'x'.`) | Yes, they are separate fields |
| Brand check | No | `#field in obj` |
| Works through a `Proxy` | Yes | No: methods that touch `this.#x` throw on a proxy |
| Readable from an Angular template | No | No |

`protected` has no JavaScript equivalent at all. In Angular components, the style guide recommends `protected` for members that only the template uses: templates can read `public` and `protected` members, and `protected` keeps them out of the component's public API.

A `private` (or `protected`) member also changes type compatibility. Classes are compared structurally, but two classes with a private member of the same name are only compatible if the member comes from the same declaration:

```ts
class C1 { private secret = 1; }
class C2 { private secret = 1; }

const c: C1 = new C2();
// ❌ Error: Type 'C2' is not assignable to type 'C1'.
//      Types have separate declarations of a private property 'secret'.
```

## `readonly`

`readonly` fields can be assigned only in their declaration or in the constructor:

```ts
class ProjectRef {
  readonly id: string;
  constructor(id: string) { this.id = id; }
}

const ref = new ProjectRef("p1");
ref.id = "p2";
// ❌ Error: Cannot assign to 'id' because it is a read-only property.
```

Like `private`, it is compile-time only: in the demo the assignment is marked `@ts-expect-error`, still runs, and `ref.id` prints `p2`. It is also shallow: a `readonly tags: string[]` can still be pushed to (use `readonly string[]` for the array itself). For runtime immutability use `Object.freeze`, which is shallow too. The C# parallel is a `readonly` field or an `init` accessor, except that C# enforces them at runtime.

## `static` Members

Static fields and methods belong to the class, not to instances. TypeScript also supports `static #private` members and **static initialization blocks**, which run once when the class is defined:

```ts
class IdGenerator {
  static #next: number;
  static readonly prefix = "t-";
  static {
    IdGenerator.#next = 100;
  }
  static nextId(): string {
    return `${IdGenerator.prefix}${IdGenerator.#next++}`;
  }
}

IdGenerator.nextId(); // → "t-100"
IdGenerator.nextId(); // → "t-101"
```

A static member cannot use the class's type parameters, because there is one static side for every `T`; that rule is in [Generics](../09-generics/notes.md). A `private constructor` plus a static factory (`static create()`) gives the same "construct only through this method" pattern as in C#; `new C()` from outside fails with `Constructor of class 'C' is private and only accessible within the class declaration.`

## Abstract Classes

An `abstract` class cannot be instantiated, and its `abstract` members have no body; concrete subclasses must implement them:

```ts
abstract class Notifier {
  abstract channel(): string;
  notify(message: string): string {
    return `[${this.channel()}] ${message}`;
  }
}

class EmailNotifier extends Notifier {
  override channel(): string { return "email"; }
}

new EmailNotifier().notify("task due"); // → "[email] task due"

new Notifier();
// ❌ Error: Cannot create an instance of an abstract class.

class SmsNotifier extends Notifier {}
// ❌ Error: Non-abstract class 'SmsNotifier' does not implement inherited abstract member channel from class 'Notifier'.
```

`abstract` is erased too: the demo's `new Notifier()` (under `@ts-expect-error`) runs without complaint. Use an abstract class when subclasses share real code (here, `notify`); use an interface when you only need a contract. An abstract class can also serve as an Angular DI token, which an interface cannot, because it exists at runtime.

## `implements`

`implements` asks the compiler to check that a class matches an interface (or an object type alias):

```ts
interface HasId { id: string }

class Thing implements HasId {}
// ❌ Error: Class 'Thing' incorrectly implements interface 'HasId'.
//      Property 'id' is missing in type 'Thing' but required in type 'HasId'.
```

Three facts that surprise C# developers:

- **It is optional.** Typing is structural, so any object with the right shape can be used where `HasId` is expected, with or without `implements`. The clause only moves the error to the class declaration, where it is easier to read.
- **It does not type the class.** Parameters of the class's methods are not inferred from the interface: `class Impl implements Checker { check(s) { ... } }` still reports `Parameter 's' implicitly has an 'any' type.`
- **It is erased.** There is no runtime check like C#'s `obj is ILogger`, because the interface does not exist at runtime (see [Type narrowing](../06-type-narrowing/notes.md)).

A class can implement several interfaces and extend one class, as in C#.

## `override` and `noImplicitOverride`

Marking a method `override` tells the compiler it must replace a member of the base class. With the `noImplicitOverride` option, the keyword becomes mandatory:

```ts
class Base { greet() { return "hi"; } }

class Derived extends Base {
  greet() { return "hello"; }
  // ❌ Error (with noImplicitOverride): This member must have an 'override' modifier because it overrides a member in the base class 'Base'.
}

class Typo extends Base {
  override greeet() { return "hello"; }
  // ❌ Error: This member cannot have an 'override' modifier because it is not declared in the base class 'Base'. Did you mean 'greet'?
}
```

The first error catches accidental overrides; the second catches a typo or a base method that was renamed, which would otherwise leave a dead method behind. Unlike C#, JavaScript has no `virtual`: every method can be overridden, so `override` is the only safety net. Turn on `noImplicitOverride` in any codebase with inheritance.

## Accessors, Structural Class Types and `this`

**Accessors** (`get` / `set`) work as in JavaScript and are typed like properties. A setter is a good place for validation:

```ts
class PageRequest {
  #pageSize = 10;
  get pageSize(): number { return this.#pageSize; }
  set pageSize(value: number) { this.#pageSize = Math.min(Math.max(value, 1), 50); }
}

const page = new PageRequest();
page.pageSize = 500;
page.pageSize; // → 50
```

**A class is also a type**, and that type is structural. A plain object with the same public members fits it, but it is not an instance:

```ts
const fake: TaskItem = { id: "t9", title: "Fake", done: true };
fake instanceof TaskItem; // → false
```

So a class type in a signature does not guarantee you received an instance with the class's methods and prototype, unless the class has private members (see above). This matters when JSON from an API is typed as a class: it never is an instance.

**`this` in methods** follows JavaScript's rules: a method passed as a callback loses its `this`. The fixes (an arrow-function field, `bind`, or an arrow at the call site) and their trade-offs are covered in [this, call(), apply() and bind()](../../../Phase3-FrontEnd/03-javascript/10-this-call-apply-bind/notes.md).

## Comparison With C# Classes

| Feature | C# | TypeScript |
| --- | --- | --- |
| `private` | Enforced by the runtime (reflection aside) | Compile-time only; `#private` is the runtime version |
| `protected` | Enforced | Compile-time only; no JavaScript equivalent |
| `readonly` | Enforced | Compile-time only |
| `abstract` | Cannot instantiate, enforced | Compile-time only |
| Interfaces | Nominal; `implements` required; `is ILogger` works | Structural; `implements` optional; no runtime check |
| `virtual` / `override` | Methods are non-virtual unless marked `virtual` | Every method is overridable; `override` + `noImplicitOverride` for safety |
| Constructor shortcut | Primary constructors (capture parameters) | Parameter properties (declare members) |
| Overloaded constructors | Several constructors | One implementation with overload signatures |
| Instance check | `obj is TaskItem` (nominal) | `obj instanceof TaskItem` (prototype chain) |

## Common Mistakes

- **Treating `private` as security.** It is erased; anything in a `private` field is visible in `JSON.stringify`, the debugger and plain JavaScript. Use `#private` when it must be hidden at runtime, and never rely on either for secrets in the browser.
- **Silencing `strictPropertyInitialization` with `!` by habit.** Initialize, assign in the constructor, or make the field optional. Keep `!` for values set by something outside the constructor.
- **Reading a parameter property in a field initializer.** The field runs first; the compiler reports `Property 'cfg' is used before its initialization.`
- **Re-declaring an inherited field without `declare`.** With ES2022 field semantics, the subclass's field resets it to `undefined` after the base constructor ran.
- **Expecting `implements` to type method parameters.** Annotate them; the interface only checks the result.
- **Typing parsed JSON as a class.** It has the shape but not the prototype: methods are missing and `instanceof` is `false`. Use interfaces for DTOs, or construct instances explicitly.
- **Running class files with parameter properties through Node's type stripping.** Use explicit fields, or `--experimental-transform-types`.
- **Skipping `override`.** Without `noImplicitOverride`, a renamed base method silently leaves the subclass's version uncalled.

## Key Takeaways

- TypeScript adds types and compile-time modifiers to JavaScript classes; the runtime behaviour is still JavaScript's.
- `private`, `protected`, `readonly`, `abstract` and `implements` are all erased. `#private` is the only privacy the runtime enforces.
- Parameter properties declare and assign members in one step, but they are non-erasable and run after field initializers.
- With ES2022 targets, class fields use define semantics: initializers run after `super()`, and a re-declared field resets the base class's value unless you use `declare`.
- Class types are structural: a plain object with the same public shape fits, until the class has private members.
- Turn on `noImplicitOverride`, because JavaScript has no `virtual`.

## Interview Questions

### Junior (0–1 year)

**Q1. What does TypeScript add to JavaScript classes?**
Type annotations on fields, parameters and return types; access modifiers (`public`, `private`, `protected`); `readonly`; parameter properties; `abstract` classes and members; `implements` clauses; and the `override` keyword. Almost all of it is compile-time only: the emitted JavaScript is an ordinary class. JavaScript features such as fields, `#private`, `static` blocks, getters and `extends` work the same as in plain JavaScript.

**Q2. What is a parameter property?**
A constructor parameter with `public`, `private`, `protected` or `readonly` in front of it. TypeScript then declares a property with that name and assigns the argument to it, so `constructor(private readonly baseUrl: string) {}` replaces a field declaration, a parameter and `this.baseUrl = baseUrl`. Because this generates code, it is non-erasable syntax that Node's type stripping and `erasableSyntaxOnly` reject.

**Q3. What is the difference between TypeScript `private` and JavaScript `#private`?**
`private` is checked by the compiler and erased; at runtime the property is ordinary, so `obj["x"]`, `as any`, `JSON.stringify` and `Object.keys` all see it. `#private` is a JavaScript feature enforced by the engine: the field cannot be read from outside the class at all, does not appear in JSON or `Object.keys`, supports `#x in obj` brand checks, and subclasses can reuse the name. Use `#private` when the privacy must hold at runtime.

**Q4. What does `readonly` do, and does it stop the value from changing at runtime?**
It makes the compiler reject any assignment outside the declaration and the constructor (`Cannot assign to 'id' because it is a read-only property.`). It does not exist at runtime, so JavaScript code or a cast can still change the value, and it is shallow: the contents of a `readonly` array or object can still change. Use `Object.freeze` for runtime immutability.

**Q5. When would you use an abstract class instead of an interface?**
When implementations share real code or state: an abstract class can contain implemented methods (like `notify` calling an abstract `channel()`), fields and a constructor, and it exists at runtime, so it can be used with `instanceof` or as an Angular DI token. An interface is only a compile-time contract with no code and no runtime presence. A class can extend one abstract class but implement many interfaces.

**Q6. Is `implements` required for a class to be used where an interface is expected?**
No. TypeScript is structural, so any value whose shape matches the interface fits. `implements` adds a check at the class declaration (`Class 'Thing' incorrectly implements interface 'HasId'.`), which gives a clearer error closer to the cause. It does not change the class's type, does not infer method parameter types, and leaves nothing at runtime.

### Mid-level (2–4 years)

**Q7. Why does TypeScript report "Property 'name' has no initializer and is not definitely assigned in the constructor", and what are the fixes?**
`strictPropertyInitialization` (part of `strict`) requires every non-optional field to be assigned in its declaration or in every path of the constructor, so a declared `string` is never `undefined`. Fixes: give it an initializer, assign it in the constructor, make it optional (`name?: string`) if "not set" is a valid state, or as a last resort add `!` (`name!: string`) when something outside the constructor sets it. `!` only silences the check.

**Q8. What do `override` and `noImplicitOverride` protect against?**
JavaScript methods are always overridable; there is no `virtual`. Without help, a subclass can override a base method by accident (a name clash), or keep an "override" of a base method that was renamed, which then is never called. `override` makes the compiler check that the base member exists (`This member cannot have an 'override' modifier because it is not declared in the base class 'Base'.`), and `noImplicitOverride` makes the keyword mandatory for every override (`This member must have an 'override' modifier...`).

**Q9. Why is this an error, and what would happen at runtime?**

```ts
class Svc {
  url = this.cfg.baseUrl;
  constructor(private cfg: { baseUrl: string }) {}
}
```

Field initializers run before the constructor body, and the parameter property is assigned in the constructor body, so `this.cfg` is still `undefined` when `url` is initialized. The compiler reports `Property 'cfg' is used before its initialization.` At runtime it would throw `TypeError: Cannot read properties of undefined (reading 'baseUrl')`. Move the initialization into the constructor, or (in Angular) make `cfg` a field initialized with `inject()` and declare it above `url`.

**Q10. How do TypeScript parameter properties differ from C# 12 primary constructors?**
A parameter property declares a real class member with the modifiers you wrote: it can be public, it can be `readonly`, and it appears in `Object.keys` and JSON. A C# primary constructor on a class only captures the parameter: it is in scope in the class body but is not a property, is not visible outside, and is not read-only (you can reassign it). C# records are the closer match, since their primary constructor parameters become public `init` properties.

**Q11. Why can a plain object literal be passed where a class type is expected, and how do private members change that?**
Class types are structural like every other type: `TaskItem` means "an object with `id`, `title` and `done`", so `{ id, title, done }` fits, although it is not an instance (`instanceof` is `false` and it has none of the prototype's methods unless the type lists them). If the class declares a `private` or `protected` member, compatibility also requires that member to come from the same declaration, so objects and look-alike classes no longer fit (`Types have separate declarations of a private property 'secret'.`). That is a common way to make a class type behave nominally.

**Q12. A subclass field is `undefined` even though the base constructor called an overridden method that set it. What is going on?**
With ES2022 field semantics (`useDefineForClassFields`, the default for modern targets), the subclass's field declaration `value?: string;` defines the field again after `super()` returns, overwriting what the base constructor set through `init()`. Mark the field `declare value?: string;` so it is type-only, or stop calling overridable methods from a base constructor, which is fragile in C# too.

### Senior (5+ years)

**Q13. Your team must choose between TypeScript `private` and `#private` as the convention for a large codebase. What are the trade-offs?**
`#private` gives real encapsulation: no access through casts or bracket notation, no leaks into JSON or logs, no name clashes with subclasses. Its costs: values are invisible to tools that work on public properties (serializers, some test helpers, debuggers show them only in a separate section), it breaks objects wrapped in a `Proxy` (used by some state and mocking libraries), and it cannot be read from Angular templates (neither can `private`). TypeScript `private` is friendlier to tooling and tests but is only a convention at runtime. Recommendation: use `#private` for state that must not leak or be tampered with (tokens, internal caches in shared libraries), `protected` for Angular members that only the template uses, and TypeScript `private` elsewhere, and write the rule down so reviews don't relitigate it.

**Q14. Raising `target` to ES2022 made some classes misbehave at runtime: values set in a base constructor disappear, and some fields read `undefined`. How do you diagnose and fix it without rolling back?**
The target change switched `useDefineForClassFields` on, so fields are now defined with JavaScript class field semantics. Initializers run after `super()` and before the constructor body, and a field re-declared in a subclass resets the value that the base constructor set. Find the affected classes: the compiler reports initializers that read parameter properties (`used before its initialization`), and a search finds subclasses that re-declare inherited fields and base constructors that call overridable methods. Fix with `declare` on re-declared fields, by moving dependent initializations into the constructor, and by removing virtual calls from constructors. Setting `useDefineForClassFields: false` restores the old behaviour, but keeps the code on semantics that differ from standard JavaScript class fields, so the same class would behave differently under any tool that follows the standard. Recommendation: fix the classes, keep the standard semantics, and add tests around base-class construction before changing the target again.

**Q15. The platform team wants to turn on `erasableSyntaxOnly` for all shared TypeScript packages so they can run under Node's type stripping. What changes in class-heavy code, and is it worth it?**
Parameter properties must become explicit fields plus constructor assignments (more lines, same behaviour); enums become unions or `as const` objects; value namespaces become modules. The gains: packages and scripts run directly with Node without a build step, work with any per-file transpiler, and follow "TypeScript is JavaScript plus types". The risk is low because the rewrite is mechanical and the compiler finds every case, but it touches many files, so do it package by package with the flag turned on per package. Angular applications are compiled by the Angular compiler and don't need the flag, though following it keeps code portable. Recommendation: worth it for libraries and Node tooling, optional for application code; turn it on in new packages from day one.

**Q16. Should data received from the ASP.NET Core API be modelled as TypeScript classes or interfaces?**
JSON from `fetch` or `HttpClient` is a plain object: typing it as a class does not give it the class's prototype, so methods are missing, `instanceof` fails, getters don't run, and `Date` fields are still strings. Making real instances requires a mapping step for every response, which costs code and allocations. Interfaces (or types generated from the OpenAPI document) describe the data honestly. Classes fit behaviour-rich client-side models such as a form model or a domain object with invariants, built explicitly from the DTO. That mirrors the Task API's own split between wire DTOs and domain entities. Recommendation: interfaces for DTOs at the API boundary, explicit mapping into classes only where client-side behaviour justifies it.

> **Note:** Related questions answered elsewhere: [Prototypes and classes](../../../Phase3-FrontEnd/03-javascript/11-prototypes-and-classes/notes.md) (prototype chain, `extends` and `super`, class field arrow functions vs methods), [this, call(), apply() and bind()](../../../Phase3-FrontEnd/03-javascript/10-this-call-apply-bind/notes.md) (losing `this` in callbacks), [Enums and their alternatives](../07-enums-and-alternatives/notes.md) (`erasableSyntaxOnly`), [Decorators](../15-decorators/notes.md) (class and member decorators), [TypeScript for C# developers](../18-typescript-for-csharp-developers/notes.md) (compile-time-only `private` among the other pitfalls).

## References

- [TypeScript Handbook: Classes](https://www.typescriptlang.org/docs/handbook/2/classes.html)
- [TSConfig reference: strictPropertyInitialization](https://www.typescriptlang.org/tsconfig/#strictPropertyInitialization)
- [TSConfig reference: useDefineForClassFields](https://www.typescriptlang.org/tsconfig/#useDefineForClassFields)
- [TSConfig reference: noImplicitOverride](https://www.typescriptlang.org/tsconfig/#noImplicitOverride)
- [TSConfig reference: erasableSyntaxOnly](https://www.typescriptlang.org/tsconfig/#erasableSyntaxOnly)
- [MDN: Classes](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes)
- [MDN: Private elements](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes/Private_elements)
- [MDN: Static initialization blocks](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes/Static_initialization_blocks)
- [Angular style guide](https://angular.dev/style-guide)
- [Microsoft Learn: Primary constructors (C#)](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/tutorials/primary-constructors)
