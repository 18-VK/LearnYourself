# HTTP Interceptors

> Angular · Topic 22 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

An interceptor is a function that sits between your code and the network: every request made through [HttpClient](../20-httpclient/notes.md) (including `httpResource`) passes through the interceptors in order, and every response passes back through them in reverse. That makes them the place for cross-cutting work: adding headers to every request, logging, a global loading indicator, error notifications and retries. This note covers functional interceptors (`HttpInterceptorFn`) and how to register them, then builds the interceptors a client for the Task API needs: the `X-ClientId` header for its rate limiter, the access token, correlation IDs, loading and error handling and retry. It ends with interceptor order, which decides how they combine. Refreshing the token on a `401` is in [Authentication and authorization](../23-authentication-and-authorization/notes.md); this note shows only the mechanics it builds on.

## Interceptors compared with ASP.NET Core

| ASP.NET Core | Angular |
| --- | --- |
| Middleware: `app.Use(async (context, next) => ...)` | `HttpInterceptorFn`: `(req, next) => ...` |
| Wraps **incoming** requests on the server | Wraps **outgoing** requests in the browser |
| Order = registration order in `Program.cs` | Order = array order in `withInterceptors([...])` |
| Code after `await next(context)` runs on the response | Operators on `next(req).pipe(...)` run on the response |
| Short-circuit: write the response, skip `next` | Return an Observable without calling `next` |
| `HttpContext.Items` for per-request data | `HttpContext` with `HttpContextToken` keys |
| `DelegatingHandler` in `IHttpClientFactory` | The closest match: same idea, on the client side |

The Task API's own pipeline (`GlobalExceptionMiddleware`, then rate limiting, authentication and authorization) is the server-side mirror of what this note builds; see [Middleware](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/8.ASP_MiddlewareNMore.md).

## Writing and registering a functional interceptor

```ts
import { HttpEventType, HttpInterceptorFn } from '@angular/common/http';
import { tap } from 'rxjs';

export const loggingInterceptor: HttpInterceptorFn = (req, next) => {
  const started = performance.now();
  return next(req).pipe(
    tap((event) => {
      if (event.type === HttpEventType.Response) {
        const ms = Math.round(performance.now() - started);
        console.log(`${req.method} ${req.urlWithParams} → ${event.status} in ${ms} ms`);
        // → GET /api/Task?page=1 → 200 in 84 ms
      }
    }),
  );
};
```

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';

export const appConfig: ApplicationConfig = {
  providers: [provideHttpClient(withInterceptors([loggingInterceptor]))],
};
```

The rules:

- **`next(req)` passes the request on** (to the next interceptor, or to the backend) and returns an `Observable<HttpEvent<unknown>>`. Not calling it short-circuits the request.
- **The Observable carries events**, not only the response: `Sent`, progress events, and finally an `HttpResponse` (`event.type === HttpEventType.Response`). Filter for the type you need.
- **Requests are immutable.** Change them with `req.clone({...})`: `setHeaders`, `setParams`, `headers`, `url`, `body`, `context`.
- **Interceptors run in an injection context**, so they can call `inject()` to get services.
- **They only see `HttpClient` traffic.** A raw `fetch` (for example inside a `resource` loader) bypasses them.

## Sending `X-ClientId` for the rate limiter

The Task API's global rate limiter is a token bucket of 10 requests per 5 seconds, **partitioned by the `X-ClientId` header**; requests without it share one partition called `anonymous`. Without the header, every user of the app shares 10 requests per 5 seconds. An interceptor gives each browser its own id:

```ts
import { HttpInterceptorFn } from '@angular/common/http';

const CLIENT_ID_KEY = 'taskApp.clientId';
let cachedId: string | null = null;

function clientId(): string {
  cachedId ??= localStorage.getItem(CLIENT_ID_KEY);
  if (!cachedId) {
    cachedId = crypto.randomUUID();                 // secure contexts only: https or localhost
    localStorage.setItem(CLIENT_ID_KEY, cachedId);
  }
  return cachedId;
}

