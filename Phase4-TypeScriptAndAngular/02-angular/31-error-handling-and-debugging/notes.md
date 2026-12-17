# Error Handling and Debugging

> Angular · Topic 31 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Errors in an Angular app fall into two groups, the same two the Phase 2 Task API separates. **Expected failures** are part of normal use: the API rejects a form with 400, a task was deleted (404), a name is taken (409), the session expired (401), the network dropped. They are handled where they happen and shown to the user in a useful way. **Unexpected failures** are bugs: a `TypeError` in a component, a failed lazy chunk, a mistake in a pipe. They go to one global place that logs them and shows a safe, generic message. This note covers where errors travel in Angular, the global `ErrorHandler`, how to map every error shape the Task API returns (its `ProblemDetails`, its `{ Message, Instance, TraceId, Errors }` validation body and the rest) onto the UI, how to debug with the browser, Angular DevTools and the `ng` console helpers, and the common `NG0xxx` error codes.

## Two kinds of errors

| | Expected failures | Unexpected failures |
| --- | --- | --- |
| Examples | Validation errors, 404, 409, 401, 429, offline | `TypeError` in a component, failed lazy chunk, bug in a pipe |
| In the Task API | Services return `Result<T>`; controllers turn it into 400/404/409 | `GlobalExceptionMiddleware` turns the exception into a `ProblemDetails` 500 |
| In Angular | Handled at the call site (`catchError`, `subscribe({ error })`, a resource's `error()`), shown in context | Reach the global `ErrorHandler`, which reports them |
| What the user sees | A specific message next to the field or in the page | A generic message, with a reference to give support |

Handling an expected failure in `ErrorHandler` is too late: by then you no longer know which form or button it belongs to. Handling a bug at every call site is noise. Keep the split.

## Where errors go in Angular

| Error thrown in... | Where it ends up |
| --- | --- |
| A constructor, lifecycle hook, template expression or template event handler | `ErrorHandler`: Angular called your code, so it catches the error |
| An `effect`, or a template that reads a failing `computed` | `ErrorHandler` |
| An Observable read with the `async` pipe | `ErrorHandler` |
| `resource` / `httpResource` | Its `error()` and `status()` signals; the template decides (see [Topic 21](../21-resource-and-httpresource/notes.md)) |
| An `HttpClient` Observable you subscribe to with an `error` callback or `catchError` | Your code: this is where expected failures belong |
| An Observable with no error handler, a promise nobody awaits, a `setTimeout` callback | The browser's `error` / `unhandledrejection` events, which `provideBrowserGlobalErrorListeners()` forwards to `ErrorHandler` |
| Startup, before the app is ready | The `.catch()` on `bootstrapApplication(...)` in `main.ts` (console only) |

`provideBrowserGlobalErrorListeners()` is in `app.config.ts` of newly generated apps; add it to older ones. Without it, errors outside Angular's own calls only appear in the console.

> **Note:** `ErrorHandler` does not stop anything. After it runs, the app carries on, possibly with a half-updated view. It is a reporting hook, not a `try`/`catch` that rescues the screen.

## A global `ErrorHandler`

The default `ErrorHandler` logs to the console. Replace it to report errors and tell the user something went wrong:

```ts
import { ErrorHandler, Injectable, Injector, inject, isDevMode } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { NotificationService } from './notification.service';   // your toast/snackbar service

@Injectable()
export class AppErrorHandler implements ErrorHandler {
  private readonly injector = inject(Injector);

  handleError(error: unknown): void {
    if (isDevMode()) console.error(error);

    if (isChunkLoadError(error)) {
      // a new version was deployed and the old lazy chunk is gone
      this.notify('A new version is available. Reload the page to continue.');
      return;
    }

    const reference = crypto.randomUUID().slice(0, 8);
    const status = error instanceof HttpErrorResponse ? error.status : undefined;   // an HTTP error nobody handled
    const stack = error instanceof Error ? error.stack : undefined;
    this.report({ reference, status, message: String(error), stack, url: location.href });
    this.notify(`Something went wrong. Reference: ${reference}`);
  }

  // Resolve dependencies lazily: injecting HttpClient or Router in the constructor
  // can create a circular dependency (NG0200) because they may need ErrorHandler themselves.
  private report(entry: object) {
    this.injector.get(HttpClient).post('/api/client-errors', entry).subscribe({ error: () => {} });
  }

  private notify(message: string) {
    this.injector.get(NotificationService).error(message);
  }
}

function isChunkLoadError(error: unknown): boolean {
  // the wording differs between browsers; Chrome: "Failed to fetch dynamically imported module"
  return error instanceof Error && /dynamically imported module|Importing a module script failed/i.test(error.message);
}
```

Register it in `app.config.ts` next to the global listeners: `providers: [provideBrowserGlobalErrorListeners(), { provide: ErrorHandler, useClass: AppErrorHandler }, ...]` (both `ErrorHandler` and `provideBrowserGlobalErrorListeners` come from `@angular/core`).

`/api/client-errors` is an endpoint you would add to the API; the Task API does not have one. Whatever you report to, swallow failures of the report itself (the empty `error` callback), or a reporting error is reported again in a loop. In real projects the reporting is usually a hosted error-tracking SDK, which also groups errors and uses source maps (below).

Navigation errors (a guard or resolver throws, a lazy route fails to load) can also be handled in the router with `provideRouter(routes, withNavigationErrorHandler((error) => ...))`, which lets you redirect to an error page instead of leaving the user on a dead link.

| ASP.NET Core `GlobalExceptionMiddleware` | Angular `ErrorHandler` |
| --- | --- |
| Catches exceptions from everything after it in the pipeline | Receives errors from code Angular runs, plus global listeners |
| Logs with `ILogger`, then writes a `ProblemDetails` response | Logs or reports, then shows a notification; it returns nothing |
| Hides details for 500 (`"Internal server error"`) | Must not show stack traces or raw messages to users either |
| Adds `traceId` so a client can quote it | Shows a reference so a user can quote it |

## The error responses the Task API sends

Before mapping errors onto the UI, list what the API actually returns. The Task API (`Phase2-ASP.NetAndBackend/ASP.Net Core/Examples/Task_Management_System_API/`) has more than one error shape, depending on which layer rejected the request. ASP.NET Core serialises with camelCase names, so `Message` becomes `message`:

| Source in the API | Status | Body |
| --- | --- | --- |
| `ValidationFilter` (a FluentValidation validator failed) | 400 | `{ message: "Validation Failed", instance, traceId, errors: [{ field, errors: [...] }] }` |
| `[ApiController]` model binding (malformed JSON, missing required record property) | 400 | `ValidationProblemDetails`: `{ title, status, errors: { Field: [...] }, traceId }` |
| Controller translating a `Result<T>` failure | 400, 404, 408, 409, 500 | `{ error: "A task with this name already exists" }` |
| `AuthController` register / login | 400 / 401 | `{ errors: ["...", "..."] }` |
| `GlobalExceptionMiddleware` | 400, 401, 404, 500 | `ProblemDetails`: `{ title, status, detail, instance, traceId }` |
| JWT bearer authentication / authorization | 401 / 403 | Empty body, `WWW-Authenticate` header |
| Rate limiter | 429 | Plain text `Too many requests. Please try again later.`, header `Retry-After-Sec: 5` |
| No response at all (API down, CORS blocked, offline) | 0 | No body |

Two examples. A `POST /api/Task` with an empty title and a past due date (other fields valid) fails in `ValidationFilter`:

```json
{
  "message": "Validation Failed",
  "instance": "/api/Task",
  "traceId": "0HNA1B2C3D4E5:00000003",
  "errors": [
    { "field": "Title", "errors": ["Title should be provided and cannot be empty"] },
    { "field": "DueDate", "errors": ["The Due Date must be in the future."] }
  ]
}
```

If a service threw `new KeyNotFoundException("Task not found")`, `GlobalExceptionMiddleware` would answer with `{ "title": "Resource Not Found", "status": 404, "detail": "Task not found", "instance": "/api/Task/<id>", "traceId": "..." }`.

Details that matter for the client:

- `field` is the C# property name (`Title`, `ProjectId`, `DueDate`), PascalCase, while the Angular form controls are camelCase (`title`). Keys in `ValidationProblemDetails` are property names too, or JSON paths such as `$.dueDate` when the body could not be parsed.
- `[ApiController]`'s automatic 400 runs **before** `ValidationFilter`, so the same endpoint can answer with either 400 shape: a register request with no `email` property at all gets `ValidationProblemDetails` (the record's non-nullable `string Email` is implicitly required), while `"email": "abc"` gets the `ValidationFilter` shape.
- The middleware sends `detail` with the exception message for 4xx statuses and the fixed text `"Internal server error"` for 500, so `detail` is safe to show for 4xx only.
- `traceId` is `HttpContext.TraceIdentifier`. Show it to the user on server errors so support can match it to the server's logs.
- The rate limiter's header is the non-standard `Retry-After-Sec`, not the standard `Retry-After`.

