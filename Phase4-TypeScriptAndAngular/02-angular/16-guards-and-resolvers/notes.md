# Route Guards and Resolvers

> Angular · Topic 16 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **guard** is a function the router calls during navigation to decide whether it may continue: it can allow it, block it, or redirect somewhere else. A **resolver** is a function that loads data before a route activates, so the component starts with the data it needs. They exist so navigation rules live in the route configuration instead of being scattered through components: "only signed-in users see `/tasks`", "only admins can open `/admin`", "warn before leaving a form with unsaved changes". This note covers the functional guards (`CanActivateFn`, `CanActivateChildFn`, `CanMatchFn`, `CanDeactivateFn`), redirecting with a `UrlTree` or `RedirectCommand`, role-based routes, resolvers, and the order in which all of them run. It builds on [Routing and lazy loading](../15-routing-and-lazy-loading/notes.md).

> **Note:** Guards run in the browser, and the user controls the browser. Anyone can edit the JavaScript, call the router from DevTools, or skip the app entirely and send requests with curl. A guard is **user experience**: it hides pages a user cannot use and sends them somewhere sensible. **Security is the API's job**: every request must be authenticated and authorized on the server, as ASP.NET Core does with `[Authorize]` policies. Angular's own documentation says never to rely on client-side guards as the only access control. Authentication itself (tokens, refresh, role-based UI) is [Topic 23](../23-authentication-and-authorization/notes.md).

## The guard types

| Guard | Property on the route | Runs when | Typical use |
| --- | --- | --- | --- |
| `CanMatchFn` | `canMatch` | While the router is matching the URL against routes, before lazy code is loaded | Keep a lazy section's code from downloading; pick between routes with the same path |
| `CanActivateFn` | `canActivate` | Before the route's component is activated | "Must be signed in", "must be an admin" |
| `CanActivateChildFn` | `canActivateChild` | Before any child of this route is activated, on every child navigation | One check for a whole section |
| `CanDeactivateFn<T>` | `canDeactivate` | Before leaving the route; receives the current component | "You have unsaved changes" |
| `ResolveFn<T>` (resolver) | `resolve` | After all guards pass, before activation | Load the entity the page shows |

Each property takes an array, and navigation continues only if every guard in it allows it. The older class-based guards (a service implementing the `CanActivate` interface) and the `canLoad` property are deprecated; `canLoad` was replaced by `canMatch`. You will still see them in older code.

### What a guard can return

A guard returns `MaybeAsync<GuardResult>`: a value, a `Promise` or an `Observable` of one of these:

| Result | Effect |
| --- | --- |
| `true` | Continue |
| `false` | Cancel the navigation (the user stays where they are). For `canMatch`: skip this route and try the next matching one |
| `UrlTree` | Cancel and navigate to that URL instead |
| `RedirectCommand` | Like a `UrlTree`, plus navigation options such as `skipLocationChange` or `replaceUrl` (added in a recent version; check yours) |

For an Observable, the router takes the **first** value and unsubscribes. An Observable that completes without emitting (for example `EMPTY`) fails the navigation with an `EmptyError`; add `defaultIfEmpty(false)` if that can happen.

## `CanActivateFn`: signed-in users only

The examples assume an `AuthService` like the one built in [Topic 23](../23-authentication-and-authorization/notes.md), reduced here to what the guards need:

```ts
// auth.service.ts (simplified)
import { Injectable, computed, signal } from '@angular/core';

interface Session { accessToken: string; roles: string[] }

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly session = signal<Session | null>(null);
  readonly isLoggedIn = computed(() => this.session() !== null);

  hasRole(role: string): boolean {
    return this.session()?.roles.includes(role) ?? false;
  }
}
```

```ts
// auth.guard.ts
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = (route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.isLoggedIn()) {
    return true;
  }
  // Redirect to the login page and remember where the user wanted to go
  return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};
```

A functional guard is a plain function that runs in an injection context, so it can call `inject()`. `route` is the `ActivatedRouteSnapshot` being activated (its params and `data`); `state.url` is the full target URL.

### Return a `UrlTree`, don't call `navigate`

```ts
// ❌ Starts a second navigation while the first is still being decided
if (!auth.isLoggedIn()) {
  router.navigate(['/login']);
  return false;
}

// ✅ The router cancels this navigation and starts the redirect itself
if (!auth.isLoggedIn()) {
  return router.createUrlTree(['/login']);
}
```

