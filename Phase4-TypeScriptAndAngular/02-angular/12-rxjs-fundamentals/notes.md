# RxJS Fundamentals

> Angular · Topic 12 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

RxJS is a library for working with values that arrive over time: clicks, keystrokes, timer ticks, HTTP responses, WebSocket messages. It wraps each of these sources in one type, the **Observable**, so they can all be combined, filtered, cancelled and cleaned up with the same tools. Angular depends on it: `HttpClient` returns Observables, and so do the router's events, `ActivatedRoute` parameters and reactive forms' `valueChanges`. Signals ([Topic 6](../06-signals/notes.md)) now handle most component state, but RxJS is still the tool for event streams and async coordination. This note covers the building blocks: Observable, Observer and Subscription, the rules every Observable follows, cold vs hot Observables, the `Subject` family, and the `async` pipe. Operators such as `map` and `switchMap` are [Topic 13](../13-rxjs-operators/notes.md); combining RxJS with signals and unsubscribing safely are [Topic 14](../14-signals-and-rxjs-interop/notes.md).

> **Note:** The snippets that import only from `rxjs` (no `@angular/...` imports) are plain TypeScript. They also run in Node 24 (`node file.ts`) in a scratch folder outside the repo with `npm install rxjs` and `"type": "module"` in its `package.json` (some snippets use top-level `await`), which is a quick way to try them outside an Angular app. Angular projects list `rxjs` 7.x in `package.json`; check yours.

## Why RxJS exists: push vs pull

There are two ways for code to get values from a producer. In **pull**, the consumer asks for each value when it is ready (`foreach` over a list). In **push**, the producer sends values when they exist and the consumer reacts (an event handler). Combine that with "one value or many" and you get four shapes:

