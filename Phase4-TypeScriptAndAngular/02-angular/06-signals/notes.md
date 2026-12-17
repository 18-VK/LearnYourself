# Signals

> Angular · Topic 6 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **signal** is a wrapper around a value that tells interested code when the value changes. You read it by calling it like a function (`count()`) and change it through methods (`count.set(1)`). While Angular runs a template, a `computed` or an `effect`, it records which signals that code read, so when a signal changes it knows exactly which derived values, effects and component views depend on it. That precise knowledge is why signals exist. Before them, Angular could not see which value changed: Zone.js told it "some async work finished", and Angular re-checked the component tree to find out. This note covers the signal API (`signal`, `computed`, `effect`, `linkedSignal`, `untracked`), equality functions, how signals drive change detection, and how signals compare with WPF's `INotifyPropertyChanged` and with RxJS.

## Writable signals: `signal()`, `set()` and `update()`

```ts
import { Component, computed, signal } from '@angular/core';

@Component({
  selector: 'app-counter',
  template: `
    <p>Count: {{ count() }} (double: {{ double() }})</p>
    <button (click)="increment()">+1</button>
    <button (click)="count.set(0)">Reset</button>
  `,
})
export class Counter {
  protected readonly count = signal(0);                          // WritableSignal<number>
  protected readonly double = computed(() => this.count() * 2);  // Signal<number>

  protected increment() {
    this.count.update((c) => c + 1);
  }
}
```

| API | Returns | What it does |
| --- | --- | --- |
| `signal(initial)` | `WritableSignal<T>` | Creates a signal that holds `initial` |
| `count()` | `T` | Reads the value; inside a reactive context it also records a dependency |
| `count.set(value)` | `void` | Replaces the value |
| `count.update(fn)` | `void` | Sets the value to `fn(current)` |
| `count.asReadonly()` | `Signal<T>` | A read-only view of the same signal |
| `isSignal(x)` / `isWritableSignal(x)` | `boolean` | Runtime checks |

Signals are synchronous: after `set()`, the next read returns the new value. The field is `readonly` because the *signal object* never changes, only the value inside it; the Angular style guide also recommends `protected` for members that only the template uses.

### Keeping writes inside a service

A common pattern is a service that owns a private writable signal and exposes a read-only view, so components can read state but must call a method to change it:

```ts
import { Injectable, computed, signal } from '@angular/core';

export interface TaskItem {
  id: string;
  title: string;
  status: 'Todo' | 'InProgress' | 'Done';   // the Task API's TaskItemStatus values
}

@Injectable({ providedIn: 'root' })
export class TaskStore {
  private readonly _tasks = signal<TaskItem[]>([]);
  readonly tasks = this._tasks.asReadonly();
  readonly openCount = computed(() => this._tasks().filter((t) => t.status !== 'Done').length);

  add(task: TaskItem) {
    this._tasks.update((list) => [...list, task]);
  }

  complete(id: string) {
    this._tasks.update((list) => list.map((t): TaskItem => (t.id === id ? { ...t, status: 'Done' } : t)));
  }
}
```

`asReadonly()` protects the signal, not the value: a caller can still do `store.tasks()[0].title = 'x'`. Treat values held in signals as immutable.

## Equality: when does a signal notify?

When you call `set()` or `update()`, the signal compares the old and new values. By default it uses `Object.is()`, which for objects and arrays means **reference** equality. If the values are equal, nothing is notified. This is the most common signals bug:

```ts
const tasks = signal<string[]>(['Write notes']);
const count = computed(() => tasks().length);

tasks().push('Review PR');   // ❌ mutates the array the signal holds
tasks.set(tasks());          // same reference: Object.is says "unchanged", nobody is notified
console.log(count());        // → 1 (stale: the array really holds 2 items)

tasks.update((list) => [...list, 'Deploy']);   // ✅ a new array
console.log(count());        // → 3
```

You can pass your own `equal` function to `signal()`, `computed()` or `linkedSignal()`. Use it to skip downstream work when a new object means the same thing, for example the same entity id from a refresh:

```ts
const selectedUser = signal({ id: 7, name: 'Asha' }, { equal: (a, b) => a.id === b.id });
const greeting = computed(() => `Hello ${selectedUser().name}`);

greeting();                                   // → 'Hello Asha'
selectedUser.set({ id: 7, name: 'Asha K' });  // equal by id: treated as "no change"
greeting();                                   // → 'Hello Asha' (the rename is lost)
```