The C# side of this (why `ProblemDetails`, `AddProblemDetails`, `IExceptionHandler`) is in Phase 2's [Problem Details notes](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/problem-details-notes.md) and [Global Exception Handling](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/9.ASP_GlobalExceptionHandling.md).

## Normalising every shape into one type

Components should not know about eight body shapes. One function turns any `HttpErrorResponse` into a single `ApiError`:

```ts
// api-error.ts
import { HttpErrorResponse } from '@angular/common/http';

export interface ApiError {
  status: number;
  message: string;                         // safe to show to the user
  fieldErrors: Record<string, string[]>;   // keyed by camelCase form-control name
  traceId?: string;
  retryAfterSeconds?: number;
}

type JsonObject = Record<string, unknown>;

const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const textOf = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const stringsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** "Title" → "title", "$.dueDate" → "dueDate" */
const toControlName = (field: string): string => {
  const name = field.replace(/^\$\./, '');
  return name.charAt(0).toLowerCase() + name.slice(1);
};

const defaultMessages: Record<number, string> = {
  0: 'Cannot reach the server. Check your connection and try again.',
  400: 'Some of the information is not valid.',
  401: 'Your session has expired. Please sign in again.',
  403: "You don't have permission to do that.",
  404: 'This item no longer exists.',
  408: 'The request took too long. Please try again.',
  409: 'This conflicts with existing data.',
  429: 'Too many requests. Wait a few seconds and try again.',
};

export function toApiError(err: HttpErrorResponse): ApiError {
  const body: unknown = err.error;
  const fallback = defaultMessages[err.status] ?? 'Something went wrong on our side. Please try again later.';
  const result: ApiError = { status: err.status, message: fallback, fieldErrors: {} };

  if (err.status === 429) {
    const seconds = Number(err.headers.get('Retry-After-Sec') ?? err.headers.get('Retry-After'));
    if (seconds > 0) result.retryAfterSeconds = seconds;
    return result;
  }

  if (!isObject(body)) return result;                       // empty 401/403, plain text, status 0

  result.traceId = textOf(body['traceId']);
  const formErrors: string[] = [];
  const errors = body['errors'];

  if (Array.isArray(errors)) {
    for (const item of errors) {
      if (typeof item === 'string') {
        formErrors.push(item);                              // AuthController: { errors: ["..."] }
      } else if (isObject(item) && typeof item['field'] === 'string') {
        result.fieldErrors[toControlName(item['field'])] = stringsOf(item['errors']);   // ValidationFilter
      }
    }
  } else if (isObject(errors)) {
    for (const [key, value] of Object.entries(errors)) {
      result.fieldErrors[toControlName(key)] = stringsOf(value);                     // ValidationProblemDetails
    }
  }

  const detail = err.status < 500 ? textOf(body['detail']) : undefined;            // ProblemDetails, 4xx only
  result.message = formErrors[0] ?? textOf(body['error']) ?? detail ?? fallback;    // { error } from Result<T>
  return result;
}
```

