# HttpClient

> Angular · Topic 20 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

`HttpClient` is Angular's service for calling HTTP APIs. It wraps the browser's `fetch` or `XMLHttpRequest`, serialises JSON bodies, parses JSON responses, turns non-2xx statuses into typed errors, and runs every request through a pipeline of [interceptors](../22-http-interceptors/notes.md). Its methods return RxJS Observables, which is the main difference from .NET's `HttpClient`. This note covers setting it up (`provideHttpClient`, `withFetch` and the newer defaults), a typed service for the Task API with `get`, `post`, `put`/`patch` and `delete`, `HttpParams` and headers, reading the full response, `HttpErrorResponse` and every error shape the Task API sends, and uploading files with `FormData` and progress events.

## Compared with .NET's `HttpClient`

| .NET | Angular |
| --- | --- |
| `HttpClient` from `IHttpClientFactory` | `HttpClient` from DI: `inject(HttpClient)` |
| A typed client: `services.AddHttpClient<TaskApi>(...)` | A service: `@Injectable({ providedIn: 'root' }) class TaskApi` |
| `GetFromJsonAsync<T>()`, `PostAsJsonAsync()` | `get<T>()`, `post<T>()` (JSON is the default) |
| Returns a `Task<T>` that has already started | Returns a cold `Observable<T>`: nothing is sent until you subscribe |
| `EnsureSuccessStatusCode()` throws `HttpRequestException` | Any non-2xx status becomes an error notification with an `HttpErrorResponse`, automatically |
| `CancellationToken` | Unsubscribing aborts the request |
| `DelegatingHandler` | [Interceptors](../22-http-interceptors/notes.md) |
| `MultipartFormDataContent` | `FormData` |

The Phase 2 notes on [HttpClient](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/7.ASP_HttpClientClassNMore.md) cover the .NET side.

## Setting it up

Configuration happens in `app.config.ts`, the composition root of a standalone app ([Topic 1](../01-overview-cli-and-project-structure/notes.md)):

```ts
import { ApplicationConfig } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withInterceptors([/* Topic 22 */])),
  ],
};
```

`provideHttpClient(...features)` registers `HttpClient` and takes feature functions such as `withInterceptors`. Two defaults changed across recent versions, so check the setup guide for yours:

| Question | Up to v21 | v22 docs |
| --- | --- | --- |
| Which browser API sends requests? | `XMLHttpRequest`; add `withFetch()` to use `fetch` | `fetch`; `withFetch()` is deprecated, add `withXhr()` to use `XMLHttpRequest` |
| Must you call `provideHttpClient()`? | Yes (the v21 setup guide says so) | No: the current guide says `HttpClient` is injectable by default from v21; call it to add features |
| Upload progress events | Yes with XHR, no with `withFetch()` | No with the default `fetch`; add `withXhr()` |

`fetch` is the modern API and the recommended backend for server-side rendering, but it cannot report **upload** progress. That is the one common reason to choose `XMLHttpRequest`.

## A typed service for the Task API

The Task API's controllers use `[Route("api/[controller]")]`, so the routes are `api/Task`, `api/Project` and `api/Auth` (ASP.NET Core matches routes case-insensitively). ASP.NET Core writes JSON in camelCase, `Guid` and `DateTimeOffset` values arrive as strings, and the enums are sent as their names. TypeScript interfaces for the task DTOs:

```ts
export type TaskStatus = 'Todo' | 'InProgress' | 'Done';
export type Priority = 'Low' | 'Medium' | 'High';

export interface TaskResponse {          // TaskResponse.cs
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  dueDate: string;                       // DateTimeOffset → ISO 8601 string, not a Date
}

export interface TaskListResponse {      // TaskListResponse.cs
  tasks: TaskResponse[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface CreateTaskRequest {     // CreateTaskRequest.cs
  title: string;
  description: string;
  projectId: string;
  dueDate: string;                       // DateOnly → 'yyyy-MM-dd'
  priority?: Priority;                   // the API defaults to Medium
}

export type UpdateTaskRequest = Partial<Pick<TaskResponse, 'title' | 'description' | 'status' | 'priority' | 'dueDate'>>;

export interface TaskFilter {            // TaskFilterRequest.cs, bound from the query string
  status?: TaskStatus;
  priority?: Priority;
  dueDate?: string;
  page?: number;
  pageSize?: number;
}
```

