# Data Fetching with Signals: `resource`, `rxResource` and `httpResource`

> Angular · Topic 21 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **resource** turns asynchronous data into signals. You give it a reactive `params` computation and a loader; it runs the loader whenever the params change, cancels the previous load, and exposes the result as `value()`, together with `status()`, `isLoading()` and `error()`. That replaces the hand-written "loading flag, error flag, subscribe, unsubscribe, ignore stale responses" code around every [HttpClient](../20-httpclient/notes.md) call. Angular has three flavours: `resource` for any Promise-based loader, `rxResource` for an Observable loader, and `httpResource` for `HttpClient` requests described by a URL or request object. This note covers all three, the loading, error and reload states, why resources are for reads and not writes, and how they fit with the Task API.

## Stability and naming

All three were introduced as experimental and later marked stable. Names were checked on angular.dev:

| API | Import from | Introduced | Stable (API reference) |
| --- | --- | --- | --- |
| `resource` | `@angular/core` | Experimental in v19 | Since v22.0 |
| `rxResource` | `@angular/core/rxjs-interop` | Experimental in v19 | Since v22.0 |
| `httpResource` | `@angular/common/http` | Experimental since v19.2 | Since v22.0 |

The option names changed during the experimental phase. In v20 and later, the reactive input is `params` (it was `request`), and `rxResource`'s loader is `stream` (it was `loader`). If you meet `request:` in a resource, that code was written for v19. On a version where these APIs are still experimental, pin the Angular version and expect changes on upgrade.

## The problem resources solve

Without a resource, a list that refetches when a filter changes needs all of this:

```ts
protected readonly status = signal('');
protected readonly tasks = signal<TaskListResponse | null>(null);
protected readonly loading = signal(false);
protected readonly error = signal<string | null>(null);
// ...plus: refetch whenever status changes, cancel the previous request,
// ignore a slow old response that arrives after a newer one, unsubscribe on destroy.
```

The RxJS answer is `toObservable(status).pipe(switchMap(...))` ([Topic 14](../14-signals-and-rxjs-interop/notes.md)). A resource packages that pattern: params in, a stream of states out, with the "latest params win" cancellation built in.

## `resource`: any async loader

```ts
import { Component, input, resource } from '@angular/core';

@Component({
  selector: 'app-task-detail',
  templateUrl: './task-detail.html',
})
export class TaskDetail {
  readonly taskId = input.required<string>();      // e.g. bound from the route (Topic 15)

  protected readonly task = resource({
    params: () => ({ id: this.taskId() }),
    loader: async ({ params, abortSignal }) => {
      const res = await fetch(`/api/Task/${params.id}`, { signal: abortSignal });
      if (!res.ok) throw new Error(`Loading the task failed with ${res.status}`);
      return (await res.json()) as TaskResponse;
    },
  });
}
```

- **`params`** is a reactive computation, like `computed`. Every signal it reads becomes a dependency; when one changes, the loader runs again with the new params.
- **`loader`** receives `{ params, abortSignal, previous }` and returns a Promise. When params change mid-load, the `abortSignal` fires, so `fetch` cancels the old request.
- **If `params` returns `undefined`**, the loader does not run and the status becomes `'idle'`. Use that for "nothing selected yet".
- **`defaultValue`** sets what `value()` returns before data arrives, instead of `undefined`.

This example uses `fetch` to show `abortSignal`, but raw `fetch` **bypasses `HttpClient`'s interceptors**, so it would not send the Task API's auth or `X-ClientId` headers. For HTTP, use `httpResource` or `rxResource` over `HttpClient`; keep `resource` for other async sources such as IndexedDB or a Promise-based SDK.

## The `ResourceRef` API

| Member | Meaning |
| --- | --- |
| `value()` | The latest value, or the default value (`undefined` unless `defaultValue` is set). **Throws** if read while `status()` is `'error'` |
| `hasValue()` | `true` when a value is present; also a type guard that strips `undefined` |
| `error()` | The error from the last load, or `undefined` |
| `isLoading()` | `true` while the loader runs (`'loading'` or `'reloading'`) |
| `status()` | One of the statuses below |
| `reload()` | Runs the loader again with the same params |
| `set(v)` / `update(fn)` | Change the value locally, without loading; the status becomes `'local'` |
| `snapshot()` | The status plus the value or error, as one signal |