With `navigate` + `false`, two navigations race: the guard's own navigation starts before the router has finished handling the cancelled one, and with several guards each may navigate somewhere different. A returned `UrlTree` is handled by the router as part of one navigation: it cancels the current one, then redirects, with predictable events and history. `router.parseUrl('/login')` builds a `UrlTree` from a string. To control how the redirect navigates, return a `RedirectCommand`:

```ts
import { RedirectCommand } from '@angular/router';

return new RedirectCommand(router.parseUrl('/login'), { skipLocationChange: true });  // show /login without changing the URL
```

### Guards that must wait

If the app restores the session asynchronously at startup (for example by calling `POST api/auth/refresh` with a stored refresh token), a guard that checks `isLoggedIn()` too early sends a signed-in user to the login page on every refresh. Make the guard wait:

```ts
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);    // inject() first: the injection context ends at the first await
  const router = inject(Router);

  await auth.whenReady();              // resolves once the startup refresh has finished
  return auth.isLoggedIn() || router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};
```

Call every `inject()` before the first `await`: the code after it runs later, outside the injection context, and `inject()` there throws `NG0203`. (`whenReady` is a method of your auth service, not an Angular API; an app initializer that restores the session before the first navigation is the other common design.)

## Role-based routes

Two common shapes. The first puts the required roles in route `data` and uses one generic guard:

```ts
export const roleGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const roles = (route.data['roles'] ?? []) as string[];
  return roles.some((r) => auth.hasRole(r)) || inject(Router).createUrlTree(['/forbidden']);
};

// app.routes.ts
{ path: 'reports', component: Reports, canActivate: [authGuard, roleGuard], data: { roles: ['Admin', 'Moderator'] } }
```

The second is a guard **factory**, a function that returns a guard. The roles are visible and type-checked where the route is declared:

```ts
import { CanMatchFn } from '@angular/router';

export function hasRole(...roles: string[]): CanMatchFn {
  return () => {
    const auth = inject(AuthService);
    return roles.some((r) => auth.hasRole(r)) || inject(Router).createUrlTree(['/forbidden']);
  };
}

// app.routes.ts
{ path: 'admin', canMatch: [hasRole('Admin')], loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES) }
```

The role names match the roles the Task API seeds (Admin, User, Moderator). Redirect to a "forbidden" page rather than the login page: the user is signed in, they just lack the role. Hiding the links to pages a user cannot open is part of role-based UI ([Topic 23](../23-authentication-and-authorization/notes.md)).

## `CanMatchFn`: before matching and lazy loading

`canMatch` runs while the router is still deciding which route config matches the URL. Two effects follow:

1. **Lazy code is not downloaded** when the guard says no, because `loadChildren` and `loadComponent` run only after the route matched. A `canActivate` guard on a `loadChildren` route runs too late for that: lazy child routes are loaded during matching, so the chunk is already downloaded when `canActivate` runs.
2. **`false` means "this route doesn't match"**, not "cancel". The router tries the following routes, so you can serve different components on the same path:

```ts
export const routes: Routes = [
  { path: 'dashboard', canMatch: [hasRole('Admin')], loadComponent: () => import('./admin-dashboard') },
  { path: 'dashboard', loadComponent: () => import('./user-dashboard') },   // everyone else
];
```

(For this, the factory should return `false` rather than a `UrlTree`, so the router falls through to the second route. A user with no matching route at all ends up on `**`.)

Not downloading the admin chunk is a bandwidth saving, not a security measure. The chunk is a public file on the server, and anyone can request it by URL. Nothing in client code may be secret.

## `CanActivateChildFn`: one guard for a section

```ts
{
  path: '',
  canActivateChild: [authGuard],          // runs for every navigation into any child
  children: [
    { path: 'tasks', component: TaskList },
    { path: 'tasks/:id', component: TaskDetail },
  ],
}
```

A `canActivate` on a parent runs when the parent is activated; moving between its children does not run it again. `canActivateChild` runs on each child navigation, which matters when the check can change during the session (for example, an expired session). `CanActivateChildFn` has the same signature as `CanActivateFn`, so the same function can often be used for both.

## `CanDeactivateFn`: unsaved changes

```ts
import { CanDeactivateFn } from '@angular/router';

export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (component) =>
  !component.hasUnsavedChanges() || confirm('You have unsaved changes. Leave this page?');

// app.routes.ts
{ path: 'tasks/:id/edit', component: TaskEdit, canDeactivate: [unsavedChangesGuard] }
```