export const clientIdInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);       // our API only, never third parties
  return next(req.clone({ setHeaders: { 'X-ClientId': clientId() } }));
};
```

Three things to know about this header:

- **It is a fairness key, not security.** The client chooses the value, so an abusive client can rotate ids and get a fresh bucket each time. A sturdier server partitions by the authenticated user id (from the JWT) and falls back to the IP address; the header is fine for a learning API.
- **It is a custom header**, so a cross-origin request triggers a CORS preflight, and the API must allow the header. The Task API configures no CORS at all, so in development go through the dev proxy, where requests are same-origin ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)).
- **`localStorage` exists only in the browser.** With server-side rendering, guard it ([Topic 37](../37-ssr-hydration-prerendering/notes.md)).

The Task API also has a global concurrency limiter (5 requests in flight, no queue). An interceptor cannot fix that one; see the senior question in [HttpClient](../20-httpclient/notes.md).

## Attaching the access token

Every Task API endpoint except `register` and `login` requires a JWT, because the API's fallback authorization policy requires an authenticated user. The interceptor reads the token from wherever the app keeps it, here a minimal signal-based store:

```ts
import { Injectable, inject, signal } from '@angular/core';
import { HttpInterceptorFn } from '@angular/common/http';

@Injectable({ providedIn: 'root' })
export class AuthStore {
  readonly accessToken = signal<string | null>(null);   // Topic 23: where to keep it, refresh, logout
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthStore).accessToken();
  const anonymous = /\/api\/auth\/(login|register)$/i.test(req.url);
  if (!token || anonymous || !req.url.startsWith('/api/')) return next(req);
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
```

Only attach the token to your own API's URLs; sending it to every host leaks it. Note that the Task API's `refresh` and `revoke` actions carry `[Authorize]`, so they need a valid access token too.

What happens when the token has expired and the API answers `401`: catching it, calling `POST api/auth/refresh` once while other requests wait, retrying the original request with the new token, and logging out when the refresh fails, is [Authentication and authorization](../23-authentication-and-authorization/notes.md). It uses the `catchError` and re-subscribe mechanics shown in the next sections.

## Correlation IDs

A correlation id ties a browser request to the server's log lines. The interceptor sends one per request and logs it on failure:

```ts
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

export const correlationInterceptor: HttpInterceptorFn = (req, next) => {
  const id = crypto.randomUUID();
  return next(req.clone({ setHeaders: { 'X-Correlation-Id': id } })).pipe(
    catchError((err: HttpErrorResponse) => {
      console.error(`Request ${id} failed with ${err.status}; server trace id: ${err.error?.traceId}`);
      return throwError(() => err);
    }),
  );
};
```

The Task API does not read an `X-Correlation-Id` header today. It returns its own `traceId` (`HttpContext.TraceIdentifier`) in `ValidationFilter` and `ProblemDetails` bodies, and that value is worth logging and showing to users in error messages ("quote trace id ..."). To use the client's id on the server, a small middleware would read it into a logging scope:

```csharp
app.Use(async (context, next) =>
{
    var id = context.Request.Headers["X-Correlation-Id"].FirstOrDefault() ?? context.TraceIdentifier;
    context.Response.Headers["X-Correlation-Id"] = id;
    using (app.Logger.BeginScope(new Dictionary<string, object> { ["CorrelationId"] = id }))
    {
        await next(context);
    }
});
```

The standards-based alternative is the W3C `traceparent` header, which ASP.NET Core reads to continue a distributed trace; browser OpenTelemetry instrumentation can send it.

## A global loading indicator

A counter of in-flight requests drives one spinner for the whole app:

```ts
import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpContextToken, HttpInterceptorFn } from '@angular/common/http';
import { finalize } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class LoadingService {
  private readonly pending = signal(0);
  readonly busy = computed(() => this.pending() > 0);
  start(): void { this.pending.update((n) => n + 1); }
  stop(): void { this.pending.update((n) => n - 1); }
}

export const SKIP_LOADING = new HttpContextToken<boolean>(() => false);

