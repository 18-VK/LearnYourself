# RxJS Operators

> Angular · Topic 13 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Operators are functions that take an Observable and return a new one: they transform, filter, combine, time, retry or share the values flowing through it. If you know LINQ, you already know the idea: `map` is `Select`, `filter` is `Where`. The difference is that LINQ pulls values that already exist, while RxJS operators react to values that arrive over time, so RxJS adds operators that LINQ never needed: what to do when a new search term arrives before the previous request has returned, how to wait for the user to stop typing, how to retry a failed request after a delay. This note covers the operators you will use in almost every Angular app: `map`, `filter`, `tap`; the four flattening operators `switchMap`, `mergeMap`, `concatMap` and `exhaustMap`; `debounceTime` and `distinctUntilChanged`; `combineLatest` and `forkJoin`; `catchError` and `retry`; and `shareReplay`. It builds on [RxJS fundamentals](../12-rxjs-fundamentals/notes.md).

> **Note:** As in Topic 12, snippets that import only from `rxjs` run in Node 24 in a scratch folder set up the same way. The outputs shown were produced that way.

## How `pipe` works

An operator such as `map(fn)` returns an `OperatorFunction<T, R>`: a function from `Observable<T>` to `Observable<R>`. `pipe` applies them left to right. Like a LINQ query, building the pipeline runs nothing; it runs when someone subscribes.

```ts
import { filter, map, of, tap } from 'rxjs';

of(1, 2, 3, 4)
  .pipe(
    filter((n) => n % 2 === 0),
    tap((n) => console.log('tap saw', n)),   // side effect, value passes through unchanged
    map((n) => n * 10),
  )
  .subscribe((v) => console.log('got', v));
// → tap saw 2
// → got 20
// → tap saw 4
// → got 40
```

Values flow through the whole pipeline one at a time, as they do through a chain of LINQ-to-objects operators: `2` reaches the subscriber before `4` is tested.

Because operators are plain functions, a custom operator is just a function that returns one (Q12 below). A `filter` with a type guard also narrows the type, which is how you pick one kind of router event: `filter((e): e is NavigationEnd => e instanceof NavigationEnd)`.

## RxJS operators next to LINQ

| RxJS | LINQ / Rx.NET | Notes |
| --- | --- | --- |
| `map` | `Select` | |
| `filter` | `Where` | |
| `tap` | Rx.NET `Do` (no LINQ equivalent) | Side effects only: logging, setting a loading flag |
| `take(n)`, `first()` | `Take(n)`, `First()` | They unsubscribe from the source when done |
| `reduce` | `Aggregate` | Emits once, when the source completes |
| `scan` | Rx.NET `Scan` | `reduce` that emits every running total |
| `startWith(x)` | `Prepend(x)` | |
| `toArray()` | `ToList()` | Waits for complete |
| `distinctUntilChanged` | Rx.NET `DistinctUntilChanged` | Drops a value equal to the previous one |
| `mergeMap` | `SelectMany` | Flattens inner Observables, runs them concurrently |
| `switchMap`, `concatMap`, `exhaustMap` | Rx.NET `Select(...).Switch()`, `Select(...).Concat()`; nothing for `exhaustMap` | Timing-aware flattening; no LINQ equivalent |
| `debounceTime` | Rx.NET `Throttle` (which debounces) | No LINQ equivalent |
| `forkJoin` | `Task.WhenAll` | |
| `combineLatest` | Rx.NET `CombineLatest` | |
| `catchError` | `try`/`catch`; Rx.NET `Catch` | |
| `retry` | A Polly retry policy; Rx.NET `Retry` | |
| `shareReplay` | Caching a `Lazy<Task<T>>`; Rx.NET `Replay(1).RefCount()` | |

## Flattening operators: `switchMap`, `mergeMap`, `concatMap`, `exhaustMap`

### The problem they solve

Often each value should start another async operation: a route parameter becomes an HTTP request, a click becomes a save. With `map` you get an Observable of Observables, and the first instinct is a nested `subscribe`:

