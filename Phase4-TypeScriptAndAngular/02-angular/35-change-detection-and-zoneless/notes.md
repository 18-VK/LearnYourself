# Change Detection and Zoneless Angular

> Angular · Topic 35 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Change detection is how Angular keeps the DOM in step with your component state. When a value that a template uses changes, something has to notice and update the right text nodes and attributes. For most of Angular's history that "something" was a library called Zone.js: it watched every asynchronous operation in the page and told Angular to check the component tree afterwards, whether anything had changed or not. Modern Angular replaces that guesswork with explicit notifications: signals, template events and a few APIs tell Angular exactly when, and where, something changed. Running without Zone.js is called **zoneless** change detection. This note covers how a change detection run works, what Zone.js did and why it is being removed, the `OnPush` strategy, zoneless change detection and why signals make it possible, and the `NG0100` "expression has changed after it was checked" error.

## What change detection does

The Angular compiler turns each template into code with two parts: a *creation* part that builds the DOM nodes once, and an *update* part that runs on every check. The update part reads each binding's current value, compares it with the value stored at the previous check, and touches the DOM only when the two differ. Comparing old and new values this way is called **dirty checking**.

```ts
// Conceptual only: the code the compiler really generates looks different
function updateTaskCard(component: { title(): string }, view: TaskCardView) {
  const title = component.title();          // read the binding's current value
  if (!Object.is(title, view.lastTitle)) {  // compare with the value from the last check
    view.lastTitle = title;
    view.titleNode.textContent = title;     // touch the DOM only when it changed
  }
}
```

Every change detection run has to answer two separate questions:

| Question | Zone.js-based Angular | Zoneless Angular |
| --- | --- | --- |
| **When** does a run start? | After every async event in the page (timer, HTTP response, DOM event) | When something notifies Angular: a signal write, a template event, `markForCheck()`, ... |
| **Which** components are checked? | All of them, except `OnPush` subtrees with nothing new | Components marked dirty, and the views that read a changed signal |

### The component tree, top to bottom

A run starts at the root component and walks the component tree depth-first: a component checks its own template bindings, then its children, then theirs. Data flows one way during that walk: a parent passes values down through inputs, and the child is checked after the parent. This rule is called **unidirectional data flow**, and it is what lets Angular update the whole tree in a single pass.

```text
App                        checked first
├── Header                 then children, in template order
│   └── Search
└── TaskList               OnPush: skipped unless it is dirty
    ├── TaskCard
    └── TaskCard
```

The cost of a run grows with the number of bindings *checked*, not with the number that *changed*. A page with 2,000 bindings pays for 2,000 comparisons even when one value changed. Everything else in this note is about checking fewer bindings and starting fewer runs.

### Pull versus push: the WPF comparison

WPF data binding is **push-based**: a view model raises `PropertyChanged` and the binding engine updates the controls bound to that one property. Zone.js-based Angular was **pull-based**: it did not know which value changed, so it re-read every binding and compared. Signals move Angular towards the WPF model.

| | WPF MVVM | Angular with Zone.js | Angular with signals, zoneless |
| --- | --- | --- | --- |
| Who knows a value changed | The object (`INotifyPropertyChanged`) | Nobody; Angular re-checks everything | The signal |
| What gets updated | The bound controls | Every binding in each checked component | The views that read the signal |
| Do plain fields update the UI? | No, they need a notification | Yes, any async callback triggers a check | No, they need a notification |

### Development mode checks twice

In development builds Angular follows every run with a second, read-only pass: it re-evaluates each binding and compares it with what it just rendered. If a value differs, data flowed backwards during the run (something changed a value that had already been checked), and Angular throws `NG0100`, covered at the end of this note. Production builds skip this pass, so the same bug there shows a stale value instead of an error.

## Zone.js: how Angular used to know when to check