The second half shows the risk: an equality function that ignores a field that matters hides real changes.

## `computed()`: derived values

A `computed` signal derives its value from other signals. It is read-only (there is no `set`), and it has three properties that matter in practice:

- **Lazy.** The function does not run until something reads the value.
- **Memoized.** The result is cached until one of its dependencies changes, so an expensive filter or sort is safe to read many times.
- **Dynamic dependencies.** Only the signals read during the *last* run are dependencies.

```ts
const count = signal(1);
let runs = 0;
const double = computed(() => {
  runs++;
  return count() * 2;
});

console.log(runs);      // → 0  (lazy: nothing computed yet)
console.log(double());  // → 2
console.log(double());  // → 2  (memoized: runs is still 1)
count.set(5);           // marks double as stale; does not recompute yet
console.log(double());  // → 10 (recomputed on read: runs is 2)
count.set(5);           // same value: no notification
console.log(double());  // → 10 (runs is still 2)
```

Dynamic dependencies mean a branch that is not taken is not tracked:

```ts
const showCount = signal(false);
const conditionalCount = computed(() => (showCount() ? `Count: ${count()}` : 'Nothing to see'));
// While showCount is false, count is not a dependency: changing it does not mark conditionalCount stale.
```

Signals use a **push-pull** model. A write *pushes* a "you may be stale" mark through the dependency graph; values are *pulled* (recomputed) only when read. Because recomputation happens on read, a computed that depends on two signals never sees one updated and the other not (the "diamond" case); this property is called glitch-free.

A computed must be a pure function of its inputs. Writing to a signal inside one throws error `NG0600` ("Writing to signals is not allowed in a computed"). The same error is thrown for a write while a template is being rendered.

## `effect()`: reacting with side effects

An effect is a function that runs, records the signals it read, and runs again whenever one of them changes. Its job is to push signal state *out* to something that is not a signal: storage, logging, a canvas, a third-party widget.

```ts
import { Component, effect, signal } from '@angular/core';

@Component({
  selector: 'app-draft-editor',
  template: `<textarea #box [value]="draft()" (input)="draft.set(box.value)"></textarea>`,
})
export class DraftEditor {
  protected readonly draft = signal(localStorage.getItem('task-draft') ?? '');

  constructor() {
    effect((onCleanup) => {
      const text = this.draft();                 // dependency: re-runs when draft changes
      const timer = setTimeout(() => localStorage.setItem('task-draft', text), 500);
      onCleanup(() => clearTimeout(timer));      // runs before the next run, and on destroy
    });
  }
}
```

This is a debounced autosave: typing quickly keeps cancelling the timer, and only the last value is saved. It is the browser-side version of the draft autosave discussed in TaskFlow Studio's [Notes.md](../../../Phase1-CSharp_And_DotNet_core_fundamental/21.TaskFlow%20Studio/TaskFlowStudio/Notes.md), and the same rule applies: an autosave writes a *draft*, not the final save.

The rules of effects:

| Rule | Detail |
| --- | --- |
| Runs at least once | The first run records the dependencies |
| Runs asynchronously | During change detection, not synchronously inside `set()`; several writes cause one run |
| Needs an injection context | Create it in a constructor or field initializer, or pass `{ injector }`; otherwise you get `NG0203: effect() can only be used within an injection context ...` |
| Cleans itself up | A *view effect* (created in a component, or a service provided by one) is destroyed with the component; a *root effect* (in a root service) lives as long as the app |
| Manual control | `effect()` returns an `EffectRef` with `destroy()`; `{ manualCleanup: true }` turns off automatic cleanup |
| `onCleanup` | Register cleanup for timers, subscriptions or requests started by the previous run |

View effects run before their component is checked; root effects run before any component is checked. For work that must happen after the DOM is updated (measuring an element, updating a chart), use `afterRenderEffect`, covered with the other render hooks in [Topic 7](../07-lifecycle-and-view-queries/notes.md).

### Do not propagate state with effects

Writing to signals inside an effect is allowed, but copying one signal into another is the wrong tool:

```ts
// ❌ Derived state kept in sync by an effect: an extra change detection pass, possible loops
readonly doneCount = signal(0);
constructor() {
  effect(() => this.doneCount.set(this.tasks().filter((t) => t.status === 'Done').length));
}