```ts
// ❌ Nested subscribe: the inner requests are never cancelled, can finish out of order, and leak
this.route.paramMap.subscribe((params) => {
  this.http.get<TaskResponse>(`/api/Task/${params.get('id')}`).subscribe((task) => this.task.set(task));
});
```

A **flattening** operator subscribes to the inner Observable for you and forwards its values into the outer stream. All four do that. They differ in one decision: **what happens when a new outer value arrives while the previous inner Observable is still running?**

| Operator | When a new value arrives while the previous inner is running | Output order |
| --- | --- | --- |
| `switchMap` | Unsubscribes from the previous inner (cancels it) and starts the new one | Only the latest |
| `mergeMap` | Starts the new one alongside; all run concurrently (optional limit) | Completion order |
| `concatMap` | Queues it; starts it when the previous one completes | Input order |
| `exhaustMap` | Ignores it; the running one continues | Only those accepted |

With values `a`, `b`, `c` arriving at 0, 100 and 200 ms, and each inner operation taking 250 ms:

```text
input:        a(0)  b(100)  c(200)
switchMap:    C at 450                    a and b cancelled
mergeMap:     A at 250, B at 350, C at 450
concatMap:    A at 250, B at 500, C at 750
exhaustMap:   A at 250                    b and c arrived while a was running, so they were dropped
```

Each one has a scenario where it is the only correct choice.

### `switchMap`: typeahead search

The user types "an", then "ang". Only the results for the latest term matter. If the request for "an" is slow and returns after the one for "ang", showing it would be a bug. `switchMap` unsubscribes from the stale request, and unsubscribing from an `HttpClient` Observable aborts the HTTP request, so the browser cancels it too.

```ts
import { Component, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';

interface TaskResponse { id: string; title: string; status: string }

@Component({
  selector: 'app-task-search',
  template: `
    <input [value]="query()" (input)="query.set($any($event.target).value)" placeholder="Search tasks" />
    @for (t of results(); track t.id) { <p>{{ t.title }}</p> }
  `,
})
export class TaskSearch {
  private readonly http = inject(HttpClient);
  readonly query = signal('');

  readonly results = toSignal(
    toObservable(this.query).pipe(
      debounceTime(300),                  // wait for 300 ms of silence
      map((q) => q.trim()),
      distinctUntilChanged(),             // "ang" → "angu" → "ang" within the window sends nothing new
      switchMap((q) =>
        q.length < 2
          ? of([])
          : this.http.get<TaskResponse[]>('/api/Task/search', { params: { q } }).pipe(
              catchError(() => of([])),   // inside switchMap: one failed search doesn't end the stream
            ),
      ),
    ),
    { initialValue: [] as TaskResponse[] },
  );
}
```

The Task API has no search endpoint; `api/Task/search` stands for whatever your API exposes. `toObservable` and `toSignal` are covered in [Topic 14](../14-signals-and-rxjs-interop/notes.md). The cancellation is visible in a plain RxJS test, with a fake request that logs its teardown:

```ts
import { Observable, Subject, switchMap } from 'rxjs';

const fakeHttp = (q: string) => new Observable<string>((s) => {
  console.log('request start', q);
  const id = setTimeout(() => { s.next(`results for ${q}`); s.complete(); }, 200);
  return () => { clearTimeout(id); console.log('teardown', q); };
});

const terms = new Subject<string>();
terms.pipe(switchMap(fakeHttp)).subscribe((v) => console.log(v));
terms.next('an');
setTimeout(() => terms.next('ang'), 50);
// → request start an
// → teardown an          (cancelled when 'ang' arrived)
// → request start ang
// → results for ang
// → teardown ang         (normal teardown after complete)
```

On the server, an aborted request triggers `HttpContext.RequestAborted`. The Task API's actions take a `CancellationToken` parameter, which ASP.NET Core binds to that token, so EF Core stops the query too.

Use `switchMap` for **reads** where only the latest matters: search, loading details for the selected item, reloading when filters change. Do not use it for writes: cancelling a POST in the browser does not guarantee the server didn't process it.

### `mergeMap`: parallel uploads

