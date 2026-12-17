# Content Projection and Templates

> Angular · Topic 8 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Many components wrap content they do not own: a card, a dialog, a page layout, a tab, a list that lets the caller decide how each row looks. Angular has three tools for this. **Content projection** (`<ng-content>`) lets a parent pass markup between a component's tags and the component decides where it appears. **Template fragments** (`<ng-template>`) are markup that is declared now and rendered later: conditionally, many times, with data, or in another component. **Dynamic components** let code choose which component to render at runtime. This note covers single- and multi-slot projection, `ng-template` with `ngTemplateOutlet` and `ViewContainerRef`, and creating components dynamically, compared with Blazor's `RenderFragment` and `ChildContent`.

## Single-slot projection with `<ng-content>`

```ts
import { Component } from '@angular/core';

@Component({
  selector: 'app-card',
  template: `
    <div class="card">
      <ng-content />
    </div>
  `,
  styles: `.card { border: 1px solid #ddd; border-radius: 8px; padding: 16px; }`,
})
export class Card {}
```

```html
<!-- In the parent's template -->
<app-card>
  <h3>Fix login bug</h3>
  <p>Due {{ dueDate() }}</p>
</app-card>
```

`<ng-content>` is a placeholder, not an element. The compiler resolves it at build time, so you cannot put a directive, binding or class on it, or change it at run time. It plays the same role as the browser's native `<slot>` element.

The projected content still belongs to the **parent**:

- Its bindings (`{{ dueDate() }}`) are evaluated in the parent component.
- With the default emulated style encapsulation, the parent's component styles apply to it, and the card's styles do not; the card can style only its own elements, such as the `.card` wrapper.
- The parent creates it, so it exists even if the card never shows it (see below).

## Multi-slot projection with `select`

A component can have several placeholders. Each `select` takes a CSS selector, using the same syntax as component selectors (element, attribute, class). Content that matches no slot goes to the `<ng-content>` without `select`, the **default slot**; if there is no default slot, unmatched content is not rendered at all.

```ts
@Component({
  selector: 'app-task-panel',
  template: `
    <header><ng-content select="[panel-title]" /></header>
    <section><ng-content /></section>
    <footer>
      <ng-content select="[panel-actions]">No actions available</ng-content>
    </footer>
  `,
})
export class TaskPanel {}
```

```html
<app-task-panel>
  <h3 panel-title>Fix login bug</h3>
  <p>Users are signed out after 5 minutes.</p>          <!-- default slot -->
  <button panel-actions (click)="complete()">Done</button>
</app-task-panel>
```

The text inside `<ng-content select="[panel-actions]">` is **fallback content**, shown when the parent provides nothing for that slot (supported since Angular 18). The selectors are static: a bound attribute such as `[attr.panel-title]` or `[class.title]` is not matched.

`ngProjectAs` makes an element match a slot under a different selector. It is useful when the element you want to project is wrapped in an `<ng-container>`:

```html
<ng-container ngProjectAs="[panel-title]">
  <h3>Fix login bug</h3>
</ng-container>
```

## Projected content is always created

The parent creates projected content whether or not the child renders its `<ng-content>`. Wrapping `<ng-content>` in `@if` hides the nodes, but the projected components are still constructed, run their lifecycle hooks and keep their subscriptions. And `<ng-content>` cannot render the same content twice, so it cannot be placed inside `@for`. The Angular guide says plainly: do not put `<ng-content>` inside `@if`, `@for` or `@switch`.

```ts
// ❌ The <app-task-history> passed in is created and loads its data even while collapsed
template: `@if (expanded()) { <ng-content /> }`

// ✅ Accept a template instead, and render it only when needed (next section)
template: `@if (expanded()) { <ng-container [ngTemplateOutlet]="body()" /> }`
```

To show content conditionally, lazily or repeatedly, the parent should pass an `<ng-template>`.

## `<ng-template>`: declare now, render later

An `<ng-template>` is a **template fragment**: Angular compiles it but does not render it where it is declared. You get a reference to it, a `TemplateRef`, through a template reference variable (`#name`), a query, or by injecting `TemplateRef` in a directive placed on it. Three things can render it: `ngTemplateOutlet`, `ViewContainerRef.createEmbeddedView()`, and structural directives ([Topic 9](../09-directives/notes.md)). The built-in `@if` and `@for` blocks are compiled into the same mechanism.