The guard receives the component instance being left, so any component that implements `HasUnsavedChanges` can use it. It covers navigation inside the app, including the browser's back button. It does **not** cover closing the tab, reloading or typing a new address; for those, the page needs a `beforeunload` handler. When a guard cancels a back/forward navigation, the router restores the URL; `withRouterConfig({ canceledNavigationResolution: 'computed' })` makes it restore the browser history position correctly as well.

## Resolvers

A resolver loads data the route needs before the component is created. The router waits for it, so the component never renders a "loading" state for that data.

```ts
// task.resolver.ts
import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RedirectCommand, ResolveFn, Router } from '@angular/router';
import { catchError, of } from 'rxjs';

export interface TaskResponse { id: string; title: string; description: string; status: string }

export const taskResolver: ResolveFn<TaskResponse> = (route) => {
  const http = inject(HttpClient);
  const router = inject(Router);
  return http.get<TaskResponse>(`/api/Task/${route.paramMap.get('id')}`).pipe(
    catchError(() => of(new RedirectCommand(router.parseUrl('/not-found')))),   // 404 or failure: redirect
  );
};
```

```ts
// app.routes.ts
{ path: 'tasks/:id', component: TaskDetail, resolve: { task: taskResolver } }

// task-detail.ts: with withComponentInputBinding(), the resolve key binds to the input of the same name
export class TaskDetail {
  readonly task = input.required<TaskResponse>();
}
```

Without input binding, read it from `inject(ActivatedRoute).data`. Resolver results also go into route `data`, so a parent's resolved data can reach children (see `paramsInheritanceStrategy` in [Topic 15](../15-routing-and-lazy-loading/notes.md)).

What to know before choosing a resolver:

- **Navigation is blocked while it runs.** The old page stays on screen and nothing shows progress unless you add a loading bar driven by router events. A slow API makes the app feel frozen.
- **Nested resolvers run parent first, then child**, so they form a waterfall.
- **An unhandled error fails the navigation** (`NavigationError`). Handle errors inside the resolver, as above, or centrally with `withNavigationErrorHandler(...)` in `provideRouter`.
- **When they re-run** is controlled by `runGuardsAndResolvers` on the route. The default, `'paramsChange'`, re-runs guards and resolvers when path parameters change but not when only query parameters change; `'paramsOrQueryParamsChange'` and `'always'` widen that.
- A route's `title` can also be a `ResolveFn<string>`, for titles that come from data.

Often the better choice is to navigate immediately and let the component load its data with a loading state: `httpResource`, `rxResource` or `toSignal` ([Topic 21](../21-resource-and-httpresource/notes.md)). Resolvers fit data that is small, fast or cached, and pages that genuinely cannot render anything without it.

## The order things run in

```text
NavigationStart
  1. Match the URL: redirects, canMatch guards, lazy loadChildren      → RoutesRecognized
  2. GuardsCheckStart
       canDeactivate on the routes being left
       canActivateChild and canActivate on the routes being entered, parent before child
     GuardsCheckEnd
  3. ResolveStart: resolvers, parent before child                       → ResolveEnd
  4. Components are created and activated                               → NavigationEnd

false → NavigationCancel · UrlTree / RedirectCommand → cancel, then a new navigation · error → NavigationError
```

Guards in the same array are started in order but not awaited one by one: asynchronous guards run concurrently, and the router uses the result of the first guard in array order that did not return `true`. So a guard must not depend on work done by an earlier guard in the same array; combine them into one guard, or share the work through a service. These router events are also how you drive a top-of-page loading bar (show on `NavigationStart`, hide on `NavigationEnd`, `NavigationCancel` and `NavigationError`).

## The real check happens in the API

| Concern | Angular guard | ASP.NET Core API |
| --- | --- | --- |
| Signed in | `authGuard` redirects to `/login` | `[Authorize]`, or a fallback policy requiring an authenticated user; returns 401 |
| Role | `hasRole('Admin')` shows `/forbidden` | `[Authorize(Roles = "Admin")]` or a policy with `RequireRole("Admin")`; returns 403 |
| Can be bypassed | Yes: it runs on the user's machine | No: it runs on your server |
| Redirect on failure | `UrlTree` / `RedirectCommand` | `Challenge()` / `Forbid()` (cookie auth redirects to its login path) |
| Load data before handling | Resolver | Loading the entity in the action or an action filter |
| "Leave without saving?" | `canDeactivate` | No server equivalent |

