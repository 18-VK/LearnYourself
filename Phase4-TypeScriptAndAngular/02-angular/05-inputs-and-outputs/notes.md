# Component Inputs and Outputs

> Angular · Topic 5 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Components talk to their parent through a small, typed API. **Inputs** carry data from the parent down into the child, **outputs** carry events from the child up to the parent, and a **model** does both for a value the two share. Keeping this API explicit is what makes a component reusable: the child does not know who its parent is, and the parent does not reach into the child. This note covers the signal-based functions `input()`, `input.required()`, `output()` and `model()`, input options such as aliases and **transforms**, why inputs should never be mutated, and the older `@Input()` / `@Output()` decorators you will find in existing code. Blazor's `[Parameter]`, `EventCallback` and `@bind-Value` are the .NET counterparts, and the comparison runs through the note.

## Data down, events up

```text
            Board (parent)
   [task]="first"  │  ▲  (completed)="onCompleted($event)"
     input         ▼  │      output
            TaskCard (child)
```

| Direction | Child declares | Parent writes | Child does |
| --- | --- | --- | --- |
| Parent → child | `task = input<TaskItem>()` | `[task]="first"` | Reads `this.task()` |
| Child → parent | `completed = output<number>()` | `(completed)="onCompleted($event)"` | Calls `this.completed.emit(id)` |
| Both | `value = model(0)` | `[(value)]="score"` | Reads `value()`, writes `value.set(4)` |

The signal-based functions were introduced during Angular 17 and are stable since Angular 19. They are the default for new code.

The examples use this model:

```ts
export interface TaskItem {
  id: number;
  title: string;
  isCompleted: boolean;
  priority: number;
}
```

## `input()`: data from the parent

```ts
// src/app/tasks/task-card/task-card.ts
import { Component, computed, input, output } from '@angular/core';
import { TaskItem } from '../task-item';

@Component({
  selector: 'app-task-card',
  template: `
    <h3>{{ task().title }}</h3>
    <p>{{ label() }}</p>
    <button type="button" (click)="complete()">Complete</button>
  `,
})
export class TaskCard {
  readonly task = input.required<TaskItem>();   // InputSignal<TaskItem>
  readonly showPriority = input(false);         // InputSignal<boolean>, default false

  protected readonly label = computed(() =>
    this.showPriority() ? `Priority ${this.task().priority}` : '',
  );

  readonly completed = output<number>();        // OutputEmitterRef<number>

  protected complete() {
    this.completed.emit(this.task().id);
  }
}
```

```html
<!-- parent template; the parent imports TaskCard -->
<app-task-card [task]="first" [showPriority]="true" (completed)="onCompleted($event)" />
```

- `input(false)` declares an optional input with a default value; the type is inferred (`boolean`). `input<string>()` without a default has the type `string | undefined`.
- An input is a **signal**: read it by calling it, `this.task()` in the class or `task()` in the template. Because it is a signal, anything derived from it (`label` above) can be a `computed` that updates when the parent passes a new value ([Topic 6](../06-signals/notes.md)). No lifecycle hook is needed to react to changes.
- Inputs are read-only from the child's side. Only the parent sets them:

```ts
this.task.set(other);
// ❌ Error: TS2339: Property 'set' does not exist on type 'InputSignal<TaskItem>'.
```

- Binding with brackets passes a value of any type. Writing the attribute without brackets passes a **string**:

```html
<app-task-card [task]="first" showPriority />
<!-- ❌ Error: TS2322: Type 'string' is not assignable to type 'boolean'. -->
```

That error is what input transforms (below) solve.

