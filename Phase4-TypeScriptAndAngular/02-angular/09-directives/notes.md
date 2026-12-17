# Directives

> Angular · Topic 9 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **directive** is a class that adds behaviour to an element in a template. Components are directives with their own template. **Attribute directives** change the look or behaviour of an element that already exists: add a class when a task is overdue, copy text on click, set focus. **Structural directives** add and remove elements by rendering an `<ng-template>`. Directives exist so that behaviour you need on many elements is written once and attached by a selector, instead of being copied into every component. This note covers attribute directives, `host` bindings (and the older `@HostBinding` / `@HostListener`), `NgClass` and `NgStyle` versus class and style bindings, custom structural directives, and host directives, compared with ASP.NET Core tag helpers.

## Three kinds of directives

| Kind | What it does | Examples |
| --- | --- | --- |
| Component | A directive with a template; creates its own view | Every `@Component` |
| Attribute directive | Changes the host element's appearance or behaviour | `NgClass`, `NgStyle`, `NgModel`, `RouterLink`, your own |
| Structural directive | Adds or removes DOM by rendering a template | `*ngIf`, `*ngFor` (legacy), `*ngTemplateOutlet`, your own |

The built-in `@if`, `@for` and `@switch` blocks ([Topic 4](../04-control-flow/notes.md)) replaced the everyday structural directives, so new code writes custom structural directives only for reusable rules such as permission checks.

## Attribute directives

A directive is matched by its `selector`, usually an attribute selector in square brackets. The element it matches is its **host element**. Declaring the input with the same name as the selector lets one binding both apply the directive and pass its value:

```ts
import { Directive, computed, input } from '@angular/core';

@Directive({
  selector: '[appDueState]',
  host: {
    '[class.overdue]': 'isOverdue()',
    '[attr.title]': 'isOverdue() ? "Overdue" : null',   // null removes the attribute
  },
})
export class DueState {
  readonly appDueState = input.required<string | null>();   // the task's dueDate from the API
  protected readonly isOverdue = computed(() => {
    const due = this.appDueState();
    return due !== null && new Date(due) < new Date();
  });
}
```

```ts
// In a component that uses it
@Component({
  selector: 'app-task-list',
  imports: [DueState],
  template: `
    @for (task of tasks(); track task.id) {
      <li [appDueState]="task.dueDate">{{ task.title }}</li>
    }
  `,
  styles: `.overdue { color: #b00020; }`,
})
export class TaskList { /* tasks = input.required<TaskItem[]>() */ }
```

Like components, directives must be listed in the `imports` of every standalone component that uses them. If you forget, a property binding fails to compile (`NG8002: Can't bind to 'appDueState' since it isn't a known property of 'li'`), but a plain attribute such as `<input appAutofocus>` is not reported: the attribute stays on the element and the directive silently never runs.

### Handling events

Host events are also declared in `host`. A small directive that copies text when its host button is clicked:

```ts
import { Directive, input, signal } from '@angular/core';

@Directive({
  selector: 'button[appCopyText]',
  host: {
    '(click)': 'copy()',
    '(document:keydown.escape)': 'copied.set(false)',
    '[class.copied]': 'copied()',
  },
})
export class CopyText {
  readonly appCopyText = input.required<string>();
  protected readonly copied = signal(false);