export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.context.get(SKIP_LOADING)) return next(req);
  const loading = inject(LoadingService);
  loading.start();
  return next(req).pipe(finalize(() => loading.stop()));
};
```

`finalize` runs when the request completes, fails **or is cancelled** (unsubscribed), so the counter cannot get stuck. Background requests opt out through the request's context:

```ts
import { HttpContext } from '@angular/common/http';

this.http.get('/api/Task', { context: new HttpContext().set(SKIP_LOADING, true) });
```

`HttpContextToken` is the typed way to pass per-request options to interceptors, like `HttpContext.Items` on the server. Its factory supplies the default value. Show the spinner only after a short delay (200 ms or so) to avoid flicker on fast requests.

## Global error handling

An error interceptor handles what every screen would otherwise repeat, and leaves the rest to the caller:

```ts
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const notify = inject(NotificationService);              // your toast or snackbar service
  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse) {
        if (err.status === 0) notify.error('Cannot reach the server.');
        else if (err.status === 429) notify.error('Too many requests. Wait a few seconds.');
        else if (err.status >= 500) notify.error(`Something went wrong. Trace id: ${err.error?.traceId ?? 'n/a'}`);
        // 400, 404, 409: left to the caller (forms, "not found" views). 401: Topic 23.
      }
      return throwError(() => err);                         // always rethrow
    }),
  );
};
```

Rethrowing matters. If the interceptor swallowed the error (returned `EMPTY` or a fake value), the calling code would never learn that the save failed: spinners in the component keep spinning, forms do not show the server's validation errors, and `firstValueFrom` rejects with a confusing `EmptyError`. For the `500` case, `GlobalExceptionMiddleware` returns a `ProblemDetails` whose `traceId` extension the message shows. Errors that are not HTTP errors (bugs in your code) belong to the global `ErrorHandler` ([Topic 31](../31-error-handling-and-debugging/notes.md)).

## Retrying failed requests

Some failures are temporary: a dropped connection (`0`), a gateway error (`502`, `503`, `504`) or a rate-limit rejection (`429`). RxJS's `retry` re-subscribes to `next(req)`, which sends the request again:

```ts
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { retry, timer } from 'rxjs';

const RETRYABLE = new Set([0, 429, 502, 503, 504]);

export const retryInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'GET') return next(req);               // never replay writes automatically
  return next(req).pipe(
    retry({
      count: 2,
      delay: (err: unknown, attempt) => {
        if (!(err instanceof HttpErrorResponse) || !RETRYABLE.has(err.status)) throw err;   // give up now
        const serverSeconds = Number(err.headers.get('Retry-After-Sec') ?? err.headers.get('Retry-After'));
        const ms = serverSeconds > 0
          ? serverSeconds * 1000                                // the API said how long to wait
          : 500 * 2 ** (attempt - 1) + Math.random() * 250;     // backoff with jitter: ~0.5 s, ~1 s
        return timer(ms);
      },
    }),
  );
};
```

- **Only idempotent requests.** Replaying a `POST api/Task` after a timeout can create the task twice, because the first request may have succeeded. Retry writes only with an idempotency key the server checks.
- **Respect the server's hint.** The Task API's rejection sends a non-standard `Retry-After-Sec: 5` header (the standard name is `Retry-After`); cross-origin, a script can read it only if the API exposes it through CORS.
- **Cap the attempts.** Two retries with backoff are plenty; unlimited retries turn an outage into a self-inflicted load spike.

The Phase 2 notes on [handling `429` on the client](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/15.ASP_RateLimitingNmore.md#client-side-handling-429-properly) cover the same rules from the `fetch` and C# side.

## Interceptor order

The angular.dev guide states the rule: interceptors are chained in the order you list them. The first one sees the request first and the response last, so they nest like ASP.NET Core middleware:

```text
provideHttpClient(withInterceptors([loading, error, retry, clientId, auth]))