Like projected content, a fragment's bindings are evaluated against the component that **declares** it, even when another component renders it.

`<ng-container>` is the usual partner: a grouping element that renders no DOM node, so it can carry an outlet or directive without adding a `<div>`.

### `ngTemplateOutlet` with a context

A **context** is the data you hand to the fragment when you render it. The fragment declares template variables with `let-`: `let-task` with no value binds to the context's `$implicit` property, and `let-i="index"` binds to `context.index`. A list component that lets the caller decide how each row looks:

```ts
import { Component, TemplateRef, contentChild, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

export interface TaskItem {
  id: string;
  title: string;
  status: 'Todo' | 'InProgress' | 'Done';
}

interface RowContext {
  $implicit: TaskItem;
  index: number;
}

@Component({
  selector: 'app-task-list',
  imports: [NgTemplateOutlet],
  template: `
    <ul>
      @for (task of tasks(); track task.id) {
        <li>
          <ng-container
            [ngTemplateOutlet]="rowTemplate() ?? defaultRow"
            [ngTemplateOutletContext]="{ $implicit: task, index: $index }" />
        </li>
      } @empty {
        <li>No tasks</li>
      }
    </ul>
    <ng-template #defaultRow let-task>{{ task.title }}</ng-template>
  `,
})
export class TaskList {
  readonly tasks = input.required<TaskItem[]>();
  protected readonly rowTemplate = contentChild<TemplateRef<RowContext>>(TemplateRef);
}
```

```html
<!-- The parent customizes each row -->
<app-task-list [tasks]="tasks()">
  <ng-template let-task let-i="index">
    <strong>{{ i + 1 }}.</strong> {{ task.title }} ({{ task.status }})
  </ng-template>
</app-task-list>
```

The same outlet can be written in the shorthand form: `<ng-container *ngTemplateOutlet="tpl; context: { $implicit: task }" />`. In the parent, `let-task` is typed `any`, because Angular cannot know which component will render the fragment; a directive with a `ngTemplateContextGuard` can supply the type ([Topic 9](../09-directives/notes.md)).

### Rendering a fragment from code: `ViewContainerRef`

A `ViewContainerRef` is a place in the DOM where views can be inserted. Injecting it in a component or directive gives the container at that host element; views are inserted as siblings after the host.

```ts
import { Directive, TemplateRef, ViewContainerRef, effect, inject, input } from '@angular/core';

@Directive({ selector: 'ng-template[appRepeat]' })
export class Repeat {
  readonly appRepeat = input.required<number>();
  private readonly template = inject(TemplateRef<{ $implicit: number }>);
  private readonly container = inject(ViewContainerRef);

  constructor() {
    effect(() => {
      this.container.clear();
      for (let i = 0; i < this.appRepeat(); i++) {
        this.container.createEmbeddedView(this.template, { $implicit: i + 1 });
      }
    });
  }
}
```

```html
<ng-template [appRepeat]="3" let-n>
  <span>Star {{ n }}</span>
</ng-template>
<!-- → Star 1 Star 2 Star 3 -->
```

`createEmbeddedView()` returns an `EmbeddedViewRef` you can `destroy()` individually; `clear()` destroys every view in the container. By default a fragment uses the injector of the place where it was **declared**; both `createEmbeddedView()` and `ngTemplateOutlet` (`ngTemplateOutletInjector`) accept another injector when the rendered content must see different providers.

## Creating components dynamically

Usually the template decides which components exist. Sometimes code must decide: a dashboard built from a saved layout, a dialog service, a widget registry. Prefer simpler tools first: `@if` / `@switch` when the set of components is known, and `@defer` when the goal is only to load a heavy component lazily ([Topic 36](../36-performance-optimization/notes.md)).

### `NgComponentOutlet`