  protected copy() {
    void navigator.clipboard.writeText(this.appCopyText());
    this.copied.set(true);
  }
}
```

The selector `button[appCopyText]` limits the directive to `<button>` elements. Event keys can target `window:` or `document:` (`'(window:resize)'`), and Angular removes those listeners when the directive is destroyed, which a manual `addEventListener` would not do.

### Touching the element directly

`inject(ElementRef)` gives the host's DOM node (`nativeElement`). Prefer host bindings: they are declarative, work with server-side rendering, and go through Angular's sanitization. Use `ElementRef` for things bindings cannot express, such as calling `focus()` or measuring the element in a render hook ([Topic 7](../07-lifecycle-and-view-queries/notes.md)). Never write untrusted strings to `nativeElement.innerHTML` ([Topic 39](../39-security/notes.md)).

## `host` bindings, and the older `@HostBinding` / `@HostListener`

The `host` property of `@Directive` and `@Component` binds properties, attributes, classes, styles and events on the host element, with the same syntax as a template:

| Key | Binds | Example value |
| --- | --- | --- |
| `'role'` | A static attribute | `'button'` |
| `'[attr.aria-expanded]'` | An attribute | `'open()'` |
| `'[class.active]'` | One class | `'isActive()'` |
| `'[style.width.px]'` | One style, with a unit | `'width()'` |
| `'[tabIndex]'` | A DOM property | `'disabled() ? -1 : 0'` |
| `'(click)'` | A host event | `'toggle()'` |
| `'(window:resize)'` | A global event | `'onResize()'` |

Older code uses decorators instead:

```ts
// Legacy style: still supported
@HostBinding('class.overdue') get overdue() { return this.isOverdue(); }
@HostListener('click', ['$event']) onClick(event: MouseEvent) { /* ... */ }
```

The Angular guide says these decorators "exist exclusively for backwards compatibility" and recommends always using `host`. Two rules for both styles: when a template and a host binding set the same class or style, the **template binding wins**; and binding the same property in both places is not reconciled, so avoid it.

To read a **static** attribute of the host once (for example `<button type="submit">`), inject it with `HostAttributeToken` instead of creating an input:

```ts
import { HostAttributeToken, inject } from '@angular/core';

// inside a directive class
private readonly type = inject(new HostAttributeToken('type'), { optional: true });   // 'submit' or null
```

## `NgClass` and `NgStyle` versus class and style bindings

The style guide says: "Prefer class and style bindings over using the NgClass and NgStyle directives", because the directives "incur an additional performance cost". The bindings cover the same cases:

| Need | Binding (preferred) | Directive (older) |
| --- | --- | --- |
| Toggle one class | `[class.done]="task.status === 'Done'"` | `[ngClass]="{ done: task.status === 'Done' }"` |
| Several classes | `[class]="{ done: isDone(), urgent: isUrgent() }"` | `[ngClass]="{ ... }"` |
| One style with a unit | `[style.width.px]="width()"` | `[ngStyle]="{ 'width.px': width() }"` |
| Several styles | `[style]="{ color: color(), 'font-weight': weight() }"` | `[ngStyle]="{ ... }"` |

`[class]` accepts a string of class names, an array, or an object whose truthy values switch classes on; `[style]` accepts a CSS declaration string or an object. For arrays and objects Angular compares references, so build a new object (a `computed` does this naturally) rather than mutating the old one. `NgClass` is still needed for the two cases bindings do not support: an object key that contains several space-separated classes (`{ 'badge badge-red': isUrgent() }`), and an object that is mutated in place. Recent versions ship migrations: `ng generate @angular/core:ngclass-to-class-migration` and `ng generate @angular/core:ngstyle-to-style-migration`.

## Custom structural directives

The `*` prefix is shorthand. Angular wraps the element in an `<ng-template>` and puts the directive on the template:

```html
<button *appIfRole="'Admin'" (click)="deleteProject()">Delete project</button>

<!-- is compiled as -->
<ng-template [appIfRole]="'Admin'">
  <button (click)="deleteProject()">Delete project</button>
