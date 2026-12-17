# Project 2: Angular Client for the Task Management API

> Project · Topic 2 · Examples run in an Angular CLI app built step by step in this note (setup: [Topic 1](../../02-angular/01-overview-cli-and-project-structure/notes.md))

This project builds a complete Angular front end for the Phase 2 [Task Management System API](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/Examples/Task_Management_System_API/ProjectRelatedStuff.md): register and log in against `api/auth`, keep the session alive with the API's rotating refresh tokens, list and filter tasks, create and edit them with the API's validation messages shown next to each field, and an admin-only area. It is the Angular version of [Project 1](../01-typed-api-client/notes.md), and it reuses that project's contract types, decoders and error mapping. There are no demo files, because an Angular CLI workspace needs `node_modules`; every step shows the files to create, and links the Angular topic that explains the API it uses. Where the API's own code forces a design decision (no CORS, a refresh endpoint that needs a valid access token, no role claims in the token), the note says so and shows the server change.

## What You Build

| Step | Feature | Angular topics used |
| --- | --- | --- |
| 1 | Workspace and dev proxy | [CLI and project structure](../../02-angular/01-overview-cli-and-project-structure/notes.md), [Dev proxy, CORS and configuration](../../02-angular/24-dev-proxy-cors-and-configuration/notes.md) |
| 2 | Shared API code from Project 1 | [Runtime validation](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md) |
| 3 | Routes, lazy pages and the app shell | [Routing and lazy loading](../../02-angular/15-routing-and-lazy-loading/notes.md), [Control flow](../../02-angular/04-control-flow/notes.md) |
| 4 | `AuthService` with signals | [Signals](../../02-angular/06-signals/notes.md), [Dependency injection](../../02-angular/11-dependency-injection-and-services/notes.md), [Authentication](../../02-angular/23-authentication-and-authorization/notes.md) |
| 5 | Interceptors: `X-ClientId`, access token, refresh | [HTTP interceptors](../../02-angular/22-http-interceptors/notes.md), [RxJS operators](../../02-angular/13-rxjs-operators/notes.md) |
| 6 | Login and register pages, server errors on fields | [Reactive forms](../../02-angular/18-reactive-forms/notes.md), [Error handling](../../02-angular/31-error-handling-and-debugging/notes.md) |
| 7 | Guards | [Guards and resolvers](../../02-angular/16-guards-and-resolvers/notes.md) |
| 8 | Task list: filter, paging, status, delete | [Data fetching with signals](../../02-angular/21-resource-and-httpresource/notes.md), [Inputs](../../02-angular/05-inputs-and-outputs/notes.md), [Pipes](../../02-angular/10-pipes/notes.md) |
| 9 | Create/edit form with server validation | [Reactive forms](../../02-angular/18-reactive-forms/notes.md), [HttpClient](../../02-angular/20-httpclient/notes.md) |
| 10 | Admin-only area (plus the API changes it needs) | [Guards and resolvers](../../02-angular/16-guards-and-resolvers/notes.md) |
| 11 | Tests for the risky parts | [Unit and component testing](../../02-angular/32-unit-and-component-testing/notes.md) |

## Before You Start: Three Facts From the API's Code

Run the API first. The root `CLAUDE.md` (section "Commands", ".NET notes projects") lists its startup prerequisites (SQL Server, the JWT key files and the admin password variable); plain `dotnet run` serves `http://localhost:5287`. Project 1 has the [full route table and error shapes](../01-typed-api-client/notes.md). Three things in the API's code shape this client:

| Fact | Where | Consequence for the Angular app |
| --- | --- | --- |
| There is no CORS policy | `Program.cs` never calls `AddCors` | The browser blocks calls from `localhost:4200` to `localhost:5287`. Use the dev-server proxy (Step 1) |
| `api/auth/refresh` is `[Authorize]` and checks that the refresh token belongs to the caller | `AuthController`, `IdentityService.RefreshTokenAsync` | Refresh while the access token is still valid. A refresh after expiry fails, so refresh-on-401 needs the server change in Step 10 |
| Access tokens carry no role claims | `TokenService.GenerateTokens` ("add roles, will see how to add roles later") | The client cannot tell admins apart, and no endpoint is admin-only. Step 10 adds both |

## Step 1: Workspace and Dev Proxy

```bash
npm install -g @angular/cli
ng new task-client --style=scss --ssr=false
cd task-client
```

`ng new` asks a few more questions depending on your CLI version; the defaults are fine. Create `proxy.conf.json` in the workspace root:

```json
{
  "/api": {
    "target": "http://localhost:5287",
    "secure": false
  }
}
```

Add `"proxyConfig": "proxy.conf.json"` to the `options` of the `serve` target in `angular.json` (or run `ng serve --proxy-config proxy.conf.json`). The browser now talks only to `http://localhost:4200`, and the dev server forwards `/api/*` to the API, so every call is same-origin and CORS never applies. `secure: false` only matters if you point `target` at the API's `https` profile and its development certificate. In production, serve the built app from the API's `wwwroot` (same origin again) or add a CORS policy; both are covered in [Building and deploying with ASP.NET Core](../../02-angular/41-building-and-deploying-with-aspnet-core/notes.md).

The layout this note builds:

```text
src/app/
  app.ts  app.config.ts  app.routes.ts
  core/
    api/     types.ts  decoders.ts  api-error.ts  http-error.ts
    auth/    jwt.ts  auth.service.ts  client-id.interceptor.ts  auth.interceptor.ts  guards.ts
    forms/   server-errors.ts  field-errors.ts
  features/
    auth/    login-page.ts  register-page.ts
    tasks/   task-list-page.ts  task-form-page.ts
    admin/   admin.routes.ts  users-page.ts
```

## Step 2: Reuse Project 1's Contracts and Error Mapping

Copy `types.ts` from Project 1 to `core/api/types.ts`. Copy section 1 of its `client.ts` (the decoders) to `core/api/decoders.ts` and section 2 (`toFieldKey`, `toApiError`) to `core/api/api-error.ts`. Remove the `.ts` extensions from the imports: the Angular CLI resolves modules like a bundler, so `import type { TaskResponse } from './types'` is the normal form. Add the project list contract, which Project 1 did not need:

```ts
// core/api/types.ts (addition)
export interface ProjectListResponse {
  projects: ProjectResponse[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

// core/api/decoders.ts (addition)
export const projectList = object<ProjectListResponse>({
  projects: arrayOf(projectResponse),
  page: integer,
  pageSize: integer,
  totalCount: integer,
  totalPages: integer,
});
```

`HttpClient` reports failures as `HttpErrorResponse`, with the body already parsed (`error.error` is an object, a string or `null`). One adapter turns it into Project 1's `ApiError`, so the whole app has a single error vocabulary:

```ts
// core/api/http-error.ts
import { HttpErrorResponse } from '@angular/common/http';
import { toApiError } from './api-error';
import { DecodeError } from './decoders';
import type { ApiError } from './types';

export function fromHttpError(err: unknown): ApiError {
  if (err instanceof DecodeError) return { kind: 'invalid-response', status: 200, path: err.path, reason: err.message };
  if (!(err instanceof HttpErrorResponse)) return { kind: 'network', message: String(err) };
  if (err.status === 0) return { kind: 'network', message: err.message }; // no response at all
  const text = err.error == null ? '' : typeof err.error === 'string' ? err.error : JSON.stringify(err.error);
  const headers = new Headers(err.headers.keys().map((name): [string, string] => [name, err.headers.get(name) ?? '']));
  return toApiError(err.status, headers, text);
}

export function messageFor(error: ApiError): string {
  switch (error.kind) {
    case 'validation': return error.message;
    case 'message': return error.messages.join(' ');
    case 'problem': return error.detail ?? error.title;
    case 'unauthorized': return 'Please log in again.';
    case 'forbidden': return 'You do not have permission to do that.';
    case 'rate-limited': return `Too many requests. Try again in ${error.retryAfterSeconds} seconds.`;
    case 'invalid-response': return 'The server sent a response this app does not understand.';
    case 'network': return 'Cannot reach the server. Check your connection.';
    case 'http': return `Request failed (${error.status}).`;
  }
}
```

The `switch` has no `default`, yet it compiles under `strict`: it covers every `kind`, so TypeScript knows the end of the function is unreachable. Add a new `kind` to `ApiError` and this function stops compiling until it handles it.

## Step 3: Routes and the App Shell

```ts
// app.config.ts: keep what the CLI generated and add these providers
import { ApplicationConfig } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { clientIdInterceptor } from './core/auth/client-id.interceptor';
import { authInterceptor } from './core/auth/auth.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withFetch(), withInterceptors([clientIdInterceptor, authInterceptor])),
  ],
};
```

```ts
// app.routes.ts
import { Routes } from '@angular/router';
import { authGuard, roleGuard } from './core/auth/guards';

export const routes: Routes = [
  { path: 'login', title: 'Log in', loadComponent: () => import('./features/auth/login-page').then((m) => m.LoginPage) },
  { path: 'register', title: 'Register', loadComponent: () => import('./features/auth/register-page').then((m) => m.RegisterPage) },
  {
    path: '',
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'tasks' },
      { path: 'tasks', title: 'Tasks', loadComponent: () => import('./features/tasks/task-list-page').then((m) => m.TaskListPage) },
      { path: 'tasks/new', title: 'New task', loadComponent: () => import('./features/tasks/task-form-page').then((m) => m.TaskFormPage) },
      { path: 'tasks/:id/edit', title: 'Edit task', loadComponent: () => import('./features/tasks/task-form-page').then((m) => m.TaskFormPage) },
      { path: 'admin', canMatch: [roleGuard('Admin')], loadChildren: () => import('./features/admin/admin.routes').then((m) => m.ADMIN_ROUTES) },
    ],
  },
  { path: '**', redirectTo: 'tasks' },
];
```

`withComponentInputBinding()` lets pages receive route parameters (`:id`) and query parameters (`?status=Done&page=2`) as signal inputs, the same idea as `[FromRoute]` and `[FromQuery]` in a controller. Every page is lazy-loaded, and the admin bundle is not even downloaded for users whose `roleGuard` fails, because `canMatch` runs before `loadChildren`.

```ts
// app.ts
import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header>
      <nav aria-label="Main">
        @if (auth.isLoggedIn()) {
          <a routerLink="/tasks" routerLinkActive="active">Tasks</a>
          @if (auth.isAdmin()) {
            <a routerLink="/admin" routerLinkActive="active">Admin</a>
          }
          <span>{{ auth.email() }}</span>
          <button type="button" (click)="auth.logout()">Log out</button>
        } @else {
          <a routerLink="/login">Log in</a>
          <a routerLink="/register">Register</a>
        }
      </nav>
    </header>
    <main><router-outlet /></main>
  `,
})
export class App {
  protected readonly auth = inject(AuthService);
}
```

## Step 4: `AuthService`

The access token is a JWT. Its middle part is Base64URL-encoded JSON, so the client can read its claims (`sub`, `email`, `exp`, and roles after Step 10) to shape the UI. Reading is not verifying: anyone can edit a token in the browser, and only the API, which checks the RS256 signature on every request, can trust it.

```ts
// core/auth/jwt.ts
export interface AccessTokenClaims {
  sub: string;
  email?: string;
  exp: number;
  role?: string | string[]; // one role is a string, several are an array
}

export function readClaims(token: string): AccessTokenClaims {
  const base64 = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
  const json = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
  return JSON.parse(json) as AccessTokenClaims; // display only: the API verifies the signature
}
```

The service keeps the session in a signal, so the shell, guards and pages all react to login and logout without subscriptions:

```ts
// core/auth/auth.service.ts
import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, finalize, map, of, shareReplay, throwError } from 'rxjs';
import { authResponse } from '../api/decoders';
import type { LoginRequest, RegisterRequest } from '../api/types';
import { readClaims } from './jwt';

interface Session {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch milliseconds
  email: string;
  roles: string[];
}

const STORAGE_KEY = 'task-client.session';
const REFRESH_MARGIN_MS = 60_000;