The user drops five files. Each upload is independent, order doesn't matter, and none should be cancelled. `mergeMap` runs them concurrently; its second argument limits how many run at once.

```ts
import { from, mergeMap, type Observable } from 'rxjs';

// In a service that injects HttpClient as this.http; api/files stands for your upload endpoint
uploadAll(files: File[]): Observable<{ name: string }> {
  return from(files).pipe(
    mergeMap((file) => {
      const body = new FormData();
      body.append('file', file);
      return this.http.post<{ name: string }>('/api/files', body);
    }, 3),                                // at most 3 uploads in flight
  );
}
```

Without the limit, 200 files means 200 simultaneous requests: the browser queues most of them anyway (it opens a limited number of connections per host under HTTP/1.1), and a rate-limited API such as the Task API (10 requests per 5 seconds per client) answers most of them with 429. The C# equivalent is `Task.WhenAll` over the uploads with a `SemaphoreSlim` or `Parallel.ForEachAsync` with `MaxDegreeOfParallelism`. Upload progress events are in [Topic 20](../20-httpclient/notes.md).

### `concatMap`: ordered saves

A form autosaves each change with a PATCH. If two PATCHes run concurrently, the second can reach the server first, and the older value then overwrites the newer one. `concatMap` sends them one at a time, in order.

```ts
import { FormControl } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { concatMap, debounceTime } from 'rxjs';

// In a component: <input [formControl]="title" /> (reactive forms, Topic 18)
readonly title = new FormControl('', { nonNullable: true });

constructor() {
  this.title.valueChanges
    .pipe(
      debounceTime(500),
      concatMap((title) => this.http.patch(`/api/Task/${this.taskId}/Update`, { title })),
      takeUntilDestroyed(),               // Topic 14
    )
    .subscribe();
}
```

`PATCH api/Task/{id}/Update` with an `UpdateTaskRequest` body is the Task API's real update route. The C# equivalent is awaiting each save in a loop, or a `Channel<T>` with one reader. If the queue can grow faster than it drains, consider saving only the latest pending value instead (a `switchMap` on a debounced stream, accepting that the cancelled request may still have reached the server).

### `exhaustMap`: a login button clicked twice

The user double-clicks "Log in". Two `POST api/auth/login` requests would create two refresh tokens, and the second response would overwrite the first. `exhaustMap` ignores clicks while a login is in flight.

```ts
import { Subject, catchError, exhaustMap, of } from 'rxjs';

interface AuthResponse { accessToken: string; refreshToken: string; expiredAtUtc: string }

// In a component: <button type="button" (click)="loginClicks.next()">Log in</button>
readonly loginClicks = new Subject<void>();
readonly credentials = { email: '', password: '' };   // bound to the form fields

constructor() {
  this.loginClicks
    .pipe(
      exhaustMap(() =>
        this.http.post<AuthResponse>('/api/auth/login', this.credentials).pipe(
          catchError(() => of(null)),     // a failed login must not end the click stream
        ),
      ),
      takeUntilDestroyed(),
    )
    .subscribe((res) => console.log(res ? 'logged in' : 'login failed'));
}
```

Disabling the button while the request runs is still good UX, but `exhaustMap` also covers a fast double-click that lands before change detection disables it. Other uses: a "Refresh" button, a "Pay" button, infinite-scroll "load next page" triggers. The C# equivalent is an `if (_isRunning) return;` guard in the command handler, or a WPF `ICommand` whose `CanExecute` is false while it runs. Where to keep the tokens from the response is in [Topic 23](../23-authentication-and-authorization/notes.md).

### Choosing

| Scenario | Operator | Why |
| --- | --- | --- |
| Typeahead, "load details of the selected item", reload on filter change | `switchMap` | Only the latest result matters; stale requests are cancelled |
| Parallel uploads, deleting several items | `mergeMap` (with a limit) | Independent work; order doesn't matter |
| Autosave, a queue of writes that must stay in order | `concatMap` | Each request starts after the previous one finishes |
| Login, submit, pay, refresh buttons | `exhaustMap` | Ignore repeats while one is running |