request  →  loading → error → retry → clientId → auth → backend (fetch or XHR)
response ←  loading ← error ← retry ← clientId ← auth ←
```

The order above is deliberate:

| Position | Interceptor | Why there |
| --- | --- | --- |
| 1 | `loading` | Wraps everything, including retries, so one logical request counts once and the spinner stops only at the very end |
| 2 | `error` | Outside `retry`, so it sees only the final error after the retries are used up: one toast, not three |
| 3 | `retry` | Re-subscribing to `next(req)` re-runs every interceptor after it, so each attempt gets fresh headers (a new token after a refresh) |
| 4–5 | `clientId`, `auth` | Innermost: they add headers to every attempt |

```ts
withInterceptors([retry, error])   // ❌ error is inside retry: a toast for every failed attempt
withInterceptors([error, retry])   // ✅ one toast, after the last attempt
```

Position decides behaviour whenever an interceptor re-subscribes (retry), handles errors (error, token refresh) or measures time (logging, loading). Pure header interceptors can go anywhere inside `retry`. Topic 23 adds the token-refresh interceptor to this chain and explains where it goes.

### Class-based interceptors (legacy)

Older code implements the `HttpInterceptor` interface in a class and registers it through the `HTTP_INTERCEPTORS` multi-provider, which needs `withInterceptorsFromDi()`:

```ts
import { Injectable } from '@angular/core';
import { HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Observable } from 'rxjs';

@Injectable()
export class LegacyClientIdInterceptor implements HttpInterceptor {
  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    return next.handle(req.clone({ setHeaders: { 'X-ClientId': clientId() } }));
  }
}

// providers: [
//   provideHttpClient(withInterceptorsFromDi()),
//   { provide: HTTP_INTERCEPTORS, useClass: LegacyClientIdInterceptor, multi: true },
// ]
```

DI-based interceptors run in the order their providers are registered, which the Angular docs warn can be very hard to predict in an app with a deep, hierarchical DI configuration. That is the main reason the docs recommend functional interceptors. Migrate a class interceptor by moving the body of `intercept` into an `HttpInterceptorFn` and replacing constructor injection with `inject()`.

## Short-circuiting

An interceptor that returns an Observable without calling `next` answers the request itself. That is how caching and mocking interceptors work:

```ts
import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { of, tap } from 'rxjs';

const cache = new Map<string, HttpResponse<unknown>>();