Zone.js **monkey-patches** the browser's asynchronous APIs: it replaces `setTimeout`, `setInterval`, `Promise`, `addEventListener`, `XMLHttpRequest`, `fetch` and others with wrappers that run the original and then report back. Angular runs the app inside its own zone (the `NgZone` service). When a task in that zone finishes and the microtask queue is empty, `NgZone` emits `onMicrotaskEmpty`, and Angular calls `ApplicationRef.tick()`, which runs change detection from the root. The tasks and microtasks Zone.js tracks are the ones described in [The Event Loop: Tasks vs Microtasks](../../../Phase3-FrontEnd/03-javascript/19-event-loop/notes.md#tasks-vs-microtasks).

In a Zone.js app, `zone.js` is loaded as a polyfill in `angular.json`, and the app config sets up zone-based change detection:

```json
"polyfills": ["zone.js"]
```

```ts
// app.config.ts in a Zone.js-based app
import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';

export const appConfig: ApplicationConfig = {
  providers: [provideZoneChangeDetection({ eventCoalescing: true })],
};
```

`eventCoalescing: true` merges the runs that one user action would trigger several times (a click that bubbles through two `(click)` handlers) into one run.

The benefit was that plain fields "just worked", because Zone.js noticed the timer and Angular checked everything afterwards:

```ts
import { Component } from '@angular/core';

@Component({
  selector: 'app-clock',
  template: `<p>{{ seconds }} s</p>`,
})
export class Clock {
  seconds = 0;

  constructor() {
    // Zone.js sees the timer callback finish → Angular checks the tree → the text updates.
    // (Only with Zone.js and the "check always" strategy; see OnPush below.)
    setInterval(() => this.seconds++, 1000);
  }
}
```

### Why Angular is moving away from Zone.js

- **Too many runs.** Every patched async event starts a full run, even when it changed nothing the UI shows: a `mousemove` listener, a polling timer, a third-party chart's animation frames. This is called **zone pollution**.
- **No information about what changed.** A run knows *that* something async happened, never *which* data changed, so it has to check every component that is not skipped by `OnPush`.
- **Cost before the app starts.** Zone.js is extra JavaScript to download, and it patches dozens of APIs at startup.
- **Native `async`/`await` cannot be patched.** Zone.js only sees promises it created, so the CLI had to compile native `async`/`await` down to older code for Zone.js to track it.
- **Harder debugging and interop.** Stack traces go through Zone.js frames, and libraries or micro-frontends that load their own copy of Zone.js conflict with each other.

Zone.js apps fight zone pollution by running noisy code outside Angular's zone, so it does not trigger runs. The angular.dev guide's example:

```ts
import { Component, NgZone, OnInit, inject } from '@angular/core';

@Component({ selector: 'app-poller', template: '' })
export class Poller implements OnInit {
  private ngZone = inject(NgZone);

  ngOnInit() {
    // The timer still fires, but Angular no longer runs change detection after each tick
    this.ngZone.runOutsideAngular(() => setInterval(pollForUpdates, 500));
  }
}

function pollForUpdates() { /* ... */ }
```

When code running outside the zone does need to update the UI, it re-enters with `this.ngZone.run(() => ...)`. In a zoneless app none of this is needed, and `run` / `runOutsideAngular` are harmless no-ops you can leave in shared libraries.

## OnPush: check less of the tree

`OnPush` is a component-level change detection strategy. An `OnPush` component and everything below it are skipped during a run unless one of these happened (list from the angular.dev guide on skipping subtrees):

- **New input:** the component received a new input value from a template binding. Angular compares old and new with `Object.is`, so a mutated object or array with the same reference does **not** count.
- **Event:** Angular handled an event (template event binding, output binding, `@HostListener`) in the component or any of its children.
- **Marked for check:** something called `ChangeDetectorRef.markForCheck()` on it or a descendant; the `async` pipe does this when its Observable emits.
- **Signal change:** a signal read in the template of a component in the subtree changed. Angular then refreshes only the components that read that signal.

The classic `OnPush` bug is mutating an input in place:

```ts
import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';

interface Task { id: string; title: string; }

@Component({
  selector: 'app-task-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (task of tasks(); track task.id) {
      <p>{{ task.title }}</p>
    }
  `,
})
export class TaskList {
  readonly tasks = input.required<Task[]>();
}