The C# response properties are all nullable (`Guid?`, `string?`), so a literal translation would make every field `| null`. The interfaces record what the API sends for a saved task; [Runtime validation](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md) shows how to check that, and [OpenAPI-generated clients](../26-openapi-generated-clients/notes.md) how to generate the types instead of writing them.

The service, one method per endpoint:

```ts
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class TaskApi {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/Task';        // same origin through the dev proxy (Topic 24)

  get(id: string): Observable<TaskResponse> {
    return this.http.get<TaskResponse>(`${this.base}/${id}`);
  }

  list(filter: TaskFilter = {}): Observable<TaskListResponse> {
    return this.http.get<TaskListResponse>(this.base, { params: toParams(filter) });
  }

  create(body: CreateTaskRequest): Observable<TaskResponse> {
    return this.http.post<TaskResponse>(this.base, body);       // 201 Created
  }

  updateStatus(id: string, status: TaskStatus): Observable<TaskResponse> {
    return this.http.patch<TaskResponse>(`${this.base}/${id}/status`, { status });
  }

  update(id: string, changes: UpdateTaskRequest): Observable<TaskResponse> {
    return this.http.patch<TaskResponse>(`${this.base}/${id}/Update`, changes);
  }

  delete(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);        // 204 No Content
  }
}
```

| Method | Request | Task API action |
| --- | --- | --- |
| `get(id)` | `GET api/Task/{id}` | `TaskController.GetById` |
| `list(filter)` | `GET api/Task?status=Todo&page=1` | `TaskController.Filter` |
| `create(body)` | `POST api/Task` | `TaskController.Create` |
| `updateStatus(id, s)` | `PATCH api/Task/{id}/status` | `TaskController.UpdateStatus` |
| `update(id, changes)` | `PATCH api/Task/{id}/Update` | `TaskController.Update` |
| `delete(id)` | `DELETE api/Task/{id}` | `TaskController.DeleteById` |

The Task API has no `PUT` endpoint; its updates are partial, so they use `PATCH`. `http.put<T>(url, body)` has the same shape as `post` and `patch`. Use `PUT` when the client sends the complete resource to replace it, and `PATCH` for a partial change (see [REST and HTTP basics](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/2.RestAPI_N_HTTPBasics.md)).

When the body is a plain object, `HttpClient` serialises it to JSON and sets `Content-Type: application/json`. The `<T>` on `get<T>` is only a compile-time assertion: no check happens at runtime, and `dueDate` stays a string.

## Observables: lazy, cold and single-valued

An `HttpClient` Observable describes a request; it does not send one until something subscribes.

```ts
this.api.delete(id);                              // ❌ nothing is sent
this.api.delete(id).subscribe();                  // ✅ DELETE api/Task/{id}

const task$ = this.api.get(id);
task$.subscribe(render);                          // GET #1
task$.subscribe(log);                             // GET #2: every subscription is a new request
```

| Behaviour | Consequence |
| --- | --- |
| Lazy | No subscribe, no request. A component that calls a service method and ignores the result does nothing. |
| Cold | Each subscriber gets its own request. Two `async` pipes on the same Observable send two requests; share with `shareReplay` ([Topic 13](../13-rxjs-operators/notes.md)). |
| Single value | It emits one response and completes, so it does not leak like an endless stream. |
| Cancellable | Unsubscribing before the response arrives aborts the request, like cancelling a `CancellationToken`. `switchMap` uses this to drop stale searches. |