## `debounceTime` and `distinctUntilChanged`

`debounceTime(ms)` emits a value only after `ms` milliseconds pass with no newer value: it waits for the user to stop typing. `distinctUntilChanged()` drops a value that is equal (`===`) to the previous emitted value. Together they turn keystrokes into "search terms worth sending":

```ts
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';

const typed = new Subject<string>();
typed.pipe(debounceTime(300), distinctUntilChanged()).subscribe((v) => console.log('search', v));

typed.next('a');                                  // t = 0
setTimeout(() => typed.next('an'), 50);           // t = 50
setTimeout(() => typed.next('ang'), 100);         // t = 100, then 300 ms of silence
setTimeout(() => typed.next('angu'), 500);        // t = 500
setTimeout(() => typed.next('ang'), 550);         // t = 550, then silence
// → search ang      (only once: the second 'ang' equals the previous emitted value)
```

For objects, pass a comparer: `distinctUntilChanged((a, b) => a.id === b.id)`. Related operators: `throttleTime` emits the first value and then ignores others for a period (good for scroll or resize handlers); `auditTime` emits the latest value at the end of each period.

## Combining streams: `combineLatest` and `forkJoin`

| Function | Emits | Completes | Use for |
| --- | --- | --- | --- |
| `combineLatest` | After every source has emitted once, then each time any source emits, with the latest value of each | When all complete | Inputs that change over time: filters + page number |
| `forkJoin` | Once, with the **last** value of each source, after all complete | Right after emitting | Several one-shot requests in parallel |
| `withLatestFrom` | When the main source emits, paired with the latest value of the others | With the main source | "On save, also read the current settings" |
| `merge` | Every value from every source, as it arrives | When all complete | Several event sources that mean the same thing |
| `zip` | Pairs the 1st of each, then the 2nd of each, ... | When any completes | Rare in UI code |

Both `combineLatest` and `forkJoin` accept an object, which keeps results named instead of positional:

```ts
import { BehaviorSubject, combineLatest, forkJoin, of, delay } from 'rxjs';

const status$ = new BehaviorSubject('Open');
const page$ = new BehaviorSubject(1);
combineLatest({ status: status$, page: page$ }).subscribe((f) => console.log(JSON.stringify(f)));
page$.next(2);
status$.next('Done');
// → {"status":"Open","page":1}
// → {"status":"Open","page":2}
// → {"status":"Done","page":2}

forkJoin({ user: of('aman').pipe(delay(20)), count: of(1, 2, 3) })
  .subscribe((r) => console.log(JSON.stringify(r)));
// → {"user":"aman","count":3}     (count: the last value of its source)
```

In a component, `combineLatest` of the filter streams followed by `switchMap` to the request is the classic "reload when any filter changes" pipeline; the Task API's `GET api/Task?status=&priority=&page=&pageSize=` takes exactly such a set of filters.

Pitfalls:

- `combineLatest` emits nothing until **every** source has emitted. A plain `Subject` that never emitted blocks it; seed it with `startWith(...)` or use a `BehaviorSubject`.
- `forkJoin` emits only when **every** source completes. `forkJoin` over `valueChanges` or `interval` never emits. A source that completes without emitting (such as `EMPTY`) makes `forkJoin` complete with no value at all.
- `forkJoin` fails fast: if one request errors, the whole result errors, and the other results are lost. To keep partial results, put `catchError(() => of(null))` on each source, the RxJS version of `Promise.allSettled`.

## Error handling: `catchError`, `retry`, `finalize`

`catchError((err) => ...)` replaces an errored stream with the Observable you return: `of(fallback)` for a default value, `EMPTY` to complete silently, or `throwError(() => err)` to rethrow (perhaps a mapped error).

Where you put it matters, because an error ends the stream ([Topic 12](../12-rxjs-fundamentals/notes.md)):

```ts
// ❌ catchError on the outer stream: the fallback is used once, then the whole stream completes.
//    After the first failed search, typing does nothing.
terms$.pipe(
  switchMap((q) => search(q)),
  catchError(() => of([])),
);

// ✅ catchError on the inner request: that one search fails, the outer stream keeps running.
terms$.pipe(
  switchMap((q) => search(q).pipe(catchError(() => of([])))),
);
```

