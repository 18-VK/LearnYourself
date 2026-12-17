# Lifecycle Hooks and View Queries

> Angular · Topic 7 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A component has a life: Angular creates it, sets its inputs, renders its template, checks it again whenever something may have changed, and finally destroys it. **Lifecycle hooks** are methods and functions that Angular calls at those moments, so you can start work when inputs are ready, touch the DOM after it is rendered, and release resources before the component disappears. **View queries** give a component typed references to elements, child components and directives in its own template or in the content projected into it. Modern Angular needs fewer hooks than older code suggests: signals replace most `ngOnChanges` logic, `DestroyRef` replaces many `ngOnDestroy` methods, the render hooks `afterNextRender` and `afterRenderEffect` are the right place for DOM work, and signal queries (`viewChild`, `contentChildren`, ...) replace `@ViewChild` plus `ngAfterViewInit`. This note covers all of them and compares them with Blazor's lifecycle and `IDisposable`.

## The lifecycle at a glance

| Phase | Hook | Runs | Use it for |
| --- | --- | --- | --- |
| Creation | `constructor` | Once, when Angular creates the instance | `inject()`, field initializers, creating effects. Inputs are **not** set yet |
| Change detection | `ngOnChanges` | Before `ngOnInit`, then each time an input changes | Reacting to input changes (older style) |
| | `ngOnInit` | Once, after the first inputs are set | Work that needs inputs |
| | `ngDoCheck` | On every change detection pass | Custom change detection. Avoid |
| | `ngAfterContentInit` | Once, after projected content is initialized | Reading decorator content queries |
| | `ngAfterContentChecked` | After every check of projected content | Avoid |
| | `ngAfterViewInit` | Once, after the component's view is initialized | Reading decorator view queries |
| | `ngAfterViewChecked` | After every check of the view | Avoid |
| Rendering | `afterNextRender` | Once, the next time **all** components have rendered to the DOM | One-time DOM setup |
| | `afterEveryRender` | Every time all components have rendered | Rarely needed |
| Destruction | `ngOnDestroy` | Once, before the component is destroyed | Cleanup |

The order on the first render and on later updates:

```text
First render:  constructor → ngOnChanges → ngOnInit → ngDoCheck
               → ngAfterContentInit → ngAfterContentChecked
               → ngAfterViewInit → ngAfterViewChecked
               → afterNextRender → afterEveryRender
Each update:   ngOnChanges (only if an input changed) → ngDoCheck
               → ngAfterContentChecked → ngAfterViewChecked → afterEveryRender
Destroy:       ngOnDestroy (and DestroyRef callbacks)
```

Between components, Angular walks the tree from the top down, so a parent's `ngOnInit` runs before its children's, and a parent's view is not "initialized" until its children's views are: the parent's `ngAfterViewInit` runs after the children have rendered. For a component and directives on the same element, Angular guarantees no order, so do not depend on one.

The hook methods have matching interfaces (`OnInit`, `OnChanges`, `AfterViewInit`, `OnDestroy`, ...). Implementing them is optional, but the style guide recommends it: a typo such as `ngOnInt()` then becomes a compile error instead of a method that never runs.

```ts
import { Component, OnChanges, OnDestroy, OnInit, SimpleChanges, input } from '@angular/core';

@Component({
  selector: 'app-task-card',
  template: `<h3>{{ title() }}</h3>`,
})
export class TaskCard implements OnChanges, OnInit, OnDestroy {
  readonly title = input.required<string>();

  constructor() {
    console.log('constructor');                 // this.title() here would throw NG0950
  }

  ngOnChanges(changes: SimpleChanges) {
    const change = changes['title'];
    console.log('ngOnChanges', change?.previousValue, '→', change?.currentValue, change?.firstChange);
  }

  ngOnInit() {
    console.log('ngOnInit', this.title());
  }

  ngOnDestroy() {
    console.log('ngOnDestroy');
  }
}

// <app-task-card title="Fix login bug" />, first render:
// → constructor
// → ngOnChanges undefined → Fix login bug true
// → ngOnInit Fix login bug
```

## Constructor vs `ngOnInit`

The constructor runs while Angular is still building the component, before it has set any inputs. Use it (or field initializers) for `inject()`, creating signals, `computed`s and effects, and registering cleanup. Reading a required signal input there throws `NG0950` ("Input is required but no value is available yet"); a decorator `@Input()` is simply still `undefined`.