To use it with `async`/`await`, wrap it with `firstValueFrom(...)` from RxJS. To show it in a template, prefer a signal: `toSignal` ([Topic 14](../14-signals-and-rxjs-interop/notes.md)) or `httpResource` ([Topic 21](../21-resource-and-httpresource/notes.md)). Tie manual subscriptions in components to the component's lifetime with `takeUntilDestroyed()`.

## Query parameters with `HttpParams`

`TaskController.Filter` binds `TaskFilterRequest` from the query string (`[FromQuery]`), and query binding is case-insensitive, so `?status=Todo&page=2` works. `HttpParams` builds the query string with proper encoding. It is **immutable**: `set` and `append` return a new instance.

```ts
function toParams(filter: TaskFilter): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== null && value !== '') {
      params = params.set(key, String(value));        // reassign: set() returns a copy
    }
  }
  return params;
}

// api.list({ status: 'Todo', page: 2 }) → GET /api/Task?status=Todo&page=2
```

```ts
const params = new HttpParams();
params.set('page', '2');                 // ❌ the result is thrown away; params is still empty
```

`params` also accepts a plain object (`{ params: { page: 2, pageSize: 20 } }`) whose values are strings, numbers or booleans, or arrays of them; `undefined` is not allowed, which is why the helper skips empty filters. For a list, `params.append('tag', 'a').append('tag', 'b')` gives `?tag=a&tag=b`, which ASP.NET Core binds to a `List<string>`.

## Headers

Per-request headers go in the options object, as a plain object or an (also immutable) `HttpHeaders`:

```ts
this.http.get<TaskListResponse>('/api/Task', {
  headers: { 'Accept-Language': 'en' },
});
```

Headers that every request needs, such as `Authorization` and the `X-ClientId` header the Task API's rate limiter partitions on, belong in an [interceptor](../22-http-interceptors/notes.md), not in each call. Do not set `Content-Type` yourself for JSON or `FormData` bodies; `HttpClient` and the browser set the right value.

## Reading the whole response

By default you get only the parsed body. `observe: 'response'` gives an `HttpResponse<T>` with the status and headers too. `TaskController.Create` returns `CreatedAtAction(...)`: status `201` and a `Location` header with the URL of `GET api/Task/{id}`:

```ts
this.http.post<TaskResponse>('/api/Task', body, { observe: 'response' }).subscribe((res) => {
  console.log(res.status);                  // → 201
  console.log(res.headers.get('Location')); // → the absolute URL of the new task
  console.log(res.body?.id);                // → the new task's id
});
```

A cross-origin page can read only CORS-safelisted response headers unless the API lists others in `Access-Control-Expose-Headers` ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)); through the dev proxy the request is same-origin and this does not apply.

`responseType` changes how the body is read: `'json'` (default), `'text'`, `'blob'` (file downloads) or `'arraybuffer'`. `observe: 'events'` gives every event of the request, which is what upload progress uses.

## Errors: `HttpErrorResponse`

`HttpClient` sends an error notification, never a value, when the status is not 2xx, when the request fails without a response, or when a successful response's JSON cannot be parsed. The error is an `HttpErrorResponse`:

| Property | Meaning |
| --- | --- |
| `status` | The HTTP status. `0` means no response arrived: offline, DNS failure, connection refused, TLS error, blocked by CORS, or aborted |
| `error` | The response body: parsed JSON when possible, otherwise the text; for `status` 0, the underlying network error |
| `headers` | Response headers |
| `message` | A summary such as `Http failure response for /api/Task/...: 404 Not Found` |
| `url`, `statusText`, `ok` | Request URL, status text, always `false` |

The Task API sends different bodies depending on which layer rejected the request. A client that shows useful messages has to know them all:

| Status | Sent by | `err.error` |
| --- | --- | --- |
| 400 | `ValidationFilter` (FluentValidation) | `{ message: "Validation Failed", instance, traceId, errors: [{ field, errors }] }` |
| 400 | `[ApiController]` when the JSON cannot be bound | `ValidationProblemDetails`: `{ type, title, status, errors: { "$.dueDate": [...] }, traceId }` |
| 400, 404, 408, 409, 500 | Controllers, from a failed `Result<T>` | `{ error: "..." }` |
| 400, 401, 404, 500 | `GlobalExceptionMiddleware`, from an exception | `ProblemDetails`: `{ title, status, detail, instance, traceId }` |
| 401 | JWT bearer authentication (no or expired token) | Empty body; `WWW-Authenticate: Bearer` header |
| 401 / 400 | `AuthController` login / register | `{ errors: ["..."] }` |
| 403 | Authorization, on an endpoint that requires a role the user lacks | Empty body |
| 429 | Rate limiter | Plain text `Too many requests. Please try again later.` and a `Retry-After-Sec: 5` header |

For the `429`, `err.error` is a string, because the body is not JSON. Handle the errors a screen cares about where the call is made:

```ts
import { HttpErrorResponse } from '@angular/common/http';

this.api.get(id).subscribe({
  next: (task) => this.task.set(task),
  error: (err: HttpErrorResponse) => {
    if (err.status === 404) this.notFound.set(true);
    else this.errorMessage.set(describe(err));
  },
});

function describe(err: HttpErrorResponse): string {
  if (err.status === 0) return 'Cannot reach the server. Check your connection.';
  if (err.status === 429) return 'Too many requests. Wait a few seconds and try again.';
  const body = err.error;
  if (typeof body === 'string' && body !== '') return body;
  return body?.detail ?? body?.error ?? body?.message ?? `Request failed (${err.status}).`;
}
```

Where each kind of error belongs: field validation errors on the form ([Reactive forms](../18-reactive-forms/notes.md) maps all three `400` shapes), screen-specific cases (404 → "not found" view) in the component, cross-cutting handling (a toast for 5xx, retries, 401 → refresh) in an [interceptor](../22-http-interceptors/notes.md), and anything unexpected in the global `ErrorHandler` ([Topic 31](../31-error-handling-and-debugging/notes.md)). RxJS's `catchError` replaces an error with a fallback value inside a pipe ([Topic 13](../13-rxjs-operators/notes.md)).

## Uploading files with `FormData` and progress events