Tested with a fake `search` that fails for the term `bad`, followed by the term `c`: the first version emits the fallback and then completes (`c` is never searched); the second emits the fallback and then the results for `c`.

`retry` resubscribes to the source after an error. For an `HttpClient` call that means sending the request again. Pass a config object to limit the attempts and wait between them:

```ts
import { retry, timer } from 'rxjs';

this.http.get<TaskListResponse>('/api/Task').pipe(
  retry({
    count: 3,                                            // at most 3 retries (4 attempts)
    delay: (_error, retryCount) => timer(2 ** retryCount * 500),  // 1 s, 2 s, 4 s
  }),
);
```

`delay` can be a number of milliseconds or a function that receives the error and the retry number and returns an Observable; the retry happens when that Observable emits, and if it errors, the error is passed on instead. Use that to retry only what is worth retrying: network failures and 502/503/504, not 400 or 404, and only idempotent requests (GET, PUT, DELETE), never a POST that creates something. Retrying in one interceptor for every request is covered in [Topic 22](../22-http-interceptors/notes.md).

`finalize(() => ...)` runs when the subscription ends for any reason (complete, error or unsubscribe), like a `finally` block. It is the right place to clear a loading flag.

## Sharing: `shareReplay` and `share`

A cold Observable runs once per subscriber ([Topic 12](../12-rxjs-fundamentals/notes.md)). To make several subscribers share one execution, and to give late subscribers the last value, use `shareReplay`:

```ts
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { shareReplay } from 'rxjs';

interface ProjectListResponse { projects: { id: string; name: string }[]; totalCount: number }

@Injectable({ providedIn: 'root' })
export class ProjectLookup {
  private readonly http = inject(HttpClient);

  // One request, however many dropdowns subscribe; late subscribers get the cached response.
  readonly projects$ = this.http.get<ProjectListResponse>('/api/Project').pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
}
```

How it behaves, checked with counters on the source:

| Situation | Result |
| --- | --- |
| Two subscribers while the request is in flight | One request |
| A subscriber arriving after the response | Gets the cached value, no new request |
| The source **errored** | Not cached: the next subscriber triggers a new request |
| `refCount: false` (the default) and the source never completes | The source keeps running after every subscriber has left, a leak for `interval` or socket streams |
| `refCount: true` | When the subscriber count drops to zero, the source is unsubscribed |

Always pass `{ bufferSize: 1, refCount: true }` unless you have a reason not to. For an HTTP call, which completes, the cached value stays forever either way, so there is no automatic expiry; to refresh, build a new Observable (or use a signal-based resource, [Topic 21](../21-resource-and-httpresource/notes.md)).

`share()` shares one execution among current subscribers but replays nothing; once the source completes, the next subscriber starts a new execution. Use it for hot-like streams such as a WebSocket where late subscribers should not get old messages.

## Common Mistakes

- **Nested `subscribe` instead of a flattening operator.** Inner subscriptions are never cancelled and race each other.
- **`mergeMap` for search.** A slow old response can arrive after a fast new one and overwrite it. Use `switchMap`.
- **`switchMap` for writes.** Cancelling a POST or PATCH in the browser does not undo it on the server; use `concatMap` or `exhaustMap`.
- **`catchError` on the outer stream.** The first error completes the whole stream. Catch inside the flattening operator.
- **`retry()` with no count or delay.** It retries forever, immediately, and hammers a server that is already failing.
- **Retrying non-idempotent requests.** A retried POST can create the item twice.
- **`forkJoin` over a stream that never completes.** It never emits.
- **`shareReplay(1)` on an infinite source.** The default `refCount: false` keeps it running after everyone unsubscribes.
- **Using `tap` for logic that should be in `map` or `subscribe`.** `tap` is for side effects that do not change the value.
- **Unbounded `mergeMap` over large lists.** Hundreds of concurrent requests hit rate limits (429) and browser connection limits.

## Key Takeaways