`ngOnInit` runs once, after the first set of inputs. Start work that depends on inputs there, for example loading the task whose id is an input. With signal inputs this matters less: `computed(() => ...)` and effects read inputs lazily, when they are available, so code that once had to wait for `ngOnInit` can be declared up front.

Hooks are not awaited. `async ngOnInit()` compiles, but Angular ignores the returned promise: it does not wait before rendering, and a rejection becomes an unhandled promise rejection. Blazor's `OnInitializedAsync` is different: Blazor awaits it and re-renders when it completes. In Angular, keep loading state in signals or use `resource` ([Topic 21](../21-resource-and-httpresource/notes.md)).

## `ngOnChanges` and signals

`ngOnChanges(changes: SimpleChanges)` receives one `SimpleChange` per changed input, with `previousValue`, `currentValue` and `firstChange`. It runs only for changes made through template bindings (or `setInput()`), not when code inside the component changes the value. It also fires for signal inputs, but signals usually make it unnecessary:

```ts
// ❌ Older style: recompute in ngOnChanges
ngOnChanges(changes: SimpleChanges) {
  if (changes['dueDate']) this.isOverdue = new Date(this.dueDate) < new Date();
}

// ✅ Signal inputs: a computed always matches its inputs
readonly dueDate = input.required<string>();
readonly isOverdue = computed(() => new Date(this.dueDate()) < new Date());
```

Use an `effect` when an input change must trigger a side effect, and `linkedSignal` when a local editable copy should reset when an input changes ([Topic 6](../06-signals/notes.md)).

## The "checked" hooks: avoid them

`ngDoCheck`, `ngAfterContentChecked` and `ngAfterViewChecked` run on **every** change detection pass, which can be many times per second. Any work in them is paid on every click, keystroke and timer. They were mostly used to detect changes Angular could not see, such as mutations inside an object input. Signals and immutable updates solve that problem at the source.

## Cleanup: `ngOnDestroy` and `DestroyRef`

`ngOnDestroy` runs once before Angular destroys a component, directive, pipe or service (a service is destroyed with the injector that created it). It is the place to stop timers, close connections and remove listeners added outside the template. `DestroyRef` does the same job without a method: inject it and register callbacks.

```ts
import { Component, DestroyRef, inject, signal } from '@angular/core';

@Component({
  selector: 'app-clock',
  template: `<time>{{ now() }}</time>`,
})
export class Clock {
  protected readonly now = signal(new Date().toLocaleTimeString());

  constructor() {
    const id = setInterval(() => this.now.set(new Date().toLocaleTimeString()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(id));   // setup and cleanup side by side
  }
}
```

Why prefer it:

- Setup and cleanup sit next to each other, instead of being split between the constructor and `ngOnDestroy`.
- Any code running in an injection context can use it, so a reusable helper function can clean up after itself without the component writing an `ngOnDestroy`.
- `onDestroy()` returns a function that unregisters the callback, and recent versions add a `destroyed` property to check before scheduling work on something that is already gone.

`takeUntilDestroyed()` builds on `DestroyRef` to end RxJS subscriptions; it is covered in [Topic 14](../14-signals-and-rxjs-interop/notes.md). Note that no hook runs when the user closes or reloads the tab: the page is simply discarded, so cleanup that must survive that (saving a draft) cannot rely on `ngOnDestroy`.

## Render hooks: `afterNextRender`, `afterEveryRender` and `afterRenderEffect`

The `ngAfter...Init` hooks run when Angular has *processed* a view, which is not the same as the browser having the final DOM for the whole page. The render hooks run after **all** components have been rendered to the DOM, so they are the place to measure elements, set focus, or start a library that needs real DOM nodes. They are functions, not methods: call them in an injection context (usually the constructor). They do not run during server-side rendering or prerendering, which makes them a safe home for browser-only APIs.

```ts
import { Component, ElementRef, afterNextRender, viewChild } from '@angular/core';

@Component({
  selector: 'app-quick-add',
  template: `<input #title placeholder="New task" />`,
})
export class QuickAdd {
  private readonly titleInput = viewChild.required<ElementRef<HTMLInputElement>>('title');