export const projectCacheInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'GET' || !req.url.startsWith('/api/Project')) return next(req);
  const hit = cache.get(req.urlWithParams);
  if (hit) return of(hit.clone());                          // no network request
  return next(req).pipe(
    tap((event) => { if (event instanceof HttpResponse) cache.set(req.urlWithParams, event); }),
  );
};
```

A cache like this needs an invalidation rule (clear it after any `POST`, `PATCH` or `DELETE` to `api/Project`, and on logout), or users see stale data, or data cached for the previous user. Testing interceptors with `provideHttpClientTesting` is in [Unit and component testing](../32-unit-and-component-testing/notes.md).

## Common Mistakes

- **Mutating the request.** `HttpRequest` is immutable; use `req.clone({ setHeaders: {...} })` and pass the clone to `next`.
- **Forgetting to return `next(req)`.** The request never leaves, and the caller's Observable never emits.
- **Sending tokens and client ids to every host.** Check the URL; third-party APIs must not receive your `Authorization` header.
- **Swallowing errors.** Returning `EMPTY` or a fake value from `catchError` hides failures from the code that made the request; rethrow.
- **Retrying `POST`, `PATCH` or `DELETE`.** A retry after a timeout can repeat a write that already succeeded.
- **Putting `retry` outside the error interceptor.** Users get one error toast per attempt.
- **Using `tap` without checking the event type.** `next(req)` emits several events per request; react to `HttpEventType.Response`.
- **Decrementing a counter in `tap` instead of `finalize`.** Cancelled requests never decrement, and the spinner stays on.
- **Expecting interceptors to see `fetch` calls.** Only `HttpClient` (and APIs built on it, such as `httpResource`) goes through them.

## Key Takeaways

- An `HttpInterceptorFn` receives the request and `next`; it returns `next(req)` (possibly with a cloned request and operators on the response).
- Register functional interceptors with `provideHttpClient(withInterceptors([...]))`; they can `inject()` services.
- Interceptors run in array order on the way out and reverse order on the way back, like ASP.NET Core middleware.
- Typical interceptors for the Task API: `X-ClientId` (rate-limit partition), `Authorization`, correlation id, loading counter, error notifications, retry for idempotent `GET`s.
- Order matters for retry, error handling and timing: loading outermost, errors outside retry, headers innermost.
- Use `HttpContextToken` for per-request options; leave token refresh on `401` to the auth layer (Topic 23).

## Interview Questions

### Junior (0–1 year)

**Q1. What is an HTTP interceptor in Angular?**
A function that every `HttpClient` request passes through before it reaches the network, and every response passes through on the way back. It can change the request (add headers), observe or transform the response, handle errors, retry, or answer the request itself. It is the client-side equivalent of ASP.NET Core middleware or a `DelegatingHandler`.

**Q2. How do you register a functional interceptor?**
Write it as an `HttpInterceptorFn` (`(req, next) => next(req)`) and pass it to `provideHttpClient(withInterceptors([myInterceptor]))` in `app.config.ts`. The array order is the execution order.

**Q3. Why do you call `req.clone()` instead of changing the request?**
`HttpRequest` is immutable, so a retry or another interceptor always works with a consistent request. `clone()` creates a copy with the changes, for example `req.clone({ setHeaders: { Authorization: 'Bearer ...' } })`, and you pass the copy to `next`.

**Q4. How do you add the same header to every request?**
In an interceptor: `return next(req.clone({ setHeaders: { 'X-ClientId': id } }))`. Check `req.url` first so the header only goes to your own API. Adding headers in each service call works, but it is easy to miss one.

**Q5. In which order do interceptors run?**
In the order listed in `withInterceptors([...])` for the request, and in reverse order for the response. The first interceptor wraps all the others, just as the first middleware in `Program.cs` wraps the rest of the pipeline.

**Q6. What is the difference between functional and class-based interceptors?**
Functional interceptors are plain functions registered with `withInterceptors`, use `inject()` for dependencies and run in a predictable array order. Class-based interceptors implement `HttpInterceptor`, are registered with the `HTTP_INTERCEPTORS` multi-provider plus `withInterceptorsFromDi()`, and run in provider registration order, which is harder to predict. New code should use functional interceptors.

### Mid-level (2–4 years)

**Q7. How does an interceptor work with the response?**
`next(req)` returns an Observable of `HttpEvent`s, so you add RxJS operators: `tap` to observe (check `event.type === HttpEventType.Response`), `map` to transform, `catchError` to handle errors, `finalize` for cleanup that must always run, and `retry` to send the request again.

**Q8. What is an `HttpContextToken`, and when do you use it?**
A typed key for per-request metadata that travels with the request through every interceptor: `new HttpContextToken<boolean>(() => false)` defines the key and its default; `new HttpContext().set(SKIP_LOADING, true)` sets it on a request; `req.context.get(SKIP_LOADING)` reads it. Use it to switch interceptor behaviour per request (skip the spinner, skip the cache, change the retry count) without inventing fake headers.

**Q9. Why does a loading interceptor use `finalize` rather than `tap`?**
`finalize` runs when the Observable completes, errors or is unsubscribed. `tap` handlers do not run on unsubscribe, so a request cancelled by `switchMap` or by leaving the page would never decrement the counter, and the spinner would stay on forever.

**Q10. Which requests should a retry interceptor retry, and why?**
Only idempotent requests (usually `GET`), and only for temporary failures: status `0`, `429`, `502`, `503`, `504`. Retrying a `POST` after a timeout can duplicate a write the server already completed. Use a small count with exponential backoff and jitter, and honour the server's retry-after header.

**Q11. Why does the position of a retry interceptor in the chain matter?**
`retry` re-subscribes to `next(req)`, which re-runs every interceptor after it. Interceptors placed after it (headers, auth) run again per attempt, which is what you want. Interceptors placed before it see only the final outcome: an error interceptor outside the retry shows one message, inside it shows one per attempt; a loading interceptor outside it counts one request.

**Q12. How do you make an interceptor skip certain requests?**
Check the request: its URL (`req.url.startsWith('/api/')`), method, or an `HttpContextToken` that the caller sets. URL checks are right for "only our API"; context tokens are right for caller-specific choices such as background polling without a spinner.

**Q13. How can an interceptor answer a request without calling the server, and what are the risks?**
It returns an Observable without calling `next`, for example `of(cachedResponse.clone())` from a cache, or a fake `HttpResponse` from a development mock. The risks: stale data unless writes invalidate the cache; one user's data served to another if the cache key ignores who is logged in; cached error responses; unbounded memory growth; and callers mutating a shared cached object (return clones). Register mock interceptors only in development builds, and keep caches small, keyed by user and URL, and cleared on writes and logout.

### Senior (5+ years)

**Q14. The Task API rate-limits by an `X-ClientId` header that the Angular app generates. What are the weaknesses of this design, and what would you change?**
The client controls the value, so a misbehaving script can send a new id per request and never be limited, while clients that forget the header share one `anonymous` bucket and throttle each other. The header also adds a CORS preflight for cross-origin calls. On the server, partition authenticated requests by the user id claim and anonymous ones by IP address (taking the real client IP from the reverse proxy's forwarded headers), keep the header only as a hint, and add a standard `Retry-After` header. Recommendation: identify clients by something the server trusts; treat a client-supplied id as a convenience, never as the limit's key for abuse protection.

**Q15. How do you decide what belongs in an interceptor and what does not?**
Interceptors suit concerns that apply to most requests and do not depend on the screen: headers (auth, client id, correlation id, language), retries for idempotent reads, global notifications for network and server errors, logging, a busy indicator, token refresh. They do not suit business logic, form-specific error handling, or anything that needs the component's context; that stays with the caller. Keep each interceptor small and single-purpose, document the order in `app.config.ts`, and test each one in isolation. Recommendation: interceptors for transport-level policy, components and services for meaning.

**Q16. After adding interceptors, users report duplicated error toasts and a spinner that sometimes never stops. How do you debug it?**
Log the chain: a temporary logging interceptor at the start and end of the list shows the order and every event. Duplicated toasts usually mean the error interceptor sits inside the retry interceptor (one toast per attempt) or that both the interceptor and the component show a message for the same error. A stuck spinner means the counter is decremented in `tap` or `subscribe` instead of `finalize`, so cancelled requests never decrement it, or an interceptor swallowed an error and the caller's own spinner never stopped. Fix the order (loading, error, retry, headers), use `finalize`, rethrow from `catchError`, and decide which layer owns each message. Recommendation: one owner per kind of error message, a documented interceptor order, and unit tests that cover retry, error and cancellation paths.

> **Note:** Related questions answered elsewhere: [Authentication and authorization](../23-authentication-and-authorization/notes.md) (refreshing the token on `401`, queueing requests during a refresh), [Error handling and debugging](../31-error-handling-and-debugging/notes.md) (the global `ErrorHandler`), [Security](../39-security/notes.md) (`HttpClient`'s XSRF support), [Dev proxy, CORS and configuration](../24-dev-proxy-cors-and-configuration/notes.md) (preflights for custom headers), [Unit and component testing](../32-unit-and-component-testing/notes.md) (testing interceptors).

## References

- [Angular: Interceptors](https://angular.dev/guide/http/interceptors)
- [Angular: Setting up HttpClient](https://angular.dev/guide/http/setup)
- [Angular API: `HttpInterceptorFn`](https://angular.dev/api/common/http/HttpInterceptorFn)
- [Angular API: `HttpContextToken`](https://angular.dev/api/common/http/HttpContextToken)
- [RxJS: `retry`](https://rxjs.dev/api/index/function/retry)
- [RxJS: `finalize`](https://rxjs.dev/api/index/function/finalize)
- [Microsoft Learn: ASP.NET Core middleware](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/middleware/)
- [Microsoft Learn: Rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit)
- [Rate limiting notes](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/15.ASP_RateLimitingNmore.md) (Phase 2: the limiter the Task API uses)