The function trusts nothing about the body (it is `unknown`, checked field by field), because error bodies come from many layers: the API, a reverse proxy's HTML error page, or nothing at all. The general technique of validating untrusted JSON is in [Runtime validation and API contracts](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md).

## Showing errors in the UI

### Field errors on a reactive form

```ts
// form-errors.ts
import { FormGroup } from '@angular/forms';

/** Puts each server message on its form control; returns messages that matched no control. */
export function applyServerErrors(form: FormGroup, fieldErrors: Record<string, string[]>): string[] {
  const unmatched: string[] = [];
  for (const [field, messages] of Object.entries(fieldErrors)) {
    const control = form.get(field);
    if (control && messages.length) {
      control.setErrors({ ...control.errors, server: messages[0] });
      control.markAsTouched();
    } else {
      unmatched.push(...messages);
    }
  }
  return unmatched;
}
```

```ts
// task-form.ts (the save method)
import { HttpErrorResponse } from '@angular/common/http';
import { finalize } from 'rxjs';

protected save() {
  this.saving.set(true);
  this.formError.set(null);

  this.taskApi
    .create(this.form.getRawValue())
    .pipe(finalize(() => this.saving.set(false)))
    .subscribe({
      next: (task) => this.router.navigate(['/tasks', task.id]),
      error: (err: unknown) => {
        if (!(err instanceof HttpErrorResponse)) throw err;   // a bug, not an API answer: let ErrorHandler have it

        const apiError = toApiError(err);
        const unmatched = applyServerErrors(this.form, apiError.fieldErrors);
        const shownOnFields = Object.keys(apiError.fieldErrors).some((field) => this.form.get(field) !== null);

        this.formError.set(unmatched[0] ?? (shownOnFields ? null : apiError.message));
        this.traceId.set(apiError.status >= 500 ? apiError.traceId ?? null : null);
      },
    });
}
```