function readStoredSession(): Session | null {
  try {
    const session = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as Session | null;
    return session && session.expiresAt > Date.now() ? session : null; // an expired token cannot be refreshed
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = signal<Session | null>(readStoredSession());
  private refreshInFlight: Observable<string> | null = null;

  readonly isLoggedIn = computed(() => this.session() !== null);
  readonly email = computed(() => this.session()?.email ?? '');
  readonly roles = computed(() => this.session()?.roles ?? []);
  readonly isAdmin = computed(() => this.roles().includes('Admin'));

  login(request: LoginRequest): Observable<void> {
    return this.http.post<unknown>('/api/auth/login', request).pipe(map((body) => this.start(body)));
  }

  register(request: RegisterRequest): Observable<void> {
    return this.http.post<unknown>('/api/auth/register', request).pipe(map((body) => this.start(body)));
  }

  accessToken(): string | null {
    return this.session()?.accessToken ?? null;
  }

  /** The current access token, refreshed first when it expires within a minute. */
  validAccessToken(): Observable<string | null> {
    const session = this.session();
    if (!session) return of(null);
    return session.expiresAt - Date.now() > REFRESH_MARGIN_MS ? of(session.accessToken) : this.refresh();
  }

  /** One refresh at a time: concurrent callers share the same request. */
  refresh(): Observable<string> {
    const session = this.session();
    if (!session) return throwError(() => new Error('Not signed in'));
    this.refreshInFlight ??= this.http
      .post<unknown>('/api/auth/refresh', { refreshToken: session.refreshToken })
      .pipe(
        map((body) => {
          this.start(body);
          return this.accessToken() ?? '';
        }),
        finalize(() => (this.refreshInFlight = null)),
        shareReplay(1),
      );
    return this.refreshInFlight;
  }

  logout(reason?: 'expired'): void {
    const session = this.session();
    if (session) {
      // Revoke on the server, but drop the tokens locally whatever the answer is
      this.http
        .post('/api/auth/revoke', { refreshToken: session.refreshToken }, { headers: { Authorization: `Bearer ${session.accessToken}` } })
        .subscribe({ error: () => {} });
    }
    sessionStorage.removeItem(STORAGE_KEY);
    this.session.set(null);
    void this.router.navigate(['/login'], reason ? { queryParams: { reason } } : {});
  }

  private start(body: unknown): void {
    const tokens = authResponse(body, '$'); // runtime check from Project 1
    const claims = readClaims(tokens.accessToken);
    const session: Session = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken, // rotation: always keep the newest one
      expiresAt: Date.parse(tokens.expiredAtUtc),
      email: claims.email ?? '',
      roles: claims.role === undefined ? [] : [claims.role].flat(),
    };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    this.session.set(session);
  }
}
```

**Where the tokens live.** This API returns both tokens in the JSON body, so the browser must store them somewhere scripts can read. The choice is constrained by the API: its refresh endpoint needs a valid access token, so storing only the refresh token would not survive a reload.

| Option | Survives a reload | Shared between tabs | Readable by an XSS payload |
| --- | --- | --- | --- |
| Memory (a signal only) | No: log in again | No | Only while the page runs |
| `sessionStorage` (this project) | Yes, in the same tab | No (a duplicated tab gets a copy) | Yes |
| `localStorage` | Yes | Yes | Yes, and it stays there until removed |
| `HttpOnly` cookie set by a backend-for-frontend | Yes | Yes | No |

`sessionStorage` is a pragmatic choice for a learning project. The production answer is the BFF row, which needs server changes; [Authentication and authorization](../../02-angular/23-authentication-and-authorization/notes.md) compares the patterns.

## Step 5: Interceptors

An interceptor is a function in the `HttpClient` pipeline, the client-side version of ASP.NET Core middleware. They run in the order of the `withInterceptors([...])` array on the way out, and in reverse on the way back.

```ts
// core/auth/client-id.interceptor.ts
import { HttpInterceptorFn } from '@angular/common/http';

const KEY = 'task-client.client-id';

function clientId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

// The API's rate limiter gives each X-ClientId its own bucket of 10 requests per 5 seconds
export const clientIdInterceptor: HttpInterceptorFn = (req, next) =>
  req.url.startsWith('/api/') ? next(req.clone({ setHeaders: { 'X-ClientId': clientId() } })) : next(req);
```

The id is per browser installation, not per user or tab, so one person's tabs share a bucket and two people never do. The auth interceptor attaches the token, refreshes it before it expires, and on a `401` tries one refresh and one retry:

```ts
// core/auth/auth.interceptor.ts
import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth.service';

const PUBLIC = ['/api/auth/login', '/api/auth/register'];
const TOKEN_ENDPOINTS = ['/api/auth/refresh', '/api/auth/revoke'];

const withToken = (req: HttpRequest<unknown>, token: string | null) =>
  token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/') || PUBLIC.includes(req.url)) return next(req);
  const auth = inject(AuthService);

  // refresh and revoke send the current token as they are (refreshing here would recurse)
  if (TOKEN_ENDPOINTS.includes(req.url)) {
    return next(req.headers.has('Authorization') ? req : withToken(req, auth.accessToken()));
  }

  return auth.validAccessToken().pipe(
    switchMap((token) => next(withToken(req, token))),
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401 || !auth.isLoggedIn()) {
        return throwError(() => error);
      }
      // One refresh, one retry. The retry's own errors go straight to the caller: no loop.
      return auth.refresh().pipe(
        switchMap((token) => next(withToken(req, token))),
        catchError((refreshError: unknown) => {
          auth.logout('expired');
          return throwError(() => refreshError);
        }),
      );
    }),
  );
};
```

How it behaves against the API as written:

| Situation | What happens |
| --- | --- |
| Token has more than a minute left | `of(token)`: attached, no extra request |
| Token expires within a minute | `refresh()` first; parallel requests share it through `shareReplay(1)` |
| User idle past expiry, then clicks | The stored session is dropped on reload; without a reload the request gets `401`, the refresh also gets `401` (the API needs a valid token), so the app logs out with `reason=expired` |
| A `401` for another reason (token revoked) | Same path: one refresh attempt, then logout |
| After the server change in Step 10 | The refresh after a `401` succeeds and the original request is retried transparently |

`inject(AuthService)` runs when a request is made, not when `HttpClient` is constructed, so `AuthService` can itself inject `HttpClient` without a circular dependency.

## Step 6: Login and Register, With Server Errors on Fields

The API's messages must appear next to the right field. Project 1's `toApiError` already normalises `"Email"` (FluentValidation) and `"$.dueDate"` (model binding) to control names; one helper puts them on the controls:

```ts
// core/forms/server-errors.ts
import { FormGroup } from '@angular/forms';
import { messageFor } from '../api/http-error';
import type { ApiError } from '../api/types';

/** Sets each server message on its control; returns the messages that belong to no control. */
export function applyServerErrors(form: FormGroup, error: ApiError): string[] {
  if (error.kind !== 'validation') return [messageFor(error)];
  const unmatched: string[] = [];
  for (const [field, messages] of Object.entries(error.fieldErrors)) {
    const control = field ? form.get(field) : null; // "" = an object-level rule
    if (control) {
      control.setErrors({ ...control.errors, server: messages.join(' ') });
      control.markAsTouched();
    } else {
      unmatched.push(...messages);
    }
  }
  return unmatched;
}
```

A `server` error disappears by itself when the user edits the field, because changing the value re-runs the control's validators and replaces its errors. A small component renders client and server errors the same way:

```ts
// core/forms/field-errors.ts
import { Component, input } from '@angular/core';
import { AbstractControl } from '@angular/forms';