// ✅ Derive it
readonly doneCount = computed(() => this.tasks().filter((t) => t.status === 'Done').length);
```

The Angular guide lists what goes wrong: `ExpressionChangedAfterItHasBeenChecked` errors, infinite circular updates and unnecessary change detection cycles. Its summary is blunt: "There are no situations where effect is good, only situations where it is appropriate." Appropriate uses are logging, syncing to `localStorage` or cookies, DOM work that templates cannot express, and rendering to a canvas or charting library.

## `linkedSignal()`: derived, but writable

Sometimes a value is derived from another signal *and* the user can change it. A selected shipping option defaults to the first option, the user can pick another, and when the list of options changes the selection should reset. `computed` cannot be set, and an effect that copies values is the anti-pattern above. `linkedSignal` covers this:

```ts
import { linkedSignal, signal } from '@angular/core';

const shippingOptions = signal(['Standard', 'Express']);
const selected = linkedSignal(() => shippingOptions()[0]);

selected();                                   // → 'Standard'
selected.set('Express');                      // the user picks another option
selected();                                   // → 'Express'
shippingOptions.set(['Pickup', 'Courier']);   // the source changes: the selection resets
selected();                                   // → 'Pickup'
```

The longer form separates the `source` from the `computation`, and the computation receives the previous source and value. Use it to *keep* the user's choice when it still exists in the new list (with `previous`, give both type arguments explicitly):

```ts
interface ShippingMethod {
  id: number;
  name: string;
}

const options = signal<ShippingMethod[]>([
  { id: 1, name: 'Standard' },
  { id: 2, name: 'Express' },
]);
const selectedOption = linkedSignal<ShippingMethod[], ShippingMethod>({
  source: options,
  computation: (newOptions, previous) =>
    newOptions.find((o) => o.id === previous?.value.id) ?? newOptions[0],
});

selectedOption.set(options()[1]);   // the user picks Express
options.set([
  { id: 2, name: 'Express (next day)' },
  { id: 3, name: 'Pickup' },
]);
selectedOption();                   // → { id: 2, name: 'Express (next day)' }
```

Other typical uses: an editable copy of a record that resets when another record is selected, and a page number that resets to 1 when the filter changes.

## `untracked()`: reading without depending

`untracked` reads signals without recording a dependency. Pass it a signal, or a function whose reads should not be tracked:

```ts
import { computed, signal, untracked } from '@angular/core';

const a = signal(1);
const b = signal(10);
const sum = computed(() => a() + untracked(b));

sum();       // → 11
b.set(20);   // b is not a dependency: sum is not marked stale
sum();       // → 11
a.set(2);
sum();       // → 22 (the recompute reads the current b)
```

The typical case is an effect that should re-run for one signal only, and that calls code which may read other signals:

```ts
effect(() => {
  const user = this.currentUser();                           // the only dependency
  untracked(() => this.analytics.track('user-changed', user.id));   // reads inside are not tracked
});
```

## Reactive contexts and the `await` trap

A **reactive context** is code during which Angular records signal reads: a template (including host bindings), a `computed` or `linkedSignal`, an `effect` or `afterRenderEffect`, and the params function of a `resource` ([Topic 21](../21-resource-and-httpresource/notes.md)). Tracking is synchronous, so reads after an `await` are not tracked:

```ts
effect(async () => {
  const id = this.taskId();                       // ✅ tracked: read before the first await
  const task = await this.api.loadTask(id);
  if (this.showDetails()) this.render(task);      // ❌ not tracked: read after the await
});
```

Read every signal you depend on before the first `await`. For loading data from a signal, prefer `resource` or `httpResource`, which also cancel stale requests.

## How signals drive change detection

A component template is a reactive consumer. When it reads `count()`, the view is recorded as depending on `count`. When `count` changes, Angular marks that view for refresh and schedules change detection:

```text
count.set(1)
  → computed signals that read count are marked stale (not recomputed yet)
  → the Counter view, which read count(), is marked for refresh
  → Angular schedules change detection
  → effects that read count run; the view refreshes and pulls double() → recomputed now