```html
<input id="title" formControlName="title" />   <!-- plus the aria-invalid / aria-describedby wiring from Topic 29 -->
@if (showError('title')) {
  <p id="title-error" class="field-error">
    {{ form.controls.title.getError('server') ?? 'Enter a title of up to 256 characters.' }}
  </p>
}

@if (formError(); as message) {
  <div class="form-error" role="alert">
    {{ message }}
    @if (traceId(); as id) { <span>Reference: {{ id }}</span> }
  </div>
}
```

A `server` error disappears on its own: the next time the user edits the field, Angular re-runs the control's validators and replaces its errors with their result. The accessible wiring (`aria-describedby`, `aria-invalid`, error summary and focus) is explained in [Accessibility](../29-accessibility/notes.md).

### What each status should do

| Status | Meaning for the user | Typical UI |
| --- | --- | --- |
| 400 with field errors | Fix these fields | Inline messages, error summary, focus moved to it |
| 400 / 409 without fields | The request conflicts with data ("A task with this name already exists") | Message near the form; a known 409 can be attached to the relevant field |
| 401 | Session expired | The interceptor refreshes the token and retries, or sends the user to sign in ([Topic 23](../23-authentication-and-authorization/notes.md)) |
| 403 | Not allowed | Explain, and hide the action in future (the UI should not offer it) |
| 404 | Gone | A "not found" state for the page, or remove the item from the list |
| 429 | Slow down | Wait `retryAfterSeconds`, then retry once or let the user retry |
| 5xx | Our fault | Generic message plus the reference (`traceId`); keep the user's input |
| 0 | Can't reach the server | Offline banner, retry button; keep the user's input |

Interceptors can take over the parts that are the same everywhere (redirect on 401, a retry on 503, a global offline banner); that design is in [HTTP interceptors](../22-http-interceptors/notes.md). Field errors stay with the form that sent the request.

## Debugging Angular apps

### Browser DevTools and the editor

- **Source maps.** Development builds (`ng serve`) ship source maps, so the Sources panel shows your `.ts` files. Set breakpoints there, or add a `debugger;` statement.
- **VS Code.** New CLI workspaces include `.vscode/launch.json` with an "ng serve" configuration that starts the dev server and attaches the debugger to Chrome, so breakpoints in the editor work.
- **Network panel.** Every `HttpErrorResponse` starts here: check the status, the response body (which error shape?), the request headers (is the `Authorization` header there?) and, for status 0, whether a CORS preflight failed ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)).
- **Console.** Angular's development-mode error messages include the error code and a link to its page on angular.dev.

### Angular DevTools

A browser extension for Chrome and Firefox that adds an "Angular" tab to DevTools. It only works on **development builds**; production builds strip the debug information it needs.

| Tab | Use it to |
| --- | --- |
| Components | Browse the component tree, see and edit inputs, signals and properties, see which directives sit on an element, jump to the source |
| Profiler | Record change detection cycles and see which components took the time |
| Injector Tree | See the environment and element injector hierarchy and which providers each injector has |
| Router Tree | See the application's route configuration |
| Signal graph (in the Components tab) | See how a component's signals, computeds and effects depend on each other (apps built with Angular 19 or later) |