This builds on [Uploading files](../../../Phase3-FrontEnd/01-html/07-forms/notes.md#uploading-files), whose `FilesController` accepts `POST api/files` with a `[FromForm] string title` and an `IFormFile file`. (The Task API itself has no upload endpoint.) From Angular:

```ts
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpEventType } from '@angular/common/http';

@Component({
  selector: 'app-file-upload',
  template: `
    <label for="file">Attachment</label>
    <input id="file" type="file" accept=".pdf,.jpg,.png" (change)="upload($event)" />
    @if (progress() !== null) {
      <progress max="100" [value]="progress()"></progress> {{ progress() }}%
    }
  `,
})
export class FileUpload {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly progress = signal<number | null>(null);

  protected upload(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { alert('Files can be at most 5 MB.'); return; }   // UX only

    const body = new FormData();
    body.append('title', file.name);
    body.append('file', file);                 // the key must match the IFormFile parameter name

    this.http
      // v22: reportUploadProgress needs withXhr(); v20–21: write reportProgress: true instead
      .post<{ storedName: string }>('/api/files', body, { reportUploadProgress: true, observe: 'events' })
      .pipe(takeUntilDestroyed(this.destroyRef))  // leaving the page cancels the upload
      .subscribe({
        next: (e) => {
          if (e.type === HttpEventType.UploadProgress && e.total) {
            this.progress.set(Math.round((100 * e.loaded) / e.total));
          } else if (e.type === HttpEventType.Response) {
            console.log('Stored as', e.body?.storedName);   // → Stored as 6f1c...e2.pdf
          }
        },
        error: () => this.progress.set(null),
      });
  }
}
```

The details that matter:

- **Do not set `Content-Type`.** The browser adds `multipart/form-data` with the boundary string; a hand-written header lacks the boundary and the server cannot parse the body.
- **Field names are the contract.** `body.append('file', ...)` binds to `IFormFile file`; for several files, append each under `files` and bind `List<IFormFile> files`.
- **`observe: 'events'` plus a progress option** emits `Sent`, `UploadProgress` (`loaded`, and `total` when known), `ResponseHeader`, `DownloadProgress` and finally `Response`. Up to v21 the option is `reportProgress: true`; v22 deprecates it in favour of separate `reportUploadProgress` and `reportDownloadProgress` options.
- **Upload progress needs the `XMLHttpRequest` backend.** With `fetch` (the v22 default, or `withFetch()` before) no upload progress events arrive, and in v22 setting `reportUploadProgress` on the `fetch` backend throws an error. Add `withXhr()` to `provideHttpClient(...)` in v22 if you need the bar.
- **Cancelling** is unsubscribing, here through `takeUntilDestroyed`; a Cancel button can keep the `Subscription` and call `unsubscribe()`.
- **Server limits apply.** `[RequestSizeLimit]` and Kestrel's default body limit (about 30 MB) answer `413 Payload Too Large`. Checking `file.size` first saves the user a slow failure, but the server must still check.

## Common Mistakes

- **Calling a service method without subscribing.** The Observable is lazy, so the request never leaves the browser.
- **Subscribing twice to one request Observable.** Two subscriptions (or two `async` pipes) send two requests.
- **`params.set(...)` without reassigning.** `HttpParams` and `HttpHeaders` are immutable.
- **Treating `get<T>` as validation.** It is a type assertion; dates stay strings and wrong shapes pass silently.
- **Reading `err.error.message` everywhere.** The Task API uses `message`, `error`, `detail` or plain text depending on the layer; normalise in one function.
- **Setting `Content-Type` for `FormData`.** The boundary is lost and the upload fails with a 400 or 415.
- **Expecting upload progress with the `fetch` backend.** Only `XMLHttpRequest` reports upload progress.
- **Putting the auth token or `X-ClientId` into each call.** Cross-cutting headers belong in an interceptor.

## Key Takeaways

- Configure with `provideHttpClient(...)`; `fetch` became the default backend in v22 (`withXhr()` opts out), earlier versions default to `XMLHttpRequest` (`withFetch()` opts in).
- Wrap the API in typed services; `get<T>` types the result but does not check it.
- `HttpClient` Observables are lazy, cold and emit once; unsubscribing cancels the request.
- `HttpParams` and `HttpHeaders` are immutable; skip `undefined` values when building query strings.
- Non-2xx responses arrive as `HttpErrorResponse`; `status` 0 means no response at all. The Task API's error body depends on the layer that rejected the request.
- Upload with `FormData`, never set its `Content-Type`, and use `observe: 'events'` with `reportUploadProgress` (v22) or `reportProgress` (earlier) on the XHR backend for a progress bar.

## Interview Questions

### Junior (0–1 year)

**Q1. How do you make `HttpClient` available and call an API with it?**
Register it with `provideHttpClient()` in `app.config.ts` (newer versions also make it injectable by default), inject it with `inject(HttpClient)` in a service, and call `this.http.get<T>(url)`. The result is an Observable, so the caller subscribes, uses the `async` pipe, or converts it to a signal.

**Q2. A component calls `taskApi.delete(id)` and nothing happens. Why?**
`HttpClient` methods return cold Observables that only send the request when subscribed. Calling the method creates the Observable and throws it away. Subscribe (`.subscribe()`), or return it into a chain that is subscribed.

**Q3. Does `http.get<TaskResponse>(url)` check that the response is a `TaskResponse`?**
No. The type argument only tells the compiler what to assume. At runtime the parsed JSON is passed through unchanged: dates are strings, missing fields are `undefined`. Validate at runtime with a schema library when the data matters.

**Q4. What is `HttpParams`, and what is the classic bug with it?**
It builds an encoded query string. It is immutable: `set` and `append` return a new instance. Calling `params.set('page', '2')` without assigning the result leaves the original empty, so the parameter is never sent.

**Q5. How do you handle an error from an HTTP call?**
Pass an `error` callback to `subscribe`, or use `catchError` in a pipe. The error is an `HttpErrorResponse` with `status`, `error` (the body), `headers` and `message`. Handle cases specific to the screen there, and cross-cutting ones in an interceptor.

**Q6. What does `status: 0` mean in an `HttpErrorResponse`?**
No HTTP response was received: the browser was offline, DNS or TLS failed, the server refused the connection, CORS blocked the response, or the request was aborted. There is no body to read. Check the browser console and the network tab, which show the real cause.

### Mid-level (2–4 years)

**Q7. How does an `HttpClient` Observable differ from a .NET `Task<T>` or a JavaScript `Promise`?**
A `Task` or `Promise` represents work that has already started, and awaiting it twice gives the same result. An `HttpClient` Observable is lazy and cold: it starts on subscribe, and each subscription sends a new request. It can be cancelled by unsubscribing, which aborts the request, and it composes with RxJS operators such as `switchMap` and `retry`.

**Q8. How do you read the `Location` header and status code of a `201 Created`?**
Pass `{ observe: 'response' }`, which returns an `HttpResponse<T>` with `status`, `headers` and `body`; then `res.headers.get('Location')`. Cross-origin, the API must list the header in `Access-Control-Expose-Headers`, or the browser hides it from script.

**Q9. How do you upload a file with a progress bar?**
Build a `FormData`, append the file under the name the server expects (`IFormFile file` → `'file'`), and post it with `observe: 'events'` and a progress option (`reportUploadProgress: true` in v22, `reportProgress: true` before). Compute the percentage from `HttpEventType.UploadProgress` events (`loaded` / `total`) and finish on `HttpEventType.Response`. Do not set `Content-Type`, and make sure the XHR backend is used, because `fetch` does not report upload progress.

**Q10. What is the difference between the `fetch` and XHR backends, and how do you choose?**
`fetch` is the modern browser API, works well with server-side rendering and supports options such as `keepalive` and request priority; it cannot report upload progress. `XMLHttpRequest` reports upload progress. Up to v21 XHR is the default and `withFetch()` switches; in v22 `fetch` is the default and `withXhr()` switches back. Choose `fetch` unless you need upload progress bars.

**Q11. A page sends the same `GET` request twice. What are the usual causes?**
Two subscriptions to one cold Observable, for example two `async` pipes on `task$`, or a subscribe in the component plus an `async` pipe in the template. Fixes: subscribe once and store the result in a signal, use `@let` to read the `async` pipe once, share the Observable with `shareReplay({ bufferSize: 1, refCount: true })`, or use `httpResource`. In development, a second request can also be a CORS preflight (`OPTIONS`), which is a different request.

**Q12. How do you cancel an in-flight request?**
Unsubscribe from its Observable. In components, `takeUntilDestroyed()` does it when the component is destroyed; `switchMap` does it when a newer value arrives (search as you type); a Cancel button can call `unsubscribe()` on the stored `Subscription`. The browser aborts the request, but the server may already have done the work, so cancelling a `POST` does not undo it.

### Senior (5+ years)

**Q13. How would you design the HTTP layer of a large Angular app that talks to several ASP.NET Core APIs?**
One typed service per API resource, with DTO types generated from the OpenAPI documents rather than written by hand; base URLs from runtime configuration ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)); interceptors for auth, client and correlation headers, retries and error notifications; one error normaliser that turns each API's bodies into a common client error type; runtime validation at the boundary for data that drives important decisions. Components never build URLs or parse error bodies. Recommendation: generated types, thin services, interceptors for cross-cutting work, and one error contract inside the app regardless of what each backend sends.

