# Templates and Data Binding

> Angular · Topic 3 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A component's **template** is HTML extended with a small binding syntax. **Data binding** connects the template to the component class: values flow from the class into the DOM, and events flow from the DOM back into the class. Angular keeps the two in sync, so you never write `document.querySelector(...).textContent = ...` by hand. This note covers every form of binding: interpolation (`{{ }}`); property, attribute, class and style binding (`[ ]`); event binding (`( )`); two-way binding (`[( )]`); template reference variables (`#ref`); and `@let` declarations. It also covers what a template expression may contain and compares each form with Razor syntax and Blazor's `@bind`.

## The binding forms at a glance

| Syntax | Name | Direction | Example |
| --- | --- | --- | --- |
| `{{ expr }}` | Interpolation | Class → DOM text | `<h2>{{ title() }}</h2>` |
| `[property]="expr"` | Property binding | Class → DOM property | `<button [disabled]="saving()">` |
| `[attr.name]="expr"` | Attribute binding | Class → HTML attribute | `<td [attr.colspan]="span()">` |
| `[class.name]="expr"` | Class binding | Class → CSS class | `<li [class.done]="done()">` |
| `[style.prop]="expr"` | Style binding | Class → inline style | `<div [style.width.px]="width()">` |
| `(event)="statement"` | Event binding | DOM → class | `<button (click)="save()">` |
| `[(target)]="state"` | Two-way binding | Both | `<input [(ngModel)]="title">` |
| `#name` | Template reference variable | Names an element in the template | `<input #search>` |
| `@let name = expr;` | Local template variable | Names a value in the template | `@let user = currentUser();` |

A mnemonic: square brackets **send in**, parentheses **send out**, and `[( )]` (the "banana in a box") does both.

All examples below belong to a component like this one; `FormsModule` is only needed for `ngModel`:

```ts
// src/app/tasks/task-editor/task-editor.ts
import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-task-editor',
  imports: [FormsModule],
  templateUrl: './task-editor.html',
})
export class TaskEditor {
  protected readonly title = signal('');
  protected readonly priority = signal(2);
  protected readonly saving = signal(false);
  protected readonly done = signal(false);
  protected readonly width = signal(120);

  protected save() { /* call the API */ }
  protected cancel() { /* reset */ }
  protected find(term: string) { /* search */ }
}
```

## Template expressions

The code inside `{{ }}` and `[ ]` is a **template expression**. It looks like TypeScript, but it is a restricted subset, evaluated against the component instance. It can read the component's members (`title()`), template variables (`#search`, `@let user`) and, in event handlers, `$event`. It cannot reach globals.

| Allowed | Not allowed |
| --- | --- |
| Component members and signals: `title()`, `tasks().length` | Globals: `{{ Math.max(a, b) }}` gives `TS2339: Property 'Math' does not exist on type 'TaskEditor'.` Same for `window`, `console`, `JSON` |
| Arithmetic, comparison, `&&`, `\|\|`, ternary `a ? b : c` | Assignments in bindings: `{{ x = 5 }}` gives `NG5002: Parser Error: Bindings cannot contain assignments` (also `++`, `--`) |
| Optional chaining `user?.name`, nullish `??`, non-null `!` | `new`: `{{ new Date() }}` fails to parse |
| Pipes: `{{ budget() \| currency: 'EUR' }}` ([Topic 10](../10-pipes/notes.md)) | Several expressions: `[title]="a; b"` gives `Binding expression cannot contain chained expression` |
| Method calls: `isOverdue(task)` | Declaring variables (use `@let`) |

Newer Angular versions keep adding JavaScript syntax to expressions, for example `typeof`, template literals, the `**` and `in` operators and arrow functions. Check the template syntax reference for your version before relying on one.

Why restrict it? Expressions run on every change detection pass, so they should be cheap and free of side effects, and the compiler type-checks them against the component class ([Topic 34](../34-linting-formatting-strict-templates/notes.md)). If you need `Math`, a date or a complex calculation, put it in the class, usually as a `computed` signal ([Topic 6](../06-signals/notes.md)).

With strict templates, expressions are null-checked like TypeScript:

```html
<!-- currentUser: Signal<User | undefined> -->
<p>{{ currentUser().name }}</p>      <!-- ❌ Error: TS2532: Object is possibly 'undefined'. -->
<p>{{ currentUser()?.name }}</p>     <!-- ✅ renders nothing when undefined -->
```