### The `ng` helpers in the console

In development mode Angular exposes debugging functions on a global `ng` object. Select an element in the Elements panel (the console calls it `$0`), then:

```ts
ng.getComponent($0)            // the component instance whose host element is $0
ng.getOwningComponent($0)      // the component whose template contains $0
ng.getContext($0)              // the template context, e.g. the @for item and $index
ng.getInjector($0)             // the element injector; .get(TaskStore) returns the service instance
ng.getListeners($0)            // event listeners Angular registered on $0
ng.applyChanges(ng.getComponent($0))   // run change detection after you changed something by hand
```

### Production debugging

Production builds are minified and have no Angular debug helpers. To make their stack traces readable, generate **hidden** source maps, which are written to disk but not referenced from the bundles, by setting `"sourceMap": { "scripts": true, "styles": false, "hidden": true, "vendor": false }` in the production configuration of `angular.json`, and upload them to your error-tracking service rather than to the web server.

Production builds also shorten Angular's error messages, but the `NGxxxx` code stays, so you can still look it up.

## Common `NGxxxx` error codes

Runtime errors start with `NG0` (`NG0201`); compiler errors use four digits from `NG1001` up (`NG8001`). Each has a page at `angular.dev/errors/<code>` with causes and fixes. The ones you will meet most:

| Code | Title on angular.dev | Usual cause | Fix |
| --- | --- | --- | --- |
| NG0100 | Expression Changed After Checked | A binding's value changed after change detection checked it (development mode only) | See [Change detection and zoneless](../35-change-detection-and-zoneless/notes.md) |
| NG0200 | Circular Dependency in DI | Service A injects B, which injects A | Split the shared part into a third service, or inject lazily |
| NG0201 | No Provider Found | Injecting a service nobody provides: missing `providedIn: 'root'`, missing `provideHttpClient()`, provider in the wrong injector | Add the provider at the right level ([Topic 11](../11-dependency-injection-and-services/notes.md)) |
| NG0203 | `inject()` must be called from an injection context | `inject()` inside a method, callback or `setTimeout` | Call it in a field initializer or constructor, or wrap the call in `runInInjectionContext` |
| NG0302 | Pipe Not Found | Pipe used in a template but not in the component's `imports` | Import the pipe |
| NG8002 (runtime: NG0303) | Invalid Attribute ("Can't bind to '…' since it isn't a known property of '…'") | Typo in an input name, or the directive that defines it is not imported (`[formGroup]` without `ReactiveFormsModule`) | Fix the name or add the import |
| NG8001 (runtime: NG0304) | Invalid Element ("'…' is not a known element") | Child component not in the parent's `imports`, or a wrong selector | Import the component; for real web components add `CUSTOM_ELEMENTS_SCHEMA` |
| NG0600 | Signal write in a disallowed context | Calling `set()` or `update()` inside a `computed`, a `linkedSignal` computation or a method called from the template | Derive with `computed` or `linkedSignal`, or write in an event handler, lifecycle hook or effect |
| NG0950 | Required input is accessed before a value is set | Reading an `input.required()` in the constructor or a field initializer | Read it in the template, a `computed`, or `ngOnInit` and later |
| NG0955 | Track expression resulted in duplicated keys for a given collection | `@for (...; track item.name)` with repeated names | Track by a unique id |
| NG0956 | Tracking expression caused re-creation of the DOM structure | Tracking by object identity on data that is refetched | Track by a stable id |
| NG01203 | Missing value accessor | `formControlName` or `ngModel` on an element without a value accessor, or a custom control that does not provide `NG_VALUE_ACCESSOR` | Implement `ControlValueAccessor` ([Topic 18](../18-reactive-forms/notes.md)) |
| NG05104 | Root element was not found | The bootstrapped component's selector is missing from `index.html` | Make the selector and `index.html` match |

The NG03xx codes are the runtime versions of the NG8xxx compile errors; with the CLI's ahead-of-time compiler you normally see the NG8xxx form at build time. Extended diagnostics (`NG81xx`) are warnings about suspicious template code; they are covered in [Linting, formatting and strict templates](../34-linting-formatting-strict-templates/notes.md).

## Common Mistakes