```ts
import { Component, Type, signal } from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { OpenTasksWidget } from './open-tasks-widget';
import { DueSoonWidget } from './due-soon-widget';

@Component({
  selector: 'app-dashboard-slot',
  imports: [NgComponentOutlet],
  template: `
    <ng-container *ngComponentOutlet="widget(); inputs: widgetInputs()" />
    <button (click)="widget.set(dueSoon)">Show due soon</button>
  `,
})
export class DashboardSlot {
  protected readonly dueSoon = DueSoonWidget;
  protected readonly widget = signal<Type<unknown>>(OpenTasksWidget);
  protected readonly widgetInputs = signal({ projectId: 'p-42' });
}
```

The `inputs` object is matched to the rendered component's inputs by name, and updates when the bound value changes. `NgComponentOutlet` also accepts `content` (nodes for the component's `<ng-content>` slots) and `injector`.

### `ViewContainerRef.createComponent()`

From code, `createComponent()` creates the component, inserts it into the container and returns a `ComponentRef`. Recent versions accept `bindings` for inputs, outputs and two-way bindings; `ComponentRef.setInput()` is the older way to set an input.

```ts
import { Component, ViewContainerRef, inject, inputBinding, outputBinding } from '@angular/core';
import { ConfirmDialog } from './confirm-dialog';

@Component({
  selector: 'app-task-actions',
  template: `<button (click)="confirmDelete()">Delete</button>`,
})
export class TaskActions {
  private readonly container = inject(ViewContainerRef);

  confirmDelete() {
    const ref = this.container.createComponent(ConfirmDialog, {
      bindings: [
        inputBinding('message', () => 'Delete this task?'),
        outputBinding<boolean>('closed', (confirmed) => {
          if (confirmed) console.log('deleting…');
          ref.destroy();                     // remove the dialog again
        }),
      ],
    });
  }
}
```

A lazily loaded component is a dynamic `import()` away: `const { TaskChart } = await import('./task-chart'); this.container.createComponent(TaskChart);`, and the bundler puts `TaskChart` in its own chunk.

For overlays that must live outside the component tree (a toast at the end of `<body>`), the standalone `createComponent()` function from `@angular/core` takes an `environmentInjector` and a `hostElement`; you then call `ApplicationRef.attachView()` so change detection reaches it. The Angular CDK's Overlay and Dialog do this for you ([Topic 28](../28-styling-theming-and-ui-libraries/notes.md)).

## Comparison with Blazor `RenderFragment`

| Blazor | Angular | Difference |
| --- | --- | --- |
| `ChildContent` (`RenderFragment`) | Default `<ng-content>` | Blazor renders the fragment when the child chooses; Angular creates projected content eagerly |
| Several `RenderFragment` parameters (`Header`, `Body`) | Multi-slot `<ng-content select>` | Angular matches by CSS selector, not by parameter name |
| `RenderFragment<TItem>` with `@context` | `ng-template` plus `ngTemplateOutlet` with a context | `let-x` declares the variable; `$implicit` is the default value |
| Rendering a fragment conditionally or many times | `ng-template`, not `ng-content` | A projected node can be shown in one place only |
| `<DynamicComponent Type="..." Parameters="...">` | `NgComponentOutlet` with `inputs` | |

The main trap for Blazor developers: `ChildContent` is a *fragment* (code that renders on demand), so it behaves like `ng-template`. `<ng-content>` is not lazy.

## Common Mistakes

- **Putting `<ng-content>` inside `@if` or `@for`.** The content is still created, and it can only be shown once. Accept an `ng-template` instead.
- **Expecting the child's styles to style projected content.** With emulated encapsulation, projected nodes are styled by the parent's styles.
- **Binding the `select` attribute or the projected element's attribute** and expecting the slot to follow. Slot matching is static.
- **Forgetting the default slot**, so content that matches no `select` silently disappears.
- **Forgetting to import `NgTemplateOutlet` or `NgComponentOutlet`** from `@angular/common` in the component's `imports`.
- **Not destroying dynamically created components or views.** Views created in a container are destroyed with the container's host; components attached with `ApplicationRef.attachView()` must be detached and destroyed by you.
- **Reaching for dynamic components when `@if`, `@switch` or `@defer` would do.** Dynamic creation is harder to type-check and to read.