`$any(expr)` turns off type checking for one expression. Treat it like `as any` in TypeScript: a last resort.

## Interpolation: `{{ }}`

Interpolation evaluates an expression, converts the result to a string and inserts it as **text**.

```html
<h2>{{ title() || 'New task' }}</h2>
<p>Priority {{ priority() }} of 3</p>
<img alt="Avatar of {{ title() }}" src="/avatar.png">
```

- `null` and `undefined` render as an empty string.
- The result is always text, never HTML: `{{ '<b>hi</b>' }}` shows the tags literally. This is a security feature ([Topic 39](../39-security/notes.md)).
- Inside an attribute value, `alt="Avatar of {{ title() }}"` is shorthand for a property binding to a string.

## Property binding: `[property]`

Property binding sets a **DOM property** on an element, a component or a directive:

```html
<button type="button" [disabled]="saving()" (click)="save()">Save</button>
<img [src]="avatarUrl()" [alt]="title()">
<input [value]="title()">
<app-task-card [task]="selected()" />   <!-- a component input, Topic 5 -->
```

The right-hand side is an expression, not a string. `[disabled]="false"` passes the boolean `false`; plain `disabled="false"` is an HTML attribute whose presence alone disables the button.

| You write | Element receives |
| --- | --- |
| `disabled` | Attribute present: button disabled |
| `disabled="false"` | Attribute present with value `"false"`: still disabled |
| `[disabled]="false"` | Property `disabled = false`: enabled |
| `[disabled]="saving()"` | Property follows the signal |

### Properties, not attributes