- Operators are functions from Observable to Observable, composed with `pipe`; nothing runs until subscribe, like a deferred LINQ query.
- `map`, `filter`, `take`, `reduce` and `mergeMap` correspond to LINQ's `Select`, `Where`, `Take`, `Aggregate` and `SelectMany`.
- The flattening operators differ only in what they do when a new value arrives during a running inner Observable: `switchMap` cancels, `mergeMap` runs in parallel, `concatMap` queues, `exhaustMap` ignores.
- Scenarios: typeahead → `switchMap`; parallel uploads → `mergeMap` with a limit; ordered saves → `concatMap`; double-clicked login → `exhaustMap`.
- `debounceTime` + `distinctUntilChanged` turn keystrokes into search terms.
- `combineLatest` for values that change over time; `forkJoin` for parallel one-shot requests (`Task.WhenAll`).
- Put `catchError` inside the inner Observable; retry with a count, a delay and only for idempotent, transient failures.
- `shareReplay({ bufferSize: 1, refCount: true })` shares one execution and caches the last value; errors are not cached.

## Interview Questions

### Junior (0–1 year)

**Q1. What is an RxJS operator, and what does `pipe` do?**
An operator is a function that takes an Observable and returns a new Observable that transforms the values in some way (`map`, `filter`, `debounceTime`...). It never modifies the source. `pipe(op1, op2, ...)` applies the operators in order and returns the final Observable. Nothing executes until someone subscribes, just as a LINQ query runs only when enumerated.

**Q2. What is the difference between `map` and `tap`?**
`map` transforms each value and passes the result downstream; it is LINQ's `Select`. `tap` runs a side effect (logging, setting a loading flag) and passes the original value through unchanged; whatever its callback returns is ignored. If you find yourself returning something from `tap`, you wanted `map`.

**Q3. Why use `debounceTime` and `distinctUntilChanged` on a search box?**
Without them, every keystroke sends a request. `debounceTime(300)` waits until the user has stopped typing for 300 ms and then emits only the latest term. `distinctUntilChanged()` then drops a term equal to the previous one, for example when the user types a character and deletes it again. Together they cut the requests from one per keystroke to one per pause.

**Q4. What is the difference between `forkJoin` and `combineLatest`?**
`forkJoin` waits for all sources to complete and emits once, with the last value of each: use it for several HTTP requests that run in parallel, like `Task.WhenAll`. `combineLatest` emits whenever any source emits (after each has emitted at least once), with the latest value of each: use it for values that keep changing, such as filters. `forkJoin` over a source that never completes, such as `valueChanges`, never emits.

**Q5. What must the function passed to `catchError` return?**
An Observable that replaces the failed stream: `of(defaultValue)` to continue with a fallback, `EMPTY` to complete without a value, or `throwError(() => error)` to pass an error on (possibly a different, mapped one). It receives the error (and the caught source Observable as a second argument). It cannot "resume" the original stream, because the error has already ended it.

### Mid-level (2–4 years)

**Q6. Explain `switchMap`, `mergeMap`, `concatMap` and `exhaustMap`, with a scenario for each.**
All four map each value to an inner Observable and flatten the results; they differ in what happens when a new value arrives while the previous inner one is still running. `switchMap` cancels the previous one: typeahead search, where only the latest term's results matter. `mergeMap` runs them in parallel: uploading several files at once, ideally with a concurrency limit. `concatMap` queues them and runs one at a time in order: autosaving edits, where an older PATCH must not overtake a newer one. `exhaustMap` ignores new values until the current one finishes: a login button clicked twice should send one request.

**Q7. In a typeahead built with `switchMap`, what happens to the HTTP request for the old term?**
`switchMap` unsubscribes from the previous inner Observable. `HttpClient` aborts the underlying request on unsubscribe, so the browser cancels it and it shows as cancelled in DevTools; its response, if any, is never delivered. The server may still have started the work; in ASP.NET Core the abort fires `HttpContext.RequestAborted`, which flows into a `CancellationToken` action parameter and can stop an EF Core query, as in the Task API's controllers. With `mergeMap` instead, both requests complete and whichever finishes last wins, which can show results for an old term.