The Phase 2 Task API shows why the server side matters. Its `AddAuthorization` sets a fallback policy that requires an authenticated user for every endpoint except `register` and `login`, so a signed-out client is rejected no matter what the guard does. But no endpoint checks a role yet, and `TokenService` does not put role claims in the access token (its code leaves "add roles" for later), even though the JWT bearer options already map `ClaimTypes.Role`. An admin-only area in the Angular client would therefore protect nothing: any signed-in user could call the same endpoints directly. The API needs both pieces:

```csharp
// TokenService.GenerateTokens: add one claim per role
claims.AddRange(useRoles.Select(role => new Claim(ClaimTypes.Role, role)));

// The controller (or endpoint) for admin features
[Route("api/[controller]")]
[ApiController]
[Authorize(Roles = "Admin")]
public class AdminController : ControllerBase { /* ... */ }
```

With role claims in the token, the client can also read the roles for its guards and UI, but the API decides.

## Common Mistakes

- **Treating guards as security.** Every API endpoint must enforce authentication and authorization itself.
- **Calling `router.navigate()` and returning `false`.** Return a `UrlTree` or `RedirectCommand` instead.
- **Calling `inject()` after an `await` in an async guard.** The injection context is gone; `NG0203`.
- **Checking the session before it has been restored.** Signed-in users are bounced to login on every page refresh; make the guard wait for the auth state.
- **Using `canActivate` to keep a `loadChildren` section from downloading.** The lazy routes are fetched during matching, before the guard runs; use `canMatch`.
- **An Observable guard that completes without a value.** The navigation fails with `EmptyError`.
- **Guards in one array that depend on each other.** They run concurrently.
- **Slow or chained resolvers.** Navigation feels frozen; load in the component with a loading state instead.
- **Unhandled resolver errors.** A failed request becomes a `NavigationError` and the user sees nothing happen.
- **Expecting `canDeactivate` to catch tab closes and reloads.** It only sees router navigations; use `beforeunload` for the rest.

## Key Takeaways

- Guards decide whether navigation continues; resolvers load data before activation. Both are plain functions that can `inject()`.
- `canMatch` runs during matching (before lazy loading; `false` falls through to the next route); `canActivate` and `canActivateChild` run before activation; `canDeactivate` runs before leaving.
- Return `true`, `false`, a `UrlTree` or a `RedirectCommand`, or a Promise or Observable of one; redirect by returning, never by calling `navigate`.
- Role-based routes use route `data` with a generic guard, or a guard factory such as `hasRole('Admin')`.
- Resolvers block navigation; prefer loading in the component unless the page cannot render without the data.
- Guards are UX. The API must authenticate and authorize every request; in the Task API that still means adding role claims and `[Authorize(Roles = ...)]`.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a route guard, and which kinds does Angular have?**
A function the router calls during navigation that decides whether the navigation may continue, should be cancelled, or should be redirected. `canMatch` decides whether a route config may match at all (before lazy code loads); `canActivate` whether a route may be entered; `canActivateChild` whether any child of a route may be entered; `canDeactivate` whether the user may leave the current route. Resolvers, configured with `resolve`, are related: they load data before the route activates.

**Q2. Why should a guard return a `UrlTree` instead of calling `router.navigate()`?**
Returning a `UrlTree` lets the router handle the redirect as part of the current navigation: it cancels it cleanly and starts the redirect, with consistent router events and history. Calling `navigate()` inside a guard starts a second navigation while the first is still being decided, which can race with other guards and produce surprising history entries. `router.createUrlTree([...])` or `router.parseUrl('/login')` build the tree; `RedirectCommand` adds navigation options.

**Q3. The admin page is protected by a guard. Is the admin data secure?**
No. The guard runs in the user's browser, so it can be bypassed by editing the code, calling the router from DevTools or calling the API directly with any HTTP client. The guard only improves the experience by not showing a page the user cannot use. The data is secure only if the API checks the user's identity and role on every request, for example with `[Authorize(Roles = "Admin")]` in ASP.NET Core, and returns 401 or 403 otherwise.

**Q4. What is a resolver?**
A function (`ResolveFn<T>`) configured on a route under `resolve: { key: resolverFn }` that the router runs after the guards and before activating the route. The router waits for its result (a value, Promise or Observable) and puts it in the route's `data` under that key; with `withComponentInputBinding()`, it arrives as the input with the same name. It is used to load the entity a page displays, so the component starts with the data.