@Component({
  selector: 'app-board',
  imports: [TaskList],
  template: `
    <button (click)="add()">Add</button>
    <app-task-list [tasks]="tasks()" />
  `,
})
export class Board {
  readonly tasks = signal<Task[]>([]);

  add() {
    const task = { id: crypto.randomUUID(), title: 'New task' };

    // ❌ Same array reference: the signal sees no change, and neither does TaskList's input
    this.tasks.update((list) => { list.push(task); return list; });

    // ✅ A new array: the signal notifies, TaskList gets a new input and is refreshed
    this.tasks.update((list) => [...list, task]);
  }
}
```

Signals compare with `Object.is` too, so `OnPush` and signals both push you towards **immutable updates**: replace objects and arrays instead of changing them in place.

### `markForCheck()` and `detectChanges()`

| API | What it does | When to use it |
| --- | --- | --- |
| `markForCheck()` | Marks this view and its ancestors dirty, so the next run checks them | Legacy code that changes plain fields in a callback; the `async` pipe calls it for you |
| `detectChanges()` | Runs change detection on this view and its children **now**, synchronously | Rare: a test, or a component detached from the tree |
| `detach()` / `reattach()` | Removes the view from automatic checks / puts it back | Very hot components you refresh by hand |

All three live on `ChangeDetectorRef` (`inject(ChangeDetectorRef)`). In signal-based code you rarely need any of them.

### The default strategy changed in v22

In Angular v20 and v21 a component without a `changeDetection` setting is checked on every run; that strategy was called `ChangeDetectionStrategy.Default`. Since **v22**, `OnPush` is the default, the old behaviour is called `ChangeDetectionStrategy.Eager`, and `Default` is deprecated. `ng update` to v22 adds `changeDetection: ChangeDetectionStrategy.Eager` to existing components that set no strategy, so they keep behaving as before. Writing `OnPush` explicitly, as the examples in this note do, works the same in every version.

## Zoneless change detection

Zoneless change detection runs Angular with no Zone.js at all. Instead of Angular guessing from async activity, the code that changes state notifies Angular, and Angular schedules a run.

### Turning it on, by version

| Angular version | Status |
| --- | --- |
| v18 and v19 | Experimental, enabled with `provideExperimentalZonelessChangeDetection()` |
| v20 | Renamed `provideZonelessChangeDetection()`; marked stable from v20.2 |
| v21 and later | The default for new apps: no provider needed. `ng update` adds `provideZoneChangeDetection()` to existing apps that still rely on Zone.js |

> **Note:** Stability and defaults changed between versions; check the zoneless guide for the version you use. In a v21+ app, search for `provideZoneChangeDetection`: if it is in the providers, the app still runs on Zone.js.

Enabling it in a v20 app:

```ts
// app.config.ts
import { ApplicationConfig, provideZonelessChangeDetection } from '@angular/core';

export const appConfig: ApplicationConfig = {
  providers: [provideZonelessChangeDetection()],
};
```

Then remove Zone.js itself: delete `zone.js` and `zone.js/testing` from the `polyfills` option of both the `build` and `test` targets in `angular.json` (or the imports from `polyfills.ts` in older projects), and run `npm uninstall zone.js`. If an app is zoneless but still loads Zone.js, development builds warn:

```text
NG0914: The application is using zoneless change detection, but is still loading Zone.js. Consider removing Zone.js to get the full benefits of zoneless. In applications using the Angular CLI, Zone.js is typically included in the "polyfills" section of the angular.json file.
```

### What tells Angular to run

Without Zone.js, a run is scheduled only by these notifications (list from the angular.dev zoneless guide):

- `ChangeDetectorRef.markForCheck()` (which the `async` pipe calls)
- `ComponentRef.setInput()`
- Updating a signal that is read in a template
- A bound host or template listener callback running
- Attaching a view that was marked dirty by one of the above

So the Zone.js clock above stops updating: nothing tells Angular that `seconds` changed. A signal fixes it:

```ts
import { Component, DestroyRef, inject, signal } from '@angular/core';