**Q8. Where should `catchError` go in a typeahead pipeline, and why?**
Inside the flattening operator, on the request: `switchMap(q => search(q).pipe(catchError(() => of([]))))`. An error ends the Observable it reaches. If `catchError` sits on the outer stream, the inner error first terminates the outer `switchMap` stream; `catchError` swaps in its fallback, emits it once and completes, so the search box stops responding after the first failure. Catching on the inner Observable turns the failed request into a value, and the outer stream keeps listening to keystrokes.

**Q9. What do `bufferSize` and `refCount` mean in `shareReplay`?**
`bufferSize` is how many of the latest values are replayed to late subscribers (usually 1). `refCount: true` unsubscribes from the source when the last subscriber leaves; `refCount: false`, the default, keeps the source subscription alive forever. For an HTTP request, which completes, the difference is small. For an infinite source (`interval`, a socket stream, `Router.events`) the default leaks: the source keeps running with no subscribers. Errors are not replayed; the next subscriber resubscribes to the source. So `shareReplay({ bufferSize: 1, refCount: true })` is the safe default.

**Q10. How would you retry a failed request with exponential backoff, and which requests would you not retry?**
`retry({ count: 3, delay: (error, retryCount) => ... })`, where `delay` returns `timer(2 ** retryCount * 500)` for transient errors and `throwError(() => error)` for errors that will not get better, so they pass straight through. Retry network failures (status 0) and 502, 503 and 504; respect a `Retry-After` header on 429. Do not retry 4xx validation or authorization errors, and do not retry non-idempotent requests such as a POST that creates a task, because the first attempt may have succeeded on the server even though the response was lost.

**Q11. Rewrite this without nested subscriptions.**

```ts
this.route.paramMap.subscribe((p) => {
  this.http.get<TaskResponse>(`/api/Task/${p.get('id')}`).subscribe((t) => this.task.set(t));
});
```

```ts
this.route.paramMap
  .pipe(
    map((p) => p.get('id')!),
    switchMap((id) => this.http.get<TaskResponse>(`/api/Task/${id}`)),
    takeUntilDestroyed(this.destroyRef),
  )
  .subscribe((t) => this.task.set(t));
```

`switchMap` cancels the request for the previous id when the user navigates from one task to another (the router reuses the component), so a slow old response cannot overwrite the new one, and `takeUntilDestroyed` ends everything when the component is destroyed. Simpler still: bind the id as an input and load with a resource ([Topic 15](../15-routing-and-lazy-loading/notes.md), [Topic 21](../21-resource-and-httpresource/notes.md)).

**Q12. How do you write a custom operator?**
Write a function that returns an `OperatorFunction<T, R>`. The simplest way composes existing operators: `const filterNullish = <T>() => filter((v: T | null | undefined): v is T => v != null);`. For several operators, return `pipe(op1, op2)` (the standalone `pipe` function from `rxjs`). Writing `(source) => new Observable(...)` by hand is rarely needed, and if you do, you must forward errors and completion and return the inner subscription as teardown.

### Senior (5+ years)

**Q13. You are designing autosave for a long task description. Compare `switchMap`, `concatMap` and `exhaustMap` for the save step.**
`exhaustMap` is wrong: edits made during a save are dropped, so the last change can be lost. `switchMap` cancels the client side of an in-flight save, but the server may still apply it; two saves can then race on the server, and the user sees "saved" for a request whose response they never received. `concatMap` keeps saves ordered and never drops one, but if the user types faster than the server responds, a queue of stale intermediate saves builds up. A practical design: debounce, then `concatMap`, and make each save send the latest full value (not a diff), so a queued save is cheap and always correct; show "saving / saved / failed" from the stream; and on the server, guard against lost updates with a version or concurrency token if two tabs can edit the same task. Recommendation: `debounceTime` + `concatMap` with idempotent full-value saves, plus a server-side concurrency check for multi-user edits.