- **Handling every HTTP error in the global `ErrorHandler`**, so the user gets "Something went wrong" instead of "Title is required".
- **Showing `err.message` from an `HttpErrorResponse`** (`Http failure response for http://...: 400 Bad Request`), which means nothing to a user.
- **Showing `detail` from a 500**, or stack traces in production.
- **Assuming one error shape.** The Task API alone has several, and proxies return HTML; check the body before reading properties.
- **Mapping `Title` onto a control named `title` with `form.get('Title')`**, which returns `null`, so server errors silently disappear. Convert the case and show unmatched messages at form level.
- **Subscribing without an error callback**, so a failed request leaves the spinner running forever. Reset loading state in `finalize`.
- **Injecting `HttpClient` or `Router` into the `ErrorHandler` constructor**, which can cause NG0200 at startup; resolve them lazily.
- **Reporting errors from the error reporter**, creating an endless loop when the reporting endpoint is down.

## Key Takeaways

- Expected failures (4xx, offline) are handled at the call site and shown in context; unexpected failures (bugs) go to one global `ErrorHandler`, just as the Task API splits `Result<T>` from `GlobalExceptionMiddleware`.
- Angular sends errors from code it runs (constructors, hooks, templates, effects, the `async` pipe) to `ErrorHandler`; `provideBrowserGlobalErrorListeners()` adds the browser's `error` and `unhandledrejection` events.
- A custom `ErrorHandler` reports, notifies and keeps its dependencies lazy; it doesn't rescue the view.
- List the API's real error shapes, then normalise them into one `ApiError` with a user-safe message, camelCase field errors, a `traceId` and retry information.
- Put field errors on form controls with `setErrors({ server })`; show unmatched errors at form level; show the trace id for server errors.
- Debug with source maps and the Network panel, Angular DevTools (development builds only) and the `ng.getComponent` family in the console; use hidden source maps in production.
- `NG0xxx` codes are runtime errors and `NG1xxx`–`NG9xxx` compiler errors; look each one up on angular.dev.

## Interview Questions

### Junior (0–1 year)

**Q1. What is Angular's `ErrorHandler`, and how do you replace it?**
It is the service Angular calls with errors thrown in code it runs for you: constructors, lifecycle hooks, template expressions and event handlers, effects and the `async` pipe. The default implementation logs to the console. To replace it, write a class that implements `ErrorHandler` with a `handleError(error)` method and provide it with `{ provide: ErrorHandler, useClass: AppErrorHandler }` in `app.config.ts`. Typical jobs are reporting the error to a logging service and showing a generic message.

**Q2. What does an `HttpErrorResponse` contain, and what does status 0 mean?**
It has the HTTP `status` and `statusText`, the response `headers`, the `url`, a generated `message`, and `error`: the response body, parsed as JSON when possible, otherwise text, or `null`. Status 0 means no HTTP response arrived at all: the server is down, the network is offline, the request was blocked by CORS or a browser extension, or it timed out at the network level. There is no body to read, so show a "can't reach the server" message.

**Q3. You see "NG0201: No provider for TaskApi found". What does it mean and how do you fix it?**
Something injected `TaskApi`, but no injector in the chain has a provider for it. Usually the service is missing `@Injectable({ providedIn: 'root' })`, a required `provide...()` function is missing (for example `provideHttpClient()` for `HttpClient`), or the provider is registered on a component or lazy route that is not an ancestor of the place that injects it. Add the provider at the right level.

**Q4. A child component's selector causes "is not a known element" (NG8001). Why?**
In standalone Angular, a component's template can only use components, directives and pipes listed in its own `imports`. The parent template uses `<app-task-card>` but `TaskCard` is not in the parent's `imports` (or the selector is misspelled). Add it to `imports`. For real custom elements (web components) that Angular should ignore, add `CUSTOM_ELEMENTS_SCHEMA` to `schemas`.

**Q5. What is Angular DevTools, and why doesn't it work on the production site?**
It is a Chrome and Firefox extension that adds an Angular tab to DevTools: a component tree with editable inputs, properties and signals, a change-detection profiler, injector and router trees, and a signal dependency graph. It relies on debug information that only development builds contain, so it cannot inspect an optimised production build. To debug production you use hidden source maps with an error tracker, or reproduce with a development build.

### Mid-level (2–4 years)