**Q5. How do you warn a user who tries to leave a form with unsaved changes?**
Add a `canDeactivate` guard to the route. It receives the component instance, so it can ask `component.hasUnsavedChanges()` and return `true` to leave or the result of `confirm(...)` (or a custom dialog's Promise or Observable) to let the user decide. It covers in-app navigation and the back button; closing the tab or reloading needs a `beforeunload` handler as well.

### Mid-level (2–4 years)

**Q6. What is the difference between `canActivate` and `canMatch`?**
`canMatch` runs during route matching. If it returns `false`, the router treats the route as not matching and tries the next ones, so two routes can share a path and serve different components; and because matching comes before loading, a lazy section's code is not downloaded for users the guard rejects. `canActivate` runs after a route has matched (for `loadChildren`, after the lazy child routes have been downloaded); `false` cancels the navigation. Use `canMatch` for role- or feature-flag-gated lazy sections, and `canActivate` for checks on an already chosen route, such as "signed in".

**Q7. How would you implement role-based routes?**
Either put the allowed roles in route `data` (`data: { roles: ['Admin'] }`) and write one guard that reads `route.data['roles']` and checks them against the current user, or write a guard factory, `hasRole('Admin')`, that returns a `CanMatchFn` or `CanActivateFn` closing over the roles. The factory keeps the roles visible and type-checked at the route. A signed-in user without the role should go to a "forbidden" page, not the login page. And the same roles must be enforced on the API; in the Task API that means adding role claims to the token and `[Authorize(Roles = "Admin")]` on the endpoints.

**Q8. Users who are signed in get sent to the login page whenever they refresh a protected page. Why?**
The session is restored asynchronously at startup (reading a stored refresh token and calling the refresh endpoint), and the guard runs before that finishes, so `isLoggedIn()` is still false. Make the guard wait: return a Promise or Observable that resolves once the auth state is known, then decide. In an `async` guard, call every `inject()` before the first `await`, or it throws `NG0203`. Alternatively, restore the session in an app initializer so it completes before the first navigation.

**Q9. In what order do guards and resolvers run, and do guards in the same array run one after another?**
Matching comes first, including redirects, `canMatch` and lazy loading. Then `canDeactivate` runs on the routes being left, then `canActivateChild` and `canActivate` on the routes being entered from parent to child, then resolvers from parent to child, and finally activation. Guards in one array are started in order but not awaited sequentially: asynchronous ones run concurrently, and the router takes the result of the first guard in array order that did not return `true`. So guards must not depend on side effects of earlier guards in the same array.

**Q10. How should a resolver handle errors?**
Catch them inside the resolver: `catchError` returning a `RedirectCommand` (or `UrlTree`) to a not-found or error page, or a fallback value if the page can cope. An unhandled error fails the navigation with `NavigationError`, so the user clicks and nothing happens. For a consistent policy across the app, `withNavigationErrorHandler` in `provideRouter` handles all navigation errors centrally. Also add a timeout, because a hanging request blocks navigation indefinitely.

**Q11. When would you use a resolver, and when would you load data in the component?**
A resolver blocks navigation until the data arrives: the old page stays visible, nothing shows progress by default, and nested resolvers form a waterfall. Loading in the component (with `httpResource`, `rxResource` or `toSignal`) navigates immediately and shows a skeleton or spinner, which feels faster and handles errors inside the page. Use a resolver when the data is small, fast or cached, when the page truly cannot render without it, or when the route's title depends on it; otherwise load in the component.

**Q12. How do you unit-test a functional guard?**
A functional guard calls `inject()`, so it must run in an injection context. Configure `TestBed` with fakes for its dependencies (an `AuthService` stub, the real `Router` from `provideRouter([])`), then call `TestBed.runInInjectionContext(() => authGuard(route, state))` with a minimal route snapshot and a state whose `url` you set. Assert the result: `true`, or a `UrlTree` whose string form is `/login?returnUrl=...`. Testing setup in general is [Topic 32](../32-unit-and-component-testing/notes.md).

### Senior (5+ years)

**Q13. Design route-level authorization for an Angular client of an ASP.NET Core API. Where does each check live?**
The API is the authority: every endpoint requires authentication (the Task API's fallback policy does this) and role or policy checks for privileged operations, returning 401 and 403. The roles the client uses must come from the same source as the server's decisions: role claims in the access token, or a `GET /me` endpoint that returns roles or permissions. In the client, guards only mirror those rules for UX: `canMatch` with a role factory for lazy sections, `canActivate` for signed-in checks, a forbidden page for missing roles. An interceptor turns API 401s into a refresh or a login redirect and 403s into the forbidden page ([Topic 22](../22-http-interceptors/notes.md)), because the token or roles can change after the guard ran. Prefer permissions ("tasks.delete") over role names in the client, so role changes on the server don't require a client release. Recommendation: one source of truth on the server, guards and UI derived from it, and an API test suite that proves each endpoint rejects users without the role, because that is the test that protects the data.

**Q14. After moving several pages to resolvers, users complain that clicking a link "does nothing" for a second or two. How do you investigate and fix it?**
Measure first: log the time between `ResolveStart` and `ResolveEnd` per route, check the network panel for sequential requests (parent and child resolvers form a waterfall) and slow endpoints. Typical fixes, in order: move non-essential data out of resolvers and load it in the component with a loading state; run independent requests in parallel in one resolver (`forkJoin`) instead of chaining resolvers; cache reference data so repeat navigations resolve instantly; and add a global progress bar driven by router events so blocked navigations at least show feedback. Also check `runGuardsAndResolvers`: `'always'` re-runs resolvers on every navigation, even query-parameter changes. Recommendation: keep resolvers for small, fast, essential data only, and make "navigate immediately, show a skeleton" the default pattern for everything else.

**Q15. Product wants the admin area to be "invisible" to non-admins: no menu entry, no downloadable code. What can and can't the front end guarantee?**
The front end can hide the menu entry, keep the admin chunk from downloading for non-admins with `canMatch`, and make `/admin` show the 404 page for them by returning `false` so the router falls through to `**`. It cannot make the code secret: the chunk is a static file on the server, its URL appears in the build output, and anyone can fetch it directly. So the admin code must contain nothing sensitive (no keys, no hidden endpoints that rely on obscurity), and every admin endpoint must enforce the role on the server. If even the existence of admin features must not be visible, build and deploy the admin UI as a separate app behind its own authentication. Recommendation: use `canMatch` and hidden navigation for a clean UX, treat all client code as public, and put the guarantee in API authorization, or in a separately deployed admin app if confidentiality of the UI itself matters.

**Q16. A guard calls an API to check a permission, and one page has three such guards. Users see three requests per navigation and occasional wrong redirects. What is going on, and how would you redesign it?**
Each guard makes its own request, the guards run concurrently, and the router takes the first non-`true` result in array order, so a slow first guard decides even when a later guard has already redirected; if the guards also update shared state, they race. Redesign: fetch the user's permissions once (on login or app start), keep them in a signal in a service with a "ready" state, and make every guard a synchronous check against that, waiting only for "ready". Combine checks that belong together into one guard so there is a single, ordered decision. Refresh permissions when the token is refreshed or when the API returns 403. Recommendation: guards should read cached authorization state, not call the network; the network call belongs to the auth service, once.

> **Note:** Related questions answered elsewhere: [Authentication and authorization](../23-authentication-and-authorization/notes.md) (token storage, refresh on 401, role-based UI, cookie auth), [HTTP interceptors](../22-http-interceptors/notes.md) (attaching tokens, handling 401/403 globally), [Routing and lazy loading](../15-routing-and-lazy-loading/notes.md) (route configuration, lazy loading, parameter binding), [Data fetching with signals](../21-resource-and-httpresource/notes.md) (loading data in the component instead of a resolver).

## References

- [Angular: Control route access with guards](https://angular.dev/guide/routing/route-guards)
- [Angular: Data resolvers](https://angular.dev/guide/routing/data-resolvers)
- [Angular API: CanActivateFn](https://angular.dev/api/router/CanActivateFn)
- [Angular API: CanMatchFn](https://angular.dev/api/router/CanMatchFn)
- [Angular API: CanDeactivateFn](https://angular.dev/api/router/CanDeactivateFn)
- [Angular API: ResolveFn](https://angular.dev/api/router/ResolveFn)
- [Angular API: RedirectCommand](https://angular.dev/api/router/RedirectCommand)
- [Angular API: Route](https://angular.dev/api/router/Route)
- [Microsoft Learn: Role-based authorization in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/roles)
- [Microsoft Learn: Policy-based authorization in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/policies)
- [MDN: beforeunload event](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event)