@Component({
  selector: 'app-clock',
  template: `<p>{{ seconds() }} s</p>`,
})
export class Clock {
  readonly seconds = signal(0);

  constructor() {
    // ❌ this.seconds++ on a plain field: no notification, the text never changes
    // ✅ a signal write notifies Angular, which refreshes only this view
    const id = setInterval(() => this.seconds.update((s) => s + 1), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(id));
  }
}
```

### Why signals make zoneless possible

Zone.js existed to answer "did anything change?", because a plain field cannot report that it changed. A signal can. When a template reads a signal, Angular records the component's view as a **consumer** of that signal. When the signal is written, it marks its consumers dirty, and Angular schedules a run that refreshes just those views (it walks down to them through their ancestors, but does not re-check unrelated components). The notification Zone.js approximated now comes from the data itself.

| Where a change comes from | Zone.js app | Zoneless app |
| --- | --- | --- |
| Template event, such as `(click)` | Zone.js sees the listener | Angular's listener wrapper marks the view dirty |
| `HttpClient` response | Zone.js sees the request callback | Write the result to a signal, or use the `async` pipe, `toSignal` or `httpResource` |
| `setTimeout`, `setInterval` | Zone.js sees the timer | Write to a signal |
| RxJS `subscribe` that sets a plain field | Works | ❌ Never rendered; use `toSignal` or the `async` pipe |
| Third-party callback (map, chart, WebSocket) | Works if the API was patched | Write to a signal |

Signals also make `OnPush` cheaper: a change refreshes only the components that read it, instead of every dirty ancestor's whole template. Zoneless plus `OnPush` plus signals is the combination modern Angular is designed for. Signal APIs themselves are covered in [Signals](../06-signals/notes.md), and converting Observables in [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md).

### Migrating an existing app to zoneless

1. **Make components `OnPush`-compatible first.** A component that renders correctly under `OnPush` (state in signals, inputs updated immutably, Observables through the `async` pipe or `toSignal`) usually needs no changes for zoneless. Fix one feature at a time while Zone.js is still there.
2. **Remove `NgZone` stability hooks.** In a zoneless app `NgZone.onMicrotaskEmpty`, `onUnstable` and `onStable` never emit, and `NgZone.isStable` is always `true`. Replace them with `afterNextRender` (run once after the next render) or `afterEveryRender`.
3. **Switch the provider** (or remove `provideZoneChangeDetection()` on v21+), then remove `zone.js` from the polyfills.
4. **Fix the tests.** `TestBed` uses zoneless change detection by default; prefer `await fixture.whenStable()` over `fixture.detectChanges()`. Tests built on `fakeAsync` and `tick` depend on Zone.js's testing patch and need rewriting (see [Unit and component testing](../32-unit-and-component-testing/notes.md)).
5. **Tell SSR about async work.** Without Zone.js, server rendering cannot see pending async work, so it may serialize the page too early. Register work with the `PendingTasks` service (see [SSR, hydration and prerendering](../37-ssr-hydration-prerendering/notes.md)).
6. **Check third-party libraries** that update their own component state in callbacks and relied on Zone.js to render it.

## NG0100: "Expression has changed after it was checked"

`NG0100` is thrown in development mode when the second, read-only pass finds a binding whose value differs from what the first pass rendered:

```text
NG0100: ExpressionChangedAfterItHasBeenCheckedError: Expression has changed after it was checked. Previous value: '0'. Current value: '25'. Expression location: TasksPage component. Find more at https://angular.dev/errors/NG0100
```

It means the one-way flow was broken: something changed a value *after* Angular had already checked the template that shows it. In production there is no second pass, so the screen would just show the stale `0` until some later run. The error is Angular telling you the UI and the state disagree.

### Cause 1: a child pushes data up after the parent was checked

```ts
import { AfterViewInit, Component, output } from '@angular/core';

@Component({
  selector: 'app-task-table',
  template: `<table><!-- rows --></table>`,
})
export class TaskTable implements AfterViewInit {
  readonly rowCount = output<number>();