@Component({
  selector: 'app-field-errors',
  template: `
    @if (control().touched && control().errors; as errors) {
      <p class="field-error" [id]="errorId()">
        @if (errors['required']) { <span>This field is required.</span> }
        @if (errors['maxlength']; as max) { <span>Use at most {{ max.requiredLength }} characters.</span> }
        @if (errors['server']; as message) { <span>{{ message }}</span> }
      </p>
    }
  `,
})
export class FieldErrors {
  readonly control = input.required<AbstractControl>();
  readonly errorId = input.required<string>();
}
```

```ts
// features/auth/login-page.ts
import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { fromHttpError } from '../../core/api/http-error';
import { applyServerErrors } from '../../core/forms/server-errors';
import { FieldErrors } from '../../core/forms/field-errors';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, FieldErrors],
  template: `
    <h1>Log in</h1>
    @if (reason() === 'expired') {
      <p role="status">Your session expired. Please log in again.</p>
    }
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      @if (formErrors().length) {
        <div role="alert">@for (m of formErrors(); track m) { <p>{{ m }}</p> }</div>
      }
      <label for="email">Email</label>
      <input id="email" type="email" formControlName="email" autocomplete="username" aria-describedby="email-error" />
      <app-field-errors errorId="email-error" [control]="form.controls.email" />

      <label for="password">Password</label>
      <input id="password" type="password" formControlName="password" autocomplete="current-password" aria-describedby="password-error" />
      <app-field-errors errorId="password-error" [control]="form.controls.password" />

      <button type="submit" [disabled]="pending()">Log in</button>
    </form>
    <p>No account? <a routerLink="/register">Register</a></p>
  `,
})
export class LoginPage {
  readonly returnUrl = input<string>(); // ?returnUrl=... set by authGuard
  readonly reason = input<string>(); // ?reason=expired set by logout('expired')

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly pending = signal(false);
  protected readonly formErrors = signal<string[]>([]);
  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.pending.set(true);
    this.formErrors.set([]);
    this.auth.login(this.form.getRawValue()).subscribe({
      next: () => void this.router.navigateByUrl(this.returnUrl() ?? '/tasks'),
      error: (err: unknown) => {
        this.pending.set(false);
        this.formErrors.set(applyServerErrors(this.form, fromHttpError(err)));
      },
    });
  }
}
```

With component input binding, an input whose query parameter is absent is set to `undefined`, even if you gave it a default, so write `this.returnUrl() ?? '/tasks'` rather than `input('/tasks')`. A wrong password returns `401 { errors: ["Invalid email or password."] }`, which arrives as a `message` error and shows above the form; the auth interceptor ignores it because `/api/auth/login` is public. `RegisterPage` is the same page with `firstName` and `lastName` controls and `auth.register()`. Try a password without a symbol: the API's `RegisterValidator` message ("Password must contain at least one special character.") appears under the password field.

## Step 7: Guards

```ts
// core/auth/guards.ts
import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthService).isLoggedIn() || inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });

export const roleGuard =
  (role: string): CanMatchFn =>
  () =>
    inject(AuthService).roles().includes(role) || inject(Router).createUrlTree(['/tasks']);
```

Returning a `UrlTree` redirects instead of leaving a blank page. Guards improve the experience only: the session lives in `sessionStorage`, where the user can edit it, so the real checks are the API's fallback policy and, after Step 10, `[Authorize(Roles = "Admin")]`.

## Step 8: The Task List

The list reads its filter and page from the URL (`/tasks?status=Done&page=2`), so a filtered view can be bookmarked, shared and restored with the back button. `httpResource` re-fetches whenever a signal it reads changes, and its `parse` option runs Project 1's decoder on the response. `httpResource` was experimental when it was introduced; check its status for your Angular version, or use `toSignal` with `switchMap` as shown in [Data fetching with signals](../../02-angular/21-resource-and-httpresource/notes.md).

```ts
// features/tasks/task-list-page.ts
import { Component, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient, httpResource } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { taskList } from '../../core/api/decoders';
import { fromHttpError, messageFor } from '../../core/api/http-error';
import { TASK_STATUSES, type TaskResponse } from '../../core/api/types';

@Component({
  selector: 'app-task-list-page',
  imports: [RouterLink, DatePipe],
  templateUrl: './task-list-page.html',
})
export class TaskListPage {
  readonly status = input<string>(); // ?status=
  readonly page = input(1, { transform: (v: string | undefined) => Math.max(1, Number(v) || 1) }); // ?page=

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly statuses = TASK_STATUSES;
  protected readonly actionError = signal('');

  private readonly query = computed(() => {
    const params: Record<string, string | number> = { page: this.page(), pageSize: 10 };
    const status = this.status();
    if (status && (TASK_STATUSES as readonly string[]).includes(status)) params['status'] = status;
    return params;
  });

  protected readonly tasks = httpResource(() => ({ url: '/api/task', params: this.query() }), {
    parse: (body) => taskList(body, '$'),
  });

  protected readonly loadError = computed(() => {
    const error = this.tasks.error();
    return error ? messageFor(fromHttpError(error)) : '';
  });

  protected filter(status: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { status: status || null, page: 1 }, // null removes the parameter
      queryParamsHandling: 'merge',
    });
  }

  protected goTo(page: number): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { page }, queryParamsHandling: 'merge' });
  }

  protected setStatus(task: TaskResponse, status: string): void {
    this.http.patch(`/api/task/${task.id}/status`, { status }).subscribe({
      next: () => this.tasks.reload(),
      error: (err: unknown) => this.actionError.set(messageFor(fromHttpError(err))),
    });
  }

  protected remove(task: TaskResponse): void {
    if (!confirm(`Delete "${task.title}"?`)) return;
    this.http.delete(`/api/task/${task.id}`).subscribe({
      next: () => this.tasks.reload(),
      error: (err: unknown) => this.actionError.set(messageFor(fromHttpError(err))),
    });
  }
}
```

```html
<!-- features/tasks/task-list-page.html -->
<h1>My tasks</h1>
<p><a routerLink="/tasks/new">New task</a></p>

<label for="status-filter">Status</label>
<select id="status-filter" #statusFilter (change)="filter(statusFilter.value)">
  <option value="" [selected]="!status()">All</option>
  @for (s of statuses; track s) {
    <option [value]="s" [selected]="s === status()">{{ s }}</option>
  }
</select>

@if (actionError()) {
  <p role="alert">{{ actionError() }}</p>
}

