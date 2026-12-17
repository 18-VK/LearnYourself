# Signals and RxJS Together

> Angular · Topic 14 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Modern Angular has two reactive primitives. A **signal** ([Topic 6](../06-signals/notes.md)) is a value that is always there, read synchronously, and tracked by change detection. An **Observable** ([Topic 12](../12-rxjs-fundamentals/notes.md)) is a stream of values over time that can complete, fail and be cancelled. Real apps need both: `HttpClient`, the router and reactive forms speak Observables, while templates and `computed` speak signals. The `@angular/core/rxjs-interop` package converts between them. This note covers `toSignal` and `toObservable`, unsubscribing with `DestroyRef` and `takeUntilDestroyed`, how subscriptions leak memory and how to find the leak, and how to choose between a signal and an Observable. The .NET parallel is resource cleanup: a `Subscription` is an `IDisposable`, and `takeUntilDestroyed` plays the role of a `CancellationToken` that is cancelled when the component goes away.

## Two models side by side

| | Signal | Observable |
| --- | --- | --- |
| Has a current value | Always | Not necessarily (`BehaviorSubject` does, `HttpClient` doesn't until it responds) |
| Read | Synchronously: `count()` | Asynchronously: `subscribe` |
| Push or pull | Consumers pull the value when they read; Angular is notified when it changes | Producer pushes each value |
| Ends | Never | `complete` or `error` |
| Errors | No error channel (a `computed` can throw) | `error` notification ends the stream |
| Time-based operations | None | `debounceTime`, `throttleTime`, `delay` ... |
| Cancelling async work | Not built in | Unsubscribe (aborts `HttpClient` requests) |
| Change detection | Templates that read a signal are updated automatically | Needs the `async` pipe or a conversion to a signal |
| Cleanup | None needed for `signal`/`computed`; effects are destroyed with their component | Every `subscribe` needs an end |

The short version: **signals hold state; Observables model events and async work.** Converting at the boundary lets each do what it is good at.

## `toSignal`: Observable → signal

`toSignal` subscribes to an Observable and returns a read-only signal that holds its latest value.

```ts
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';

interface TaskResponse { id: string; title: string; status: string }
interface TaskListResponse { tasks: TaskResponse[]; page: number; pageSize: number; totalCount: number; totalPages: number }

@Component({
  selector: 'app-task-list',
  template: `
    <h2>{{ count() }} tasks</h2>
    @for (t of page()?.tasks ?? []; track t.id) { <p>{{ t.title }}</p> }
  `,
})
export class TaskList {
  private readonly http = inject(HttpClient);

  readonly page = toSignal(this.http.get<TaskListResponse>('/api/Task'));  // Signal<TaskListResponse | undefined>
  readonly count = computed(() => this.page()?.totalCount ?? 0);
}
```

Compared with the `async` pipe, the value is now an ordinary signal: `computed` can derive from it, the template reads it without `| async`, and several reads share **one** subscription (so one request).

### The type, and the initial value

An Observable may not have a value yet, so the signal needs something to return before the first emission:

| Call | Signal type | Value before the first emission |
| --- | --- | --- |
| `toSignal(obs$)` | `Signal<T \| undefined>` | `undefined` |
| `toSignal(obs$, { initialValue: null })` | `Signal<T \| null>` | `null` |
| `toSignal(obs$, { initialValue: emptyPage })` | `Signal<T>` | `emptyPage` |
| `toSignal(behaviorSubject$, { requireSync: true })` | `Signal<T>` | The value emitted synchronously on subscribe |

`requireSync: true` is for sources that emit during `subscribe`, such as a `BehaviorSubject` or a stream starting with `startWith`. If the source does not emit synchronously, `toSignal` throws:

```text
NG0601: `toSignal()` called with `requireSync` but `Observable` did not emit synchronously.
```

### Rules to know

- **It subscribes immediately**, when `toSignal` is called, not when the signal is first read. For an `HttpClient` call that means the request is sent when the component is created.
- **It needs an injection context**: a field initializer or the constructor of a component, directive or service. Called from `ngOnInit`, a click handler or a template method, it fails with `NG0203` (see below). Outside an injection context, pass `{ injector }` explicitly.
- **It unsubscribes automatically** when the component or service that created it is destroyed (it registers with that context's `DestroyRef`). `manualCleanup: true` turns that off, for sources that complete on their own.
- **Errors are thrown on read.** If the Observable errors, the next read of the signal throws that error, in the template or in a `computed`. Handle expected errors with `catchError` before `toSignal`.
- **Completion keeps the last value.** After `complete`, the signal keeps returning the last emitted value.
- **Call it once per stream.** Each call is a new subscription; calling it in a getter or method creates a new subscription (and request) every time.

These behaviours were checked by calling `toSignal` outside a component with `manualCleanup: true`:

```ts
import { toSignal } from '@angular/core/rxjs-interop';
import { Subject } from 'rxjs';

const source = new Subject<number>();
const value = toSignal(source, { manualCleanup: true });
console.log(value());                 // → undefined
source.next(1);
console.log(value());                 // → 1
source.error(new Error('HTTP 500'));
value();                              // throws Error: HTTP 500
```

## `toObservable`: signal → Observable

`toObservable` turns a signal into an Observable that emits when the signal changes. Use it when a signal must feed RxJS operators: the classic case is a search box whose text is a signal but whose requests need `debounceTime` and `switchMap`.

```ts
import { Component, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';

interface TaskResponse { id: string; title: string; status: string }

@Component({
  selector: 'app-task-search',
  template: `
    <input [value]="query()" (input)="query.set($any($event.target).value)" />
    @for (t of results(); track t.id) { <p>{{ t.title }}</p> }
  `,
})
export class TaskSearch {
  private readonly http = inject(HttpClient);
  readonly query = signal('');

  readonly results = toSignal(
    toObservable(this.query).pipe(                    // signal → Observable
      debounceTime(300),
      map((q) => q.trim()),
      distinctUntilChanged(),
      switchMap((q) => q.length < 2
        ? of([])
        : this.http.get<TaskResponse[]>('/api/Task/search', { params: { q } }).pipe(catchError(() => of([])))),
    ),
    { initialValue: [] as TaskResponse[] },           // Observable → signal
  );
}
```

The signal holds state, RxJS handles timing and cancellation, and the template reads a signal again. The operators are explained in [Topic 13](../13-rxjs-operators/notes.md); `api/Task/search` stands for your API's search endpoint.

How `toObservable` behaves:

- It uses an `effect` internally, so it also needs an injection context (or `{ injector }`).
- Values are emitted after the signal settles, not on every `set`. Three `set` calls in a row emit only the last value. That is fine for state ("what is the query now?") and wrong for events ("count every click"): model events as an Observable or `Subject` from the start.

For "signal changes → fetch data", Angular also offers `resource`, `rxResource` and `httpResource`, which handle loading and error states for you ([Topic 21](../21-resource-and-httpresource/notes.md)). The `toObservable` + `switchMap` + `toSignal` chain is still the way to go when you need debouncing or other operators.

Component outputs have their own pair of helpers in the same package: `outputFromObservable(obs$)` declares an output that emits whenever an Observable emits, and `outputToObservable(child.someOutput)` turns an output into an Observable ([Topic 5](../05-inputs-and-outputs/notes.md) covers `output()`).

## Unsubscribing: `DestroyRef` and `takeUntilDestroyed`

`toSignal`, the `async` pipe and `effect` clean up after themselves. A manual `subscribe` does not, and for a source that never completes (`interval`, `fromEvent`, `Router.events`, a Subject in a root service) it keeps running after the component is gone.

### `DestroyRef`

`DestroyRef` is an injectable handle on the lifetime of the current component, directive or injector. Register callbacks with `onDestroy`; it returns a function that unregisters the callback. Recent versions also have a `destroyed` property that tells you whether the owner is already gone (check the API page for your version).

```ts
import { DestroyRef, inject } from '@angular/core';

const destroyRef = inject(DestroyRef);
const unregister = destroyRef.onDestroy(() => console.log('cleaning up'));
```

Injected into a component, the callbacks run when the component is destroyed; injected into a service, when that service's injector is destroyed (for a `providedIn: 'root'` service, when the app is). It replaces `ngOnDestroy` for cleanup code that lives next to the code that needs it, and it works in plain functions such as a `useX()` helper called from a constructor ([Topic 7](../07-lifecycle-and-view-queries/notes.md) covers lifecycle hooks).

### `takeUntilDestroyed`

`takeUntilDestroyed` is an operator that completes the Observable when the `DestroyRef` fires. Completing the stream unsubscribes from the source, which runs its teardown.

```ts
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent, interval } from 'rxjs';

@Component({ selector: 'app-clock', template: `{{ seconds() }} s, {{ width() }} px` })
export class Clock implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  readonly seconds = signal(0);
  readonly width = signal(0);

  constructor() {
    // In the constructor (an injection context), no argument is needed
    interval(1000).pipe(takeUntilDestroyed()).subscribe((n) => this.seconds.set(n));
  }

  ngOnInit(): void {
    // Outside an injection context, pass the DestroyRef you injected earlier
    fromEvent(window, 'resize')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.width.set(window.innerWidth));
  }
}
```

Without the argument in `ngOnInit`, the call fails at runtime with:

```text
NG0203: takeUntilDestroyed() can only be used within an injection context such as a constructor, a factory function, a field initializer, or a function used with `runInInjectionContext`.
```

**Put `takeUntilDestroyed` last**, just before `subscribe`. It completes only the part of the pipeline above it; an operator placed after it, such as a `switchMap` to another long-lived source, keeps its own inner subscription alive. RxJS lint plugins have a `no-unsafe-takeuntil` rule that flags this for `takeUntil`.

### Patterns you will meet in older code

```ts
// Legacy 1: keep the Subscription and unsubscribe in ngOnDestroy
private sub?: Subscription;
ngOnInit() { this.sub = interval(1000).subscribe(...); }
ngOnDestroy() { this.sub?.unsubscribe(); }

// Legacy 2: a destroy$ Subject and takeUntil
private readonly destroy$ = new Subject<void>();
ngOnInit() { interval(1000).pipe(takeUntil(this.destroy$)).subscribe(...); }
ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }
```

Both work. `takeUntilDestroyed` is the same idea as the second pattern without the boilerplate, and it cannot be forgotten in `ngOnDestroy`. Migrate when you touch the file.

### The .NET picture

| Angular / RxJS | .NET |
| --- | --- |
| `Subscription` and `unsubscribe()` | `IDisposable` and `Dispose()` (Rx.NET's `Subscribe` returns one) |
| `DestroyRef.onDestroy(cb)` | `CancellationToken.Register(cb)`, or `IHostApplicationLifetime.ApplicationStopping` |
| `takeUntilDestroyed()` | Passing a token that is cancelled when the scope ends, like `HttpContext.RequestAborted` |
| Component destroyed | Blazor component `Dispose`, end of a DI scope |
| Forgotten subscription keeps a component alive | WPF view model doing `publisher.Changed += Handler` without `-=` |

The last row is the important one for a WPF developer: an RxJS leak is the classic .NET event-handler leak. The long-lived publisher holds a reference to the handler, the handler holds the subscriber, and the garbage collector cannot free it.

## Memory leaks

A subscription leaks when the **source lives longer than the subscriber**. The source keeps a reference to your callback, the callback captures `this` (the component), and the component keeps its DOM, its services' data and everything else it references.

| Source | Lifetime | Leaks without cleanup? |
| --- | --- | --- |
| `HttpClient` call | Completes after the response | No, but the callback still runs if the component was destroyed first; unsubscribing cancels the request |
| `interval`, `timer` with a period | Forever | Yes |
| `fromEvent(window, ...)`, `fromEvent(document, ...)` | As long as the page | Yes |
| `Router.events` | As long as the app | Yes |
| A `Subject`/`BehaviorSubject` in a root service | As long as the app | Yes |
| `valueChanges` of a form the component owns | As long as the form | Not usually (the form dies with the component), but clean up anyway |
| `async` pipe, `toSignal`, `effect` | — | No: Angular cleans up |

Symptoms in production: memory grows each time the user navigates to a page and back; handlers run several times per event (one per destroyed instance still subscribed); console logs or API calls come from pages the user has left.

To find a leak:

1. Open Chrome DevTools, **Memory** tab, and take a heap snapshot.
2. Navigate to the suspect page and away again, five or ten times, then take another snapshot.
3. Compare the snapshots, or search the second one for your component's class name or for `Detached` DOM elements. A count that grows with each visit is the leak.
4. Select one leaked instance and read its **Retainers** path: it usually ends at a `Subscriber` attached to a long-lived Subject, a timer or an event listener, which names the stream that was never cleaned up.

Angular DevTools shows the live component tree, which helps confirm that the component itself was destroyed ([Topic 31](../31-error-handling-and-debugging/notes.md)).

## Choosing a signal or an Observable

| Situation | Use | Why |
| --- | --- | --- |
| State the template reads (selected item, filters, form-free UI state) | `signal` | Always has a value; precise change detection |
| A value derived from other state | `computed` | Memoized, no subscriptions |
| An HTTP response shown in a template | `toSignal(http.get(...))` or `httpResource` ([Topic 21](../21-resource-and-httpresource/notes.md)) | One subscription, a signal for the template |
| User input that needs debounce or cancellation | Observable operators, converted with `toObservable`/`toSignal` | Signals have no notion of time |
| Events where every occurrence matters (clicks, socket messages) | Observable / `Subject` | Signals keep only the latest value |
| Several async sources coordinated (retry, race, ordered writes) | RxJS | `switchMap`, `concatMap`, `retry` ... |
| A stream from SignalR or a WebSocket | Observable in the service, latest state exposed as a signal | Events in, state out ([Topic 25](../25-signalr-real-time/notes.md)) |

Guidelines:

- Convert at the boundary, usually once, in a service or at the top of a component. Avoid chains that go signal → Observable → signal → Observable.
- Don't copy values between the two worlds with `effect` (`effect(() => this.subject.next(this.query()))`); that is what `toObservable` is for, and it handles cleanup.
- Don't use `toSignal` for fire-and-forget actions such as a POST on button click. A plain `subscribe` (or `firstValueFrom` in an `async` method) is clearer, and a write should not depend on whether a signal is read.

## Common Mistakes

- **Calling `toSignal` or `takeUntilDestroyed()` outside an injection context** (in `ngOnInit`, a handler, a template method): `NG0203`. Call them in a field initializer or constructor, or pass `{ injector }` / a `DestroyRef`.
- **Calling `toSignal` in a getter or method.** Every call is a new subscription and, for `HttpClient`, a new request.
- **Forgetting that `toSignal` without `initialValue` returns `T | undefined`.** Handle `undefined` in the template or provide an initial value.
- **Letting the source error.** The signal then throws on every read, which breaks the template. Use `catchError` first.
- **Placing `takeUntilDestroyed` before a `switchMap` to a long-lived source.** The inner subscription survives; put it last.
- **Using `toObservable` for events.** It emits only the settled value, so rapid `set` calls are merged.
- **Subscribing manually to infinite sources without cleanup.** `interval`, `fromEvent`, `Router.events` and service Subjects keep destroyed components in memory.

## Key Takeaways

- Signals hold state with a current value; Observables model events and async work over time. Use each for what it is good at and convert at the boundary.
- `toSignal` subscribes immediately, needs an injection context, unsubscribes on destroy, rethrows errors on read and keeps the last value after completion.
- `toSignal` returns `Signal<T | undefined>` unless you pass `initialValue` or `requireSync: true`.
- `toObservable` emits the settled value of a signal (consecutive `set` calls emit once) and needs an injection context.
- `DestroyRef.onDestroy` registers cleanup; `takeUntilDestroyed()` completes a stream when the component is destroyed. Pass the `DestroyRef` when outside an injection context, and put the operator last.
- A subscription leaks when its source outlives the subscriber, exactly like a .NET event handler that is never removed. Find it with heap snapshots and the retainers path.

## Interview Questions

### Junior (0–1 year)

**Q1. What does `toSignal` do, and why would you pass `initialValue`?**
It subscribes to an Observable and returns a read-only signal that always holds the latest emitted value; it unsubscribes automatically when the component or service that created it is destroyed. Until the Observable emits, the signal needs some value; by default that is `undefined`, so the type is `Signal<T | undefined>`. Passing `initialValue` (for example an empty list) gives the signal a real starting value and the type `Signal<T>`, so the template does not have to handle `undefined`.

**Q2. What does `takeUntilDestroyed` do?**
It is an RxJS operator from `@angular/core/rxjs-interop` that completes the Observable when the current component, directive or service is destroyed. Completing the stream unsubscribes from the source, so timers stop, event listeners are removed and pending HTTP requests are cancelled. It replaces the older `destroy$` Subject plus `takeUntil` pattern.

**Q3. Why do you need to unsubscribe, and from what?**
A subscription keeps a reference from the source to your callback, and through it to your component. If the source lives longer than the component (an `interval`, a `fromEvent` on `window`, `Router.events`, a Subject in a root service), the component cannot be garbage collected and its callback keeps running. `HttpClient` requests complete on their own, so they do not leak, but unsubscribing still cancels a request nobody needs. The `async` pipe and `toSignal` unsubscribe for you.

**Q4. In one sentence each, when do you use a signal and when an Observable?**
A signal for state: a value that always exists and that the template or `computed` reads, such as the selected task or the current filter. An Observable for events and async work over time: HTTP calls, keystrokes that need debouncing, socket messages, anything that needs cancellation, retry or ordering.

**Q5. What is `DestroyRef`?**
An injectable object that represents the lifetime of the current component, directive or injector. `onDestroy(callback)` registers cleanup code that runs when that owner is destroyed and returns a function to unregister it. It lets cleanup live next to the code that needs it instead of in `ngOnDestroy`, and it is what `toSignal` and `takeUntilDestroyed` use internally.

### Mid-level (2–4 years)

**Q6. A developer moved `interval(1000).pipe(takeUntilDestroyed()).subscribe(...)` from the constructor to `ngOnInit`, and now it throws `NG0203`. Why, and what are the fixes?**
Without an argument, `takeUntilDestroyed` injects the current `DestroyRef`, which only works in an injection context: a constructor, a field initializer or a factory function. `ngOnInit` runs later, outside that context. Fixes: move the subscription back to the constructor; or inject `DestroyRef` in a field (`private destroyRef = inject(DestroyRef)`) and pass it, `takeUntilDestroyed(this.destroyRef)`. The same applies to `toSignal` and `toObservable`, which accept an `injector` option instead.

**Q7. What happens to a signal created with `toSignal` when its Observable errors? When it completes?**
On error, the signal stores the error and throws it on the next read, so a template reading it throws and the error reaches Angular's `ErrorHandler`. On completion, it keeps returning the last value forever. So handle expected failures inside the stream, for example `catchError(() => of(fallback))` or by mapping to a `{ data, error }` state object, before calling `toSignal`.

**Q8. Build a search where the query is a signal and results are fetched with debounce and cancellation.**
Convert the signal with `toObservable(this.query)`, pipe it through `debounceTime(300)`, `distinctUntilChanged()` and `switchMap(q => this.http.get(...).pipe(catchError(() => of([]))))`, and convert the result back with `toSignal(..., { initialValue: [] })`. The signal is the state, RxJS adds the time-based behaviour signals lack, and the template reads `results()`. Both conversions are field initializers, so they run in an injection context and are cleaned up with the component.

**Q9. Why should `takeUntilDestroyed` be the last operator before `subscribe`?**
It completes the stream at the point where it sits. Operators after it are not affected: with `takeUntilDestroyed(), switchMap(() => interval(1000))`, completing the outer stream does not cancel the inner `interval` that `switchMap` already subscribed to, because `switchMap` waits for its active inner Observable to finish before completing. Placed last, it unsubscribes the whole chain. Lint rules such as `no-unsafe-takeuntil` enforce this for `takeUntil`.

**Q10. What is wrong with this code?**

```ts
get tasks() {
  return toSignal(this.http.get<TaskResponse[]>('/api/Task'));
}
```

Every read of `tasks` calls `toSignal` again: a new subscription and a new HTTP request each time the template is checked. It also runs outside an injection context once the constructor has finished, so it throws `NG0203` anyway. Create the signal once, as a field: `readonly tasks = toSignal(this.http.get<TaskResponse[]>('/api/Task'))`.

**Q11. How would you migrate a component that uses a `destroy$` Subject and `takeUntil`?**
Replace each `takeUntil(this.destroy$)` with `takeUntilDestroyed(this.destroyRef)` (or no argument if the subscription is in the constructor), delete the `destroy$` field and the `next()`/`complete()` calls in `ngOnDestroy`, and remove `ngOnDestroy` if nothing else is left. Check that the operator is still last in each pipe. Where a subscription only copies values into a field for the template, replace it with `toSignal` and delete the subscription altogether.

**Q12. A component calls `query.set('a')`, `query.set('ab')`, `query.set('abc')` in one handler, but a subscriber to `toObservable(query)` only sees `abc`. Is that a bug?**
No, it is by design. `toObservable` reads the signal from an `effect`, which runs after the signal has settled, so it emits the current value rather than every intermediate one. That is right for state, since only the latest query matters. If every occurrence matters (each click, each message), the source should be an Observable or a `Subject` from the start, not a signal.

### Senior (5+ years)

**Q13. Your team is starting a large Angular app. What guidelines would you write for signals vs RxJS?**
State lives in signals: component state, service state and derived values with `computed`, exposed read-only. RxJS is used where time and coordination matter: input debouncing, cancellation with `switchMap`, ordered writes with `concatMap`, retry policies, and socket or SignalR streams. Conversions happen at the boundary, once: services may keep Observables internally but expose signals (or resources) for state, and components convert user-input streams with `toObservable`/`toSignal` in field initializers. Manual `subscribe` is allowed only with `takeUntilDestroyed` last, enforced by lint, and `effect` is not used to copy data between the two worlds. Recommendation: "signals for state, RxJS for events and orchestration, one conversion at the edge", written into the style guide with lint rules, rather than banning either tool.

**Q14. Memory in a long-running admin app grows by tens of MB per hour, and some handlers fire several times per event. How do you find and fix the leak?**
Reproduce with a repeatable path (open the suspect page and leave, ten times), take heap snapshots before and after, and compare them: a component class whose instance count grows with each visit, or detached DOM trees, is the leak. The retainers path of one leaked instance usually ends at a `Subscriber` held by a root-service Subject, `Router.events`, a `fromEvent` on `window` or a timer. Handlers firing several times confirm it: each destroyed instance is still subscribed. Fix each subscription with `takeUntilDestroyed`, `toSignal` or the `async` pipe, and check for `shareReplay` with `refCount: false` on infinite sources and for third-party listeners registered without cleanup. Recommendation: fix the instances, then prevent recurrence with lint rules (no manual subscribe without cleanup), and a memory check of the main navigation paths in end-to-end tests or release testing.

**Q15. Should a shared service expose signals or Observables?**
It depends on what the consumer receives. State (current user, selected project, cached lookups) is best exposed as read-only signals: consumers read it synchronously, `computed` composes it, and nobody has to subscribe or clean up. Events and streams (notifications, "task saved" events, socket messages) are best exposed as Observables, because every occurrence matters, consumers may need operators, and signals would collapse rapid events into one value. Many services expose both: an Observable for events and a signal for the latest state derived from them. Avoid exposing writable signals or Subjects; expose `asReadonly()` and `asObservable()` and keep writes in methods. Recommendation: signals for state, Observables for events, both read-only, so the service's public API says which kind of thing each member is ([Topic 27](../27-state-management/notes.md) covers service-based state in depth).

> **Note:** Related questions answered elsewhere: [RxJS fundamentals](../12-rxjs-fundamentals/notes.md) (Subjects, cold vs hot, the `async` pipe), [RxJS operators](../13-rxjs-operators/notes.md) (flattening operators, `shareReplay`), [Signals](../06-signals/notes.md) (`signal`, `computed`, `effect`), [Data fetching with signals](../21-resource-and-httpresource/notes.md) (`resource`, `rxResource`, `httpResource`), [Lifecycle hooks and view queries](../07-lifecycle-and-view-queries/notes.md) (`ngOnDestroy` and other hooks).

## References

- [Angular: RxJS interop with Angular signals](https://angular.dev/ecosystem/rxjs-interop)
- [Angular: Unsubscribing with takeUntilDestroyed](https://angular.dev/ecosystem/rxjs-interop/take-until-destroyed)
- [Angular: Component output interop](https://angular.dev/ecosystem/rxjs-interop/output-interop)
- [Angular API: toSignal](https://angular.dev/api/core/rxjs-interop/toSignal)
- [Angular API: toObservable](https://angular.dev/api/core/rxjs-interop/toObservable)
- [Angular API: takeUntilDestroyed](https://angular.dev/api/core/rxjs-interop/takeUntilDestroyed)
- [Angular API: DestroyRef](https://angular.dev/api/core/DestroyRef)
- [Angular: NG0203 error](https://angular.dev/errors/NG0203)
- [Chrome DevTools: Fix memory problems](https://developer.chrome.com/docs/devtools/memory-problems)
- [Microsoft Learn: Cancellation in managed threads](https://learn.microsoft.com/en-us/dotnet/standard/threading/cancellation-in-managed-threads)
- [Microsoft Learn: Implement a Dispose method](https://learn.microsoft.com/en-us/dotnet/standard/garbage-collection/implementing-dispose)