**Q14. A dashboard that loads six widgets in parallel from the Task API sometimes shows `429` errors even for a single user. Why, and what do you change?**
The API chains two limiters: a token bucket of 10 requests per 5 seconds per `X-ClientId`, and a global concurrency limiter of 5 requests in flight with no queue. Six parallel requests (a `forkJoin` or six `httpResource`s) can exceed the concurrency limit, and the sixth is rejected immediately with plain-text `429` and a `Retry-After-Sec` header. Without an `X-ClientId` header, every client also shares one `anonymous` bucket. Fixes on the client: send `X-ClientId`, limit concurrency (`mergeMap` with a concurrency of 3 to 4), retry idempotent `GET`s after the indicated delay; on the server: a queue on the concurrency limiter, a dashboard endpoint that returns the data in one call, and a standard `Retry-After` header exposed through CORS. Recommendation: fix the API's limiter settings for real usage and add a batch endpoint; client retries are only a safety net.

**Q15. Users upload 200 MB videos and the uploads fail or time out. How do you redesign it?**
`IFormFile` buffers the upload and the default request body limit is about 30 MB, so large files hit `413`; long uploads through the API also tie up connections and fail completely on a network blip. Better: the API issues a short-lived upload URL to object storage (an Azure Blob SAS URL or an S3 pre-signed URL), the browser uploads directly, in chunks or blocks that can be retried individually, with progress from the XHR backend, and then notifies the API with the file's metadata. If the file must go through the API, stream it with `MultipartReader` and raise the limits only on that endpoint. Recommendation: direct-to-storage uploads with resumable chunks for large files; keep the API out of the data path.