```

With `OnPush` components (the default strategy from Angular 22; in earlier versions you opt in), a view is refreshed only when it is marked, so a signal change refreshes the views that read that signal instead of the whole tree. Signals also make Zone.js unnecessary: Angular no longer needs to patch every timer and event to guess when to check, because the signal write itself says "this view needs updating". The flip side is that a plain field changed in a `setTimeout` or a `fetch` callback may not update the screen in an `OnPush` or zoneless app. Make template state a signal. How change detection, `OnPush`, zoneless mode and the `NG0100` error work in depth is [Topic 35](../35-change-detection-and-zoneless/notes.md).

## Signals vs `INotifyPropertyChanged` in WPF MVVM

A WPF view model raises `PropertyChanged` so the binding engine knows which property to re-read. TaskFlow Studio's `ViewModelBase` implements `OnPropertyChanged`, and its toolbar view model has a `SearchText` setter in this style (the derived `HasSearch` property is added here to show the extra work):

```csharp
private string _searchText = "";
public string SearchText
{
    get => _searchText;
    set
    {
        if (_searchText != value)                 // skip when unchanged
        {
            _searchText = value;
            OnPropertyChanged(nameof(SearchText));
            OnPropertyChanged(nameof(HasSearch)); // every derived property, by hand
        }
    }
}
public bool HasSearch => !string.IsNullOrWhiteSpace(SearchText);
```

The signal version is two lines, and the derived property cannot be forgotten, because `computed` finds its own dependencies:

```ts
readonly searchText = signal('');
readonly hasSearch = computed(() => this.searchText().trim() !== '');
```

| Concern | WPF MVVM | Angular signals |
| --- | --- | --- |
| Raising the notification | You call `OnPropertyChanged(name)` in each setter | Automatic on `set()` / `update()` |
| Skipping unchanged values | `if (_x != value)` in the setter | Built in (`Object.is`, or `equal`) |
| Derived properties | Raise `PropertyChanged` for each one by hand | `computed()` tracks dependencies |
| Who listens | The binding engine, by property-name string | Any template, `computed` or `effect` that read the signal |
| Collections | `ObservableCollection<T>` raises `CollectionChanged` on `Add` | No collection events: replace the array |
| Side effects on change | Code in the setter or a `PropertyChanged` handler | `effect()` |
| Two-way binding | `{Binding Mode=TwoWay}` | `model()` and `[( )]` ([Topic 5](../05-inputs-and-outputs/notes.md)) |

The collections row is the one that bites WPF developers: there is no `ObservableCollection`, so `push()` into a signal's array notifies nobody. The data-binding side of MVVM is in Phase 1's [MVVM in WPF](../../../Phase1-CSharp_And_DotNet_core_fundamental/20.WFA_and_WPF/WPF_Tutorial/4.MVVMandDataBindings.md).

## Signals vs RxJS

| | Signals | RxJS Observables |
| --- | --- | --- |
| Models | A value that changes over time (state) | A stream of events over time |
| Current value | Always has one, read synchronously | Not necessarily (`BehaviorSubject` does) |
| Subscribing | Automatic, by reading | Explicit `subscribe()`, or the `async` pipe |
| Cleanup | Automatic (garbage collected, effects tied to `DestroyRef`) | You unsubscribe, or a subscription can leak |
| Derivation | `computed()` | Operators: `map`, `combineLatest`, ... |
| Time and concurrency | Nothing built in | `debounceTime`, `switchMap`, `retry`, cancellation |
| Intermediate states | Glitch-free | `combineLatest` can emit a half-updated combination |

A practical split: keep **state** that templates read in signals, and use RxJS for **events and async workflows** (typeahead, websockets, retries, cancelling a request when a newer one starts). `toSignal`, `toObservable` and choosing between the two are [Topic 14](../14-signals-and-rxjs-interop/notes.md).

## Common Mistakes

- **Forgetting the parentheses.** `{{ count }}` interpolates the function, and `@if (isLoading)` is always true because a function is truthy. The compiler's extended diagnostic `NG8109` warns: "count is a function and should be invoked".
- **Mutating an object or array in place.** The reference does not change, so `Object.is` reports "no change". Use `update()` with a new array or object.
- **Copying signals into signals with `effect()`.** Use `computed()`, or `linkedSignal()` when the value must also be writable.
- **Side effects inside `computed()`.** It may run late, once, or never (if nobody reads it). Writing a signal there throws.
- **Reading signals after `await`** in an effect and expecting them to be tracked.
- **Creating an effect in a method or callback.** Outside an injection context it throws `NG0203`; create effects in the constructor or pass `{ injector }`.
- **An `equal` function that ignores fields the UI shows**, which silently drops real updates.
- **Expecting a plain field to update the view** in an `OnPush` or zoneless component. Template state that changes should be a signal.

## Key Takeaways

- A signal holds a value, is read by calling it, and notifies its consumers on `set()` / `update()` when the new value is not equal (`Object.is` by default).
- `computed()` is lazy, memoized and read-only, and tracks only the signals read in its last run.
- `effect()` is for side effects that leave the signal world. It runs at least once, asynchronously, needs an injection context and is cleaned up with its owner.
- `linkedSignal()` is a derived value that can also be set; `untracked()` reads without creating a dependency.
- Templates are signal consumers, so a signal write marks exactly the views that need refreshing. That precision is what makes `OnPush` simple and Zone.js optional.
- Coming from WPF: signals replace `OnPropertyChanged` boilerplate, `computed` replaces hand-raised notifications for derived properties, and there is no `ObservableCollection`.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a signal, and how do you read and change one?**
A signal is a reactive wrapper around a value. You create one with `signal(initialValue)`, read it by calling it (`count()`), and change it with `set(newValue)` or `update(old => newValue)`. Angular tracks which templates, computed signals and effects read a signal, and notifies exactly those when it changes.

**Q2. What is the difference between `signal()` and `computed()`?**
`signal()` creates a writable signal: you own the value and set it. `computed()` creates a read-only signal whose value is derived from other signals by a function. Angular recalculates it when its dependencies change, lazily on the next read, and caches the result in between. Calling `set()` on a computed is a compile error because the type is `Signal<T>`, not `WritableSignal<T>`.

**Q3. When do you use `set()` and when `update()`?**
`set(value)` replaces the value with one you already have, for example `query.set(input.value)`. `update(fn)` computes the new value from the current one, for example `count.update(c => c + 1)` or `tasks.update(list => [...list, task])`. Both notify only if the new value is not equal to the old one.

**Q4. You pushed an item into an array stored in a signal and the list on screen did not change. Why?**
`push()` changes the array in place, so the signal still holds the same reference. Signals compare with `Object.is` by default, and the same reference is "equal", so no consumer is notified (and calling `set()` with the same array does not help). Replace the array: `items.update(list => [...list, item])`.

**Q5. What is `effect()` for? Give an example of a good use.**
An effect runs a function whenever the signals it reads change, for side effects outside the signal graph: saving a draft to `localStorage`, logging, updating a chart or canvas, or calling a non-Angular widget. It is not for computing values; derived values belong in `computed()`.

**Q6. How do signals compare with `INotifyPropertyChanged` in WPF?**
Both tell the UI that a value changed. In WPF you raise `PropertyChanged` by hand in every setter, check for unchanged values yourself, and raise extra notifications for each derived property. A signal notifies automatically when set, skips equal values by itself, and `computed()` finds its dependencies, so derived values cannot be forgotten. There is no `ObservableCollection` equivalent: arrays must be replaced.

### Mid-level (2–4 years)

**Q7. "Computed signals are lazy and memoized, with dynamic dependencies." Explain each part.**
Lazy: the derivation does not run until the value is read, so an unused computed costs nothing. Memoized: after it runs, the result is cached and returned on every read until a dependency changes. Dynamic dependencies: only the signals read during the latest run are tracked, so in `cond() ? a() : b()` only one of `a` and `b` is a dependency at a time. Together they make it safe to put expensive filtering in a computed and read it many times from a template.

**Q8. When would you use `linkedSignal` instead of `computed` or an effect?**
When a value is derived from a source but the user can also change it, and the user's change should last only until the source changes. Examples: the selected item in a list that reloads, an editable copy of the selected record, a page number that resets when filters change. `computed` cannot be written to; an effect that copies the source into a writable signal is the "propagating state with effects" anti-pattern. The source/computation form also gets the previous value, so it can keep the user's selection when it still exists.

**Q9. What does `untracked()` do, and when do you need it?**
It reads signals without making them dependencies of the current computed or effect. Use it when an effect should re-run for one signal but also needs the current value of others, or when it calls code (a logger, an analytics service) that may read signals internally. Without it, the effect would re-run whenever any of those signals changed.

**Q10. Why does Angular advise against using effects to propagate state between signals?**
Because the derived value is updated asynchronously, after the effect runs, instead of being correct whenever it is read. That causes an extra change detection pass, can produce `ExpressionChangedAfterItHasBeenChecked` errors, and can create circular updates when two effects write each other's sources. `computed()` gives a value that is always consistent with its sources, and `linkedSignal()` covers the writable case.

**Q11. When does an effect run, and how is it cleaned up?**
It runs once when created and again after any signal it read changes, asynchronously during change detection, so several synchronous writes cause one run. A view effect runs before its component is checked and is destroyed with the component; a root effect runs before components are checked and lives as long as the application. The `onCleanup` callback lets each run cancel what the previous run started. `effect()` must be created in an injection context (or given an `injector`), and returns an `EffectRef` whose `destroy()` stops it early.

**Q12. Why is a signal read after `await` inside an effect not tracked?**
Dependency tracking works by setting the "current consumer" while the effect function runs synchronously. When the function hits `await`, it returns a promise and Angular stops tracking; the code after `await` runs later in a microtask with no active consumer. Read all dependencies before the first `await`, or use `resource()`, which is designed for async loading driven by signals.

**Q13. What is an equality function on a signal, and what is the risk?**
The `equal` option replaces the default `Object.is` check that decides whether a new value counts as a change. It can save work, for example treating a re-fetched object with the same `id` and version as unchanged so downstream computeds and views do not re-run. The risk is hiding a real change: if the function compares only `id`, a renamed entity never reaches the screen. Compare everything consumers care about, or keep the default and replace values only when they really change.

### Senior (5+ years)

**Q14. How do signals change Angular's change detection, and what are the trade-offs of moving an existing app to signals and `OnPush`?**
With Zone.js and the old default strategy, any async event triggers a check of the whole component tree, and Angular compares every template binding. With signals, the write marks exactly the views that read the signal, so `OnPush` views refresh only when they or their inputs changed, and Zone.js can be removed. Benefits: less work per event, predictable updates, no monkey-patching of browser APIs, and smaller bundles without Zone.js. Costs: every piece of template state must be a signal (or the view must be marked by an input, event or `markForCheck()`), code that mutates objects in place stops updating the screen, and third-party libraries that relied on zones may need adapters. Recommendation: convert feature by feature, starting with leaf components; make template state signals first, then switch the component to `OnPush` and test it, and remove Zone.js only when no remaining code depends on it ([Topic 35](../35-change-detection-and-zoneless/notes.md)).

**Q15. In a large application, how do you decide between signals and RxJS for state?**
Signals fit synchronous state that templates read: current user, selected item, filters, loaded entities, derived counts. RxJS fits events over time and async coordination: debounced search, websockets, polling, retries, and cancelling an older request when a newer one starts. Using RxJS for plain state brings subscription management and `BehaviorSubject` boilerplate; using signals for event streams means rebuilding operators by hand in effects. Recommendation: signals as the default for state and for anything a template reads, RxJS inside services for async workflows, and conversion at the boundary with `toSignal` / `toObservable` so components mostly see signals.

**Q16. Users report that a dashboard counter sometimes shows stale data, and profiling shows an effect running in a loop. How do you debug it?**
For the stale value, check whether the source is mutated in place (same reference, so no notification), whether a custom `equal` ignores a field the counter uses, whether the value is read through `untracked`, and whether the effect reads its dependency after an `await`. For the loop, find effects that write a signal they also read, directly or through a chain (effect A writes X, a computed derives Y from X, effect B writes A's source). Angular DevTools can show a component's signal graph, which makes such cycles and missing dependencies visible; giving signals and effects a `debugName` makes the graph readable. The usual fix for both is structural: replace state-copying effects with `computed` or `linkedSignal`, and make updates immutable. Recommendation: allow effects only at the edges (storage, logging, DOM, third-party widgets), and flag effect-to-signal writes in code review.

> **Note:** Related questions answered elsewhere: [Component inputs and outputs](../05-inputs-and-outputs/notes.md) (`input()`, `model()`, input transforms), [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (`toSignal`, `toObservable`, `takeUntilDestroyed`), [Data fetching with signals](../21-resource-and-httpresource/notes.md) (`resource`, `httpResource`), [State management](../27-state-management/notes.md) (signal-based stores, NgRx SignalStore), [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) (`OnPush`, zoneless, `NG0100`).

## References

- [Angular: Signals overview](https://angular.dev/guide/signals)
- [Angular: Dependent state with linkedSignal](https://angular.dev/guide/signals/linked-signal)
- [Angular: Side effects for non-reactive APIs (effect, afterRenderEffect)](https://angular.dev/guide/signals/effect)
- [Angular API: signal](https://angular.dev/api/core/signal)
- [Angular API: computed](https://angular.dev/api/core/computed)
- [Angular API: effect](https://angular.dev/api/core/effect)
- [Angular API: untracked](https://angular.dev/api/core/untracked)
- [Angular: Extended diagnostic NG8109](https://angular.dev/extended-diagnostics/NG8109)
- [Microsoft Learn: INotifyPropertyChanged](https://learn.microsoft.com/en-us/dotnet/api/system.componentmodel.inotifypropertychanged)
- [RxJS: Observable](https://rxjs.dev/guide/observable)