  constructor() {
    afterNextRender(() => this.titleInput().nativeElement.focus());   // once, after the first render
  }
}
```

### Phases: avoiding layout thrashing

Reading layout (`offsetHeight`, `getBoundingClientRect()`) after writing styles forces the browser to recalculate layout. When several components interleave reads and writes, the browser recalculates again and again ("layout thrashing"). Render hooks accept an object of phases, and Angular runs each phase for all components before the next one, in this order:

| Phase | Purpose |
| --- | --- |
| `earlyRead` | Read layout you need before writing. Avoid if `read` can wait |
| `write` | Write styles and DOM properties. Never read |
| `mixedReadWrite` | Read and write together. The default when you pass a plain callback; avoid when possible |
| `read` | Read layout after all writes. Never write |

```ts
afterNextRender({
  write: () => {
    this.panel().nativeElement.style.padding = '16px';
    return true;                                         // passed to the next phase
  },
  read: (didWrite) => {
    if (didWrite) console.log(this.panel().nativeElement.offsetHeight);
  },
});
```

### `afterRenderEffect`

`afterRenderEffect` is an `effect` that runs after rendering: it runs once, then again when the signals it read change, and it supports the same phases. Use it to keep the DOM or a third-party widget in sync with signal state. `afterEveryRender` runs after *every* render of the application whether or not anything relevant changed, so prefer `afterRenderEffect`.

```ts
import { Component, ElementRef, afterRenderEffect, input, viewChild } from '@angular/core';

@Component({
  selector: 'app-progress-canvas',
  template: `<canvas #canvas width="200" height="12"></canvas>`,
})
export class ProgressCanvas {
  readonly percent = input.required<number>();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    afterRenderEffect({
      write: () => {
        const ctx = this.canvas().nativeElement.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, 200, 12);
        ctx.fillRect(0, 0, 2 * this.percent(), 12);     // re-runs when percent changes
      },
    });
  }
}
```

> **Note:** `afterRender` was renamed `afterEveryRender` in Angular 20. Older articles use the old name, and older versions configured phases with a `phase` option instead of the phase object.

## View queries: `viewChild` and `viewChildren`

A **view query** finds things in the component's own template. The signal-based query functions return signals that update as the template changes (an `@if` turning on, an `@for` adding rows):

```ts
import { Component, ElementRef, computed, signal, viewChild, viewChildren } from '@angular/core';
import { TaskRow } from './task-row';

@Component({
  selector: 'app-task-list',
  imports: [TaskRow],
  template: `
    <input #search />
    @for (task of tasks(); track task.id) {
      <app-task-row [task]="task" />
    }
  `,
})
export class TaskList {
  protected readonly tasks = signal([{ id: '1', title: 'Write notes' }]);

  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');   // Signal<ElementRef<HTMLInputElement> | undefined>
  private readonly rows = viewChildren(TaskRow);                                  // Signal<readonly TaskRow[]>
  protected readonly rowCount = computed(() => this.rows().length);

  focusSearch() {
    this.search()?.nativeElement.focus();
  }
}
```

| Query | Returns | Notes |
| --- | --- | --- |
| `viewChild(locator)` | `Signal<T \| undefined>` | `undefined` until the element exists |
| `viewChild.required(locator)` | `Signal<T>` | Reading it before a match exists throws `NG0951` ("Child query result is required but no value is available") |
| `viewChildren(locator)` | `Signal<readonly T[]>` | Updates when matches are added or removed |
| `{ read: X }` option | | Read a different token from the match: `ElementRef`, `TemplateRef`, `ViewContainerRef`, a directive, `Injector` |

The **locator** is a component or directive class, a template reference variable name as a string (`'search'`), or a provider token. CSS selectors are not supported.

When can you read a query? Not in the constructor: the view does not exist yet. Read it in a `computed`, an effect, a render hook, or an event handler. Because queries are signals, a `computed` that reads `rows()` stays correct as rows come and go, with no hook needed.

## Content queries: `contentChild` and `contentChildren`

A **content query** finds things in the content the *parent* placed between the component's tags, which the component shows with `<ng-content>` ([Topic 8](../08-content-projection-and-templates/notes.md)). A tab group that discovers its tabs is the classic case:

```ts
import { Component, contentChildren, input, signal } from '@angular/core';

@Component({
  selector: 'app-tab',
  template: `<div [hidden]="!active()"><ng-content /></div>`,   // never wrap <ng-content> in @if (Topic 8)
})
export class Tab {
  readonly label = input.required<string>();
  readonly active = signal(false);
}

@Component({
  selector: 'app-tabs',
  template: `
    @for (tab of tabs(); track tab) {
      <button (click)="select(tab)">{{ tab.label() }}</button>
    }
    <ng-content />
  `,
})
export class Tabs {
  protected readonly tabs = contentChildren(Tab);   // the <app-tab> elements the parent passed in