</ng-template>
```

A structural directive therefore injects `TemplateRef` (the content) and `ViewContainerRef` (where to render it), and decides when to render. A directive that shows content only for users in a role, using the Task API's roles (`Admin`, `User`, `Moderator`):

```ts
import { Directive, Injectable, TemplateRef, ViewContainerRef, effect, inject, input, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class AuthState {
  readonly roles = signal<string[]>([]);   // filled from the access token after login
}

@Directive({ selector: '[appIfRole]' })
export class IfRole {
  readonly appIfRole = input.required<'Admin' | 'User' | 'Moderator'>();
  private readonly template = inject(TemplateRef<unknown>);
  private readonly container = inject(ViewContainerRef);
  private readonly auth = inject(AuthState);
  private hasView = false;

  constructor() {
    effect(() => {
      const allowed = this.auth.roles().includes(this.appIfRole());
      if (allowed && !this.hasView) {
        this.container.createEmbeddedView(this.template);
        this.hasView = true;
      } else if (!allowed && this.hasView) {
        this.container.clear();
        this.hasView = false;
      }
    });
  }
}
```

Because it reads signals in an effect, the button appears and disappears as the user logs in and out. Hiding a button is only user experience: the API's `[Authorize(Roles = "Admin")]` must still reject the request ([Topic 16](../16-guards-and-resolvers/notes.md), [Topic 23](../23-authentication-and-authorization/notes.md)).

### Microsyntax

The expression after `*` is a small language that Angular turns into inputs and template variables:

| Shorthand | Becomes |
| --- | --- |
| `*appIfRole="'Admin'"` | `[appIfRole]="'Admin'"` |
| `*appRepeat="let item of items"` | `let-item` (the context's `$implicit`) and `[appRepeatOf]="items"` |
| `*appIfRole="'Admin'; else denied"` | An extra input named `appIfRoleElse`: keys are prefixed with the selector |
| `*appLoad="source as data"` | `let-data="appLoad"`: the context property named after the directive |

Only **one** structural directive is allowed per element. To combine two, nest them with `<ng-container>`.

### Typing the template

By default, variables declared in the template are `any`. A directive can tell the compiler more with static members that are used only for type checking:

- `static ngTemplateContextGuard(dir: MyDir, ctx: unknown): ctx is MyContext` gives the `let-` variables a type.
- `static ngTemplateGuard_appIfRole: 'binding'` (or a type-guard method) narrows the input's type inside the template, the way `*ngIf` narrows away `null`.

## Host directives: the directive composition API

Instead of inheriting from a base class, a component can **compose** directives onto its own host element with `hostDirectives`. Their inputs and outputs are private unless you list them, and you can rename them:

```ts
import { Component } from '@angular/core';
import { DueState } from './due-state';

@Component({
  selector: 'app-task-card',
  hostDirectives: [{ directive: DueState, inputs: ['appDueState: due'] }],
  template: `<ng-content />`,
})
export class TaskCard {}
```

```html
<app-task-card [due]="task.dueDate">{{ task.title }}</app-task-card>
```

Rules worth knowing:

- Host directives are applied at compile time; you cannot add them at runtime.
- Their `selector` is ignored, and they must be standalone (not `standalone: false`).
- They run first: a host directive is constructed, receives inputs, runs hooks and applies host bindings before its host component, so the component can override its host bindings.
- The component can inject its host directives, and they can inject the component.

Use them for behaviour shared by many components (focus handling, tooltips, tracking, "disabled" styling), where inheritance would force everything into one base class. The Angular CDK and Angular Material use them heavily.

## Comparison with ASP.NET Core tag helpers

| Concern | Tag helper | Angular directive |
| --- | --- | --- |
| Matching | `[HtmlTargetElement("button", Attributes = "asp-...")]` | `selector: 'button[appCopyText]'` |
| Inputs | Public properties bound from attributes | `input()` signals |
| Changing the element | `output.Attributes.SetAttribute(...)` in `Process` | `host` bindings |
| When it runs | Once, on the server, while rendering HTML | In the browser, for the element's whole life: reacts to events and changes |
| Events | None (no client-side behaviour) | `host: { '(click)': ... }` |
| Adding or removing content | `output.SuppressOutput()` | A structural directive with `ViewContainerRef` |

The match is loose: a tag helper transforms markup once on the server, while a directive is a live object attached to a DOM element.

## Common Mistakes

- **Forgetting to add the directive to `imports`.** A bound attribute fails with `NG8002`, but a plain attribute that matches nothing is silently ignored.
- **Using `@HostBinding` / `@HostListener` in new code.** Use the `host` property.
- **Reaching for `ElementRef` and `nativeElement.style`** when a host binding would do; direct DOM writes bypass sanitization and fail on the server.
- **Using `NgClass` / `NgStyle` for simple cases**, or mutating the object bound to `[class]` and expecting an update.
- **Two structural directives on one element** (`*appIfRole` with `*ngFor`). Nest them with `<ng-container>`.
- **Creating the view again on every change** in a structural directive, which destroys and re-creates the content and its state. Track whether the view exists, as `IfRole` does.
- **Treating a role directive as security.** It hides UI; the API enforces access.
- **Listening with `window.addEventListener` in a directive** without removing it. Use `host: { '(window:resize)': ... }`.

## Key Takeaways

- Attribute directives change existing elements; structural directives render templates; components are directives with views.
- Use the `host` property for host bindings and events; `@HostBinding` and `@HostListener` remain for backwards compatibility.
- Prefer `[class]`, `[class.x]`, `[style]` and `[style.x]` over `NgClass` and `NgStyle`.
- `*` is shorthand for an `<ng-template>`; a structural directive injects `TemplateRef` and `ViewContainerRef` and decides when to render.
- `hostDirectives` composes reusable behaviour onto a component without inheritance.
- Unlike a tag helper, a directive lives in the browser for the element's whole lifetime.

## Interview Questions

### Junior (0–1 year)

**Q1. What is the difference between a component, an attribute directive and a structural directive?**
A component is a directive with its own template and view. An attribute directive has no template; it changes the appearance or behaviour of the element it is placed on (its host), for example adding a class or handling clicks. A structural directive changes the DOM structure by rendering, or not rendering, an `<ng-template>`; the `*` prefix is the shorthand for it.

**Q2. How do you create an attribute directive that accepts a value?**
Decorate a class with `@Directive({ selector: '[appName]' })`, declare an input with the same name as the selector (`appName = input<string>()`), and use `host` bindings or `inject(ElementRef)` to act on the element. Then add the directive to the `imports` of the component that uses it and write `<p [appName]="value">`.

**Q3. Why prefer `[class.active]="isActive"` over `[ngClass]`?**
Class and style bindings are built into the compiler and need no extra directive, so they are cheaper, and the style guide recommends them. They cover single classes, objects and arrays of classes. `NgClass` is still needed only for keys with several space-separated classes or for objects mutated in place.

**Q4. What does the `*` in `*ngIf` or `*appIfRole` mean?**
It is syntactic sugar: Angular wraps the element in an `<ng-template>` and applies the directive to that template, turning the expression into the directive's input. The directive then decides whether and how many times to render the template.

**Q5. How do you listen to an event on the host element in a directive?**
Add it to the `host` metadata: `host: { '(click)': 'onClick()' }`, or `'(window:resize)'` for a global event. Angular attaches the listener and removes it when the directive is destroyed. Older code uses `@HostListener('click')`, which Angular now keeps only for backwards compatibility.

### Mid-level (2–4 years)

**Q6. What is the difference between the `host` property and `@HostBinding` / `@HostListener`?**
They do the same job: bind properties, attributes, classes, styles and events on the host element. The `host` property keeps them in the decorator metadata with template-like syntax and is what the Angular guide recommends; the decorators are kept for backwards compatibility. In both cases, when a template binding and a host binding set the same class or style, the template binding wins.

**Q7. How would you write a structural directive that shows content only for certain roles?**
Inject `TemplateRef` and `ViewContainerRef` and the service holding the user's roles. In an effect, compute whether the user has the role; if allowed and no view exists, call `createEmbeddedView(template)`; if not allowed and a view exists, call `clear()`. Track whether the view exists, so a change that keeps the same answer does not re-create the content. Remember it only hides UI: the API must still authorize the request.

**Q8. How does the structural directive microsyntax map to inputs?**
The first expression binds to the input named like the selector. Other keys are prefixed with the selector in PascalCase: `*appRepeat="let item of items"` sets `appRepeatOf`, and `; else denied` on `*appIfRole` sets `appIfRoleElse`. `let x` without a value binds to the context's `$implicit`, and `as` exports a context property under a local name. Only one structural directive is allowed per element.

**Q9. What are host directives, and when are they better than inheritance?**
`hostDirectives` applies existing standalone directives to a component's host element, optionally exposing and renaming their inputs and outputs. It composes behaviour (focus management, tooltips, tracking) without a base class, so a component can take several behaviours and a behaviour can be reused across unrelated components. Inheritance forces a single chain and couples components to a base class's constructor and dependencies.

**Q10. How do you give typed template variables to a custom structural directive?**
Add a static `ngTemplateContextGuard(dir, ctx): ctx is MyContext` method; the template type checker uses it to type the `let-` variables, which helps generic directives. To narrow an input's type inside the template (as `*ngIf` removes `null`), add `static ngTemplateGuard_<inputName>`, either `'binding'` for truthiness or a type-guard method.

**Q11. When should a directive use `ElementRef` instead of host bindings?**
Only for what bindings cannot express: calling methods such as `focus()` or `scrollIntoView()`, measuring layout, or handing the node to a third-party library. Host bindings are declarative, sanitized, and work during server-side rendering; direct `nativeElement` writes are none of these. DOM reads and writes belong in render hooks such as `afterNextRender`, which never run on the server.

### Senior (5+ years)

**Q12. Your team keeps adding behaviour to a `BaseInputComponent` that every form control extends, and it has become hard to change. How would you restructure it?**
The base class is collecting unrelated concerns (focus ring, disabled styling, tooltip, analytics) and every subclass carries all of them and their dependencies. Split each concern into a small standalone directive and compose them with `hostDirectives`, exposing only the inputs each component needs; components that need a concern opt in, and the concerns can be tested separately. Shared state between them goes through DI (the component and its host directives can inject each other). Recommendation: move one concern at a time out of the base class into a host directive, keep the public inputs stable through aliases, and delete the base class when it is empty.

**Q13. A page with a large table is slow, and profiling shows thousands of `NgClass` and `NgStyle` updates and many host listeners. What do you check and change?**
Each row may carry several directives that re-evaluate on every change detection pass: `[ngClass]` with object literals, `[ngStyle]`, and directives with global listeners such as `(window:resize)` multiplied by every row. Replace `NgClass` / `NgStyle` with class and style bindings (the migrations automate this), compute class objects in `computed` signals so references change only when data changes, and move global listeners to one parent component or service instead of one per row. Check the `@for` `track` expression too, since a bad one re-creates rows and all their directives. Recommendation: profile with Angular DevTools first, then fix the per-row cost: no global listeners per row, bindings instead of `NgClass`, and stable `track` keys ([Topic 36](../36-performance-optimization/notes.md)).

**Q14. A shared permission directive (`*appIfRole`) is used across a large app. What design issues should you consider?**
It must react to login, logout and token refresh, so it should read roles from a signal rather than checking once. It must not flicker or re-create content when the answer does not change, and should support an `else` template for "no access" states. Role names should come from one typed source shared with the API's contract, not string literals in templates. Most importantly, it is a UX feature: every action it hides must also be protected by the API's authorization policies and by route guards for navigation. Recommendation: one directive backed by a signal-based auth service, typed role constants, an `else` input, and a review checklist item confirming the matching `[Authorize]` policy exists on the endpoint.

> **Note:** Related questions answered elsewhere: [Built-in control flow](../04-control-flow/notes.md) (`@if`, `@for`, migrating from `*ngIf`), [Content projection and templates](../08-content-projection-and-templates/notes.md) (`ng-template`, `ngTemplateOutlet`, `ViewContainerRef`), [Template-driven forms](../17-template-driven-forms/notes.md) (`NgModel`), [Route guards and resolvers](../16-guards-and-resolvers/notes.md) (role-based routes), [Security](../39-security/notes.md) (`ElementRef`, sanitization).

## References

- [Angular: Built-in directives overview](https://angular.dev/guide/directives)
- [Angular: Attribute directives](https://angular.dev/guide/directives/attribute-directives)
- [Angular: Structural directives](https://angular.dev/guide/directives/structural-directives)
- [Angular: Directive composition API](https://angular.dev/guide/directives/directive-composition-api)
- [Angular: Component host elements](https://angular.dev/guide/components/host-elements)
- [Angular: Binding dynamic text, properties and attributes (class and style bindings)](https://angular.dev/guide/templates/binding)
- [Angular: Style guide](https://angular.dev/style-guide)
- [Microsoft Learn: Tag Helpers in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/tag-helpers/intro)