**Q14. Users report that the task search sometimes shows results that don't match what they typed. How do you debug and fix it?**
This is a race: responses for older terms arriving after newer ones. Reproduce it with DevTools network throttling and fast typing, and look at the order of requests and responses in the network panel. Typical causes: `mergeMap` (or a nested `subscribe` per keystroke) instead of `switchMap`, a `switchMap` placed after a `shareReplay` or a cache that bypasses cancellation, or results written to shared state from several places. Fix with `debounceTime` → `distinctUntilChanged` → `switchMap` with `catchError` inside, and render results only from that one stream. Also check the server: with cancellation in place, the API should honour the request's `CancellationToken` so abandoned searches stop using database time. Recommendation: make "reads keyed by user input use `switchMap`" a review rule, and add a test with a fake service that responds out of order.

**Q15. A dashboard loads six independent widgets with `forkJoin`. When one API is slow or fails, the whole page is blank. How would you restructure it?**
`forkJoin` waits for the slowest source and fails as soon as any source fails, so one widget decides the fate of all six. Give each widget its own stream (or its own resource) with its own loading and error state, so widgets render as their data arrives and fail individually. If some widgets really need to render together, keep `forkJoin` only for that group and wrap each source in `catchError(() => of(null))` to get `allSettled`-like behaviour. Add a timeout per request so a hung call ends in an error state rather than a spinner forever. Recommendation: independent streams per widget by default; `forkJoin` only for data that is meaningless without the rest, and never without per-source error handling.

**Q16. A user selects 200 files to attach to tasks. The API is rate-limited to 10 requests per 5 seconds per client. Design the upload pipeline.**
Use `from(files).pipe(mergeMap(upload, n))` with a small concurrency limit, because unbounded `mergeMap` sends 200 requests at once and most come back as 429. The Task API's limiter is a token bucket keyed on the `X-ClientId` header, so all requests from one client share 10 tokens per 5 seconds; a concurrency of 2–3 plus a retry that waits on 429 (`retry` with a `delay` that honours `Retry-After`, or a fixed back-off) keeps the pipeline inside the limit. Track per-file status (queued, uploading with progress, done, failed) so a failure affects one file, allow cancelling the whole batch by unsubscribing, and offer "retry failed" rather than restarting all 200. For very large batches, ask whether the API should accept multiple files per request or a direct-to-storage upload. Recommendation: bounded `mergeMap`, 429-aware retry, per-file state, and agree the batch design with the API team instead of fighting the rate limiter.

> **Note:** Related questions answered elsewhere: [RxJS fundamentals](../12-rxjs-fundamentals/notes.md) (cold vs hot, Subjects, the `async` pipe), [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (`toSignal`, `toObservable`, `takeUntilDestroyed`), [HTTP interceptors](../22-http-interceptors/notes.md) (retrying every request in one place), [Angular machine coding round](../../04-interview/02-angular-machine-coding/notes.md) (building a typeahead component end to end).

## References

- [RxJS: Operators](https://rxjs.dev/guide/operators)
- [RxJS API: switchMap](https://rxjs.dev/api/operators/switchMap)
- [RxJS API: mergeMap](https://rxjs.dev/api/operators/mergeMap)
- [RxJS API: concatMap](https://rxjs.dev/api/operators/concatMap)
- [RxJS API: exhaustMap](https://rxjs.dev/api/operators/exhaustMap)
- [RxJS API: combineLatest](https://rxjs.dev/api/index/function/combineLatest)
- [RxJS API: forkJoin](https://rxjs.dev/api/index/function/forkJoin)
- [RxJS API: catchError](https://rxjs.dev/api/operators/catchError)
- [RxJS API: retry](https://rxjs.dev/api/operators/retry)
- [RxJS API: shareReplay](https://rxjs.dev/api/operators/shareReplay)
- [Angular: RxJS interop](https://angular.dev/ecosystem/rxjs-interop)
- [Microsoft Learn: Language-Integrated Query (LINQ)](https://learn.microsoft.com/en-us/dotnet/csharp/linq/)
- [Microsoft Learn: Cancellation in managed threads](https://learn.microsoft.com/en-us/dotnet/standard/threading/cancellation-in-managed-threads)