  protected select(tab: Tab) {
    for (const t of this.tabs()) t.active.set(t === tab);
  }
}
```

```html
<app-tabs>
  <app-tab label="Details">Task details…</app-tab>
  <app-tab label="History">Change history…</app-tab>
</app-tabs>
```

By default `contentChildren` matches only direct children of the host in the parent's template; pass `{ descendants: true }` to search deeper (`contentChild` searches descendants by default). No query crosses into another component's template: from `Tabs`, you cannot query elements inside `Tab`'s own template.

## The decorator queries you will meet in older code

| Decorator (legacy) | Signal function | Decorator results available in |
| --- | --- | --- |
| `@ViewChild('x') el?: ElementRef` | `viewChild('x')` | `ngAfterViewInit` (or `ngOnInit` with `{ static: true }`) |
| `@ViewChildren(Row) rows!: QueryList<Row>` | `viewChildren(Row)` | `ngAfterViewInit`; `rows.changes` is an Observable |
| `@ContentChild(Tab) tab?: Tab` | `contentChild(Tab)` | `ngAfterContentInit` |
| `@ContentChildren(Tab) tabs!: QueryList<Tab>` | `contentChildren(Tab)` | `ngAfterContentInit` |

The decorator versions set plain properties at specific points in the lifecycle, so code had to wait for the right hook, and `static: true` traded live updates for earlier access. The decorators are still supported. `ng generate @angular/core:signal-queries-migration` converts them to signal queries.

## Comparison with Blazor and `IDisposable`

| Angular | Blazor / .NET | Difference |
| --- | --- | --- |
| `constructor` + `inject()` | Constructor or `@inject` | Same idea: dependencies only, no parameters yet |
| `ngOnInit` | `OnInitialized` / `OnInitializedAsync` | Blazor awaits the async version; Angular never awaits hooks |
| `ngOnChanges` | `OnParametersSet` / `OnParametersSetAsync` | Signal inputs plus `computed` usually replace it |
| `ngAfterViewInit`, `afterNextRender` | `OnAfterRender(firstRender: true)` | Both are where DOM or JS interop work is safe |
| `afterEveryRender`, `afterRenderEffect` | `OnAfterRender` / `OnAfterRenderAsync` | |
| `ngOnDestroy`, `DestroyRef.onDestroy` | `IDisposable.Dispose`, `IAsyncDisposable` | No `using` block: Angular calls it when the component leaves the DOM |
| `viewChild` | `@ref` | Angular's query is a signal that tracks `@if` / `@for` changes |

## Common Mistakes

- **Reading inputs in the constructor.** They are not set yet; a required signal input throws `NG0950`. Use `ngOnInit`, or a `computed`.
- **`async ngOnInit()` and expecting Angular to wait.** It does not; keep loading and error state in signals or use `resource`.
- **Heavy work in `ngDoCheck` or the `...Checked` hooks**, which run on every change detection pass.
- **Reading a view query in the constructor**, or a decorator query before `ngAfterViewInit`. It is `undefined`.
- **Touching the DOM in `ngOnInit`** and expecting layout to be final, or calling browser-only APIs where the code may run on the server. Use `afterNextRender`.
- **Writing a `mixedReadWrite` render hook** when the work splits into a `write` and a `read` phase.
- **Forgetting cleanup** for `setInterval`, `addEventListener` on `window`, or third-party widgets. Register it with `DestroyRef` next to the setup.
- **Changing template state in `ngAfterViewInit`**, which causes `NG0100` ("Expression has changed after it was checked") in development mode ([Topic 35](../35-change-detection-and-zoneless/notes.md)).

## Key Takeaways

- The order is constructor → `ngOnChanges` → `ngOnInit` → content hooks → view hooks → render hooks, then `ngOnDestroy`; the `...Checked` hooks and `ngDoCheck` run on every check.
- Inputs are available from `ngOnInit`, not in the constructor; signal inputs plus `computed` remove most `ngOnChanges` code.
- `DestroyRef.onDestroy()` keeps cleanup next to setup and works in any injection context.
- `afterNextRender`, `afterEveryRender` and `afterRenderEffect` run after the whole DOM is rendered, never on the server, and use phases to avoid layout thrashing.
- `viewChild` / `viewChildren` query the component's own template; `contentChild` / `contentChildren` query projected content. Both return signals that stay up to date.
- Hooks are never awaited, unlike Blazor's `OnInitializedAsync`.

## Interview Questions

### Junior (0–1 year)

**Q1. What is the difference between the constructor and `ngOnInit`?**
The constructor runs when Angular creates the instance, before any input is set; use it for `inject()`, signals and effects. `ngOnInit` runs once after Angular has set the inputs for the first time; use it for work that needs input values, such as loading data for an id input. Reading a required signal input in the constructor throws `NG0950`.

**Q2. In what order do the main lifecycle hooks run?**
On creation: constructor, `ngOnChanges` (if there are bound inputs), `ngOnInit`, `ngDoCheck`, `ngAfterContentInit`, `ngAfterContentChecked`, `ngAfterViewInit`, `ngAfterViewChecked`, then the render hooks `afterNextRender` and `afterEveryRender`. On each later check, `ngOnChanges` (only when an input changed), `ngDoCheck` and the two `...Checked` hooks run again. `ngOnDestroy` runs once at the end.

**Q3. What is `ngOnDestroy` for, and what is `DestroyRef`?**
`ngOnDestroy` runs once before the component (or directive, pipe or service) is destroyed, and is used for cleanup: clearing timers, removing global listeners, closing connections. `DestroyRef` is an injectable object whose `onDestroy(callback)` registers the same kind of cleanup without a method, so the cleanup can sit next to the code that created the resource, including inside reusable helper functions.

**Q4. What do `viewChild` and `viewChildren` return?**
`viewChild(locator)` returns a signal of the first match or `undefined` when there is none; `viewChild.required` returns a signal without `undefined` and throws if read before a match exists. `viewChildren(locator)` returns a signal of a read-only array of all matches. The locator is a component or directive class, a template reference name, or a provider token.

**Q5. What is the difference between a view query and a content query?**
A view query searches the component's own template. A content query searches the content that the parent placed between the component's tags, which the component displays with `<ng-content>`. A tab group uses `contentChildren(Tab)` to find the tabs a parent passed in, and `viewChild` to find an input in its own template.

### Mid-level (2–4 years)

**Q6. When does `ngOnChanges` run, and how do signal inputs change the way you use it?**
It runs before `ngOnInit` and then whenever a bound input changes from the parent's template (or through `setInput()`), with a `SimpleChanges` map of previous and current values. It does not run when the component changes its own fields, and for object inputs it only notices a new reference. With signal inputs, derived values become `computed` signals that are always consistent with their inputs, side effects become effects, and resettable local copies become `linkedSignal`, so `ngOnChanges` is rarely needed.

**Q7. Why should you avoid `ngDoCheck`, `ngAfterContentChecked` and `ngAfterViewChecked`?**
They run on every change detection pass of the component, which can be many times per second in a busy app, so any work inside them multiplies. They were used to detect changes Angular could not see, such as in-place mutations of an object input. The better fix is immutable updates and signals, which make changes visible to Angular directly.

**Q8. When do you use `afterNextRender` instead of `ngAfterViewInit`?**
`ngAfterViewInit` runs when this component's view has been processed; `afterNextRender` runs after the whole application has rendered to the DOM, which is the safe point to measure layout, set focus or start a DOM library. Render hooks also never run during server-side rendering or prerendering, so browser-only APIs there cannot break the server build. Use `ngAfterViewInit` only for older decorator-based queries.

**Q9. What are render hook phases, and why do they exist?**
`earlyRead`, `write`, `mixedReadWrite` and `read` split DOM work into reads and writes. Angular runs each phase for every registered hook before moving on, so all writes happen together and all reads happen after them. That avoids layout thrashing, where alternating reads and writes from many components force the browser to recalculate layout repeatedly. A plain callback runs in `mixedReadWrite`, which the docs advise avoiding when the work can be split.

**Q10. What is the difference between `afterRenderEffect` and `afterEveryRender`?**
`afterEveryRender` runs after every render of the application, whether or not the data it uses changed. `afterRenderEffect` tracks the signals it reads and re-runs only after a render in which one of them changed, like an `effect` scheduled after rendering. For keeping a canvas or chart in sync with signal state, `afterRenderEffect` does much less work.

**Q11. When is a view query's value available, and what happens with `@if`?**
Signal queries are `undefined` (or empty arrays) until the view that contains the match has been created, so they cannot be used in the constructor. After that they update automatically: when an `@if` hides an element, `viewChild` becomes `undefined`, and when an `@for` adds rows, `viewChildren` includes them. Decorator queries were only available from `ngAfterViewInit` (or `ngOnInit` with `static: true`, which then never updated).

**Q12. Can a parent component query an element inside a child component's template?**
No. Queries never cross component boundaries: a parent can get the child component instance (`viewChild(TaskRow)`) and call its public API, but not the elements in the child's template. That boundary is what keeps components encapsulated. If the parent needs something, the child should expose it, for example as a method, a public signal, or an output.

### Senior (5+ years)

**Q13. A long-running single-page app gets slower over a day of use and memory keeps growing. Which lifecycle-related causes do you check, and how do you prevent them?**
Typical causes are resources created by a component and never released: `setInterval` timers, `addEventListener` on `window` or `document`, third-party widgets that keep DOM references, `ResizeObserver`s, RxJS subscriptions without `takeUntilDestroyed` or the `async` pipe, and effects created with `manualCleanup` but never destroyed. Confirm with the browser's memory tools: take a heap snapshot, open and close the screen several times, take another, and look for detached DOM nodes and growing counts of component instances. Prevent it structurally: register cleanup with `DestroyRef` on the line after the setup, wrap recurring setups in helper functions that take care of their own cleanup, and prefer template event bindings and signals, which Angular cleans up for you. Recommendation: make "every setup has a `DestroyRef` registration next to it" a review rule, and add an open-close-repeat heap check for heavy screens.

**Q14. You are migrating a large codebase from decorator queries and `ngOnChanges` to signal APIs. How do you plan it, and what can break?**
Run the official migrations first (`signal-input-migration`, `signal-queries-migration`, `output-migration`) in small batches per feature folder; they skip cases they cannot convert safely and leave them for manual review. The behaviour changes to check: every read now needs `()`; code in `ngAfterViewInit` that relied on queries being set can often move into a `computed` or render hook; `static: true` queries that were read in `ngOnInit` must be read later or made `.required` and read only after rendering; `ngOnChanges` logic should become `computed` or `linkedSignal`, and its side effects effects, which run asynchronously rather than synchronously during the input change. Tests that set inputs by assigning properties must switch to `fixture.componentRef.setInput()`. Recommendation: migrate leaf components first, keep each batch small enough to review, and rely on component tests rather than the migration's output alone.

**Q15. A chart component flickers and the browser's performance panel shows "forced reflow" warnings during every update. How do you debug and fix it?**
Forced reflows come from reading layout after writing styles within the same frame, often in `ngAfterViewChecked`, `afterEveryRender` or an effect that measures the container and then resizes the chart. Record a trace in the browser's performance panel, find the "Recalculate style" and "Layout" entries marked as forced, and follow them to the component code. Fix by moving the work into `afterRenderEffect` (so it only runs when its signals change) and splitting it into a `read` phase for measurements and a `write` phase for DOM changes, or by letting a `ResizeObserver` report size changes instead of measuring on every render. Recommendation: no DOM measurement in the `...Checked` hooks, and phase-split render hooks for any component that both reads and writes layout.

> **Note:** Related questions answered elsewhere: [Signals](../06-signals/notes.md) (`computed`, `effect`, `linkedSignal`), [Content projection and templates](../08-content-projection-and-templates/notes.md) (`ng-content`, `ng-template`, dynamic components), [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (`takeUntilDestroyed`, leaks from subscriptions), [Unit and component testing](../32-unit-and-component-testing/notes.md) (testing hooks and `setInput`), [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) (`NG0100`, `OnPush`).

## References

- [Angular: Component lifecycle](https://angular.dev/guide/components/lifecycle)
- [Angular: Referencing component children with queries](https://angular.dev/guide/components/queries)
- [Angular: Side effects for non-reactive APIs (afterRenderEffect)](https://angular.dev/guide/signals/effect)
- [Angular API: DestroyRef](https://angular.dev/api/core/DestroyRef)
- [Angular API: afterNextRender](https://angular.dev/api/core/afterNextRender)
- [Angular: Migration to signal queries](https://angular.dev/reference/migrations/signal-queries)
- [Angular: Style guide](https://angular.dev/style-guide)
- [Microsoft Learn: ASP.NET Core Razor component lifecycle](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/lifecycle)
- [MDN: Reflow (glossary)](https://developer.mozilla.org/en-US/docs/Glossary/Reflow)