An HTML **attribute** is written in the markup and sets an initial value; a DOM **property** is the live value on the element object ([Attributes vs properties](../../../Phase3-FrontEnd/03-javascript/23-dom-manipulation/notes.md#attributes-vs-properties)). Angular binds to properties, because properties hold the current state and can take any type: booleans, numbers, objects. The difference shows on `<input>`: the `value` attribute is only the default, while the `value` property is what the user sees and types.

If no property has the name you bind, the build fails:

```html
<div [foo]="1"></div>
<!-- ❌ Error: NG8002: Can't bind to 'foo' since it isn't a known property of 'div'. -->
```

Angular maps a few attribute names to their property names for you, such as `[for]` to `htmlFor` on a `<label>`.

## Attribute binding: `[attr.name]`

Some attributes have no matching DOM property. For them, use `attr.`:

```html
<table>
  <tr><td [attr.colspan]="span()">Total</td></tr>
</table>
<div [attr.role]="role()" [attr.data-task-id]="id()"></div>
<svg><circle [attr.r]="radius()" /></svg>
```

| Bind with `attr.` | Why |
| --- | --- |
| `colspan`, `rowspan` | `[colspan]` fails: `NG8002: Can't bind to 'colspan' since it isn't a known property of 'td'.` |
| `role` | `[role]` fails with NG8002 on a `<div>` |
| `data-*` | Custom data attributes are not properties |
| SVG attributes | Most SVG attributes have no settable property |

Setting an attribute binding to `null` or `undefined` removes the attribute. ARIA attributes such as `aria-label` can be bound with `[attr.aria-label]` in every version; recent versions also accept `[aria-label]` directly.

## Class and style binding

```html
<!-- one class, toggled by a boolean -->
<li class="task" [class.done]="done()" [class.urgent]="priority() === 1">...</li>

<!-- many classes: an object, an array or a space-separated string -->
<li [class]="{ done: done(), urgent: priority() === 1 }">...</li>
<li [class]="['task', done() ? 'done' : 'open']">...</li>

<!-- one style, with an optional unit -->
<div [style.width.px]="width()" [style.background-color]="done() ? 'lightgreen' : null"></div>

<!-- many styles: an object -->
<div [style]="{ width: width() + 'px', opacity: done() ? 0.5 : 1 }"></div>
```

- Static `class="task"` and bound classes are merged; Angular only adds and removes the bound ones.
- A style binding set to `null` removes that style.
- Prefer classes to inline styles: the CSS stays in the style sheet, and classes are easier to theme and test.
- `[class]` and `[style]` replace most uses of the older `NgClass` and `NgStyle` directives ([Topic 9](../09-directives/notes.md)).

## Event binding: `( )`

Event binding runs a **template statement** when a DOM event (or a component output) fires:

```html
<button type="button" (click)="save()">Save</button>
<button type="button" (click)="count = count + 1">{{ count }}</button>   <!-- plain field -->
<button type="button" (click)="done.set(!done())">Toggle</button>        <!-- signal -->
<button type="button" (click)="save(); cancel()">Save and close</button>
```

Unlike expressions, statements may assign and may contain several calls separated by `;`. Keep them short: one method call is easiest to read and to test.

### `$event`

`$event` is the event object. With strict templates its type depends on the event: `(click)` gives a `PointerEvent`, `(input)` an `InputEvent`, a component output gives the output's type.

```html
<input (input)="onInput($event)">
```

```ts
protected onInput(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  this.title.set(value);
}
```

Recent versions also type `$event.target` as the element the listener is on, so `(input)="title.set($event.target.value)"` compiles. Older code works around a target typed as `EventTarget | null` with `$any($event.target).value`; a typed handler or a template reference variable (below) is cleaner.

### Key events

Angular can filter keyboard events by key, so you do not need `if (event.key === 'Enter')`:

```html
<input (keyup.enter)="save()" (keydown.escape)="cancel()">
<button type="button" (keydown.shift.tab)="focusPrevious()">Back</button>
```

## Two-way binding: `[( )]`

Two-way binding keeps a value in the class and a value in the template in sync in both directions. The common case is a form field with `ngModel` from `FormsModule`:

```html
<input [(ngModel)]="title">
<p>You typed: {{ title() }}</p>
```

`title` is a `WritableSignal<string>`; `ngModel` reads it and writes to it on every keystroke. A plain field works too. The target must be something Angular can write to:

```html
<input [(ngModel)]="title()">
<!-- ❌ Error: NG5002: Unsupported expression in a two-way binding -->
```

`[( )]` is shorthand for a property binding plus an event binding named with a `Change` suffix:

```html
<!-- these two lines are equivalent -->
<input [(ngModel)]="title">
<input [ngModel]="title()" (ngModelChange)="title.set($event)">
```

Any component can support `[(x)]` by exposing an input `x` and an output `xChange`; `model()` does both in one line ([Topic 5](../05-inputs-and-outputs/notes.md)). Validation with `ngModel` is covered in [Topic 17](../17-template-driven-forms/notes.md).

## Template reference variables: `#ref`

`#name` on an element declares a **template reference variable**: a name for that element (or component, or directive) that the rest of the template can use.

```html
<input #search (keyup.enter)="find(search.value)">
<button type="button" (click)="search.focus()">Focus search</button>
```

| `#ref` is placed on | It refers to |
| --- | --- |
| A plain element | The DOM element (`HTMLInputElement` above) |
| A component's host element | The component instance |
| An element with a directive that has `exportAs` | The directive, when named: `#f="ngForm"` |
| `<ng-template>` | A `TemplateRef` ([Topic 8](../08-content-projection-and-templates/notes.md)) |

```html
<form #f="ngForm">
  <input name="title" ngModel required>
</form>
<p>Form valid: {{ f.valid }}</p>
```

A reference variable is visible in the whole template it belongs to, but not outside a block that creates its own view, such as `@if`:

```html
@if (editing()) { <input #inner> }
{{ inner.value }}
<!-- ❌ Error: TS2339: Property 'inner' does not exist on type 'TaskEditor'. -->
```

To reach an element from the class, use a view query (`viewChild`, [Topic 7](../07-lifecycle-and-view-queries/notes.md)), not a reference variable.

## `@let`: local variables in templates

`@let` declares a read-only variable in the template. It names a value so you do not repeat an expression, and it pairs well with signals and the `async` pipe.

```html
@let user = currentUser();
@let fullName = user ? user.firstName + ' ' + user.lastName : 'Guest';
<h2>Hello, {{ fullName }}</h2>

@let tasks = tasks$ | async;
@if (tasks) {
  <p>{{ tasks.length }} tasks loaded</p>
}
```

Rules, each enforced by the compiler:

| Rule | Error when broken |
| --- | --- |
| Declare before use | `NG8016: Cannot read @let declaration 'later' before it has been defined.` |
| Read-only | `NG8015: Cannot assign to @let declaration 'u'.` |
| Visible in its block and nested blocks only | Not visible in a parent view |

The value is re-evaluated on every change detection pass, like any binding. `@let` is for naming and narrowing values in the template; logic that deserves a name and a test belongs in a `computed` in the class.

## Angular templates vs Razor

| Task | Angular | Razor / Blazor |
| --- | --- | --- |
| Output a value | `{{ task.title }}` | `@task.Title` |
| Set a property | `[disabled]="saving()"` | `disabled="@saving"` (Blazor drops it when `false`) |
| Toggle a class | `[class.done]="done()"` | `class="@(done ? "done" : "")"` |
| Handle a click | `(click)="save()"` | `@onclick="Save"` |
| Pass an argument | `(click)="remove(task.id)"` | `@onclick="() => Remove(task.Id)"` |
| Two-way bind an input | `[(ngModel)]="title"` (updates on every keystroke) | `@bind="title"` (on `change` by default; `@bind:event="oninput"` for every keystroke) |
| Two-way bind a component | `[(value)]="x"` with `model()` | `@bind-Value="x"` |
| Name an element | `#search` | `@ref="searchRef"` (an `ElementReference`) |
| Local variable | `@let total = sum();` | `@{ var total = Sum(); }` |
| Expression language | Restricted subset, type-checked | Full C# |

The biggest difference: Razor expressions are full C#, so anything goes. Angular expressions are deliberately limited, and anything non-trivial moves into the class.

## Common Mistakes

- **Binding without brackets.** `disabled="false"` and `value="title()"` are static strings. Use `[disabled]="false"` and `[value]="title()"`.
- **Binding to an attribute as if it were a property.** `[colspan]`, `[role]` and `data-*` need `[attr.x]`; NG8002 tells you so.
- **Calling a signal in a two-way binding.** `[(ngModel)]="title()"` is a read, not a target. Write `[(ngModel)]="title"`.
- **Forgetting `FormsModule`.** Without it, `[(ngModel)]` fails with "Can't bind to 'ngModel' since it isn't a known property of 'input'".
- **Putting logic in templates.** Long ternary chains and calculations are hard to read and test. Move them to a `computed` in the class.
- **Side effects in expressions.** An expression runs on every check; a method that logs, counts or fetches runs many times.
- **Reaching for `$any()` to silence an error.** It hides real type errors. Type the handler parameter or fix the model instead.
- **Interpolating HTML.** `{{ html }}` shows tags as text. Rendering HTML needs `[innerHTML]` and sanitization ([Topic 39](../39-security/notes.md)).
- **Using a reference variable across an `@if` boundary.** Variables inside a block are not visible outside it.

## Key Takeaways

- `{{ }}` inserts text; `[ ]` binds a property (or `attr.`, `class.`, `style.`); `( )` handles events; `[( )]` does both.
- Angular binds DOM properties, which hold live, typed values; use `[attr.x]` for attributes with no property.
- Template expressions are a type-checked subset of TypeScript: no globals, no assignments, no `new`. Keep them short and side-effect free.
- Event statements can assign and call methods; `$event` is typed per event under strict templates.
- `[(x)]` is `[x]` plus `(xChange)`; the target must be a writable field or a `WritableSignal`, never `signal()`.
- `#ref` names an element, component or directive inside a template; `viewChild` is the way to reach it from the class.
- `@let` declares read-only, block-scoped template variables; the compiler enforces declaration order and immutability.
- Razor offers full C# in markup; Angular keeps templates declarative and pushes logic into the class.

## Interview Questions

### Junior (0–1 year)

**Q1. What kinds of data binding does Angular have?**
Interpolation (`{{ expr }}`) inserts a value as text. Property binding (`[prop]="expr"`) sets a DOM property or a component input, with the variants `[attr.x]`, `[class.x]` and `[style.x]` for attributes, classes and styles. Event binding (`(event)="statement"`) runs code when an event fires. Two-way binding (`[(x)]="value"`) combines a property binding and an event binding so a value stays in sync both ways. The first group flows from the class to the DOM, events flow from the DOM to the class.

**Q2. What is the difference between interpolation and property binding?**
Interpolation always produces a string and inserts it as text, or as a string attribute value when used inside an attribute. Property binding passes the expression's value as it is, with its type: a boolean to `disabled`, an object to a component input. `<img src="{{ url }}">` and `<img [src]="url">` behave the same for strings, but only property binding can pass non-string values, so use it for anything that is not text.

**Q3. How do you handle a click, and how do you get information about the event?**
Use event binding: `<button (click)="save()">`. To receive the event object, pass `$event`: `(click)="select($event)"`; under strict templates it is typed, for example `PointerEvent` for clicks. For keyboard events Angular can filter by key, as in `(keyup.enter)="save()"`. For a component's custom event, `$event` is the value the component emitted.

**Q4. What does `[(ngModel)]` do, and what do you need to use it?**
It binds a form field to a value in both directions: the field shows the value, and typing updates the value on every input event. It needs `FormsModule` in the component's `imports`. The target must be writable, such as a field or a `WritableSignal` (`[(ngModel)]="title"`, not `title()`). The brackets-in-parentheses shape is nicknamed "banana in a box".

**Q5. What is a template reference variable?**
A name declared with `#` on an element, like `<input #search>`. The rest of the template can use it: `(click)="find(search.value)"`. On a plain element it refers to the DOM element; on a component it refers to the component instance; with a directive that has `exportAs` it can refer to the directive (`#f="ngForm"`). It is only visible inside the template, and not outside a block such as `@if` that declares it.

**Q6. Why do you write `[attr.colspan]` but `[disabled]`?**
Angular binds to DOM properties. `disabled` is a property of a button, so `[disabled]` works. `colspan` and `role` are attributes without a matching property under those names, so `[colspan]` fails to compile with NG8002 "Can't bind to 'colspan' since it isn't a known property of 'td'". The `attr.` prefix tells Angular to set the HTML attribute instead, which is also the way to set `data-*` and most SVG attributes.

### Mid-level (2–4 years)

**Q7. Why does Angular bind to DOM properties rather than HTML attributes, and where does the difference show?**
Attributes are strings written in the HTML that set initial values; properties are the live, typed state of the element object. Binding properties lets Angular pass booleans, numbers and objects and keeps the binding about current state. The difference shows on inputs: the `value` attribute is only the default, while the `value` property is what the user sees, and `disabled="false"` as an attribute still disables the element because only its presence counts. Attributes with no property (`colspan`, `role`, `data-*`, SVG) need `[attr.x]`, and setting those to `null` removes them.

**Q8. How does `[(x)]` work under the hood, and what can be its target?**
It is syntactic sugar for `[x]="value"` plus `(xChange)="value = $event"`. Angular sets the `x` input and, when the child emits `xChange`, writes the new value back. So any directive or component with an input `x` and an output `xChange` supports it; `model()` declares both. The target must be assignable: a field, or a `WritableSignal`, in which case Angular calls `set`. A call such as `title()` is rejected with "Unsupported expression in a two-way binding".

**Q9. What can a template expression contain, and why is it restricted?**
It can read component members, signals and template variables, call methods, use operators, ternaries, optional chaining, nullish coalescing and pipes. It cannot use globals (`Math`, `window`, `console`), assign values, use `++`, create objects with `new` or chain several expressions. The restrictions keep expressions cheap and free of side effects, because they run on every change detection pass, and let the compiler type-check them against the class. Event statements are looser: they may assign and run several calls.

**Q10. What is `@let`, and when would you use it instead of a `computed` signal?**
`@let name = expr;` declares a read-only variable in the template, visible in its block and nested blocks, re-evaluated on each check. It is useful to avoid repeating an expression, to unwrap an Observable once with the `async` pipe, or to give a long expression a readable name in one place in the template. A `computed` in the class is better when the value is business logic, is used by the class too, needs a unit test, or is expensive, since `computed` caches its result until a dependency changes.

**Q11. Is it bad to call a method in a template?**
It depends on what the method does. A template expression is re-evaluated every time Angular checks that view, so a method that sorts, filters or formats a large list repeats that work on every check, and a method with side effects repeats those too. Reading a signal (`title()`) is cheap, because the signal returns a stored value. The fix for expensive work is a `computed` signal or a pure pipe, which both cache results until their inputs change.

**Q12. How is `$event` typed with strict templates, and how do you read an input's value cleanly?**
Under strict DOM event typing, `$event` has the type of the specific event: `PointerEvent` for `(click)`, `InputEvent` for `(input)`, the emitted type for a component output. Recent Angular versions also type `$event.target` as the element, so `$event.target.value` compiles on an `<input>`. Portable options that work in every version are a typed handler (`onInput(event: Event)` with `(event.target as HTMLInputElement).value`), a template reference variable (`#box` then `box.value`), or `ngModel`. Avoid `$any($event.target).value`, which switches off checking.

### Senior (5+ years)

**Q13. How much logic belongs in a template, and where do you draw the line?**
Templates are hard to unit test, have no debugger-friendly names and are re-evaluated on every check, so logic there is harder to verify and can cost performance. On the other hand, moving every small expression into the class adds indirection for no benefit. A workable line: templates read values, call signals, apply pipes, use short ternaries and simple conditions; anything that encodes a business rule (is this task overdue, can this user edit), combines several values, or appears twice becomes a named `computed` in the class or a pure pipe. `@let` is for naming and narrowing, not for hiding logic. Recommendation: make it a review rule that templates contain no business rules and no multi-level ternaries, and keep the decisions in typed, tested class members.

**Q14. A quantity field clamps values to a maximum of 10. Users report that after typing 100 the field shows 100 while the order says 10. How do you debug it?**
The field uses `[value]="qty()"` and `(input)="setQty(...)"`, which stores `Math.min(value, 10)`. The user types 10, the signal becomes 10. They type another 0: the handler stores 10 again, the signal's value does not change, so it does not notify, and Angular's binding compares the new expression value (10) with the last value it wrote (10), sees no change and does not touch the DOM. The input keeps the 100 the user typed. The cause is that Angular compares against its last bound value, not against what is in the DOM. Reproduce it, confirm in DevTools that the signal holds 10, then fix: write the clamped value back to the element in the handler, or better, do not silently correct input; validate it with a form control and show an error ([Topic 18](../18-reactive-forms/notes.md)). Recommendation: avoid one-way `[value]` plus a transforming handler for editable fields; use forms for input that needs normalising.

**Q15. You need to use a third-party Web Component (a custom element) in Angular templates. What do you need to know about binding to it?**
Angular does not know the element's API, so the component that uses it needs `CUSTOM_ELEMENTS_SCHEMA`, which also turns off checking for typos on that template's unknown elements. `[prop]` sets a DOM property, which is what you want for objects and arrays; `[attr.x]` sets a string attribute, which some elements only read at startup. Events are DOM `CustomEvent`s: `(value-changed)="onChange($event)"` gives a `CustomEvent` whose payload is in `detail`, untyped. Two-way binding works only if the element happens to emit an `xChange` event. Recommendation: wrap each Web Component in a thin Angular component with typed `input()` and `output()` members, so `CUSTOM_ELEMENTS_SCHEMA` and the untyped surface are confined to one file and the rest of the app keeps strict checking.

> **Note:** Related questions answered elsewhere: [Built-in control flow](../04-control-flow/notes.md) (`@if`, `@for`, `@switch`), [Component inputs and outputs](../05-inputs-and-outputs/notes.md) (binding component inputs, `model()`), [Directives](../09-directives/notes.md) (`NgClass`/`NgStyle`, host bindings), [Pipes](../10-pipes/notes.md) (`async`, pure vs impure), [Template-driven forms](../17-template-driven-forms/notes.md) (`ngModel` validation), [Linting, formatting and strict templates](../34-linting-formatting-strict-templates/notes.md) (`strictTemplates`), [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) (when expressions are re-evaluated), [Security](../39-security/notes.md) (`[innerHTML]` and sanitization).

## References

- [Angular: Template syntax overview](https://angular.dev/guide/templates)
- [Angular: Binding dynamic text, properties and attributes](https://angular.dev/guide/templates/binding)
- [Angular: Adding event listeners](https://angular.dev/guide/templates/event-listeners)
- [Angular: Two-way binding](https://angular.dev/guide/templates/two-way-binding)
- [Angular: Referencing elements with template references](https://angular.dev/guide/templates/variables)
- [Angular: Expression syntax](https://angular.dev/guide/templates/expression-syntax)
- [Angular API: NgModel](https://angular.dev/api/forms/NgModel)
- [MDN: HTML attribute reference](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes)
- [Microsoft Learn: Razor syntax reference for ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/razor)
- [Microsoft Learn: ASP.NET Core Blazor data binding](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/data-binding)