  ngAfterViewInit() {
    // ❌ The parent's template was already checked in this run
    this.rowCount.emit(25);
  }
}

@Component({
  selector: 'app-tasks-page',
  imports: [TaskTable],
  template: `
    <span class="badge">{{ count }}</span>
    <app-task-table (rowCount)="count = $event" />
  `,
})
export class TasksPage {
  count = 0;
}
```

The error appears when `TasksPage` uses the eager strategy (`Default`, the default before v22). The development check skips `OnPush` views that are not dirty, so with an `OnPush` parent the same bug gives a stale `0` and no error at all.

The fix is to put the value where the data lives. If the parent owns the rows, it can derive the count itself with `computed`, and nothing flows upwards:

```ts
import { Component, computed, signal } from '@angular/core';

@Component({
  selector: 'app-tasks-page',
  template: `<span class="badge">{{ count() }}</span>`,
})
export class TasksPage {
  readonly rows = signal<string[]>([]);
  readonly count = computed(() => this.rows().length); // ✅ derived, never pushed up
}
```

Other correct fixes: set initial values in the constructor or `ngOnInit` instead of `ngAfterViewInit`, or move shared state into a service that both components read through signals.

### Cause 2: a binding returns a new value every time it is read

```ts
// ❌ Each read returns a different string, so the check pass always disagrees
get lastSync() { return new Date().toLocaleTimeString(); }