@if (loadError()) {
  <p role="alert">{{ loadError() }} <button type="button" (click)="tasks.reload()">Retry</button></p>
} @else if (tasks.value(); as list) {
  <table>
    <caption>{{ list.totalCount }} tasks, page {{ list.page }} of {{ list.totalPages || 1 }}</caption>
    <thead>
      <tr><th scope="col">Title</th><th scope="col">Priority</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr>
    </thead>
    <tbody>
      @for (task of list.tasks; track task.id) {
        <tr>
          <td><a [routerLink]="['/tasks', task.id, 'edit']">{{ task.title }}</a></td>
          <td>{{ task.priority }}</td>
          <td>{{ task.dueDate | date: 'mediumDate' }}</td>
          <td>
            <select #rowStatus [attr.aria-label]="'Status of ' + task.title" (change)="setStatus(task, rowStatus.value)">
              @for (s of statuses; track s) {
                <option [value]="s" [selected]="s === task.status">{{ s }}</option>
              }
            </select>
          </td>
          <td><button type="button" (click)="remove(task)">Delete</button></td>
        </tr>
      } @empty {
        <tr><td colspan="5">No tasks match this filter.</td></tr>
      }
    </tbody>
  </table>
  <nav aria-label="Pages">
    <button type="button" [disabled]="list.page <= 1" (click)="goTo(list.page - 1)">Previous</button>
    <button type="button" [disabled]="list.page >= list.totalPages" (click)="goTo(list.page + 1)">Next</button>
  </nav>
} @else {
  <p role="status">Loading tasks…</p>
}
```

Notes on the choices:

- `input(1, { transform })` turns the query string (`"2"`, or `undefined` when absent) into a number. The router writes the input, the `query` computed changes, and `httpResource` fetches again; no `ngOnInit`, no subscription.
- The API has no sort parameter and returns tasks newest first, so the table offers no column sorting. Sorting one page on the client would be misleading.
- After a status change or delete the page calls `tasks.reload()`, which costs one request but always shows the server's truth (new tasks start as `InProgress`, filters may hide the edited row). An optimistic update is the alternative; the [Machine coding round](../../04-interview/02-angular-machine-coding/notes.md) discusses the trade-off.
- `confirm()` keeps the step short. Replace it with an accessible dialog (the modal service, Build 5 of the machine coding note).

## Step 9: Create and Edit Form With Server Validation Errors

One component serves `/tasks/new` and `/tasks/:id/edit`. Client validators mirror the API's FluentValidation rules for fast feedback; the server stays the source of truth for rules the client cannot check, such as a duplicate title or "today" in UTC.

```ts
// features/tasks/task-form-page.ts
import { Component, effect, inject, input, signal } from '@angular/core';
import { HttpClient, httpResource } from '@angular/common/http';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { projectList, taskResponse } from '../../core/api/decoders';
import { fromHttpError } from '../../core/api/http-error';
import { TASK_PRIORITIES, type TaskPriority, type UpdateTaskRequest } from '../../core/api/types';
import { FieldErrors } from '../../core/forms/field-errors';
import { applyServerErrors } from '../../core/forms/server-errors';

@Component({
  selector: 'app-task-form-page',
  imports: [ReactiveFormsModule, FieldErrors],
  templateUrl: './task-form-page.html',
})
export class TaskFormPage {
  readonly id = input<string>(); // route parameter :id; undefined on /tasks/new

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly priorities = TASK_PRIORITIES;
  protected readonly saving = signal(false);
  protected readonly formErrors = signal<string[]>([]);

  // Mirrors CreateTaskValidator: required title and description, max lengths 256 and 1024
  protected readonly form = this.fb.group({
    title: ['', [Validators.required, Validators.maxLength(256)]],
    description: ['', [Validators.required, Validators.maxLength(1024)]],
    projectId: ['', Validators.required],
    dueDate: ['', Validators.required], // <input type="date"> gives "yyyy-MM-dd"
    priority: this.fb.control<TaskPriority>('Medium'),
  });

  protected readonly projects = httpResource(() => ({ url: '/api/project', params: { page: 1, pageSize: 100 } }), {
    parse: (body) => projectList(body, '$'),
  });

  // Returning undefined keeps the resource idle on /tasks/new
  private readonly task = httpResource(() => (this.id() ? `/api/task/${this.id()}` : undefined), {
    parse: (body) => taskResponse(body, '$'),
  });

  constructor() {
    effect(() => {
      const task = this.task.value();
      if (!task) return;
      this.form.reset({
        title: task.title,
        description: task.description ?? '',
        projectId: task.projectId ?? '',
        dueDate: task.dueDate?.slice(0, 10) ?? '',
        priority: task.priority,
      });
      this.form.controls.projectId.disable(); // UpdateTaskRequest cannot move a task
    });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const id = this.id();
    const request$ = id
      ? this.http.patch(`/api/task/${id}/update`, this.changedFields())
      : this.http.post('/api/task', this.form.getRawValue());

    this.saving.set(true);
    this.formErrors.set([]);
    request$.subscribe({
      next: () => void this.router.navigate(['/tasks']),
      error: (err: unknown) => {
        this.saving.set(false);
        this.formErrors.set(applyServerErrors(this.form, fromHttpError(err)));
      },
    });
  }

  // PATCH semantics: send only what the user changed
  private changedFields(): UpdateTaskRequest {
    const c = this.form.controls;
    const changes: UpdateTaskRequest = {};
    if (c.title.dirty) changes.title = c.title.value;
    if (c.description.dirty) changes.description = c.description.value;
    if (c.dueDate.dirty) changes.dueDate = c.dueDate.value;
    if (c.priority.dirty) changes.priority = c.priority.value;
    return changes;
  }
}
```

```html
<!-- features/tasks/task-form-page.html (title and due date shown; the other fields follow the same pattern) -->
<h1>{{ id() ? 'Edit task' : 'New task' }}</h1>
<form [formGroup]="form" (ngSubmit)="save()" novalidate>
  @if (formErrors().length) {
    <div role="alert">
      <p>The task was not saved:</p>
      <ul>@for (m of formErrors(); track m) { <li>{{ m }}</li> }</ul>
    </div>
  }

  <label for="title">Title</label>
  <input id="title" formControlName="title" aria-describedby="title-error"
         [attr.aria-invalid]="form.controls.title.touched && form.controls.title.invalid" />
  <app-field-errors errorId="title-error" [control]="form.controls.title" />

  <label for="projectId">Project</label>
  <select id="projectId" formControlName="projectId" aria-describedby="projectId-error">
    <option value="" disabled>Choose a project</option>
    @for (p of projects.value()?.projects ?? []; track p.id) {
      <option [value]="p.id">{{ p.name }}</option>
    }
  </select>
  <app-field-errors errorId="projectId-error" [control]="form.controls.projectId" />

  <label for="dueDate">Due date</label>
  <input id="dueDate" type="date" formControlName="dueDate" aria-describedby="dueDate-error" />
  <app-field-errors errorId="dueDate-error" [control]="form.controls.dueDate" />

  <button type="submit" [disabled]="saving()">Save</button>