**Q6. Which errors reach `ErrorHandler` automatically, and which do not?**
Angular routes errors from code it invokes: constructors, lifecycle hooks, template bindings and listeners, effects, and Observables consumed with the `async` pipe. It does not catch errors in code you call directly, such as a `subscribe` callback, a promise you don't await or a `setTimeout`; those surface as the browser's `error` and `unhandledrejection` events, which `provideBrowserGlobalErrorListeners()` forwards to `ErrorHandler`. An `HttpClient` call you subscribe to with an `error` callback never reaches it, which is correct for expected failures. Resources (`resource`, `httpResource`) expose errors through their `error()` signal instead.

**Q7. How do you show the Task API's validation errors next to the right form fields?**
First normalise the body. The `ValidationFilter` shape has `errors: [{ field: "Title", errors: [...] }]`, and the `[ApiController]` shape has `errors: { "Title": [...] }`. Convert each PascalCase C# property name to the camelCase control name, then call `control.setErrors({ ...control.errors, server: message })` and `markAsTouched()` so it shows. Collect messages whose field has no control and show them in a form-level message. The template shows `getError('server')` with the same `aria-describedby` wiring as client-side errors, and the server error disappears when the user edits the field, because the validators run again.

**Q8. The same Task API endpoint sometimes returns `{ message, errors: [...] }` and sometimes `{ title, errors: { ... } }` for a 400. Why?**
Two different layers reject the request. Model binding runs first: with `[ApiController]`, an invalid model state (malformed JSON, a wrong type, or a missing non-nullable property on a record such as `RegisterUserRequest`) is answered automatically with `ValidationProblemDetails` before any action filter runs. Only if binding succeeds does the app's `ValidationFilter` run the FluentValidation validator, which returns its own `{ Message, Instance, TraceId, Errors }` body. The client must handle both, ideally in one normaliser, and the API team should ideally converge on one shape (see Q15).

**Q9. What should a custom global `ErrorHandler` do, and what should it avoid?**
It should log in development, report the error with context (route, user action, app version, a reference id, any server trace id) to a tracking service, show a short generic message with that reference, and detect special cases such as chunk-load errors after a deployment. It should avoid showing technical messages to users, handling expected HTTP errors that belong to a form, swallowing errors silently, throwing or reporting recursively when its own reporting fails, and injecting heavy services in its constructor, which can cause NG0200 at startup; resolve them lazily through `Injector`.

**Q10. How do you inspect and change a component's state in a running app without adding `console.log`?**
Use Angular DevTools' Components tab to select the component and view or edit its inputs, properties and signals. Or select the element in the Elements panel and use the console helpers: `ng.getComponent($0)` for the instance, `ng.getContext($0)` for `@for` variables, `ng.getInjector($0).get(SomeService)` for a service. After changing a value by hand, `ng.applyChanges(component)` runs change detection so the view updates. Breakpoints in the original TypeScript work because development builds include source maps.

**Q11. When do you get NG0203 ("`inject()` must be called from an injection context"), and how do you fix it?**
`inject()` only works while Angular is creating something: in a constructor, a field initializer, a factory, or a function called from those (functional guards, resolvers and interceptors run in one too). Calling it later, inside a method, a `subscribe` callback, an `async` continuation or a `setTimeout`, throws NG0203. Move the `inject()` to a field initializer and keep the reference, or, when you really need to create something later, capture an `Injector` up front and use `runInInjectionContext(injector, () => ...)`.

### Senior (5+ years)

**Q12. After each deployment, some users get a blank page or a dead link when they navigate. How do you diagnose and fix it?**
That pattern points at lazy chunks. Users still running the previous version request a chunk file name (content-hashed) that the new deployment deleted, so the dynamic `import()` fails with a "failed to fetch dynamically imported module" error and the navigation never completes. Confirm it in the error tracker (the error clusters right after deployments) and in the Network panel (404 on a `chunk-*.js`). Fixes: keep the previous deployment's chunks available for a while (deploy to versioned storage instead of replacing the folder); serve `index.html` with `Cache-Control: no-cache` so new visits get new chunk names while hashed chunks are cached long-term; detect the error in `ErrorHandler` or `withNavigationErrorHandler` and offer a reload, or reload automatically once (guard against loops). A service worker can also prompt users when a new version is available ([PWA and service workers](../38-pwa-and-service-workers/notes.md)). Recommendation: immutable, versioned asset hosting plus a no-cache `index.html`, with a "new version, reload" handler as the safety net.