// ✅ Store the value; change it on purpose (a timer writing a signal, the end of a sync)
readonly lastSync = signal(new Date().toLocaleTimeString());
```

The same happens with `Math.random()` or a method that changes other state when the template calls it. Template expressions must be pure: reading them twice in a row gives the same answer.

### Fixes that only hide it

- **`setTimeout(() => this.count = 25)`** defers the write to a later task, so the check passes, but the user sees `0` and then `25` (a flicker), and the design problem remains.
- **`cdr.detectChanges()` in `ngAfterViewInit`** forces an extra render of the parent's subtree in the middle of a run.

Both are sometimes used as a last resort with third-party code, with a comment explaining why.

### NG0100 with signals and in zoneless apps

When the late write goes to a **signal**, Angular usually notices it during the same run and refreshes the affected view again instead of throwing; a write that keeps re-triggering itself ends in `NG0103` ("Infinite change detection while trying to refresh views"). Zoneless tests add a related check: `TestBed` throws `ExpressionChangedAfterItHasBeenCheckedError` when a template value changed **without a notification** (a plain field set in a callback), which is exactly the kind of binding that would never render in a zoneless app. For whole-app checks during development, `provideCheckNoChangesConfig({ exhaustive: true, interval: <milliseconds> })` periodically looks for such bindings; it was in developer preview when added, so check its status for your version.

## Profiling change detection

- **Angular DevTools → Profiler.** Record while you use the page: each bar is one change detection run, and selecting a bar shows how much time each component and directive took in it. Many short bars on mouse moves point to zone pollution; one tall bar points to an expensive template.
- **Chrome DevTools → Performance.** Shows the same runs as JavaScript tasks, next to layout and paint, so you can see whether change detection or rendering is the slow part ([Rendering pipeline](../../../Phase3-FrontEnd/04-browser-platform/01-rendering-pipeline/notes.md)).

## Common Mistakes

- **Mutating inputs or signal values in place.** `push`, `splice` or setting a property keeps the same reference, so `OnPush` inputs and signals see no change. Replace the array or object.
- **Setting plain fields in callbacks in a zoneless app.** A `subscribe`, `setTimeout` or library callback that assigns `this.items = ...` never renders. Write to a signal, or use `toSignal` / the `async` pipe.
- **Fixing `NG0100` with `setTimeout`.** It moves the write out of the run and hides a backwards data flow. Derive the value or set it earlier.
- **Calling `detectChanges()` everywhere "to be safe".** Each call is a synchronous render; scattered calls make performance unpredictable and mask missing notifications.
- **Keeping `NgZone.onStable` or `isStable` logic after going zoneless.** They never emit or are always `true`; use `afterNextRender` / `afterEveryRender`.
- **Forgetting the test target.** Removing `zone.js` from the build polyfills but not from the `test` target keeps `fakeAsync` tests "working" and hides code that still depends on Zone.js.
- **Assuming the default strategy.** It depends on the Angular version (`Default` before v22, `OnPush` since); upgraded components may carry an explicit `Eager`.

## Key Takeaways

- Change detection walks the component tree top-down and dirty-checks each binding; its cost grows with the number of bindings checked.
- Zone.js patched async APIs so Angular could re-check the tree after any async event; it was simple but checked far too often and knew nothing about what changed.
- `OnPush` skips a subtree unless it gets a new input (by reference), handles an event, is marked for check, or reads a signal that changed.
- Zoneless Angular runs only when notified: signal writes, template and host listeners, `markForCheck()` (and the `async` pipe), `setInput()`. It is stable since v20.2 and the default for new apps since v21.
- Signals make zoneless possible because the data itself reports changes and Angular knows which views read it.
- `NG0100` means a value changed after its template was checked (a backwards data flow or an impure binding); fix the data flow, do not defer the write.

## Interview Questions

### Junior (0–1 year)

**Q1. What is change detection in Angular?**
It is the process that keeps the DOM in sync with component state. During a run Angular walks the component tree from the root, evaluates each template binding, compares it with the value from the previous run (dirty checking) and updates the DOM only where a value changed. The two questions behind it are when a run starts (Zone.js used to decide; now notifications such as signal writes and events do) and which components are checked (all of them by default before v22, or only dirty ones with `OnPush`).

**Q2. What did Zone.js do for Angular?**
Zone.js patches the browser's async APIs (`setTimeout`, promises, `addEventListener`, XHR, `fetch`, ...) so it knows when any async callback finishes. Angular ran the app inside its zone (`NgZone`) and triggered a change detection run from the root whenever the zone became quiet. That is why plain fields updated in a timer or HTTP callback appeared on screen without any extra code. The cost was a run after every async event, relevant or not.

**Q3. What does `ChangeDetectionStrategy.OnPush` do, and when is an `OnPush` component checked?**
It tells Angular to skip the component and its subtree during a run unless something relevant happened: it received a new input reference from a template binding (compared with `Object.is`), an event was handled in it or its children, it was marked for check (`markForCheck()`, the `async` pipe), or a signal read in its template changed. It reduces the number of bindings checked per run, which matters on large pages. Since v22 it is the default for components that do not set a strategy.

**Q4. An `OnPush` child doesn't update after the parent pushes a new item into the array it passes as an input. Why?**
`push` mutates the same array, so the input's reference did not change and `Object.is(old, new)` is `true`: Angular sees no new input and skips the child. Create a new array (`[...tasks, newTask]` or `tasks.update(list => [...list, newTask])`) so the reference changes. Signals behave the same way, which is why both push you towards immutable updates.

**Q5. What is the `NG0100` error, and why do you only see it in development?**
`NG0100` (`ExpressionChangedAfterItHasBeenCheckedError`) means a binding's value changed after Angular had already checked it in the current run. In development mode Angular runs a second, read-only pass after each run to catch exactly that; production builds skip the pass for speed. In production the same bug shows up as a stale value on screen instead of an error, so the error is a warning about a real bug, not noise.

### Mid-level (2–4 years)

**Q6. What is the difference between `markForCheck()` and `detectChanges()`?**
`markForCheck()` only marks the view and its ancestors as dirty; the next scheduled run will check them. It is cheap and safe to call often, and the `async` pipe uses it. `detectChanges()` runs change detection on that view and its children immediately and synchronously, outside the normal schedule. Use `markForCheck()` (or better, a signal) when legacy code changes a plain field; reserve `detectChanges()` for tests or detached views, because scattered calls cause extra renders in the middle of other work.

**Q7. In a zoneless app, a component sets `this.tasks = result` inside an HTTP `subscribe` and the list never appears. Why, and how do you fix it?**
Without Zone.js nothing observes the HTTP callback, and assigning a plain field sends no notification, so no run is scheduled for that view. The fix is to make the change notify Angular: store the result in a signal (`this.tasks.set(result)`), convert the Observable with `toSignal`, bind it with the `async` pipe (which calls `markForCheck()`), or use `httpResource`. Calling `markForCheck()` after the assignment also works but is the legacy pattern.

**Q8. Why do signals make zoneless change detection possible?**
Zone.js only existed because Angular could not tell when data changed: plain fields do not report changes. A signal does. When a template reads a signal, Angular registers that view as a consumer; when the signal is written, it marks those consumers dirty and schedules a run that refreshes just them. So the scheduling question ("is a run needed?") and the targeting question ("which views?") are both answered by the data, and patching every browser API becomes unnecessary.

**Q9. What is zone pollution, and how do you deal with it in a Zone.js app?**
Zone pollution is change detection triggered by async work that changes nothing the UI shows: `mousemove` or `scroll` listeners, polling timers, `requestAnimationFrame` loops, or a charting library's internal timers. Each one causes a full run. You find it with the Angular DevTools profiler (many runs during idle activity) and fix it by starting that work with `NgZone.runOutsideAngular(...)`, re-entering with `NgZone.run(...)` only when the result must be shown. Going zoneless removes the problem at the root, because those events no longer schedule runs.

**Q10. A child component emits an output from `ngAfterViewInit` and the parent shows the value: you get `NG0100`. How do you fix it properly, and why is `setTimeout` a bad fix?**
The parent's template was checked before the child's `ngAfterViewInit` ran, so the emitted value changes an already-checked binding. Proper fixes remove the backwards flow: compute the value where the data lives (a `computed` in the parent or in a shared service), set it in the constructor or `ngOnInit`, or have both components read the same signal. `setTimeout` moves the write to a later task: the error disappears, but the user sees the old value and then the new one, an extra run happens, and the next developer inherits a hidden ordering dependency.

**Q11. Do the `async` pipe and RxJS still work in a zoneless app?**
Yes. The `async` pipe calls `markForCheck()` whenever its Observable emits, which is one of the notifications zoneless Angular listens to, so templates bound through it update. `toSignal` works because it writes a signal. What breaks is a manual `subscribe` that assigns plain fields, since nothing notifies Angular. Operators and services are unaffected; only the last step into the template has to notify.

### Senior (5+ years)

**Q12. How would you migrate a large Zone.js application to zoneless without a big-bang rewrite?**
Make the code zoneless-ready while Zone.js is still running, then flip the switch. First turn on `OnPush` feature by feature (or accept the v22 default and remove the generated `Eager` settings gradually), moving state to signals and using immutable updates, the `async` pipe or `toSignal`; components that render correctly under `OnPush` are almost always zoneless-ready. Search for `NgZone.onStable`, `onMicrotaskEmpty` and `isStable` and replace them with `afterNextRender` / `afterEveryRender`. Inventory third-party libraries that update component state in callbacks. Rewrite `fakeAsync` tests to `await fixture.whenStable()`. Add `PendingTasks` around async work that SSR must wait for. Then enable the zoneless provider (or remove `provideZoneChangeDetection()` on v21+), remove `zone.js` from both polyfill lists, and run the end-to-end suite, watching for views that stop updating. Recommendation: treat `OnPush`-compatibility as the migration and the provider switch as the last, small step, and add a lint or review rule that new components use signals so the backlog does not grow.

**Q13. A data-heavy dashboard feels sluggish: typing in a filter box takes 150 ms to show each character. How do you find and fix the cause?**
Profile before changing anything. The Angular DevTools profiler shows whether change detection is the slow part, how many runs each keystroke triggers and which components take the time; the Chrome Performance panel shows whether the cost is in scripting (change detection, filtering) or in layout and paint. Typical findings: every keystroke checks the whole tree because components use the eager strategy, templates call methods that filter or format large arrays on every run, a `@for` without a good `track` recreates rows, or third-party widgets cause zone pollution. Fixes, in order of payoff: make the heavy subtrees `OnPush` and signal-driven so only the filtered list re-renders, replace template method calls with `computed` values, debounce the filter input, track rows by id, and virtualize very long lists ([Performance optimization](../36-performance-optimization/notes.md)). Recommendation: measure per interaction (INP in the field, profiler runs locally) and fix the component that dominates the profile, rather than sprinkling `detectChanges()` or `runOutsideAngular` everywhere.

**Q14. After upgrading (or removing Zone.js), some screens stop updating, but only after certain actions and with no errors in the console. How do you debug it in production-like conditions?**
Silent staleness is the signature of a missing notification: a plain field written from a callback that Zone.js used to cover. Reproduce with a development build first, because zoneless `TestBed` and `provideCheckNoChangesConfig({ exhaustive: true, ... })` turn many of these into `ExpressionChangedAfterItHasBeenCheckedError` with the component name. Then search the affected feature for `subscribe(` blocks, `setTimeout`, `addEventListener`, `then(` and third-party callbacks that assign fields, plus components that mutate input arrays. Fix each by writing to a signal or using `toSignal` / the `async` pipe; avoid adding `detectChanges()` as a patch. Recommendation: run the exhaustive check in development and CI end-to-end tests after the migration, and add a lint rule against assigning component fields inside `subscribe`, so the class of bug is caught before users see it.

**Q15. A team starting a new app wants to keep Zone.js and the eager strategy because "it just works". What do you advise?**
Zone.js plus eager checking is forgiving: plain fields render, and third-party code that predates signals behaves. The price is paid later and at scale: a run after every async event, full-tree checks, extra startup JavaScript, and code that only works because of an invisible global mechanism, which makes the eventual migration harder. New Angular versions default to zoneless and `OnPush`, and new APIs (`resource`, `httpResource`, Signal Forms) are designed around signals, so a Zone.js codebase moves against the framework. The real cost of zoneless is discipline: every UI-visible state change must go through a signal, the `async` pipe or another notification, and some older libraries need adapters. Recommendation: start zoneless with `OnPush` and signals; if one library really needs Zone.js, isolate it behind a wrapper component that bridges its callbacks into signals rather than putting the whole app back on Zone.js.

> **Note:** Related questions answered elsewhere: [Signals](../06-signals/notes.md) (`signal`, `computed`, `effect` and how they track dependencies), [Lifecycle hooks and view queries](../07-lifecycle-and-view-queries/notes.md) (`ngAfterViewInit`, `afterNextRender`), [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (`toSignal`, unsubscribing), [Error handling and debugging](../31-error-handling-and-debugging/notes.md) (other `NGxxxx` errors and Angular DevTools), [Performance optimization](../36-performance-optimization/notes.md) (`@defer`, `track`, virtual scrolling).

## References

- [Angular: Zoneless](https://angular.dev/guide/zoneless)
- [Angular: Skipping component subtrees (OnPush)](https://angular.dev/best-practices/skipping-subtrees)
- [Angular: Resolving zone pollution](https://angular.dev/best-practices/zone-pollution)
- [Angular: Runtime performance overview](https://angular.dev/best-practices/runtime-performance)
- [Angular: NG0100 ExpressionChangedAfterItHasBeenChecked](https://angular.dev/errors/NG0100)
- [Angular API: ChangeDetectionStrategy](https://angular.dev/api/core/ChangeDetectionStrategy)
- [Angular API: ChangeDetectorRef](https://angular.dev/api/core/ChangeDetectorRef)
- [Angular: Signals](https://angular.dev/guide/signals)
- [Angular DevTools: Profiler](https://angular.dev/tools/devtools/profiler)
- [Zone.js on GitHub](https://github.com/angular/angular/tree/main/packages/zone.js)
- [Microsoft Learn: Data binding overview (WPF)](https://learn.microsoft.com/en-us/dotnet/desktop/wpf/data/)
- [MDN: Using microtasks in JavaScript](https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Microtask_guide)
