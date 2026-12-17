# Authentication and Authorization

> Angular · Topic 23 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Authentication answers "who is calling?" and authorization answers "may they do this?". In an Angular app the real answers always come from the server: the browser runs code the user controls, so Angular can only *obtain* credentials, *send* them with each request and *shape the UI* around what the user may do. This note builds the Angular side of the Phase 2 [Task Management System API](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/Examples/Task_Management_System_API/ProjectRelatedStuff.md) against its real contracts (JWT access tokens plus rotating refresh tokens), then compares that design with cookie auth behind a backend-for-frontend (BFF) and with OpenID Connect (OIDC) using PKCE.

## Who Does What

| Concern | Angular (browser) | ASP.NET Core API |
| --- | --- | --- |
| Prove identity | Sends the login form, stores what comes back | Checks the password, issues tokens or a cookie |
| Send identity on each call | An interceptor adds `Authorization: Bearer ...` (or the browser sends a cookie) | JWT bearer or cookie middleware validates it |
| Decide access | Guards and `@if` hide routes and buttons (UX only) | `[Authorize]`, roles and policies (the real check) |
| End a session | Forgets tokens, calls the revoke endpoint | Revokes the refresh token, lets the access token expire |

> **Note:** A guard or a hidden button is a convenience, never a security boundary. Anyone can open DevTools, call the API directly or edit the JavaScript. Every rule shown in the UI must also be enforced by the API.

## Three Ways to Authenticate a SPA

| | JWT in the SPA (Task API today) | Cookie + BFF | OIDC + PKCE in the SPA |
| --- | --- | --- | --- |
| Who logs the user in | Your API (`api/auth/login`) | An identity provider, through the BFF | An identity provider, directly from the browser |
| What the browser holds | Access token and refresh token | Only an `HttpOnly` session cookie | Access token (and usually a refresh token) |
| Token theft through XSS | Possible: script can read tokens kept in JavaScript | Not possible: script cannot read `HttpOnly` cookies | Possible, as in the first column |
| CSRF exposure | None: the header is not sent automatically | Yes: needs `SameSite` plus an antiforgery token | None |
| Extra moving parts | None | A server-side component on the SPA's origin | An identity provider and a client library |
| Typical fit | Small apps, a single first-party API | Apps with sensitive data; the current best practice | Many APIs or a corporate IdP (Entra ID, Okta, Keycloak) |

The rest of the note builds the first column in full, because that is what the Task API issues, then shows what changes for the other two.

## The Task API's Auth Contract

`AuthController` is routed at `api/auth`:

| Endpoint | Attribute | Body | Success | Failure |
| --- | --- | --- | --- | --- |
| `POST api/auth/register` | `[AllowAnonymous]` | `{ firstName, lastName, email, password }` | `200` + `AuthResponse` | `400 { errors: string[] }` |
| `POST api/auth/login` | `[AllowAnonymous]` | `{ email, password }` | `200` + `AuthResponse` | `401 { errors: string[] }` |
| `POST api/auth/refresh` | `[Authorize]` | `{ refreshToken }` | `200` + `AuthResponse` | `401 { errors: string[] }` |
| `POST api/auth/revoke` | `[Authorize]` | `{ refreshToken }` | `204` | `404` |

The C# records are `AuthResponse(string AccessToken, string RefreshToken, DateTimeOffset ExpiredAtUtc)`, `LoginUserRequest(string Email, string Password)`, `RegisterUserRequest(...)` and `RefreshTokenRequest(string RefreshToken)`. ASP.NET Core serializes them in camelCase, and a `DateTimeOffset` becomes an ISO 8601 string, so the TypeScript contracts are:

```ts
// auth.models.ts
export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  expiredAtUtc: string;            // ISO 8601, when the ACCESS token expires
}
export interface LoginRequest { email: string; password: string; }
export interface RegisterRequest { firstName: string; lastName: string; email: string; password: string; }
export interface RefreshTokenRequest { refreshToken: string; }
export interface AuthErrorBody { errors: string[]; }

// ClaimTypes.Role is this URI, and it becomes the JSON key once the API adds role claims (see below)
export const ROLE_CLAIM = 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role';

// Claims that TokenService writes into the access token (plus exp, iss and aud)
export interface AccessTokenClaims {
  sub: string;                     // user id (Guid)
  name: string;
  email: string;
  exp: number;                     // seconds since 1970
  [ROLE_CLAIM]?: string | string[];  // not issued yet
}
```

Facts from the API's code that shape the client:

- **Lifetimes.** `appsettings.json` sets `AccessTokenExpiryMinutes: 12` and `RefreshTokenExpiryDays: 14`. Tokens are RS256-signed; `AddJwtBearer` validates the lifetime with a 30-second `ClockSkew`.
- **Every endpoint needs a token by default.** `AddAuthInfrastructure` sets a fallback policy that requires an authenticated user; only `register` and `login` carry `[AllowAnonymous]`.
- **`refresh` and `revoke` also need a valid access token.** Both carry `[Authorize]`, and `RefreshTokenAsync` compares the refresh token's owner with the caller's `sub` claim. Once the access token has expired, the JWT middleware answers `401` before the action runs, so a client that waits for a `401` and *then* refreshes cannot recover. The client below therefore refreshes shortly *before* `expiredAtUtc` as well.
- **Rotation.** Every successful refresh returns a new refresh token in the same token family. The client must always replace the stored refresh token with the new one.
- **No roles anywhere yet.** `TokenService.GenerateTokens` receives the user's roles but does not add them (its comment says "add roles, will see how to add roles later"), and no endpoint uses `[Authorize(Roles = ...)]`. The roles are seeded (Admin, User, Moderator) and `register` assigns `User`, but neither the API nor the Angular app can act on them until the API changes.
- **One generic login error.** Wrong email, wrong password and locked account all return `401` with an `errors` array, on purpose, so attackers cannot probe which emails exist. Show the message; do not try to branch on it.

> **Note:** Two rotation details are unfinished in the current code: `RefreshTokenAsync` issues the new token without marking the used one as revoked, and its reuse check passes the family id to `RevokeRefreshTokenByUserId`. Write the client as if rotation were strict (a used refresh token is dead), because that is what a finished server does, and it is why concurrent refreshes must be avoided.

### What the API would need for a standard flow

Two small server changes make the usual client design work. They are listed here so the Angular code makes sense; they are not in the repository:

```csharp
// AuthController: the refresh token is the credential, so no access token is required
[AllowAnonymous]
[HttpPost("refresh")]
public async Task<IActionResult> Refresh(RefreshTokenRequest request, CancellationToken ct) { /* ... */ }
// IdentityService.RefreshTokenAsync: drop the _currentUser comparison, revoke the used token
// when issuing the new one, and revoke the whole family when a revoked token is presented.
```

For roles, `TokenService` must add one `ClaimTypes.Role` claim per role and the admin endpoints need `[Authorize(Roles = "Admin")]`; [Route guards and resolvers](../16-guards-and-resolvers/notes.md) shows both changes. Two consequences for the client: the token is built directly from those claims, so the JSON key is the full `ClaimTypes.Role` URI (the `ROLE_CLAIM` constant above), and the value is a string for one role but an array for several, hence `string | string[]`. Because the API sets `MapInboundClaims = false` and `RoleClaimType = ClaimTypes.Role`, the same URI is also what `[Authorize(Roles = ...)]` matches on the server.

## Where to Keep the Tokens

| Storage | Survives reload | Readable by injected script | Sent automatically | Verdict |
| --- | --- | --- | --- | --- |
| Memory (a signal in a service) | No | Only by script running in the page | No | Best place for the access token |
| `sessionStorage` | Yes, per tab | Yes | No | Acceptable for a refresh token if you accept the XSS risk |
| `localStorage` | Yes, all tabs, forever | Yes | No | Avoid for tokens: long-lived and readable by any script |
| `HttpOnly` cookie | Yes | No | Yes | Best for long-lived secrets, but brings CSRF |

Memory does not make an app immune to XSS: injected script can still call your API from inside the page while it runs. What it prevents is the token being copied out and replayed later from elsewhere. The strongest setup moves the refresh token into an `HttpOnly; Secure; SameSite=Strict` cookie scoped to `Path=/api/auth`, which the Task API would have to set instead of returning it in the body. The deeper XSS and storage discussion belongs to [Security](../39-security/notes.md) and Phase 3's [Storage and cookies](../../../Phase3-FrontEnd/04-browser-platform/02-storage-and-cookies/notes.md).

## The AuthService

The service owns the session as a signal, so components and guards read `isLoggedIn()`, `user()` and `hasRole()` without subscribing to anything.