</form>
```

What to try, and where each server message lands:

| Action | API response | Shown |
| --- | --- | --- |
| Due date in the past | `ValidationFilter`: field `DueDate`, "The Due Date must be in the future." | Under the date input (`DueDate` → `dueDate`) |
| A title that already exists | `409 { error: "A task with this name already exists" }` | In the summary at the top |
| Edit without changing anything | `ValidationFilter`: field `""`, "At least one field : Title, DueDate, Priority or Description,  must be provided to update." | In the summary: an object-level rule has no control |
| Too many quick saves | `429`, plain text | Summary: "Too many requests. Try again in 5 seconds." |

The create endpoint binds `DueDate` as `DateOnly`, so `"2027-01-31"` is exactly right, and a full timestamp would be rejected by model binding. The update endpoint binds `DateTimeOffset`, which also accepts `"2027-01-31"` and gives it the **server's** local offset; that is fine for a date-only field, but worth knowing. Create a project first (in Swagger, or add a small project form as an exercise), because a task needs a `projectId`.

## Step 10: Admin-Only Area, and the API Changes It Needs

The API seeds an `Admin` role and an admin user at startup, but its tokens carry no roles and no endpoint is restricted to admins. So until the API changes, an admin area in Angular protects nothing: any signed-in user can call the same endpoints directly. [Guards and resolvers](../../02-angular/16-guards-and-resolvers/notes.md) explains why guards are only UX and shows the same two server fixes. Make the API changes below first, in your own copy of the API; the repository's API does not have them.

**1. Put roles in the access token.** In `TokenService.GenerateTokens`, after the claims list:

```csharp
claims.AddRange(useRoles.Select(role => new Claim("role", role)));
```

**2. Tell the JWT handler which claim holds roles.** `AuthInfrastructure` sets `MapInboundClaims = false`, so claim names reach `ClaimsPrincipal` exactly as they appear in the token. Match the name used above:

```csharp
RoleClaimType = "role", // was ClaimTypes.Role
```

Topic 16 writes the claim as `ClaimTypes.Role` instead, which matches the API's current `RoleClaimType` and needs no change in `AuthInfrastructure`. This project uses the short name `"role"` because the Angular client reads roles from the token payload by name (`claims.role` in Step 4). Either works on the server; if you follow Topic 16's version, decode one access token, check which claim name holds the roles, and make `readClaims` read that name.

**3. Add an admin-only endpoint**, for example a user list:

```csharp
// Src/API/Controllers/AdminController.cs
[ApiController]
[Route("api/admin")]
[Authorize(Roles = "Admin")]
public class AdminController(UserManager<ApplicationUser> users) : ControllerBase
{
    [HttpGet("users")]
    public async Task<IActionResult> Users(CancellationToken ct) =>
        Ok(await users.Users
            .OrderBy(u => u.Email)
            .Select(u => new { u.Id, u.Email, u.FirstName, u.LastName, u.IsActive })
            .ToListAsync(ct));
}
```

**4. Optional: allow refresh after expiry.** Mark `Refresh` with `[AllowAnonymous]` instead of `[Authorize]`, and remove the `exists.User.Id != _currentUser.userId` check from `RefreshTokenAsync`: the refresh token row already identifies the user. Fix rotation at the same time: revoke the used token when issuing its replacement, and make the reuse check call `RevokeRefreshTokenByFamilyId` (the repository already has it) instead of passing the family id to `RevokeRefreshTokenByUserId`, which matches no rows and so revokes nothing today. The refresh-on-401 branch of the interceptor then works after the access token has expired.

On the Angular side, `isAdmin()` now becomes true for the seeded admin, the shell shows the link, and `roleGuard('Admin')` lets the lazy route match:

```ts
// features/admin/admin.routes.ts
import { Routes } from '@angular/router';

export const ADMIN_ROUTES: Routes = [
  { path: '', title: 'Users', loadComponent: () => import('./users-page').then((m) => m.UsersPage) },
];
```

```ts
// features/admin/users-page.ts
import { Component, computed } from '@angular/core';
import { httpResource } from '@angular/common/http';
import { fromHttpError, messageFor } from '../../core/api/http-error';

interface AdminUser { id: string; email: string | null; firstName: string; lastName: string; isActive: boolean }

@Component({
  selector: 'app-users-page',
  template: `
    <h1>Users</h1>
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    } @else {
      <ul>
        @for (u of users.value() ?? []; track u.id) {
          <li>{{ u.email }} ({{ u.isActive ? 'active' : 'inactive' }})</li>
        }
      </ul>
    }
  `,
})
export class UsersPage {
  protected readonly users = httpResource<AdminUser[]>(() => '/api/admin/users');
  protected readonly error = computed(() => {
    const e = this.users.error();
    return e ? messageFor(fromHttpError(e)) : ''; // a 403 reads "You do not have permission to do that."
  });
}
```

The page uses a type argument instead of a decoder to keep the step short; add an `adminUser` decoder in `decoders.ts` as an exercise. Test the server side by calling `GET api/admin/users` with a normal user's token in Swagger: the answer is `403`, whatever the Angular UI shows.

## Step 11: Test the Parts That Break

The interceptor and the error mapping carry the risk, and both are testable without a server ([Unit and component testing](../../02-angular/32-unit-and-component-testing/notes.md) covers the setup):

```ts
import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { authInterceptor } from './auth.interceptor';
import { clientIdInterceptor } from './client-id.interceptor';