**Q16. In production only, some users see "Cannot reach the server" (`status 0`), while the API logs show nothing. How do you debug it?**
Status 0 with no server log means the request failed in the browser or before reaching the app: a CORS rejection (the preflight fails, or the response lacks CORS headers, for example a `429` or `500` produced before `UseCors` runs), mixed content (an `http://` API from an `https://` page), a certificate problem, a proxy or firewall dropping the request, or the request being aborted by navigation. Ask for the console message, reproduce with the same origin and network, check the reverse proxy's logs, and compare the request in the browser's network tab with a curl call. Recommendation: serve the SPA and API from one origin where possible, put `UseCors` before middleware that can short-circuit, and log client-side failures with the URL and error text to your monitoring.

> **Note:** Related questions answered elsewhere: [HTTP interceptors](../22-http-interceptors/notes.md) (auth headers, retries, global errors), [Data fetching with signals](../21-resource-and-httpresource/notes.md) (`httpResource`), [RxJS operators](../13-rxjs-operators/notes.md) (`switchMap`, `catchError`, `shareReplay`), [Dev proxy, CORS and configuration](../24-dev-proxy-cors-and-configuration/notes.md) (CORS errors and base URLs), [Authentication and authorization](../23-authentication-and-authorization/notes.md) (tokens and 401 handling).

## References

- [Angular: HTTP client overview](https://angular.dev/guide/http)
- [Angular: Setting up HttpClient](https://angular.dev/guide/http/setup)
- [Angular: Making requests](https://angular.dev/guide/http/making-requests)
- [Angular API: `HttpClient`](https://angular.dev/api/common/http/HttpClient)
- [Angular API: `HttpErrorResponse`](https://angular.dev/api/common/http/HttpErrorResponse)
- [MDN: `FormData`](https://developer.mozilla.org/en-US/docs/Web/API/FormData)
- [Microsoft Learn: IHttpClientFactory with .NET](https://learn.microsoft.com/en-us/dotnet/core/extensions/httpclient-factory)
- [Microsoft Learn: Upload files in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/file-uploads)
- [Rate limiting notes](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/15.ASP_RateLimitingNmore.md#client-side-handling-429-properly) (Phase 2: handling `429` on the client)