Inputs and outputs are `public` (they are the component's API) and `readonly` (the signal or emitter object itself is never replaced).

## `input.required()`

A **required input** has no default; the parent must bind it. The compiler checks every use of the component:

```html
<app-task-card />
<!-- ❌ Error: NG8008: Required input 'task' from component TaskCard must be specified. -->
```

Its type has no `undefined` (`InputSignal<TaskItem>`), so the child never needs null checks for it. Prefer `input.required()` whenever the component cannot do anything useful without the value.

### When is an input's value available?

Angular creates the component (runs the constructor and field initializers) **before** it sets the inputs. Reading a required input too early throws:

```ts
export class TaskCard {
  readonly task = input.required<TaskItem>();

  constructor() {
    console.log(this.task());
    // ❌ Runtime error: NG0950: Input is required but no value is available yet.
  }
}
```

Read inputs where Angular has already set them: in the template, in a `computed` or `effect` (they run later, when first read or scheduled), or in `ngOnInit` and later hooks ([Topic 7](../07-lifecycle-and-view-queries/notes.md)). Defining `computed(() => this.task().title)` as a field is fine, because the function inside does not run until something reads it.

## Input options: `alias` and `transform`

```ts
readonly heading = input<string | undefined>(undefined, { alias: 'title' });
// the parent binds [title]="...", the class reads this.heading()
```

An **alias** gives the input a public name different from the field name. Avoid it in your own components: two names for one thing confuse readers and tools. It mainly helps when keeping a public name while refactoring.

### Transforms

A **transform** is a function that converts the value the parent passes before the child sees it. Angular ships two for the most common case, attributes written without brackets:

```ts
import { booleanAttribute, input, numberAttribute } from '@angular/core';

export class TaskCard {
  readonly readonly = input(false, { transform: booleanAttribute });
  readonly maxLength = input(100, { transform: numberAttribute });
}
```

```html
<app-task-card [task]="first" readonly maxLength="50" />
<!-- readonly() → true, maxLength() → 50 -->
```

| Transform | Converts | Typical use |
| --- | --- | --- |
| `booleanAttribute` | `''` (attribute present), `'true'`, `true` → `true`; `'false'`, `false`, `null`, `undefined` → `false` | Flags like `disabled`, `readonly`, `compact` |
| `numberAttribute` | `'50'` → `50`; values that are not numbers → `NaN` (or a fallback you pass) | Sizes, limits, counts |

This lets a component behave like a native element, where `<button disabled>` needs no brackets.

A custom transform is any pure function. When its input type differs from its output type, Angular infers both, and the template is checked against the **input** type:

```ts
function trimString(value: string | undefined): string {
  return value?.trim() ?? '';
}

export class TaskCard {
  readonly note = input('', { transform: trimString });   // accepts string | undefined, reads as string
}
```

Two rules for transforms. Keep them **pure and cheap**: they run every time the parent's bound value changes, and should do nothing but convert. And remember they **widen what the parent may pass**: `numberAttribute` accepts any value (its parameter is `unknown`), so `[maxLength]="'abc'"` compiles and yields `NaN`. Use a transform for attribute ergonomics, not to accept loosely typed data from code.

## `output()`: events to the parent

```ts
import { output } from '@angular/core';

export class TaskCard {
  readonly completed = output<number>();   // emits a task id
  readonly deleted = output<void>();       // emits nothing

  protected complete() {
    this.completed.emit(this.task().id);
  }
}
```

```html
<!-- child template -->
<button type="button" (click)="deleted.emit()">Delete</button>

<!-- parent template -->
<app-task-card [task]="t" (completed)="onCompleted($event)" (deleted)="remove(t.id)" />
```

- `$event` in the parent has the output's type; a mismatch is a compile error (`TS2345: Argument of type 'number' is not assignable to parameter of type 'string'.` when the handler expects a string).
- `emit()` is type-checked the same way in the child.
- Name outputs after what happened (`completed`, `selectionChange`), without an `on` prefix, and do not reuse native DOM event names such as `click`, which would be confused with the real event.
- Outputs do **not bubble**. Unlike DOM events, only the direct parent that binds `(completed)` receives it. A grandparent needs the parent to re-emit, or a shared service ([Topic 11](../11-dependency-injection-and-services/notes.md)).
- An output is not a signal and not an RxJS `Observable`. It has `emit()` and `subscribe()`, which matters only when you create components in code ([Topic 8](../08-content-projection-and-templates/notes.md)).

To expose an existing Observable as an output, or to treat an output as an Observable, use the RxJS interop helpers ([Topic 14](../14-signals-and-rxjs-interop/notes.md)):

```ts
import { outputFromObservable, outputToObservable } from '@angular/core/rxjs-interop';
import { interval, map } from 'rxjs';

export class Ticker {
  readonly tick = outputFromObservable(interval(1000).pipe(map((n) => n + 1)));
}
// elsewhere: outputToObservable(componentRef.instance.tick) gives an Observable<number>
```

## `model()`: two-way binding

`model()` declares a **model input**: an input the child may also write. Writing it notifies the parent, which updates its own value. It is the tool for small controls that edit a value the parent owns: a rating, a toggle, a pager, a date picker.

```ts
// src/app/shared/rating/rating.ts
import { Component, model } from '@angular/core';

@Component({
  selector: 'app-rating',
  template: `
    @for (star of stars; track star) {
      <button type="button" [class.filled]="star <= value()" (click)="value.set(star)">{{ star }}</button>
    }
  `,
})
export class Rating {
  readonly value = model(0);          // ModelSignal<number>
  protected readonly stars = [1, 2, 3, 4, 5];
}
```

```html
<!-- parent: score = signal(3) -->
<app-rating [(value)]="score" />
<p>Score: {{ score() }}</p>
```

Behind the scenes `model()` creates an input named `value` and an output named `valueChange`. So `[(value)]="score"` is the same as:

```html
<app-rating [value]="score()" (valueChange)="score.set($event)" />
```

- The parent can bind a `WritableSignal` (as above) or a plain field (`[(value)]="plainScore"`). Types are checked both ways: binding a `signal('x')` fails with `TS2322: Type 'string' is not assignable to type 'number'.`
- The parent can also bind one-way (`[value]="3"`) and ignore changes.
- `model.required<number>()` makes the binding mandatory.

| Need | Use |
| --- | --- |
| Child only displays the value | `input()` |
| Child reports an event; the parent decides what changes | `input()` + `output()` |
| Child edits a value and the parent should stay in sync | `model()` |

`model()` is not a replacement for forms: a component that should work with `ngModel` or reactive forms implements `ControlValueAccessor` ([Topic 18](../18-reactive-forms/notes.md)), or the newer Signal Forms API ([Topic 19](../19-signal-forms/notes.md)).

## Never mutate input objects

An input holds a **reference** to the parent's object. Changing a property on it changes the parent's data behind the parent's back:

```ts
// ❌ The child edits the parent's object
protected rename(title: string) {
  this.task().title = title;    // no signal is set, so nothing is notified
}

// ✅ The child reports the change; the parent owns the data
readonly renamed = output<{ id: number; title: string }>();
protected rename(title: string) {
  this.renamed.emit({ id: this.task().id, title });
}
```

The mutation version breaks in quiet ways: views that rely on signals or `OnPush` do not update, because no signal changed and the reference is the same; the parent's "original" copy for cancel or undo is gone; and the data now changes from two places. Treat inputs as immutable, and replace objects instead of editing them ([Topic 35](../35-change-detection-and-zoneless/notes.md) explains why the view does not refresh).

When the child needs an editable local copy that resets whenever the parent passes a new value, use `linkedSignal` ([Topic 6](../06-signals/notes.md)) and emit the result on save.

## Legacy: `@Input()` and `@Output()`

Before signal inputs, inputs and outputs were decorated fields. Most existing code still looks like this:

```ts
import { booleanAttribute, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';

@Component({
  selector: 'app-legacy-card',
  template: `<h3>{{ task.title }}</h3>`,
})
export class LegacyCard implements OnChanges {
  @Input({ required: true }) task!: TaskItem;
  @Input({ transform: booleanAttribute }) readonly = false;
  @Output() completed = new EventEmitter<number>();

  ngOnChanges(changes: SimpleChanges) {
    if (changes['task']) {
      // recompute anything derived from task
    }
  }
}
```

| | `@Input()` / `@Output()` | `input()` / `output()` / `model()` |
| --- | --- | --- |
| Value | Plain field, `task` | Signal, `task()` |
| Required | `@Input({ required: true })` plus `!` on the field | `input.required()`, no `!` needed |
| Reacting to changes | `ngOnChanges` or a setter | `computed`, `effect`, `linkedSignal` |
| Child can overwrite it | Yes, silently | No (`input`); explicitly (`model`) |
| Output type | `EventEmitter<T>` (an RxJS `Subject`) | `OutputEmitterRef<T>` |
| Two-way binding | `@Input() value` + `@Output() valueChange` | `model()` |

The two styles work together, and the parent's template syntax is the same for both. The CLI has migrations that convert existing code: `ng generate @angular/core:signal-input-migration` and `ng generate @angular/core:output-migration` ([Topic 42](../42-upgrading-angular/notes.md)).

## Inputs and outputs vs Blazor parameters

```razor
@* TaskCard.razor *@
<h3>@Item.Title</h3>
<button @onclick="Complete">Complete</button>

@code {
    [Parameter, EditorRequired] public TaskItem Item { get; set; } = default!;
    [Parameter] public EventCallback<int> OnCompleted { get; set; }

    private Task Complete() => OnCompleted.InvokeAsync(Item.Id);
}
```

```razor
<TaskCard Item="task" OnCompleted="HandleCompleted" />
```

| Concept | Angular | Blazor |
| --- | --- | --- |
| Input | `task = input<TaskItem>()` | `[Parameter] public TaskItem Item { get; set; }` |
| Required input | `input.required()`: compile **error** NG8008 | `[EditorRequired]`: compiler **warning** |
| Output | `completed = output<number>()`, `emit(id)` | `[Parameter] EventCallback<int> OnCompleted`, `InvokeAsync(id)` |
| Two-way | `model()` + `[(value)]` | `Value` + `ValueChanged` parameters + `@bind-Value` |
| Reacting to new values | `computed` from the input signal | `OnParametersSet` |
| Converting attribute strings | `transform: booleanAttribute` | Razor converts attribute values to the parameter type |

Blazor's `Value` / `ValueChanged` naming convention for `@bind-Value` is the same idea as Angular's `value` / `valueChange` pair behind `[(value)]`.

## Common Mistakes

- **Reading an input in the constructor.** Inputs are not set yet; required inputs throw NG0950. Read them in the template, a `computed`, or `ngOnInit`.
- **Forgetting the brackets.** `showPriority="true"` passes the string `'true'`. Bind with `[showPriority]="true"` or add `transform: booleanAttribute`.
- **Making every input optional.** A component that cannot work without a value should use `input.required()`, which removes `undefined` from the type and lets the compiler find missing bindings.
- **Mutating an input object.** The parent's data changes silently and signal-based views do not update. Emit an output and let the parent replace the object.
- **Copying an input into a field once.** `title = this.task().title` in a field initializer runs before inputs are set (a required input throws NG0950, an optional one gives its default) and never updates. Use `computed` or `linkedSignal`.
- **Expecting outputs to bubble.** Only the direct parent receives an output.
- **Heavy logic in transforms.** Transforms should only convert; validation and side effects belong elsewhere.
- **Using `model()` for everything.** Two-way binding hides who changes the data. Prefer `input()` plus a named `output()` unless the component is a control that edits a value.

## Key Takeaways

- Inputs go down, outputs go up; `model()` is the two-way combination.
- `input()` and `input.required()` return read-only signals; derive from them with `computed` instead of `ngOnChanges`.
- Missing required inputs are compile errors (NG8008); reading one before Angular sets it is a runtime error (NG0950).
- Transforms convert attribute strings: `booleanAttribute` and `numberAttribute` cover most cases; custom transforms must be pure and widen the accepted type.
- `output()` emits typed events to the direct parent only; `outputFromObservable` and `outputToObservable` bridge to RxJS.
- `model()` creates an input plus an `xChange` output, so the parent can write `[(x)]`.
- Treat inputs as immutable: never edit the object you received.
- `@Input()`, `@Output()` and `EventEmitter` are the legacy equivalents; the CLI can migrate them.

## Interview Questions

### Junior (0–1 year)

**Q1. How does a parent component pass data to a child?**
The child declares an input, for example `task = input<TaskItem>()`, and the parent binds it in its template with property binding: `<app-task-card [task]="first" />`. The child reads it by calling the signal, `task()`. Whenever the parent's bound value changes, the child's input signal updates.

**Q2. How does a child component notify its parent that something happened?**
The child declares an output, `completed = output<number>()`, and calls `this.completed.emit(id)`. The parent listens with event binding, `(completed)="onCompleted($event)"`, where `$event` is the emitted value. Only the direct parent can listen; outputs do not bubble like DOM events.

**Q3. What is the difference between `input()` and `input.required()`?**
`input()` is optional: it can have a default (`input(false)`), and without one its type includes `undefined`. `input.required()` has no default and its type excludes `undefined`; if a parent uses the component without binding it, the build fails with NG8008 "Required input ... must be specified". Use required inputs for values the component cannot work without.

**Q4. How do you read an input's value, and can the child change it?**
Call it: `this.task()` in the class or `task()` in the template. An input is a read-only signal, so the child cannot set it (`task.set` does not exist); only the parent's binding changes it. If the child needs to change a value the parent owns, it emits an output or uses `model()`.

**Q5. What is `model()` and when do you use it?**
`model()` declares a value that the parent passes in and the child can also update, which supports two-way binding: `value = model(0)` in the child and `[(value)]="score"` in the parent. When the child calls `value.set(4)`, the parent's `score` becomes 4. It suits small controls that edit a value, such as a rating or a toggle.

### Mid-level (2–4 years)

**Q6. Why are signal inputs preferred over `@Input()`?**
They are signals, so derived values are plain `computed` signals that update automatically, with no `ngOnChanges` or setters. They are read-only, so the child cannot silently overwrite the parent's value. `input.required()` gives a type without `undefined` and no `!` assertion. And they work with signal-based change detection, so a new input value marks exactly the views that read it. `model()` adds explicit, typed two-way binding, and `output()` is a lighter, typed replacement for `EventEmitter`.

**Q7. What are input transforms, and what are `booleanAttribute` and `numberAttribute` for?**
A transform converts the value the parent binds before the child sees it. `booleanAttribute` turns attribute-style values into booleans (present or `'true'` becomes `true`), so a component can be used like `<app-x readonly>` without brackets; `numberAttribute` turns strings such as `'50'` into numbers. Transforms must be pure and cheap because they run on every change of the bound value, and they widen the accepted type: the template is checked against the transform's parameter type, which for `numberAttribute` is `unknown`.

**Q8. Why does reading a required input in the constructor fail, and where should you read it?**
Angular instantiates the component first and sets inputs afterwards, so in the constructor and in field initializers no value exists yet; a required input throws NG0950 "Input is required but no value is available yet". Read inputs in the template, inside `computed` or `effect` (their functions run later), or in `ngOnInit` and later hooks. Declaring `computed(() => this.task().title)` as a field is safe because the function only runs when read.

**Q9. How do outputs differ from DOM events and from `EventEmitter`?**
DOM events bubble through ancestors and can be captured anywhere above; component outputs go only to the parent that binds them. `EventEmitter` was an RxJS `Subject` subclass, so it carried Observable semantics and was sometimes misused as a general-purpose stream. `output()` returns an `OutputEmitterRef` with just `emit()` and `subscribe()`, typed, cleaned up with the component, and convertible with `outputFromObservable` and `outputToObservable` when RxJS is needed. Template syntax for the parent is the same.

**Q10. When do you choose `model()` over an `input()` plus an `output()`?**
Use `model()` when the child is a control whose whole job is to edit one value that the parent owns, such as a rating, toggle or pager: `[(value)]` is concise and the parent stays in sync. Use `input()` plus a named `output()` when the child reports an intent (`completed`, `deleted`) and the parent decides what changes, for example after calling the API, or when the parent may reject the change. Two-way binding hides who changed the data, so prefer explicit outputs outside small controls.

**Q11. A child needs an editable copy of an input (an edit form for a task) that resets when the parent passes another task. How do you model it?**
Do not edit the input object, and do not copy the value once in a field, which fails before inputs are set and never updates. Use `linkedSignal(() => ({ ...this.task() }))`: it starts from the input, can be written locally, and resets whenever the input changes ([Topic 6](../06-signals/notes.md)). When the user saves, emit the edited value through an output and let the parent update its data. For a larger form, build a form model from the input instead ([Topic 18](../18-reactive-forms/notes.md)).

**Q12. How do Angular inputs and outputs compare with Blazor parameters and `EventCallback`?**
An Angular `input()` corresponds to a `[Parameter]` property, `output()` to an `EventCallback<T>` parameter, and `model()` to the `Value` plus `ValueChanged` pair that `@bind-Value` uses. Differences: a missing required input is a compile error in Angular but only a warning with `[EditorRequired]` in Blazor; Angular inputs are signals you call and derive from, while Blazor components react in `OnParametersSet`; and Angular outputs are emitted synchronously with `emit`, while `EventCallback.InvokeAsync` is awaited and triggers a re-render of the parent.

### Senior (5+ years)

**Q13. How do you design the input and output API of components in a shared component library?**
Treat inputs and outputs as a public API: they are hard to change once several apps use them. Prefer a few well-named, typed inputs over a large configuration object, which hides what changed and defeats per-input change tracking; but group values that always change together. Make essential inputs required, give optional ones sensible defaults, and use `booleanAttribute` and `numberAttribute` so flags read naturally in templates. Name outputs after events in past tense or `xChange` for two-way pairs, and emit IDs or small payloads rather than internal objects. Avoid aliases, avoid `model()` except for true value controls, and document each input. Recommendation: review component APIs like REST contracts, deprecate before removing, and cover them with component tests that bind them as a consumer would.

**Q14. After a refactor, a task's title changes in the list as soon as the user types in a child edit panel, and Cancel no longer restores it; sometimes the list does not refresh at all. How do you debug it?**
"Changes before save" and "Cancel restores nothing" point at a child mutating the object it received as an input, so the parent's object is changed in place. "Sometimes does not refresh" fits that too: no signal was set and the reference did not change, so views that rely on signals or `OnPush` are not marked for update. Confirm by searching the child for assignments to properties of input values (`this.task().title =`) or `[(ngModel)]` bound directly to `task().title`, and by checking in Angular DevTools whether the parent's signal value changed identity. Fix by editing a copy (`linkedSignal` or a form) and emitting the result, and by updating the parent's state immutably. Recommendation: treat input data as read-only by convention and in types (`Readonly<TaskItem>` or readonly DTOs), and add a lint rule or review check against mutating input values.

**Q15. A value is passed through four levels of components as inputs, and events climb back up through four outputs. When do you stop using inputs and outputs?**
Passing data through intermediate components that do not use it ("prop drilling") couples every level to data it does not need, makes refactoring painful and multiplies re-emitting outputs. Inputs and outputs are right for direct parent and child communication and for presentational components that should stay reusable and easy to test. For state shared by a subtree or the whole app (the current user, the selected project, filters), a service that holds signals, provided at the right level of the injector tree, lets distant components read and update it directly ([Topic 11](../11-dependency-injection-and-services/notes.md), [Topic 27](../27-state-management/notes.md)). Content projection can also remove a level by letting the parent place the child directly ([Topic 8](../08-content-projection-and-templates/notes.md)). Recommendation: use inputs and outputs for one or two levels and for reusable UI components; once data crosses more levels than that, or several siblings need it, move it into a scoped signal-based service.

> **Note:** Related questions answered elsewhere: [Signals](../06-signals/notes.md) (`computed`, `linkedSignal`), [Lifecycle hooks and view queries](../07-lifecycle-and-view-queries/notes.md) (`ngOnChanges`, `ngOnInit`), [Content projection and templates](../08-content-projection-and-templates/notes.md) (setting inputs on dynamically created components), [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (`outputFromObservable`), [Routing and lazy loading](../15-routing-and-lazy-loading/notes.md) (route parameters as inputs with `withComponentInputBinding`), [Reactive forms](../18-reactive-forms/notes.md) (`ControlValueAccessor`), [Unit and component testing](../32-unit-and-component-testing/notes.md) (`setInput` in tests), [Upgrading Angular](../42-upgrading-angular/notes.md) (the signal input and output migrations).

## References

- [Angular: Accepting data with input properties](https://angular.dev/guide/components/inputs)
- [Angular: Custom events with outputs](https://angular.dev/guide/components/outputs)
- [Angular API: input](https://angular.dev/api/core/input)
- [Angular API: output](https://angular.dev/api/core/output)
- [Angular API: model](https://angular.dev/api/core/model)
- [Angular API: booleanAttribute](https://angular.dev/api/core/booleanAttribute)
- [Angular API: numberAttribute](https://angular.dev/api/core/numberAttribute)
- [Angular API: outputFromObservable](https://angular.dev/api/core/rxjs-interop/outputFromObservable)
- [Angular: Migration to signal inputs](https://angular.dev/reference/migrations/signal-inputs)
- [Microsoft Learn: Razor component parameters](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/#component-parameters)
- [Microsoft Learn: ASP.NET Core Blazor event handling (EventCallback)](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/event-handling)
- [Microsoft Learn: ASP.NET Core Blazor data binding](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/data-binding)