## Key Takeaways

- `<ng-content>` projects the parent's markup into a component; `select` creates named slots, the slot without `select` takes the rest, and inner content is the fallback.
- Projected content belongs to the parent: it is evaluated, styled and created by the parent, even if never displayed.
- `<ng-template>` declares a fragment that renders later through `ngTemplateOutlet`, `ViewContainerRef` or a structural directive; a context passes data, with `$implicit` as the default `let-` value.
- Accept an `ng-template` when content must be conditional, lazy or repeated.
- `NgComponentOutlet` and `ViewContainerRef.createComponent()` render components chosen at runtime; prefer `@if`, `@switch` and `@defer` when they suffice.
- Blazor's `RenderFragment` behaves like `ng-template`, not like `ng-content`.

## Interview Questions

### Junior (0–1 year)

**Q1. What is content projection, and how do you use `<ng-content>`?**
Content projection lets a parent put markup between a component's tags and have the component display it at a chosen place. The component's template marks that place with `<ng-content />`. It is how wrapper components such as cards, dialogs and layouts are built without knowing their content in advance.

**Q2. How do you project content into several places?**
Use several `<ng-content select="...">` elements, each with a CSS selector such as `[panel-title]` or `.footer`. Content matching a selector goes to that slot; everything else goes to the `<ng-content>` without `select`. Without such a default slot, unmatched content is not rendered.

**Q3. What is `<ng-template>`, and how is it different from `<ng-container>`?**
`<ng-template>` declares a template fragment that is not rendered where it is written; something must render it later (an outlet, a directive, `ViewContainerRef`). `<ng-container>` is rendered immediately but produces no DOM element of its own; it is used to group nodes or to host a directive or outlet without adding a wrapper `<div>`.

**Q4. What is `$implicit` in a template context?**
It is the context property that a `let-` variable without a value receives. With the context `{ $implicit: task, index: 0 }`, `<ng-template let-t let-i="index">` gets `t = task` and `i = 0`. It lets a fragment take its main value without naming the property.

**Q5. Whose styles apply to projected content, the parent's or the child's?**
With the default emulated encapsulation, the parent's: the projected nodes belong to the parent's template, so they carry the parent's style scope. The child can style its own wrapper elements around the `<ng-content>`, but not the projected nodes themselves.

### Mid-level (2–4 years)

**Q6. Why should you not wrap `<ng-content>` in `@if`?**
Projected content is created by the parent regardless of whether the child shows it. Inside `@if`, the nodes are hidden but the projected components are still constructed, run their hooks and keep their subscriptions and requests running. `<ng-content>` also cannot render the same content twice. For conditional or repeated content, accept an `ng-template` and render it with `ngTemplateOutlet` when needed.

**Q7. How do you build a list component where the caller controls how each row looks?**
The list renders rows in an `@for` and, for each one, renders a `TemplateRef` with `ngTemplateOutlet`, passing a context such as `{ $implicit: item, index: $index }`. The caller provides that template as an `<ng-template let-item>` inside the list's tags, and the list gets it with `contentChild(TemplateRef)`, falling back to a default template. This is the Angular version of Blazor's `RenderFragment<TItem>`.

**Q8. What is `ngProjectAs` used for?**
It makes an element match a `select` slot as if it had another selector. The usual case is projecting content wrapped in an `<ng-container>` (or another component) into a named slot, since the wrapper itself does not match the slot's selector. Its value is static.

**Q9. When would you create a component dynamically, and which API do you use?**
When code, not the template, decides which component appears: dashboards built from saved configuration, dialog or toast services, plugin-style widget registries. In a template, use `NgComponentOutlet` with `inputs`; from code, use `ViewContainerRef.createComponent()` with `bindings` (or `setInput()`); outside the component tree, use the standalone `createComponent()` with `ApplicationRef.attachView()`. If the set of components is known, `@if` / `@switch` are simpler, and for lazy loading `@defer` is the first choice.