| `status()` | Meaning |
| --- | --- |
| `'idle'` | `params` returned `undefined`; nothing to load |
| `'loading'` | Loading because params changed; the previous value is gone |
| `'reloading'` | Loading because `reload()` was called; the previous value is still shown |
| `'resolved'` | The loader finished successfully |
| `'error'` | The loader threw or rejected |
| `'local'` | The value was set locally with `set` or `update` |

The template checks `hasValue()` before reading `value()`, which is required, not just tidy, because `value()` throws in the error state:

```html
<!-- task-detail.html -->
@if (task.hasValue()) {
  <h2>{{ task.value().title }}</h2>
  <p>{{ task.value().status }} · due {{ task.value().dueDate | date }}</p>
} @else if (task.error()) {
  <p role="alert">Could not load the task.</p>
  <button type="button" (click)="task.reload()">Try again</button>
} @else if (task.isLoading()) {
  <p>Loading…</p>
}
```

The `date` pipe needs `DatePipe` in the component's `imports` ([Pipes](../10-pipes/notes.md)).

## `rxResource`: reuse an Observable service

If you already have typed services that return Observables, such as `TaskApi` from [HttpClient](../20-httpclient/notes.md), `rxResource` plugs them in. The loader option is called `stream`:

```ts
import { inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';

export class TaskDetail {
  private readonly api = inject(TaskApi);
  readonly taskId = input.required<string>();

  protected readonly task = rxResource({
    params: () => this.taskId(),
    stream: ({ params: id }) => this.api.get(id),     // GET api/Task/{id} through HttpClient
  });
}
```

When params change, the resource unsubscribes from the previous Observable, which cancels the HTTP request. Because the Observable can emit more than once, `rxResource` also fits sources that keep producing values, such as a SignalR stream wrapped in an Observable ([Topic 25](../25-signalr-real-time/notes.md)): each emission updates `value()`.

## `httpResource`: `HttpClient` as a signal

`httpResource` takes a function that returns a URL or a request object and gives back an `HttpResourceRef`. The request goes through `HttpClient`, so interceptors run. It starts eagerly, as soon as the resource is created (unlike an `HttpClient` Observable, which waits for a subscriber), and cancels a pending request when the URL or request changes.

```ts
import { Component, signal } from '@angular/core';
import { httpResource } from '@angular/common/http';

@Component({ selector: 'app-task-list', templateUrl: './task-list.html' })
export class TaskList {
  protected readonly status = signal<TaskStatus | ''>('');
  protected readonly page = signal(1);

  // GET api/Task?status=Todo&page=1&pageSize=20 → TaskListResponse
  protected readonly tasks = httpResource<TaskListResponse>(() => ({
    url: '/api/Task',
    params: toParams({ status: this.status() || undefined, page: this.page(), pageSize: 20 }),
  }));

  // GET api/Task/{id} only when a task is selected; undefined means "idle"
  protected readonly selectedId = signal<string | null>(null);
  protected readonly selected = httpResource<TaskResponse>(() => {
    const id = this.selectedId();
    return id ? `/api/Task/${id}` : undefined;
  });
}
```

`toParams` is the helper from [HttpClient](../20-httpclient/notes.md) that skips empty filters; the request object accepts `HttpParams` or a plain object without `undefined` values. Changing `status` or `page` (from a [template-driven filter bar](../17-template-driven-forms/notes.md), say) refetches automatically.

What `httpResource` adds on top of a plain resource:

| Feature | How |
| --- | --- |
| Request object | `url`, `method`, `params`, `headers`, `body`, `context`, `reportProgress`, `withCredentials`, `timeout`, and fetch options such as `keepalive` and `priority` |
| Response metadata | `headers()`, `statusCode()` and `progress()` signals |
| Other body types | `httpResource.text(...)`, `httpResource.blob(...)`, `httpResource.arrayBuffer(...)`; the default is JSON |
| Runtime validation | `parse: schema.parse` (for example a Zod schema); the result type of `parse` becomes the value type ([Runtime validation](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md)) |
| Defaults | `defaultValue: { tasks: [], page: 1, pageSize: 20, totalCount: 0, totalPages: 0 }` removes `undefined` from the value type |