**Q13. Design error reporting for an Angular front end and an ASP.NET Core API in production.**
Correlate both sides. Every request carries a correlation id (W3C `traceparent`, or an `X-Correlation-Id` added by an interceptor), the API logs it and returns it in error bodies (the Task API already returns `traceId`), and the client includes it in its own reports. The client reports unexpected errors through `ErrorHandler` and the global listeners to an error-tracking service with the app version, route and recent user actions, using hidden source maps uploaded at build time so stack traces point to TypeScript. Scrub personal data and tokens before sending, sample or rate-limit noisy errors, and group by fingerprint. Users see a short reference they can quote. Recommendation: one correlation id across browser, API and logs, client reporting through `ErrorHandler` with hidden source maps, and dashboards that alert on new error groups after each release.

**Q14. Users report "Something went wrong" messages, but the server logs show no errors at the same time. How do you investigate?**
The failure is probably not a server exception. List what produces that message: client-side bugs (which never reach the server), status 0 (API unreachable, CORS failure, DNS, a corporate proxy or an ad blocker), a 429 from the rate limiter (the Task API answers 429 with plain text when 10 requests per 5 seconds per `X-ClientId` are exceeded, or when its global concurrency limit of 5 is reached; with its Serilog minimum level set to `Error`, nothing about those rejections reaches the log files), or a reverse proxy's 502/504 page. Check the client error reports for status codes and error types, reproduce with the Network panel open, and compare with proxy or gateway logs. Fix the gaps: report client errors with status and correlation id, give 0, 429 and 5xx distinct messages, and log rate-limit rejections on the server. Recommendation: never let different failures share one generic message in telemetry; record the status and error type, even if the user sees a friendly text.

**Q15. The Task API returns at least six different error shapes. As the lead, how would you standardise the error contract without breaking the existing Angular client?**
Target RFC 9457 Problem Details everywhere. In the API: `AddProblemDetails()` with an `IExceptionHandler` replacing the custom middleware; make `ValidationFilter` return `ValidationProblemDetails` (`errors` as a field-to-messages map, the same shape as `[ApiController]`'s automatic response); have controllers return `Problem(...)` for `Result<T>` failures, with a machine-readable `code` extension (`task.duplicateName`) besides the human text; wrap the rate limiter's rejection in Problem Details with a standard `Retry-After` header; and include `traceId` in all of them. Publish the shapes in the OpenAPI document. On the client, the normaliser already isolates components from the shapes, so update it to prefer the new format while still accepting the old ones during the transition, then delete the legacy branches once every endpoint is migrated. Recommendation: one Problem Details contract with stable error codes, rolled out endpoint by endpoint behind a tolerant client normaliser, with contract tests that fail the build when an endpoint returns anything else.

> **Note:** Related questions answered elsewhere: [HTTP interceptors](../22-http-interceptors/notes.md) (global error, retry and loading handling in interceptors), [Authentication and authorization](../23-authentication-and-authorization/notes.md) (refreshing tokens on 401), [Change detection and zoneless](../35-change-detection-and-zoneless/notes.md) (NG0100), [HttpClient](../20-httpclient/notes.md) (`HttpErrorResponse` basics), [Problem Details in ASP.NET Core](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/problem-details-notes.md) (the server side).

## References

- [Angular: Unhandled errors in Angular](https://angular.dev/best-practices/error-handling)
- [Angular API: `ErrorHandler`](https://angular.dev/api/core/ErrorHandler)
- [Angular: Error encyclopedia](https://angular.dev/errors)
- [Angular: DevTools overview](https://angular.dev/tools/devtools)
- [Angular API: `getComponent` and the other global debugging utilities](https://angular.dev/api/core/globals/getComponent)
- [Angular: Workspace configuration (source map options)](https://angular.dev/reference/configs/workspace-config)
- [Angular API: `HttpErrorResponse`](https://angular.dev/api/common/http/HttpErrorResponse)
- [Microsoft Learn: Handle errors in ASP.NET Core APIs](https://learn.microsoft.com/en-us/aspnet/core/web-api/handle-errors)
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457)
- [MDN: `Window: unhandledrejection` event](https://developer.mozilla.org/en-US/docs/Web/API/Window/unhandledrejection_event)