it('sends X-ClientId on API calls', () => {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([clientIdInterceptor, authInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
    ],
  });
  TestBed.inject(HttpClient).get('/api/task').subscribe();

  const req = TestBed.inject(HttpTestingController).expectOne('/api/task');
  expect(req.request.headers.has('X-ClientId')).toBe(true);
  req.flush({ tasks: [], page: 1, pageSize: 10, totalCount: 0, totalPages: 0 });
});
```

Worth adding: a session that expires in 30 seconds triggers exactly one `/api/auth/refresh` for two parallel requests; a `401` followed by a successful refresh retries the original request once; a failed refresh calls `logout('expired')`; `applyServerErrors` puts `DueDate` on `dueDate` and returns `""` messages. End-to-end tests against the real API are in [End-to-end testing](../../02-angular/33-end-to-end-testing/notes.md).

## From Learning Project to Production

| Shortcut here | Production choice |
| --- | --- |
| Tokens in `sessionStorage` | A backend-for-frontend with an `HttpOnly` cookie, so scripts never see tokens |
| Refresh only before expiry | An anonymous refresh endpoint (Step 10, change 4), refresh-on-401 as a safety net |
| Dev proxy | Serve `dist/` from the API's `wwwroot`, or an explicit CORS policy |
| Contracts copied from Project 1 | Types generated from the OpenAPI document ([OpenAPI-generated clients](../../02-angular/26-openapi-generated-clients/notes.md)) |
| `confirm()` and inline error text | An accessible dialog and a toast service |
| Role names hard-coded in the UI | Permissions returned by the API (see Q15) |

## Common Mistakes

- **Calling the API directly from `localhost:4200`.** The API has no CORS policy, so the browser blocks it. Use the proxy, and do not "fix" it with `AllowAnyOrigin` on the server.
- **Refresh-on-401 as the only refresh strategy against this API.** Its refresh endpoint needs a valid access token; refresh before expiry, or change the endpoint.
- **A refresh per request.** Without the shared `refreshInFlight` observable, five parallel requests start five refreshes with the same refresh token.
- **Retrying inside `catchError` without a limit.** One refresh and one retry; a failed refresh logs out.
- **Sending PascalCase keys or the whole form on PATCH.** The API reads camelCase JSON, and `UpdateTaskValidator` expects only the fields that change.
- **Ignoring errors with field `""`.** Object-level rules have no control; show them in a summary or the user sees nothing.
- **Treating `@if (auth.isAdmin())` as security.** It only hides a link. The API's `[Authorize(Roles = "Admin")]` is the check.
- **`input('/tasks')` for an optional query parameter.** The router sets it to `undefined` when the parameter is absent; use `?? default`.
- **Firing many requests on page load.** The API's global concurrency limiter allows 5 requests at a time across all clients; a dashboard of six parallel calls gets a `429`.
- **Decoding nothing.** `http.get<TaskListResponse>()` is a cast; pass Project 1's decoder through `httpResource`'s `parse`.

## Key Takeaways

- Read the API's code before designing the client: CORS, refresh rules and token contents decided half of this app's design.
- Keep one error vocabulary (`ApiError`) and one adapter from `HttpErrorResponse`; pages only call `messageFor` or `applyServerErrors`.
- Signals carry session state; `computed` derives `isLoggedIn`, `roles` and `isAdmin`; the shell and guards read them directly.
- Functional interceptors add `X-ClientId`, attach the token, refresh before expiry, and retry once after a refresh.
- Put filters and paging in the URL and bind them as inputs; `httpResource` refetches when they change.
- Map server validation messages onto controls by normalised field name, and show unmatched messages in a summary.
- Guards and role-based menus are UX; the API's policies are the security boundary.

## Interview Questions

### Junior (0–1 year)

**Q1. The Node client in Project 1 called the API directly. Why does the Angular app need a proxy?**
CORS is a browser rule: a page from `http://localhost:4200` may read responses from another origin only if that server sends `Access-Control-Allow-Origin` headers, and this API configures no CORS at all. Node's `fetch` is not a browser, so it never checks. The dev-server proxy makes the browser talk only to `localhost:4200`, which forwards `/api` to the API, so the request is same-origin. In production the same effect comes from serving the app from the API's `wwwroot`, or from an explicit CORS policy.

**Q2. Why are the status filter and the page number in the URL instead of in component state?**
A URL can be bookmarked, shared, reloaded and navigated with the back button, and component state cannot. With `withComponentInputBinding()`, query parameters arrive as signal inputs, so the URL is the single source of truth: changing the filter navigates, the inputs change, and `httpResource` fetches the new page. Nothing has to be kept in sync by hand.

**Q3. In which order do `clientIdInterceptor` and `authInterceptor` run, and does it matter here?**
They run in the order of the `withInterceptors([...])` array on the way out, so the client id is added first, then the token; responses pass back in reverse. Order matters for retries: when `authInterceptor` retries after a refresh, it calls `next()` again, which runs only the interceptors **after** it. Here the retry still carries `X-ClientId` because that header was added before `authInterceptor` cloned the request. An interceptor placed after `authInterceptor` (a logger, a loading counter) runs once per attempt, so it would count a retried request twice.

**Q4. The form already has `Validators.required` and `maxLength`. Why show the API's messages too?**
Client validators give instant feedback; the server is the source of truth and knows things the client cannot, such as a duplicate task name (409), today's date in UTC for "due date in the future", or rules added to the API after the client shipped. A client can also be bypassed entirely. So the client mirrors the cheap rules for speed, and every server message still has a place on screen.

**Q5. What happens when the user reloads the page, and why does this app store the access token at all?**
`AuthService` reads the session from `sessionStorage` and keeps it if the access token has not expired, so the user stays signed in for the rest of the token's 15-minute lifetime and the proactive refresh extends it. Storing only the refresh token would not work with this API, because its refresh endpoint requires a valid access token. An expired stored session is discarded, and the user logs in again.

### Mid-level (2–4 years)