```ts
// auth.service.ts
import { HttpClient, HttpContext, HttpContextToken } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, map, of, shareReplay, tap, throwError } from 'rxjs';
import { AccessTokenClaims, AuthResponse, LoginRequest, ROLE_CLAIM, RefreshTokenRequest } from './auth.models';

/** Marks calls to api/auth so the interceptor never tries to refresh them. */
export const AUTH_CALL = new HttpContextToken<boolean>(() => false);
const authCall = () => new HttpContext().set(AUTH_CALL, true);

interface Session { accessToken: string; refreshToken: string; expiresAt: number; claims: AccessTokenClaims; }

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = signal<Session | null>(null);
  private refreshInFlight$: Observable<string> | null = null;

  readonly isLoggedIn = computed(() => this.session() !== null);
  readonly user = computed(() => this.session()?.claims ?? null);
  readonly roles = computed(() => {
    const role = this.session()?.claims[ROLE_CLAIM];
    return role === undefined ? [] : Array.isArray(role) ? role : [role];
  });

  hasRole(...wanted: string[]): boolean {
    return wanted.some((r) => this.roles().includes(r));
  }
  accessToken(): string | null { return this.session()?.accessToken ?? null; }
  hasSession(): boolean { return this.session() !== null; }
  expiresWithin(ms: number): boolean {
    const s = this.session();
    return s !== null && s.expiresAt - Date.now() < ms;
  }

  login(body: LoginRequest): Observable<void> {
    return this.http.post<AuthResponse>('/api/auth/login', body, { context: authCall() }).pipe(
      tap((res) => this.start(res)),
      map(() => undefined),
    );
  }

  /** One refresh at a time: every caller shares the same in-flight request. */
  refreshAccessToken(): Observable<string> {
    const refreshToken = this.session()?.refreshToken;
    if (!refreshToken) return throwError(() => new Error('No session to refresh'));

    this.refreshInFlight$ ??= this.http
      .post<AuthResponse>('/api/auth/refresh', { refreshToken } satisfies RefreshTokenRequest, { context: authCall() })
      .pipe(
        tap((res) => this.start(res)),               // store the NEW refresh token too (rotation)
        map((res) => res.accessToken),
        catchError((err: unknown) => {
          this.end();                                // refresh failed: the session is over
          return throwError(() => err);
        }),
        finalize(() => (this.refreshInFlight$ = null)),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    return this.refreshInFlight$;
  }

  logout(): Observable<void> {
    const s = this.session();
    if (!s) return of(undefined);
    // revoke needs a valid access token, so call it before forgetting the session
    return this.http.post<void>('/api/auth/revoke', { refreshToken: s.refreshToken }, { context: authCall() }).pipe(
      catchError(() => of(undefined)),               // 401/404/offline: still log out locally
      finalize(() => this.end()),
    );
  }

  private start(res: AuthResponse): void {
    this.session.set({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      expiresAt: Date.parse(res.expiredAtUtc),
      claims: decodeJwtPayload<AccessTokenClaims>(res.accessToken),
    });
  }

  private end(): void {
    this.session.set(null);
    void this.router.navigateByUrl('/login');
  }
}

/** Reads the payload for the UI. It does NOT verify the signature; only the API can trust a token. */
export function decodeJwtPayload<T>(jwt: string): T {
  const payload = jwt.split('.')[1];
  if (!payload) throw new Error('Not a JWT');
  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');        // base64url → base64
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as T;             // UTF-8 safe (names with accents)
}
```

Design points:

- **`refreshInFlight$` is the queue.** The first caller creates the request; every request that needs a token while it is running subscribes to the same `shareReplay` Observable and waits. When it emits, all of them retry with the new token. Without this, five parallel `401`s send five refreshes with the same refresh token, and with strict rotation the second one is treated as token reuse, which revokes the family and logs the user out.
- **`finalize` clears the slot** once the request completes or fails, so the next expiry starts a fresh refresh.
- **The login error is not handled here.** The component shows `err.error.errors` from the `HttpErrorResponse`.

The C# parallels:

| Task API (C#) | Angular |
| --- | --- |
| `AuthController` + `IdentityService` | `AuthService` calling `api/auth/*` |
| `ICurrentUser.userId` / `User.FindFirstValue("sub")` | `auth.user()?.sub` |
| `User.IsInRole("Admin")` (no role claims issued yet) | `auth.hasRole('Admin')` |
| `[Authorize]` | `authGuard` (UX only, [Topic 16](../16-guards-and-resolvers/notes.md)) |
| `[Authorize(Roles = "Admin")]` (not used by any endpoint yet) | `canMatch: [hasRole('Admin')]` (Topic 16), plus the API's own check |
| `[AllowAnonymous]` | A route without a guard |

## The Auth Interceptor: Attach, Refresh, Retry

Interceptor basics (registration, order, `HttpContextToken`) are in [HTTP interceptors](../22-http-interceptors/notes.md). This one adds the token, refreshes proactively before expiry, and retries once after a `401`:

```ts
// auth.interceptor.ts
import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, of, switchMap, throwError } from 'rxjs';
import { AUTH_CALL, AuthService } from './auth.service';

const withBearer = (req: HttpRequest<unknown>, token: string | null) =>
  token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);    // never leak the token to other hosts
  const auth = inject(AuthService);
  const isAuthCall = req.context.get(AUTH_CALL);

  // 1. Proactive: refresh up to 60 s before expiry (required while api/auth/refresh needs a valid token)
  const token$ = !isAuthCall && auth.expiresWithin(60_000) ? auth.refreshAccessToken() : of(auth.accessToken());

  return token$.pipe(
    switchMap((token) => next(withBearer(req, token))),
    // 2. Reactive: the API rejected the token anyway (clock drift, key rotation, revoked user)
    catchError((err: unknown) => {
      const canRetry = err instanceof HttpErrorResponse && err.status === 401 && !isAuthCall && auth.hasSession();
      if (!canRetry) return throwError(() => err);
      return auth.refreshAccessToken().pipe(switchMap((token) => next(withBearer(req, token))));
    }),
  );
};
```

Register it in `app.config.ts` with `provideHttpClient(withInterceptors([authInterceptor]))`. Why each guard rail is there:

| Rule | What breaks without it |
| --- | --- |
| Only `/api/` URLs get the header | The token goes to a CDN, an analytics host or a third-party API |
| Auth calls (`AUTH_CALL`) are never refreshed | A `401` from `refresh` triggers another refresh: an endless loop |
| Retry exactly once | A permanently rejected token loops; the retried request's errors are not caught again because `catchError` replaced the stream |
| `hasSession()` before retrying | A failed proactive refresh has already ended the session; retrying would start a second refresh |
| `switchMap` from the token to the request | The request waits for an in-flight refresh instead of going out with the old token |

The same interceptor is where Project 02 adds the `X-ClientId` header the Task API's rate limiter partitions on.

## Surviving a Page Reload

A token kept in memory is gone after F5. Restoring the session needs something that survived: a refresh token in `sessionStorage` or, better, in an `HttpOnly` cookie. At startup, `provideAppInitializer(() => inject(AuthService).restoreSession())` can try one silent refresh before the first route renders (Angular waits for the returned Observable or Promise; catch the error so "not logged in" is not a startup failure). Against the current Task API this cannot work, because `refresh` requires a valid access token and that was lost with the page. This is the strongest argument for the `[AllowAnonymous]` change above; until then, a reload means logging in again (or keeping the 12-minute access token in `sessionStorage` too, which widens the XSS window).

## Guards and Role-Based UI

[Route guards and resolvers](../16-guards-and-resolvers/notes.md) builds the guards on top of this service: an `authGuard` that redirects to `/login?returnUrl=...`, a `hasRole('Admin')` guard factory, and a guard that waits for the session to be restored at startup. Two auth-specific points are added here.

After login, go back to `returnUrl`, but only if it is a local path. Otherwise a crafted link (`/login?returnUrl=https://evil.example`) turns your login page into an open redirect:

```ts
const target = this.route.snapshot.queryParamMap.get('returnUrl') ?? '/tasks';
const safe = target.startsWith('/') && !target.startsWith('//') ? target : '/tasks';
void this.router.navigateByUrl(safe);
```

Role-based UI reads the same signals, so it updates the moment the session changes:

```html
<!-- toolbar.html -->
@if (auth.isLoggedIn()) {
  <span>{{ auth.user()?.name }}</span>
  @if (auth.hasRole('Admin', 'Moderator')) {
    <a routerLink="/admin">Admin</a>
  }
  <button type="button" (click)="logout()">Log out</button>
} @else {
  <a routerLink="/login">Log in</a>
}
```

With the Task API as written, this does not work yet: the token has no role claim, so `hasRole` always returns `false` and the Admin link never shows. More importantly, hiding the link would protect nothing even with roles in the token, because no endpoint checks a role. The API needs role claims **and** `[Authorize(Roles = ...)]` on the admin endpoints (both shown in Topic 16); an alternative source of roles for the UI is a `GET api/auth/me` endpoint, which is fresher than token claims at the cost of a request.

## Cookie Auth with a Backend-for-Frontend (BFF)

A BFF is a small server-side component on the **same origin** as the SPA (often the ASP.NET Core app that also serves the Angular files). It performs the login, keeps the tokens on the server, gives the browser only an `HttpOnly` session cookie, and forwards `/api` calls to the real API with the access token attached. JavaScript never sees a token, so XSS cannot steal one. The current IETF guidance for browser-based apps describes this as the most secure option.

```csharp
// BFF Program.cs (sketch): cookie session + OIDC login + YARP forwarding with the token attached
builder.Services.AddAuthentication(o =>
{
    o.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
    o.DefaultChallengeScheme = OpenIdConnectDefaults.AuthenticationScheme;
})
.AddCookie(o =>
{
    o.Cookie.HttpOnly = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    o.Cookie.SameSite = SameSiteMode.Lax;
})
.AddOpenIdConnect(o =>
{
    o.Authority = builder.Configuration["Oidc:Authority"];
    o.ClientId = builder.Configuration["Oidc:ClientId"];
    o.ClientSecret = builder.Configuration["Oidc:ClientSecret"]; // a server can keep a secret
    o.ResponseType = "code";                                     // authorization code flow; PKCE is on by default
    o.SaveTokens = true;                                         // tokens stay in the server-side ticket
});

builder.Services.AddReverseProxy()
    .LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"))
    .AddTransforms(ctx => ctx.AddRequestTransform(async t =>
    {
        var token = await t.HttpContext.GetTokenAsync("access_token");
        if (token is not null)
            t.ProxyRequest.Headers.Authorization = new("Bearer", token);
    }));

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.MapGet("/bff/login", () => Results.Challenge(new AuthenticationProperties { RedirectUri = "/" }));
app.MapReverseProxy().RequireAuthorization();
```

The sketch leaves out refreshing the server-side access token, antiforgery and logout; libraries such as Duende BFF package those parts. The Angular side becomes simpler:

- No token interceptor and no token storage; the browser sends the cookie on same-origin calls.
- Login and logout are full-page navigations (`window.location.href = '/bff/login'`), because the OIDC redirects must happen at the top level.
- "Who am I" comes from an endpoint such as `/bff/user` that returns the claims as JSON; call it at startup with `provideAppInitializer`.
- A `401` means the session is over: redirect to the login endpoint.
- Cookies bring CSRF, covered next.

## CSRF When You Use Cookies

A cookie is attached to every request to its site, including requests another site triggers, which is cross-site request forgery (CSRF). A bearer token in a header is not attached automatically, so the JWT design above is not exposed. With cookies, use `SameSite=Lax` or `Strict` plus an antiforgery token, as described in [CSRF protection for cookie-based SPAs](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/CSRF%20Protection%20for%20Cookie-Based%20SPA%20in%20ASP.NET%20Core.md).

Angular's `HttpClient` has the client half built in: it reads a cookie named `XSRF-TOKEN` and copies it into an `X-XSRF-TOKEN` header on mutating requests (not `GET` or `HEAD`) to relative and same-origin URLs. Change the names if the server uses others:

```ts
import { provideHttpClient, withXsrfConfiguration } from '@angular/common/http';

provideHttpClient(withXsrfConfiguration({ cookieName: 'XSRF-TOKEN', headerName: 'X-XSRF-TOKEN' }));
```

Because the header is only added for same-origin URLs, this protection silently does nothing when the SPA calls an API on another origin, which is one more reason to put a BFF or a reverse proxy on the SPA's origin.

## OIDC with Authorization Code and PKCE

When an identity provider (IdP) such as Entra ID, Auth0, Okta or Keycloak issues the tokens, the browser runs the OAuth 2.0 authorization code flow with PKCE (Proof Key for Code Exchange). The app creates a random `code_verifier`, sends its hash (`code_challenge`) with the login redirect, and later proves possession by sending the verifier when it exchanges the code for tokens. A stolen authorization code is useless without the verifier, which is what lets a public client, one that cannot keep a secret, use the code flow safely. The full flow, and why PKCE replaced client secrets in SPAs, is in [Auth server approaches](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/12.ASP_AuthServer.md#pkce).

Do not hand-write this. Use a maintained, certified library: `angular-auth-oidc-client`, `angular-oauth2-oidc`, or `@azure/msal-angular` for Entra ID. You configure the IdP's `authority`, your public `clientId` (no secret), the redirect URLs, the scopes (`openid profile offline_access` plus your API's scope) and the code response type; the library generates the verifier, handles the redirect, stores the tokens and renews them. Rules that hold for any library:

- The implicit flow (`response_type=token`) is deprecated; use the code flow with PKCE.
- Silent renew through a hidden iframe relies on third-party cookies, which browsers increasingly block. Prefer rotating refresh tokens, or a BFF.
- Your Angular interceptor still attaches the access token, now to the API audience the IdP issued it for, and the ASP.NET Core API validates it with `AddJwtBearer` pointed at the IdP's `Authority` instead of a local PEM key.

## Common Mistakes

- **Treating guards and hidden buttons as security.** They change what the user sees; only `[Authorize]` on the API protects data.
- **Refreshing on every `401` in parallel.** Five requests start five refreshes with one refresh token; with rotation the reuse detection logs the user out. Share one in-flight refresh.
- **Refreshing the refresh call.** Without an `AUTH_CALL`-style flag, a `401` from `api/auth/refresh` triggers another refresh, forever.
- **Keeping the old refresh token after a refresh.** Rotation makes it worthless; always store the token from the latest response.
- **Waiting for a `401` against an API whose refresh endpoint itself requires a valid access token**, as the Task API's does. Refresh before `expiredAtUtc`, or change the endpoint.
- **Attaching the bearer token to every URL**, including third-party hosts.
- **Trusting decoded JWT claims in the browser.** `decodeJwtPayload` does not verify the signature; use the claims only to shape the UI. Decode the bytes as UTF-8, too: `JSON.parse(atob(...))` alone garbles names such as "Zoë".
- **Following `returnUrl` blindly**, creating an open redirect.
- **Storing tokens in `localStorage` "because it survives reloads"**, exposing a 14-day refresh token to any injected script.
- **Using cookies without CSRF protection**, or calling a cross-origin API and assuming Angular's XSRF header is being sent.

## Key Takeaways

- Angular obtains, stores, sends and displays identity; the API is the only place access is enforced.
- The Task API issues a 12-minute RS256 access token and a 14-day rotating refresh token from `api/auth/login`, `register` and `refresh`, and revokes with `api/auth/revoke`.
- Keep the access token in memory (a signal in a root service), attach it in one interceptor restricted to your API, and share a single in-flight refresh so concurrent requests queue behind it.
- The current Task API requires a valid access token on `refresh` and puts no roles in the token; refresh proactively, and expect to change the API for reload-proof sessions and role-based UI.
- A BFF keeps tokens out of the browser entirely and is the safest design, at the price of a server component and CSRF protection.
- OIDC with the authorization code flow and PKCE is the standard for SPAs that talk to a real identity provider; use a library and rotating refresh tokens.

## Interview Questions

### Junior (0–1 year)

**Q1. What is the difference between authentication and authorization, and where does each happen in an Angular app with an ASP.NET Core API?**
Authentication establishes who the caller is; authorization decides what that caller may do. Angular collects credentials, stores the resulting token or relies on a cookie, sends it with each request, and uses guards and `@if` to hide what the user cannot use. The API authenticates each request (JWT bearer or cookie middleware) and authorizes it with `[Authorize]`, roles and policies. Only the API's decision is binding.

**Q2. What does the Task API return from `api/auth/login`, and what does the Angular app do with each field?**
An `AuthResponse`: `accessToken`, `refreshToken` and `expiredAtUtc`. The access token goes into memory and into the `Authorization: Bearer` header of every API call. The refresh token is kept so a new access token can be obtained without asking for the password again. `expiredAtUtc` tells the client when the access token expires, so it can refresh shortly before that moment. On failure the API returns `401` with `{ errors: [...] }`, deliberately the same for an unknown email and a wrong password.

**Q3. Why is a route guard not a security measure?**
It runs in the user's browser, so the user can bypass it: call the API with `curl`, edit the bundle, or type the URL of an endpoint directly. A guard prevents a confusing UI, such as an admin page that only shows errors. The protection is the API's `[Authorize(Roles = "Admin")]`, which every request must pass regardless of what the UI did.

**Q4. Where should an SPA keep its access token, and why not `localStorage`?**
In memory, for example in a signal inside a root `AuthService`. `localStorage` is readable by any script that runs on the page and keeps the value indefinitely, so one XSS bug lets an attacker copy the token and use it from anywhere. Memory still loses to an attacker who runs script inside the page while it is open, but it removes the "copy it out and reuse it later" path. The cost is that a reload loses the token, which a refresh token or cookie must restore.

**Q5. Why are access tokens short-lived, and what is a refresh token for?**
A JWT access token is validated by signature and expiry alone, so the API cannot easily revoke it; a short lifetime (12 minutes in the Task API) limits the damage if one leaks. A refresh token is a long-lived credential (14 days) that the client exchanges at `api/auth/refresh` for a new access token. The server stores refresh tokens, so it can revoke them, which gives logout and "sign out everywhere" without making every API request hit the database.

**Q6. How do you add the access token to every request, and why check the URL first?**
With a functional `HttpInterceptorFn` registered through `provideHttpClient(withInterceptors([...]))`: it clones the request with `setHeaders: { Authorization: 'Bearer ...' }`. Checking that the URL belongs to your API (for example starts with `/api/`) matters because the same `HttpClient` may call third-party services, and sending them your user's token would let them call your API as that user.

### Mid-level (2–4 years)

**Q7. Explain refresh-on-401 with concurrent requests. What goes wrong without a queue?**
When the token expires, several requests in flight can all get `401`. Each must wait for one refresh and then retry with the new token. Implement it by caching the refresh Observable (`shareReplay`) while it is in flight: the first `401` starts it, later ones subscribe to the same instance, and `finalize` clears it afterwards. Without the queue each request starts its own refresh with the same refresh token. With rotation the first call consumes it, the second presents an already-used token, the server treats that as theft, revokes the family, and the user is logged out at random. Also mark auth calls so a `401` from the refresh endpoint is not itself refreshed, and retry only once.

**Q8. Why would a pure refresh-on-401 interceptor fail against the Task API as written, and how would you fix it?**
`api/auth/refresh` carries `[Authorize]`, and `RefreshTokenAsync` compares the token's owner with the caller's `sub` claim, so it needs a valid access token. By the time an API call returns `401` because the token expired, the JWT middleware also rejects the refresh call with `401`. On the client, refresh proactively before `expiredAtUtc` (for example 60 seconds early) and keep the `401` path as a fallback. On the server, the standard fix is `[AllowAnonymous]` on `refresh` and identifying the user from the refresh token itself, which also makes session restore after a page reload possible.

**Q9. How do you build role-based UI, and what is missing in the Task API for it?**
Put the roles into the access token (or expose them from a "current user" endpoint), decode them once when the session starts, and expose a `roles` computed signal plus `hasRole(...)`. Templates use `@if (auth.hasRole('Admin'))`, and routes use a guard factory such as `canMatch: [hasRole('Admin')]` so the lazy chunk is not even loaded. Handle the claim being either a string (one role) or an array (several). The Task API has neither half yet: `TokenService` accepts a `useRoles` parameter but adds no role claims, and no endpoint uses `[Authorize(Roles = ...)]`, so `hasRole` is always `false` and nothing is enforced. The fix is to add `ClaimTypes.Role` claims when the token is issued (with `MapInboundClaims = false`, the JSON key is that long URI, which matches the API's `RoleClaimType`, so the client reads the same key) and to put `[Authorize(Roles = "Admin")]` on the admin endpoints. Only the second part is security; the first only shapes the UI.

**Q10. What is refresh token rotation, and what is reuse detection?**
Rotation means every refresh returns a new refresh token and invalidates the one that was used, so each refresh token works once. Reuse detection means that if a used token is presented again, the server assumes it was stolen (either the attacker or the real user is replaying it) and revokes every token in that family, forcing a new login. The Task API groups tokens by `TokenFamilyId` for this. On the client, rotation means you must always store the newest refresh token and never run two refreshes at once.

**Q11. How does logout work with JWTs, given that an access token cannot be revoked?**
The client calls the revoke endpoint (`POST api/auth/revoke` with the refresh token) so no new access tokens can be minted, then clears its in-memory session and navigates to the login page. The current access token stays technically valid until it expires, which is why it is short-lived. If immediate cut-off is required, the API needs a deny list of token ids (`jti`) or a per-user security stamp checked on each request, which gives up some of JWT's statelessness. With the Task API, call `revoke` before clearing the session, because the endpoint requires a valid access token.

**Q12. What is PKCE, and why do SPAs use it instead of a client secret?**
A SPA is a public client: anything in its bundle, including a "secret", is visible to every user. PKCE replaces the secret with a per-login random `code_verifier`. The app sends its SHA-256 hash as `code_challenge` when redirecting to the identity provider, and must present the original verifier when exchanging the authorization code for tokens. An attacker who intercepts the code cannot redeem it without the verifier. Modern guidance uses PKCE for confidential clients too.

**Q13. Why do cookies bring CSRF into the picture, and what does Angular do about it?**
Browsers attach cookies to requests automatically, including requests triggered by another site's form or script, so a malicious page can make the user's browser perform actions with the user's session. Bearer tokens in headers are not attached automatically and are not affected. Defences are `SameSite=Lax` or `Strict` cookies plus an antiforgery token that the page must echo in a header. Angular's `HttpClient` reads the `XSRF-TOKEN` cookie and sends it as `X-XSRF-TOKEN` on mutating requests to relative and same-origin URLs; names can be changed with `withXsrfConfiguration`, and the server must actually validate the header.

### Senior (5+ years)

**Q14. You are starting an internal Angular app over the Task API. Would you keep JWTs in the browser, add a BFF, or use OIDC with PKCE?**
Keeping JWTs in the browser is the least infrastructure, but tokens are exposed to any XSS, page reloads need a refresh path that the current API cannot serve, and you own password storage, lockout and rotation. OIDC with PKCE moves login to a real identity provider (MFA, SSO, password policy for free), but tokens still live in JavaScript. A BFF on the SPA's origin keeps every token server-side, makes the SPA nearly auth-free (cookie, `/bff/user`, full-page login), avoids CORS by being same-origin, and the API keeps validating bearer tokens from the BFF. The costs are a server component, CSRF protection and sticky concerns such as session storage when you scale out. Recommendation: for an internal app with an existing corporate IdP, use OIDC behind a BFF; keep the Task API's own JWT endpoints for non-browser clients and learning, and if you must ship the SPA-only design, fix `refresh` to be anonymous and move the refresh token into an `HttpOnly` cookie.

**Q15. Users with several tabs open report being logged out at random. How do you debug and fix it?**
Each tab is a separate JavaScript world with its own in-memory session. If tabs share a refresh token (from `localStorage`, or from an `HttpOnly` cookie), two tabs can refresh at the same moment; with rotation, the second presents a just-used token, reuse detection revokes the family, and both tabs lose the session. Confirm it by correlating refresh calls in the API logs (same token family, two refreshes within milliseconds, then a "Refresh token is revoked" error) and by reproducing with two tabs and a short token lifetime. Fixes, in increasing robustness: coordinate refreshes across tabs with the Web Locks API (`navigator.locks.request`) or a `BroadcastChannel` so one tab refreshes and shares the result; give the server a short grace period in which the previous refresh token returns the same new pair; or move to a BFF, where the server owns a single refresh. Recommendation: add cross-tab coordination now and a small server-side grace window, and log token family events so the next report can be diagnosed in minutes.

**Q16. An admin removes a user's Admin role, but for a while that user still sees the admin area and some admin calls still succeed. Why, and how would you design for it?**
Roles inside a JWT (once the Task API adds them) are a snapshot taken when the token was issued. Until it expires (12 minutes in the Task API), the API's `[Authorize(Roles = "Admin")]` trusts the old claim, and the Angular UI keeps showing what the decoded token said. Long-lived connections such as SignalR keep the principal they started with even longer. Options: keep access tokens short and force a refresh on role change (revoke the user's refresh-token family so the next refresh fails or reissues with new roles); for sensitive operations, check the current role in the database or through a per-user security stamp on each request; push a "permissions changed" event to the client so it refreshes immediately. Recommendation: short tokens plus family revocation on any role change, and a database-backed check for the handful of operations where minutes of stale access are unacceptable.

> **Note:** Related questions answered elsewhere: [HTTP interceptors](../22-http-interceptors/notes.md) (interceptor order and functional interceptors in general); [Route guards and resolvers](../16-guards-and-resolvers/notes.md) (`CanActivateFn` vs `CanMatchFn`, redirecting with a `UrlTree`); [Security](../39-security/notes.md) (XSS, CSP and token storage in depth); [Real-time updates with SignalR](../25-signalr-real-time/notes.md) (sending the access token on a WebSocket).

## References

- [Angular: Interceptors](https://angular.dev/guide/http/interceptors)
- [Angular: Route guards](https://angular.dev/guide/routing/route-guards)
- [Angular: Security (HttpClient XSRF protection)](https://angular.dev/best-practices/security)
- [Angular: provideAppInitializer](https://angular.dev/api/core/provideAppInitializer)
- [Microsoft Learn: Configure JWT bearer authentication in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/configure-jwt-bearer-authentication)
- [Microsoft Learn: Role-based authorization in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/roles)
- [Microsoft Learn: Prevent Cross-Site Request Forgery attacks in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery)
- [RFC 7636: Proof Key for Code Exchange (PKCE)](https://www.rfc-editor.org/rfc/rfc7636)
- [RFC 9700: Best Current Practice for OAuth 2.0 Security](https://www.rfc-editor.org/rfc/rfc9700)
- [IETF draft: OAuth 2.0 for Browser-Based Applications](https://datatracker.ietf.org/doc/draft-ietf-oauth-browser-based-apps/)
- [MDN: Using HTTP cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies)
- [YARP documentation](https://dotnet.github.io/yarp/)