Like any resource, it needs an injection context: create it in a field initializer or constructor, or pass `{ injector }`.

### Keeping the old page while the next one loads

When params change, the status is `'loading'` and the old value is gone, so a paged table flickers to "Loading…" on every page change. `linkedSignal` ([Topic 6](../06-signals/notes.md)) can keep the last good value:

```ts
import { linkedSignal } from '@angular/core';

protected readonly shown = linkedSignal<TaskListResponse | undefined, TaskListResponse | undefined>({
  source: () => (this.tasks.hasValue() ? this.tasks.value() : undefined),
  computation: (next, previous) => next ?? previous?.value,   // keep the old page until the new one arrives
});
```

The template renders `shown()` and adds a small "Updating…" marker while `tasks.isLoading()`. The resource guide shows the same idea as a reusable helper built on `resourceFromSnapshots`, which is marked experimental.

## Reads only: write with `HttpClient`

`httpResource` is for reading. The docs advise against using it for mutations such as `POST` or `PUT`: a resource re-runs whenever its params change and can be cancelled at any time, which is the wrong behaviour for "create this task exactly once". Send writes with `HttpClient`, then bring the resource up to date:

```ts
import { firstValueFrom } from 'rxjs';

private readonly api = inject(TaskApi);

protected async markDone(task: TaskResponse): Promise<void> {
  const updated = await firstValueFrom(this.api.updateStatus(task.id, 'Done'));  // PATCH api/Task/{id}/status

  // Option 1: refetch the current page (status 'reloading', old rows stay visible)
  this.tasks.reload();

  // Option 2: patch the local value without a request (status 'local')
  // this.tasks.update((list) =>
  //   list && { ...list, tasks: list.tasks.map((t) => (t.id === updated.id ? updated : t)) });
}
```