**Q6. The API reports `"DueDate"`, `"$.dueDate"` or `""` as the field of an error. How does the form put each message in the right place?**
`toApiError` normalises the names: it strips the `$.` prefix of System.Text.Json paths and lower-cases the first letter of FluentValidation's property names, so both become `dueDate`, the control's name. `applyServerErrors` then looks each key up with `form.get(field)` and sets a `server` error on the control. A key of `""` comes from an object-level rule (`RuleFor(t => t)`), and keys that match no control (such as model binding's `obj`) are returned and shown in a summary with `role="alert"`, so no message is lost.

**Q7. Why does the edit form send only dirty fields, and what happens if the user saves without changing anything?**
`PATCH api/Task/{id}/Update` is a partial update: the mapping profile copies only non-null, non-default values, so sending only changed fields avoids overwriting concurrent edits to other fields and keeps the request honest. With no changes the body is `{}`, and `UpdateTaskValidator`'s object-level rule fails with "At least one field ... must be provided to update." under the field name `""`, which the form shows in its summary. A UI improvement is to disable Save until the form is dirty.

**Q8. Walk through what the auth interceptor does when a request fails with `401`.**
It first checks that the error is an `HttpErrorResponse` with status 401 and that the user is still signed in; anything else is rethrown. Then it calls `auth.refresh()` (shared if another request already started one) and retries the original request with the new token. The retry's errors go straight to the caller, because they are not inside the same `catchError`, so there is no loop. If the refresh fails, it calls `logout('expired')`, which drops the session and navigates to `/login?reason=expired`. Against the unchanged API the refresh usually fails, because it requires a valid access token.

**Q9. A user opens DevTools and adds `"Admin"` to the roles in `sessionStorage`. What can they reach?**
The admin link appears and `roleGuard` lets the lazy admin route load, because both read the client-side session. Every call the admin page makes still carries the real access token, whose signature the API verifies; that token has no `Admin` role claim, so `[Authorize(Roles = "Admin")]` answers `403` and the page shows "You do not have permission to do that." The lesson: client-side checks decide what to show; the API decides what is allowed, so admin-only data must only ever come from admin-only endpoints.

**Q10. Why does the task list use `httpResource` with `parse` instead of `http.get<TaskListResponse>()`?**
The type argument of `http.get<T>()` is a compile-time cast: nothing checks the JSON. `parse` runs Project 1's decoder on every response, so a contract change (a new status, a renamed field) becomes a clear `invalid-response` error instead of `undefined` values deep in the template. `httpResource` also re-fetches automatically when the signals it reads (`page`, `status`) change, and exposes `value()`, `error()` and `reload()` for the template, which removes the manual subscription and loading flags.

**Q11. Why is `X-ClientId` stored per browser installation in `localStorage`, rather than generated per page load or taken from the user id?**
The header only selects a rate-limit bucket. A new id per page load would hand every reload a fresh bucket, which defeats the limiter and spreads one user across many buckets. The user id is not available before login and changes on logout, while one installation can be shared by several users. A stable per-installation id gives each browser a fair share of 10 requests per 5 seconds; the server could partition by authenticated user id instead, which is the more robust fix.

**Q12. How would you test that the interceptor retries exactly once after a refresh?**
Configure `TestBed` with `provideHttpClient(withInterceptors([...]))` and `provideHttpClientTesting()`, and a signed-in `AuthService` (or a stub provided with `useValue`). Make a request, answer it with `flush(null, { status: 401, statusText: 'Unauthorized' })`, expect exactly one `/api/auth/refresh` request and answer it with a new token pair, then expect the original URL again and check its `Authorization` header carries the new token. A second test answers the retry with 401 again and asserts there is no third request; a third test fails the refresh and asserts `logout` ran. `HttpTestingController.verify()` at the end catches unexpected extra requests.

### Senior (5+ years)

**Q13. You are taking this client to production. What changes in the authentication design?**
Today scripts can read both tokens from `sessionStorage`, so one XSS bug hands an attacker the refresh token, and the refresh endpoint's `[Authorize]` forces a proactive refresh that fails after any idle period. Options: keep JWTs but move the refresh token to an `HttpOnly`, `Secure`, `SameSite=Strict` cookie scoped to the refresh path and make refresh anonymous; or adopt a backend-for-frontend, where ASP.NET Core holds the tokens and the browser only has a session cookie, plus antiforgery protection for state-changing requests; or move to OIDC with an identity provider.

Recommendation: for a same-site Angular app served with its API, a BFF with cookie authentication and antiforgery is the simplest secure design. If the API must stay token-based for other clients, at least move the refresh token into an `HttpOnly` cookie and make refresh anonymous with reuse detection.

**Q14. Users keep the app open in several tabs. What goes wrong with this design, and how would you fix it?**
`sessionStorage` is per tab, so each tab logs in separately, while a duplicated tab starts with a copy of the same tokens. Two tabs holding the same refresh token will both refresh; with rotation, the second presents a token that has already been replaced, which a strict server treats as reuse and answers by revoking the whole family, logging out both tabs. Logout in one tab also leaves the others signed in until their tokens fail.

Recommendation: share one session per browser and elect one refresher. Broadcast session changes with `BroadcastChannel` (login, refreshed tokens, logout), let only one tab refresh (a Web Locks API lock or a leader tab), and have the others adopt the new tokens. A BFF with cookie sessions removes the problem, because the browser shares the cookie and the server does the refreshing.

**Q15. The API team adds more admin-only features and a Moderator role. How do you keep UI role checks and API policies from drifting apart?**
Hard-coding role names in `@if` blocks and guards duplicates the server's policies in a second language, and they drift. Better: the API exposes what the current user may do, either as permission claims in the token or as a `GET api/me/permissions` endpoint derived from the same policy definitions the controllers use. The UI checks capabilities (`can('tasks.delete')`) through one service, a structural directive and a `CanMatchFn` factory, and never role names. End-to-end tests per role assert both that the UI hides an action and that the API rejects it.

Recommendation: define authorization once on the server, publish capabilities to the client, and keep the client's checks purely presentational. Keep role names out of templates.

**Q16. A user spends ten minutes editing a long task description, the session expires, and Save fails. How do you design for this?**
Several layers help. The proactive refresh keeps an active session alive, but it only runs when a request is made, so a long edit without requests can outlive the token: refresh on a timer while the tab is visible and the user is active, or call a cheap endpoint on form activity. If Save still gets a 401 that cannot be refreshed, do not navigate away: open a re-login dialog over the form, then replay the save. Autosave drafts to `sessionStorage` keyed by task id, so even a reload loses nothing, and use a `CanDeactivateFn` guard to warn before leaving with unsaved changes.

Recommendation: keep active sessions alive with a visibility-aware refresh timer, preserve drafts locally, and recover from expiry in place with a re-login dialog and a replay instead of a redirect.

> **Note:** Related questions answered elsewhere: [Guards and resolvers](../../02-angular/16-guards-and-resolvers/notes.md) (why guards are UX only, `canMatch` vs `canActivate`) · [HTTP interceptors](../../02-angular/22-http-interceptors/notes.md) (interceptor order in general, functional vs class interceptors) · [Authentication and authorization](../../02-angular/23-authentication-and-authorization/notes.md) (token storage, BFF, OIDC with PKCE) · [Error handling and debugging](../../02-angular/31-error-handling-and-debugging/notes.md) (a global `ErrorHandler`) · [Project 1](../01-typed-api-client/notes.md) (why this API needs a proactive refresh, the error shapes).

## References

- [Angular: Serving Angular apps for development (including the backend proxy)](https://angular.dev/tools/cli/serve)
- [Angular: HTTP client guide (interceptors, httpResource)](https://angular.dev/guide/http)
- [Angular: Intercepting requests and responses](https://angular.dev/guide/http/interceptors)
- [Angular: Reactive forms](https://angular.dev/guide/forms/reactive-forms)
- [Angular: Routing guide (guards, component input binding)](https://angular.dev/guide/routing)
- [Angular: Testing HTTP requests](https://angular.dev/guide/http/testing)
- [Microsoft Learn: Role-based authorization in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/roles)
- [Microsoft Learn: Enable Cross-Origin Requests (CORS) in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/cors)
- [MDN: Window.sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage)
- [MDN: Broadcast Channel API](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API)
- [OWASP: JSON Web Token Cheat Sheet for Java (token storage and sidejacking sections apply to any stack)](https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html)