**Q10. In which context are an `ng-template`'s bindings evaluated, and which injector does it use?**
In the component where the template is declared, not where it is rendered, so a template passed from a parent still reads the parent's fields. By default its injector also comes from the declaration location; `ngTemplateOutlet` (`ngTemplateOutletInjector`) and `createEmbeddedView()` accept a different injector when the rendered content must see providers from where it is rendered.

**Q11. How do you type the variables of an `ng-template`?**
In the component that renders it, type the reference: `TemplateRef<RowContext>` with an interface describing the context. In the parent that declares it, `let-` variables are `any`, because no type flows backwards from the renderer. A directive placed on the `ng-template` can add a static `ngTemplateContextGuard` method that tells the compiler the context type, which is how the older `*ngFor` directive gives its `let-item` a type.

### Senior (5+ years)

**Q12. You are designing a reusable data table for several teams. Which customization points do you expose, and with what mechanism?**
Fixed regions (toolbar, empty state, footer) suit multi-slot `<ng-content>` with fallback content, because they are rendered once. Per-row and per-cell customization must be `ng-template`s, because they are rendered many times with data: a column definition directive on `<ng-template>` that carries a `ngTemplateContextGuard` gives teams typed `let-row` variables. Behaviour (sorting, paging) belongs in inputs and outputs, not templates. Avoid exposing `ViewContainerRef` or dynamic component types in the public API: it couples consumers to internals and loses template type checking. Recommendation: slots for static regions, typed template directives for repeated cells, inputs and outputs for behaviour, which is also the design the Angular CDK table uses.

**Q13. A dashboard creates widgets dynamically from a saved layout, and memory grows each time the user switches layouts. How do you investigate and fix it?**
Dynamically created components live until destroyed. If they are created in a `ViewContainerRef`, `clear()` or destroying the host destroys them; if they were created with the standalone `createComponent()` and attached with `ApplicationRef.attachView()`, nothing destroys them unless the code calls `detachView()` and `destroy()`. Take heap snapshots before and after several layout switches and look for growing counts of widget instances and detached DOM nodes; then check that each widget's own resources (timers, subscriptions, chart instances) are released through `DestroyRef`. Recommendation: one owner per dynamic component (a container or a service) that tracks every `ComponentRef` it creates and destroys them all on layout change, plus a heap-snapshot check in the definition of done for dynamic features.

**Q14. When is `NgComponentOutlet` or `createComponent()` the wrong choice compared with `@defer` or `@switch`?**
Dynamic creation gives up template type checking of inputs (names are strings or untyped objects), makes the component tree harder to follow, and still requires the component class to be imported or lazily loaded by your code. If the possible components are a small known set, `@switch` keeps everything type-checked. If the goal is only to keep a heavy component out of the initial bundle, `@defer` does the lazy loading, placeholders and prefetching declaratively. Dynamic creation earns its cost when the component type is genuinely data-driven (a registry keyed by configuration) or must live outside the tree (overlays). Recommendation: `@switch` for known sets, `@defer` for lazy loading, dynamic creation only behind a small, typed registry or overlay service.

> **Note:** Related questions answered elsewhere: [Components](../02-components/notes.md) (selectors, view encapsulation, `:host`), [Lifecycle hooks and view queries](../07-lifecycle-and-view-queries/notes.md) (`contentChild`, `contentChildren`), [Directives](../09-directives/notes.md) (custom structural directives, `ngTemplateContextGuard`), [Performance optimization](../36-performance-optimization/notes.md) (`@defer`).

## References

- [Angular: Content projection with ng-content](https://angular.dev/guide/components/content-projection)
- [Angular: Create template fragments with ng-template](https://angular.dev/guide/templates/ng-template)
- [Angular: Programmatically rendering components](https://angular.dev/guide/components/programmatic-rendering)
- [Angular API: NgTemplateOutlet](https://angular.dev/api/common/NgTemplateOutlet)
- [Angular API: NgComponentOutlet](https://angular.dev/api/common/NgComponentOutlet)
- [Angular API: ViewContainerRef](https://angular.dev/api/core/ViewContainerRef)
- [MDN: The slot element](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/slot)
- [Microsoft Learn: ASP.NET Core Blazor templated components](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/templated-components)