Refetching is simpler and always correct; local updates save a request and feel instant but can drift from the server (another user's change, a sort order that the new status affects). Each `reload()` also costs a token from the Task API's rate limiter.

## Errors

`error()` holds what the loader threw. For `httpResource` and for an `rxResource` over `HttpClient`, that is the `HttpErrorResponse`, so the `describe(err)` helper from [HttpClient](../20-httpclient/notes.md) works:

```ts
import { computed } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';

protected readonly errorText = computed(() => {
  const err = this.tasks.error();
  return err instanceof HttpErrorResponse ? describe(err) : err ? 'Something went wrong.' : null;
});
```

Resources do not retry. Offer a "Try again" button that calls `reload()`, or retry idempotent `GET`s centrally in an [interceptor](../22-http-interceptors/notes.md). A `401` should be handled by the token-refresh interceptor ([Topic 23](../23-authentication-and-authorization/notes.md)), not by each resource.

## Choosing a data-fetching style

| Style | Use when |
| --- | --- |
| `httpResource` | Reading over HTTP into a signal, with params from other signals (inputs, filters, route params) |
| `rxResource` | You already have Observable services, or need RxJS operators in the loader, or the source emits many values |
| `resource` | The source is Promise-based and not HTTP (IndexedDB, an SDK) |
| `toSignal(http.get(...))` | A one-off read with no params that change ([Topic 14](../14-signals-and-rxjs-interop/notes.md)) |
| `HttpClient` + `subscribe` | Writes (`POST`, `PATCH`, `DELETE`), and flows that need full RxJS control |

There is no direct .NET parallel. The closest is a Blazor component that loads data in `OnParametersSetAsync` and tracks its own loading and error flags; a resource is that pattern built into the framework, with cancellation.

## Common Mistakes

- **Reading `value()` without `hasValue()`.** In the error state `value()` throws, and the template breaks.
- **Using `httpResource` for a `POST`.** It can re-send or cancel the write whenever a signal changes. Use `HttpClient`.
- **Using `resource` with raw `fetch` for your API.** Interceptors do not run, so auth and `X-ClientId` headers are missing.
- **Creating a resource inside a method or `effect`.** It needs an injection context and should be created once; drive it with signals instead of re-creating it.
- **Building params with `undefined` values.** The request object's `params` type does not accept them; skip empty filters.
- **Copying v19 code.** `request:` and `rxResource`'s `loader:` were renamed to `params:` and `stream:` in v20.
- **Binding a search box straight into an `httpResource`.** Every keystroke sends a request (the old one is cancelled, but it was still sent); debounce the input signal first.

## Key Takeaways

- A resource maps reactive `params` to async data and exposes `value()`, `status()`, `isLoading()`, `error()` and `reload()` as signals.
- When params change, the previous load is cancelled (`abortSignal` or unsubscribe); `params` returning `undefined` means `'idle'`.
- `resource` takes a Promise loader, `rxResource` an Observable `stream`, `httpResource` a URL or request object and runs through `HttpClient` and its interceptors.
- Guard `value()` with `hasValue()`; it throws in the `'error'` state.
- Resources are for reads; write with `HttpClient`, then `reload()` or `update()` the resource.
- Experimental when introduced (v19, `httpResource` in v19.2), stable since v22.0; check the status for your version.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a resource in Angular, and what problem does it solve?**
It is an object that loads asynchronous data and exposes it as signals: the value, the status, a loading flag and the error. It reloads automatically when the signals its `params` read change, and it cancels the previous load. It replaces the manual loading and error flags, subscriptions and stale-response checks around each HTTP call.

**Q2. How do you load a task by id with `httpResource`?**
Create it in a field initializer with a function that returns the URL: `task = httpResource<TaskResponse>(() => '/api/Task/' + this.taskId())`. When `taskId` changes, it refetches. In the template, check `task.hasValue()` before reading `task.value()`, and show `task.error()` and `task.isLoading()` states.

**Q3. What statuses can a resource have?**
`'idle'` (params are `undefined`), `'loading'` (params changed), `'reloading'` (after `reload()`), `'resolved'` (success), `'error'` and `'local'` (value set with `set` or `update`). `isLoading()` is true for both loading statuses.

**Q4. Why should you call `hasValue()` before `value()`?**
Because `value()` throws when the resource is in the error state, and is `undefined` before the first value arrives. `hasValue()` returns `false` in both cases and narrows the type so `value()` is no longer `T | undefined`.

**Q5. How do you refetch a resource?**
Change a signal that its `params` (or URL function) reads, which triggers a new load automatically, or call `reload()` to load again with the same params, for example after a save or from a "Try again" button.

### Mid-level (2–4 years)

**Q6. What is the difference between `resource`, `rxResource` and `httpResource`?**
`resource` takes a Promise-returning `loader` and an `abortSignal` for cancellation; it suits non-HTTP sources. `rxResource` (from `@angular/core/rxjs-interop`) takes an Observable-returning `stream`, which fits existing Observable services and sources that emit many values. `httpResource` (from `@angular/common/http`) takes a URL or request object and runs through `HttpClient`, so interceptors apply, and it adds `headers()`, `statusCode()` and `progress()`.

**Q7. How is `httpResource` different from `toSignal(this.http.get(url))`?**
`toSignal` subscribes once to one request; if the URL depends on a signal, you have to build `toObservable(...).pipe(switchMap(...))` yourself. `httpResource` re-runs whenever the signals in its request function change, cancels the outdated request, and gives you status, error and `reload()` without extra code.

**Q8. Why should you not use `httpResource` for `POST` requests?**
A resource's request runs whenever its dependencies change and can be cancelled when they change again, which suits idempotent reads. A write must happen exactly once, when the user asks for it. Send writes with `HttpClient` and then `reload()` or `update()` the affected resources.

**Q9. How do resources avoid race conditions between slow and fast responses?**
When params change, the resource cancels the in-flight load: `resource` aborts its `abortSignal`, `rxResource` unsubscribes, `httpResource` cancels the HTTP request. A late response from an old request can therefore never overwrite the value for the newer params, which is the same guarantee `switchMap` gives.

**Q10. When does a resource go `'idle'`, and how do you use that?**
When `params` (or `httpResource`'s function) returns `undefined`: the loader does not run. Use it for dependent data such as "load the selected task once something is selected": return the URL when `selectedId()` is set and `undefined` otherwise.

**Q11. A paged table flashes "Loading…" every time the user changes page. Why, and how do you fix it?**
Changing `page` changes the params, which puts the resource in `'loading'` and drops the previous value. Keep the last good value with a `linkedSignal` whose computation falls back to the previous value, render that, and show a small busy marker while `isLoading()`. `reload()` already keeps the old value (`'reloading'`).

### Senior (5+ years)

**Q12. Your team wants to replace all `HttpClient` subscriptions with resources. What do you recommend?**
Resources are a good fit for reads that depend on signals: route parameters, filters, selected items. They are not a replacement for writes, for complex RxJS orchestration (polling with backoff, merging several streams), or for shared caches. Move reads to `httpResource` (or `rxResource` over existing services) as components are touched, keep writes on `HttpClient`, and keep shared, cross-component data in a signal-based service or store ([State management](../27-state-management/notes.md)). Check that the APIs are stable in your version first. Recommendation: resources for component-level reads, `HttpClient` for writes, a service or store for shared state.

**Q13. A search box bound to an `httpResource` triggers the API's `429` responses. What is happening, and how do you fix it?**
Every keystroke changes the signal, so the resource sends a new request and cancels the previous one; the cancelled requests were still sent, and the Task API's limiter allows 10 requests per 5 seconds per client. Debounce the input before it reaches the resource (for example `toSignal(toObservable(query).pipe(debounceTime(300), distinctUntilChanged()))`), return `undefined` for queries that are too short, and make sure the `X-ClientId` interceptor is in place so users do not share the `anonymous` bucket. Recommendation: debounce and gate the params signal, never the resource itself.

**Q14. Several components show the same project data, and each one has its own `httpResource`. Users see the API called five times on one screen. How do you design it?**
A resource belongs to the injector that created it, so each component instance loads its own copy. Move the resource into a service provided at the right level (root, or a route's providers), expose `asReadonly()` views and methods that write through `HttpClient` and then `reload()`, and let components read from the service. For larger apps a store with explicit invalidation is clearer. Recommendation: one owner per piece of server data, shared through DI, with explicit reloads after writes.

**Q15. In production, a detail page sometimes shows an error state with no network request in the browser's network tab. How do you debug it?**
An error without a request means the load failed before sending: the URL function threw (for example reading a property of `undefined`), a `parse` function rejected the response shape (then the request is visible, so check closely), an interceptor threw synchronously, or the component read `value()` in the error state and the thrown error came from the template. Log `error()` with the params, check `status()` transitions in Angular DevTools, and reproduce with the same route parameters. Recommendation: guard every `value()` read with `hasValue()`, keep URL functions trivial (return `undefined` for missing inputs), and report resource errors with their params to your error tracking.

> **Note:** Related questions answered elsewhere: [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (`toSignal`, `toObservable`, `takeUntilDestroyed`), [HttpClient](../20-httpclient/notes.md) (Observables, errors, the Task API's error shapes), [HTTP interceptors](../22-http-interceptors/notes.md) (retries and headers for every request), [SSR, hydration and prerendering](../37-ssr-hydration-prerendering/notes.md) (reusing server-fetched data with `TransferState`).

## References

- [Angular: Async reactivity with resources](https://angular.dev/guide/signals/resource)
- [Angular: Reactive data fetching with `httpResource`](https://angular.dev/guide/http/http-resource)
- [Angular API: `resource`](https://angular.dev/api/core/resource)
- [Angular API: `rxResource`](https://angular.dev/api/core/rxjs-interop/rxResource)
- [Angular API: `httpResource`](https://angular.dev/api/common/http/httpResource)
- [Angular API: `HttpResourceRef`](https://angular.dev/api/common/http/HttpResourceRef)
- [MDN: `AbortSignal`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal)