| | One value | Many values |
| --- | --- | --- |
| Pull, synchronous | A function call returning `T` | `Iterable<T>` (C#: `IEnumerable<T>`) |
| Pull, asynchronous | — | `AsyncIterable<T>` (C#: `IAsyncEnumerable<T>`) |
| Push, asynchronous | `Promise<T>` (C#: `Task<T>`) | `Observable<T>` (C#: `IObservable<T>`) |

A Promise covers "one value, later". The browser is full of "many values, later" (every keystroke in a search box, every message on a socket), and before RxJS each one had its own API: `addEventListener`, `setInterval`, `WebSocket.onmessage`. An Observable gives all of them the same shape, so one set of operators works for every source.

### The .NET picture

You may know Rx.NET (`System.Reactive`): RxJS is the JavaScript port of the same design, and most names match.

| Concept | RxJS | Rx.NET / .NET |
| --- | --- | --- |
| The stream | `Observable<T>` | `IObservable<T>` |
| The consumer | `Observer<T>` with `next`, `error`, `complete` | `IObserver<T>` with `OnNext`, `OnError`, `OnCompleted` |
| The handle you keep | `Subscription`, cancelled with `unsubscribe()` | `IDisposable`, cancelled with `Dispose()` |
| Operators | `pipe(map(...), filter(...))` | LINQ `Select`, `Where` on `IObservable<T>` |
| Pull-based async alternative | `for await` over an `AsyncIterable` | `await foreach` over `IAsyncEnumerable<T>` |

The key difference from `IAsyncEnumerable<T>` is who sets the pace. With `await foreach` the consumer pulls the next item when it is ready, so a slow consumer slows the producer down (backpressure for free) and cancellation is a `CancellationToken`. With an Observable the producer pushes whenever it likes, the consumer must keep up, and cancellation is unsubscribing.

## Observable, Observer and Subscription

### Creating an Observable

An Observable is a function that is run when someone subscribes. The constructor receives a `subscriber` and calls `next` for each value. The function it returns is the **teardown**: it runs when the subscription ends, and it is where you release what the producer holds.

```ts
import { Observable } from 'rxjs';

const ticks$ = new Observable<number>((subscriber) => {
  console.log('producer started');
  let n = 0;
  const id = setInterval(() => subscriber.next(n++), 100);
  return () => {
    clearInterval(id);                       // teardown: stop the timer
    console.log('teardown: interval cleared');
  };
});

console.log('before subscribe');
const sub = ticks$.subscribe({
  next: (v) => console.log('next', v),
  error: (e) => console.error('error', e),
  complete: () => console.log('complete'),
});
setTimeout(() => sub.unsubscribe(), 350);

// → before subscribe
// → producer started
// → next 0
// → next 1
// → next 2
// → teardown: interval cleared
```

Three things to see:

- **Lazy.** Nothing ran until `subscribe()`. An Observable you never subscribe to does nothing, just like a LINQ query you never enumerate. An `HttpClient` call you never subscribe to never sends a request.
- **Observer.** The object passed to `subscribe` is the Observer. Each callback is optional, and `subscribe(v => ...)` is shorthand for `{ next: v => ... }`.
- **Subscription.** `subscribe()` returns a `Subscription`. Calling `unsubscribe()` stops delivery and runs the teardown. It is the RxJS version of `IDisposable.Dispose()`.

The `$` suffix (`ticks$`) is a naming convention for variables that hold an Observable, not syntax.

In Angular you rarely write `new Observable` yourself. You get Observables from APIs and from creation functions:

| Creation function | Emits | Completes |
| --- | --- | --- |
| `of(1, 2, 3)` | Its arguments, synchronously | Yes, immediately |
| `from([10, 20])`, `from(promise)` | Each array item, or the promise's value | Yes |
| `fromEvent(button, 'click')` | Each DOM event | Never |
| `interval(1000)` | 0, 1, 2, ... every second | Never |
| `timer(500)` | `0` after 500 ms | Yes |
| `EMPTY` | Nothing | Yes, immediately |
| `throwError(() => new Error('x'))` | Nothing | Errors immediately |
| `defer(() => ...)` | Whatever the factory's Observable emits; the factory runs on each subscribe | Depends |

### The Observable contract

Every Observable follows the same rules, and the operators in [Topic 13](../13-rxjs-operators/notes.md) rely on them:

1. It calls `next` zero or more times.
2. Then, optionally, it calls **either** `error` **or** `complete`, once.
3. After `error` or `complete`, nothing else is delivered, and the teardown runs.

```ts
import { Observable } from 'rxjs';

const contract$ = new Observable<number>((s) => {
  s.next(1);
  s.next(2);
  s.complete();
  s.next(3);            // ignored: the Observable has completed
});
contract$.subscribe({ next: (v) => console.log('next', v), complete: () => console.log('complete') });
// → next 1
// → next 2
// → complete
```

Rule 2 has a consequence that surprises people: **an error ends the stream for good**. If a search box's stream errors once because one HTTP call failed, the search box stops working until the page reloads. Where to catch errors so that does not happen is covered in [Topic 13](../13-rxjs-operators/notes.md).

### Observables can be synchronous

A promise's `.then` callback always runs later, as a microtask. An Observable delivers values whenever its producer calls `next`, which can be during `subscribe()` itself:

```ts
import { of } from 'rxjs';

console.log('before');
of(1, 2).subscribe((v) => console.log('of', v));
Promise.resolve(3).then((v) => console.log('promise', v));
console.log('after');
// → before
// → of 1
// → of 2
// → after
// → promise 3
```

So "Observable" does not mean "asynchronous". `of`, `from([...])` and a `BehaviorSubject` emit synchronously; `HttpClient`, timers and events emit later.

## Observable vs Promise

| | Promise | Observable |
| --- | --- | --- |
| Starts work | Immediately, when created (eager) | On `subscribe()` (lazy) |
| Values | Exactly one (or a rejection) | Zero, one or many, then complete or error |
| Cancel | No built-in way (needs an `AbortSignal`) | `unsubscribe()`; `HttpClient` aborts the request |
| Delivery | Always asynchronous | Synchronous or asynchronous |
| Two consumers | Share one result | Each `subscribe` runs the producer again (if cold) |
| Composition | `then`, `Promise.all`, `async`/`await` | Operators in `pipe(...)` |

When you need a promise (to `await` inside an `async` function, or to pass to an API that expects one), convert with `firstValueFrom` or `lastValueFrom`. The older `toPromise()` method is deprecated.

```ts
import { EMPTY, firstValueFrom, interval, lastValueFrom, of } from 'rxjs';

console.log(await firstValueFrom(interval(10)));   // → 0  (unsubscribes after the first value)
console.log(await lastValueFrom(of(1, 2, 3)));     // → 3  (waits for complete)

try {
  await firstValueFrom(EMPTY);
} catch (e) {
  console.log((e as Error).name, (e as Error).message); // → EmptyError no elements in sequence
}
```

`lastValueFrom` on a stream that never completes (`interval`, `fromEvent`) never resolves. For an `HttpClient` call, which emits once and completes, both give the response body.

## Cold vs hot Observables

- A **cold** Observable creates its producer inside `subscribe`. Every subscriber gets its own producer and its own sequence of values. `HttpClient` calls, `of`, `interval` and `timer` are cold.
- A **hot** Observable listens to a producer that exists outside it and is shared. Subscribers see whatever happens while they are subscribed, and a late subscriber misses earlier values. DOM events, a WebSocket you opened once, and every `Subject` are hot.

```ts
import { Observable } from 'rxjs';

const cold$ = new Observable<number>((s) => {
  console.log('producer runs');            // in real code: the HTTP request is sent here
  s.next(Math.random());
  s.complete();
});
cold$.subscribe((v) => console.log('A got a number'));
cold$.subscribe((v) => console.log('B got a number'));
// → producer runs
// → A got a number
// → producer runs
// → B got a number
```

This is the most common RxJS bug in Angular apps: **every `subscribe` to an `HttpClient` Observable sends another request.**

```ts
import { Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';

interface TaskResponse { id: string; title: string; status: string }
interface TaskListResponse { tasks: TaskResponse[]; totalCount: number }

@Component({
  selector: 'app-task-list',
  imports: [AsyncPipe],
  template: `
    <!-- ❌ Two async pipes = two subscriptions = two GET requests -->
    <h2>{{ (tasks$ | async)?.totalCount }} tasks</h2>
    @for (t of (tasks$ | async)?.tasks ?? []; track t.id) { <p>{{ t.title }}</p> }
  `,
})
export class TaskList {
  private readonly http = inject(HttpClient);
  readonly tasks$ = this.http.get<TaskListResponse>('/api/Task');
}
```

```html
<!-- ✅ One subscription, reused through a template variable -->
@let page = tasks$ | async;
<h2>{{ page?.totalCount }} tasks</h2>
@for (t of page?.tasks ?? []; track t.id) { <p>{{ t.title }}</p> }
```

The other fixes are to share one subscription between consumers with `shareReplay` ([Topic 13](../13-rxjs-operators/notes.md)) or to convert the Observable to a signal once with `toSignal` ([Topic 14](../14-signals-and-rxjs-interop/notes.md)).

The C# parallel is a deferred LINQ query. `var q = db.Tasks.Where(...)` runs nothing; each `foreach` (or `ToList()`) runs the SQL again. Analyzers warn about "possible multiple enumeration" for this reason. A cold Observable has the same behaviour, and the fix has the same idea: run it once and keep the result.

## Subjects

A **Subject** is both an Observable (you can subscribe to it) and an Observer (you can call `next`, `error` and `complete` on it). It keeps a list of subscribers and forwards every value to all of them, so it is hot and **multicast**: one producer, many consumers. Use it to turn imperative code ("something happened") into a stream.

```ts
import { Subject } from 'rxjs';

const saved = new Subject<string>();
saved.subscribe((v) => console.log('A', v));
saved.next('first');
saved.subscribe((v) => console.log('B', v));   // B subscribes late
saved.next('second');
// → A first
// → A second
// → B second      (B missed 'first')
```

The variants differ in what a **late subscriber** receives:

| Type | Late subscriber receives | Typical use |
| --- | --- | --- |
| `Subject<T>` | Only values sent after it subscribes | Events: "task saved", "logout clicked" |
| `BehaviorSubject<T>(initial)` | The current value immediately, then new ones. Needs an initial value; `.value` reads it synchronously | State that always has a value: current user, selected filter |
| `ReplaySubject<T>(n)` | The last `n` values, then new ones (optional time window as a second argument) | "Last known value" when there is no sensible initial value |
| `AsyncSubject<T>` | Only the last value, and only after `complete()` | Rare; behaves like a promise |

```ts
import { AsyncSubject, BehaviorSubject, ReplaySubject } from 'rxjs';

const filter = new BehaviorSubject<number>(0);
filter.subscribe((v) => console.log('A', v));   // → A 0  (current value, immediately)
filter.next(1);                                  // → A 1
filter.subscribe((v) => console.log('B', v));   // → B 1  (current value, immediately)
console.log(filter.value);                       // → 1

const last2 = new ReplaySubject<number>(2);
last2.next(1); last2.next(2); last2.next(3);
last2.subscribe((v) => console.log('late', v)); // → late 2, late 3

const result = new AsyncSubject<number>();
result.subscribe((v) => console.log('async', v));
result.next(1); result.next(2);
result.complete();                               // → async 2
```

Rx.NET has the same four classes (`Subject<T>`, `BehaviorSubject<T>`, `ReplaySubject<T>`, `AsyncSubject<T>`) in `System.Reactive.Subjects`.

### Expose the Observable, keep the Subject private

Before signals, Angular services held state in a `BehaviorSubject`. You will meet this pattern in most existing codebases:

```ts
import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class SelectedProjectService {
  private readonly selected = new BehaviorSubject<string | null>(null);
  readonly selected$ = this.selected.asObservable();   // read-only view for consumers

  select(projectId: string): void {
    this.selected.next(projectId);                     // only the service can write
  }
}
```

`asObservable()` hides `next`, `error` and `complete`, so a component cannot push values or, worse, call `complete()` and silently end the stream for every other subscriber. It is the same idea as exposing `IReadOnlyList<T>` instead of `List<T>`. For new state, a private `signal` with a public `asReadonly()` view does the same job with less ceremony ([Topic 6](../06-signals/notes.md), [Topic 27](../27-state-management/notes.md)).

A Subject that has errored or completed is finished: a late subscriber to an errored Subject gets the error immediately, and `next` does nothing. Never let an exception reach `subject.error()` for a long-lived stream such as "notifications"; send failures as values instead.

## The `async` pipe

The `async` pipe subscribes to an Observable (or a promise) from the template and returns its latest value.

```ts
import { Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';

interface TaskResponse { id: string; title: string; status: string }

@Component({
  selector: 'app-task-detail',
  imports: [AsyncPipe],
  template: `
    @if (task$ | async; as task) {
      <h2>{{ task.title }}</h2>
      <p>Status: {{ task.status }}</p>
    } @else {
      <p>Loading...</p>
    }
  `,
})
export class TaskDetail {
  private readonly http = inject(HttpClient);
  readonly task$ = this.http.get<TaskResponse>('/api/Task/3f2b0c1e-0000-0000-0000-000000000001');
}
```

What it does for you:

- **Subscribes** when the view is created, and returns `null` until the first value arrives (so the type in the template is `T | null`).
- **Marks the component for check** on every new value, so it works with `OnPush` components ([Topic 35](../35-change-detection-and-zoneless/notes.md)).
- **Unsubscribes** when the component is destroyed. No cleanup code, no leak.
- **Switches** subscriptions if the expression starts returning a different Observable: it unsubscribes from the old one and subscribes to the new one.
- **Rethrows errors**, which then reach Angular's `ErrorHandler`. Handle expected errors in the stream with `catchError` ([Topic 13](../13-rxjs-operators/notes.md)) before they reach the template.

The "switches" rule is why you must not call a method that creates an Observable in a template: `{{ loadTasks() | async }}` returns a new Observable on every change detection run, so the pipe unsubscribes and resubscribes each time, sending a new request each time. Create the Observable once, in a field.

In new code, `toSignal` ([Topic 14](../14-signals-and-rxjs-interop/notes.md)) is often simpler than the `async` pipe: the template reads `task()` like any other signal, and `computed` can derive values from it. The `async` pipe remains common and correct.

## Subscribing in code

Sometimes you need `subscribe()` in a component or service, for example to react to `Router.events`. Then the cleanup is your job:

| Source | Ends on its own? | Needs cleanup? |
| --- | --- | --- |
| `HttpClient` call | Yes, after one response | Not for memory, but unsubscribing cancels a request the user no longer needs |
| `interval`, `fromEvent`, `Router.events` | Never | Yes, or it keeps running after the component is gone |
| A `Subject` in a root service | Only when the service completes it | Yes |
| `async` pipe, `toSignal` | — | No: Angular unsubscribes for you |

A subscription to a never-ending source holds a reference to your callback, and the callback holds `this` (the component). The component, its DOM and everything it references stay in memory: the same "event handler leak" as a WPF view model that does `publisher.Changed += Handler` and never `-=`. [Topic 14](../14-signals-and-rxjs-interop/notes.md) covers `takeUntilDestroyed` and `DestroyRef`, the standard way to clean up.

Avoid subscribing inside another subscription's callback (`params$.subscribe(p => http.get(...).subscribe(...))`). The inner subscriptions are not cancelled, can arrive out of order and leak. Flattening operators such as `switchMap` replace that pattern ([Topic 13](../13-rxjs-operators/notes.md)).

## Where Angular uses Observables

| API | Emits | Notes |
| --- | --- | --- |
| `HttpClient.get/post/...` | The response body once, then completes | Cold: one request per subscribe ([Topic 20](../20-httpclient/notes.md)) |
| `ActivatedRoute.paramMap`, `queryParamMap` | Route and query parameters whenever they change | Router input binding is often simpler ([Topic 15](../15-routing-and-lazy-loading/notes.md)) |
| `Router.events` | `NavigationStart`, `NavigationEnd`, ... | Never completes |
| `FormControl.valueChanges` | Each new form value | Never completes ([Topic 18](../18-reactive-forms/notes.md)) |
| `EventEmitter` (legacy `@Output()`) | Values passed to `emit()` | Extends `Subject`; `output()` replaces it ([Topic 5](../05-inputs-and-outputs/notes.md)) |

## Common Mistakes

- **Expecting an Observable to run without `subscribe`.** A `this.http.post(...)` with no subscriber (no `subscribe`, no `async` pipe, no `toSignal`) sends nothing.
- **Subscribing twice to an `HttpClient` Observable.** Two `async` pipes on `tasks$`, or a `subscribe` in a service and another in the component, send two requests.
- **Calling a method that returns an Observable from the template.** The `async` pipe resubscribes on every change detection run.
- **Nested `subscribe` calls.** Use a flattening operator instead; nested subscriptions are not cancelled and race each other.
- **Exposing a `Subject` publicly.** Any consumer can `next` or `complete` it. Expose `asObservable()`.
- **Letting an error terminate a long-lived stream.** After `error`, a Subject or stream is dead for every subscriber.
- **Forgetting cleanup for infinite sources.** `interval`, `fromEvent`, `Router.events` and service Subjects keep components alive after they are destroyed.
- **Using `lastValueFrom` on a stream that never completes.** The promise never settles.

## Key Takeaways

- An Observable is a lazy, push-based stream of zero or more values that ends with at most one `error` or `complete`. It is RxJS's `IObservable<T>`.
- `subscribe()` starts the work and returns a `Subscription`; `unsubscribe()` stops it and runs the teardown, like `Dispose()`.
- Cold Observables (such as `HttpClient` calls) run their producer once per subscriber; hot ones share one producer, and late subscribers miss earlier values.
- Observables can emit synchronously; promises never do.
- `Subject` multicasts; `BehaviorSubject` always has a current value; `ReplaySubject(n)` replays the last `n`; keep them private and expose `asObservable()`.
- The `async` pipe subscribes, triggers change detection and unsubscribes for you; give it a field, not a method call.
- `firstValueFrom` and `lastValueFrom` convert to a promise; `toPromise()` is deprecated.

## Interview Questions

### Junior (0–1 year)

**Q1. What is an Observable, and how is it different from a Promise?**
An Observable is a stream that can deliver zero, one or many values over time, then optionally complete or error. A Promise delivers exactly one value or one rejection. Observables are lazy (nothing runs until `subscribe`) while a promise starts its work when it is created; Observables can be cancelled with `unsubscribe()` (which aborts an `HttpClient` request), while a promise cannot; and Observables can emit synchronously, while `.then` callbacks always run later.

**Q2. What are the three callbacks of an Observer, and what rules does an Observable follow when calling them?**
`next(value)` for each value, `error(err)` when it fails, `complete()` when it finishes successfully. The contract: any number of `next` calls, then at most one `error` or one `complete`, and nothing after that. An error ends the stream; it does not continue with the next value.

**Q3. What does `subscribe()` return, and why should you keep it?**
A `Subscription`. Calling `unsubscribe()` on it stops delivery and runs the Observable's teardown logic (clearing a timer, removing an event listener, aborting a request). For sources that never complete, such as `interval` or `Router.events`, you must unsubscribe when the component is destroyed or it keeps running and leaks memory. It is the equivalent of the `IDisposable` that Rx.NET's `Subscribe` returns.

**Q4. What is a Subject? How is a `BehaviorSubject` different?**
A Subject is both an Observable and an Observer: code can call `next` on it, and every current subscriber receives the value (multicast). A plain `Subject` gives late subscribers nothing from the past. A `BehaviorSubject` requires an initial value, always holds a current value, gives it to each new subscriber immediately, and exposes it synchronously through `.value`. Use `Subject` for events and `BehaviorSubject` for state.

**Q5. What does the `async` pipe do?**
It subscribes to an Observable or promise from the template and returns the latest value (`null` before the first one). On each new value it marks the component for check, so it works with `OnPush`. When the component is destroyed it unsubscribes automatically, and if the expression starts returning a different Observable it switches to it. It saves you from writing `subscribe` and cleanup code in the component.

### Mid-level (2–4 years)

**Q6. What is the difference between cold and hot Observables? Why does this component send two GET requests?**

```html
<h2>{{ (tasks$ | async)?.totalCount }}</h2>
@for (t of (tasks$ | async)?.tasks ?? []; track t.id) { <p>{{ t.title }}</p> }
```

A cold Observable creates its producer per subscription, so each subscriber gets its own execution; a hot Observable shares one producer that exists independently, and late subscribers miss earlier values. `HttpClient` Observables are cold, and each `async` pipe is a separate subscription, so the request is sent twice. Fixes: subscribe once and reuse the value with `@let page = tasks$ | async;`, share the execution with `shareReplay({ bufferSize: 1, refCount: true })`, or convert once with `toSignal`.

**Q7. `BehaviorSubject` vs `ReplaySubject(1)`: when would you pick each?**
Both give a new subscriber the latest value. A `BehaviorSubject` needs an initial value, so it emits immediately even if nothing has happened yet, and you can read `.value` synchronously. A `ReplaySubject(1)` emits nothing until the first `next`, so subscribers wait for a real value; it has no `.value`. They also differ after completion: a late subscriber to a completed `BehaviorSubject` gets only `complete`, while a completed `ReplaySubject(1)` still replays its last value and then completes. Use `BehaviorSubject` when a sensible default exists (filter = "All"), `ReplaySubject(1)` when there is no honest default (the current user before the profile has loaded).

**Q8. Why do services expose `subject.asObservable()` instead of the Subject itself?**
To keep writes inside the service. A public Subject lets any component call `next` with an invalid value, or `complete()`/`error()`, which ends the stream for every subscriber in the app. `asObservable()` returns an Observable that forwards values but has no `next`, so the service stays the single writer and can validate changes. It is the same reason a C# class exposes `IReadOnlyList<T>` instead of its `List<T>` field.

**Q9. Is an Observable always asynchronous? Predict the output.**

```ts
console.log('A');
of(1).subscribe((v) => console.log('B', v));
Promise.resolve(2).then((v) => console.log('C', v));
console.log('D');
```

`A`, `B 1`, `D`, `C 2`. `of` calls `next` during `subscribe`, so `B 1` logs synchronously, before `D`. The promise handler is a microtask and runs after the synchronous code. Whether an Observable is sync or async depends on its producer: `of`, `from(array)` and `BehaviorSubject` are synchronous; `HttpClient`, timers and DOM events are asynchronous.

**Q10. How do you turn an Observable into a Promise, and what can go wrong?**
`firstValueFrom(obs$)` resolves with the first value and unsubscribes; `lastValueFrom(obs$)` waits for completion and resolves with the last value. Both reject with an `EmptyError` ("no elements in sequence") if the source completes without emitting, and `lastValueFrom` never settles for a stream that never completes, such as `valueChanges` or `interval`. `toPromise()` is deprecated because it resolved with `undefined` for empty streams. It is fine to use them for one-shot calls inside `async` code, such as an `HttpClient` request in a guard or an app initializer.

**Q11. How do `IObservable<T>` and `IAsyncEnumerable<T>` compare, and which one is RxJS closer to?**
RxJS is the JavaScript version of Rx.NET's `IObservable<T>`: push-based, the producer decides when values arrive, the consumer reacts in `next`, and cancellation is disposing the subscription. `IAsyncEnumerable<T>` is pull-based: `await foreach` asks for the next item only when the consumer is ready, so backpressure is built in, and cancellation flows through a `CancellationToken`. JavaScript's pull-based equivalent is the async iterator (`for await`). Observables fit UI events, which arrive whether or not you are ready; async enumerables fit reading a large result set at the consumer's pace.

**Q12. A teammate wrote `{{ getTasks() | async }}`, where `getTasks()` returns `this.http.get(...)`. What happens?**
Every change detection run calls `getTasks()`, which returns a new Observable. The `async` pipe sees a different reference, unsubscribes from the old one (cancelling its request) and subscribes to the new one, which sends another request. The result is a stream of requests, and the value may never settle on screen. Create the Observable once in a field (`readonly tasks$ = this.http.get(...)`) or use `toSignal`.

### Senior (5+ years)

**Q13. In a new Angular app built on signals, where would you still use RxJS, and where not?**
Signals are the better fit for state the template reads: they always have a current value, are read synchronously, and drive change detection precisely. RxJS is still the better fit for events over time and async coordination: debouncing input, cancelling stale requests with `switchMap`, retrying with backoff, merging WebSocket or SignalR messages, and combining several async sources. A `BehaviorSubject` service used only to hold state is now more code than a signal for no benefit. Recommendation: hold state in signals, use RxJS at the edges where values arrive over time (HTTP, sockets, user input streams), and convert once at the boundary with `toSignal` ([Topic 14](../14-signals-and-rxjs-interop/notes.md)) rather than mixing both styles inside one component.

**Q14. In production, the network tab shows the same `GET api/Task` request three times every time the task page opens. How do you find and fix the cause?**
This is almost always a cold Observable with several subscribers. Look for: more than one `async` pipe on the same field; a service method that subscribes for its own side effect and also returns the Observable to the caller; a parent and child component each calling the same service method; or a method call inside the template. In DevTools, the request's Initiator stack trace shows which `subscribe` triggered each request. Fix by having one owner of the request: subscribe once and pass the value down as an input, convert once with `toSignal`, or share the execution with `shareReplay({ bufferSize: 1, refCount: true })` in the service. Recommendation: make "one request, one owner" a code-review rule, and prefer a signal or resource in the service ([Topic 21](../21-resource-and-httpresource/notes.md)) so components read values instead of subscribing to requests.

**Q15. You are designing a notification service that receives messages over a WebSocket and that many components listen to. How do you design the stream?**
The socket is one shared producer, so the stream must be hot: one connection, many subscribers. Keep a private `Subject` (or `ReplaySubject(n)` if late subscribers need recent history) and expose `asObservable()`. Do not let transport failures reach `subject.error()`, because that kills the stream for every subscriber; reconnect inside the service and publish connection status as values (or a signal). Complete the stream only when the user logs out or the service is destroyed. Decide replay semantics explicitly: a "last N messages" buffer is useful for a notification list but wrong for one-off events such as "play a sound". Recommendation: one hot, never-erroring stream per message type, owned by a service that manages the connection; expose the latest state as signals for templates. The SignalR client specifics are in [Topic 25](../25-signalr-real-time/notes.md).

**Q16. An ASP.NET Core endpoint returns `IAsyncEnumerable<TaskResponse>`. Does the Angular `HttpClient` Observable emit one value per task?**
No. ASP.NET Core can stream the JSON array to the network as the enumerable produces items, but `HttpClient` emits one `next` with the whole parsed body after the response finishes, then completes. A multi-value Observable over HTTP needs a protocol that delivers separate messages: SignalR ([Topic 25](../25-signalr-real-time/notes.md)), Server-Sent Events wrapped in an Observable, or paging requests. Streaming on the server still helps memory use there, but the client sees one response. Recommendation: use `IAsyncEnumerable<T>` for server-side efficiency, but design the client around one response per request; when the UI really needs items as they are produced, use SignalR, not a long HTTP response.

> **Note:** Related questions answered elsewhere: [RxJS operators](../13-rxjs-operators/notes.md) (`switchMap` and the other flattening operators, `shareReplay`, `catchError` placement), [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (`toSignal`, `takeUntilDestroyed`, memory leaks), [Angular machine coding round](../../04-interview/02-angular-machine-coding/notes.md) (building a typeahead end to end).

## References

- [RxJS: Overview](https://rxjs.dev/guide/overview)
- [RxJS: Observable](https://rxjs.dev/guide/observable)
- [RxJS: Observer](https://rxjs.dev/guide/observer)
- [RxJS: Subscription](https://rxjs.dev/guide/subscription)
- [RxJS: Subject](https://rxjs.dev/guide/subject)
- [RxJS: Converting to Promises](https://rxjs.dev/deprecations/to-promise)
- [Angular: AsyncPipe](https://angular.dev/api/common/AsyncPipe)
- [Angular: RxJS interop](https://angular.dev/ecosystem/rxjs-interop)
- [Microsoft Learn: `IObservable<T>` interface](https://learn.microsoft.com/en-us/dotnet/api/system.iobservable-1)
- [Microsoft Learn: Generate and consume async streams](https://learn.microsoft.com/en-us/dotnet/csharp/asynchronous-programming/generate-consume-asynchronous-stream)
- [Rx.NET (dotnet/reactive) on GitHub](https://github.com/dotnet/reactive)
