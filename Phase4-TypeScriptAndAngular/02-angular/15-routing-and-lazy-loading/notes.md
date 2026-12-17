# Routing and Lazy Loading

> Angular · Topic 15 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A single-page application loads one HTML page and then swaps views in JavaScript. The **router** keeps the URL in step with what is on screen: it maps each URL to a tree of components, updates the address bar without reloading the page, and makes back/forward, bookmarks and shared links work. Angular's router also loads parts of the app on demand (lazy loading), so users download only the code for the pages they visit. This note covers `provideRouter`, `RouterOutlet` and `routerLink`; route and query parameters and binding them to inputs with `withComponentInputBinding`; child routes; lazy loading with `loadComponent` and `loadChildren`; redirects and a 404 route; and why the server must cooperate for deep links. The parallel is ASP.NET Core endpoint routing: a route table that maps URLs to handlers, except that this one runs in the browser. Guards and resolvers are [Topic 16](../16-guards-and-resolvers/notes.md).

## How client-side routing works

The browser's History API lets a page change the URL with `history.pushState` without requesting a new document, and fires `popstate` when the user presses back or forward. A router intercepts link clicks, calls `pushState`, and renders the matching view itself. [The History API](../../../Phase3-FrontEnd/04-browser-platform/06-observers-history-workers/notes.md#the-history-api) in Phase 3 explains this and builds a tiny router by hand ([How an SPA router works](../../../Phase3-FrontEnd/04-browser-platform/06-observers-history-workers/notes.md#how-an-spa-router-works)); Angular's router does the same thing with route matching, lazy loading, guards and scroll handling on top.

Two consequences follow:

- `index.html` has `<base href="/">`. The router resolves every route against it, so an app served from a sub-path needs a different base (`ng build --base-href /app/`); deployment details are in [Topic 41](../41-building-and-deploying-with-aspnet-core/notes.md).
- URLs like `/tasks/5` exist only in JavaScript. The server must answer them with `index.html` (see the section on deep links below).

## Setting up the router

`ng new` creates `app.routes.ts` and registers it in `app.config.ts`:

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes, withComponentInputBinding()),   // features are added as with...() functions
    provideHttpClient(),
  ],
};
```

```ts
// app.routes.ts
import { Routes } from '@angular/router';
import { TaskList } from './tasks/task-list';
import { TaskDetail } from './tasks/task-detail';
import { NotFound } from './not-found';

export const routes: Routes = [
  { path: '', redirectTo: 'tasks', pathMatch: 'full' },
  { path: 'tasks', component: TaskList, title: 'Tasks' },
  { path: 'tasks/:id', component: TaskDetail, title: 'Task' },
  { path: '**', component: NotFound, title: 'Not found' },
];
```

The root component hosts a `<router-outlet>`, the placeholder where the router renders the active route's component, and uses `routerLink` for navigation:

```ts
// app.ts
import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <nav>
      <a routerLink="/tasks" routerLinkActive="active" ariaCurrentWhenActive="page">Tasks</a>
      <a routerLink="/projects" routerLinkActive="active" ariaCurrentWhenActive="page">Projects</a>
    </nav>
    <main>
      <router-outlet />
    </main>
  `,
})
export class App {}
```

`title` sets `document.title` when the route activates. `routerLinkActive` adds a CSS class while the link's route is active, and `ariaCurrentWhenActive` sets `aria-current` for screen readers.

## Defining routes

| `Route` property | Purpose |
| --- | --- |
| `path` | URL pattern. `:name` is a parameter, `**` matches anything. No leading slash |
| `component` / `loadComponent` | The component to render (eagerly / lazily) |
| `children` / `loadChildren` | Nested routes (eagerly / lazily) |
| `redirectTo`, `pathMatch` | Redirect; `pathMatch: 'full'` makes the whole URL match instead of a prefix |
| `title` | Document title (a string or a resolver) |
| `data` | Static data the component can read |
| `providers` | Services scoped to this route and its children |
| `canActivate`, `canMatch`, `resolve`, ... | Guards and resolvers ([Topic 16](../16-guards-and-resolvers/notes.md)) |

**Order matters: the first match wins.** The router walks the array top to bottom and takes the first route that matches, so specific routes go before general ones and `**` goes last:

```ts
export const routes: Routes = [
  { path: 'tasks/new', component: TaskCreate },   // must come before 'tasks/:id'
  { path: 'tasks/:id', component: TaskDetail },   // otherwise 'new' would be read as an id
  { path: 'tasks', component: TaskList },
  { path: '**', component: NotFound },             // anything after this is unreachable
];
```

ASP.NET Core endpoint routing works differently: it does not depend on registration order but ranks route templates by precedence (literal segments beat parameters, constrained parameters beat unconstrained ones). `api/Task/search` and `api/Task/{Id:guid}` can be declared in any order there. In Angular you order the array yourself.

### Compared with ASP.NET Core routing

| ASP.NET Core | Angular router |
| --- | --- |
| `app.MapControllers()` + `[Route("api/[controller]")]` | `provideRouter(routes)` with a `Routes` array |
| Route template `{Id:guid}` with a constraint | `:id` with no type or constraint: the value is always a string; validate it yourself (a custom `matcher` or a guard) |
| `[FromRoute]`, `[FromQuery]` model binding | `withComponentInputBinding()` binds to `input()`s, or read `ActivatedRoute` |
| Precedence-based matching | First match in array order |
| `MapGroup("/admin")`, areas | Child routes and `loadChildren` |
| `[Authorize]`, endpoint filters | Guards ([Topic 16](../16-guards-and-resolvers/notes.md)), but they are UX only |
| The server's 404 | The `**` route renders a "not found" page; the HTTP status was already 200 |
| `app.MapFallbackToFile("index.html")` | The server side of deep links (below) |

## Navigating

Use `routerLink` for links inside the app. A plain `href` reloads the whole application.

```html
<!-- ❌ Full page reload: state is lost, the app boots again -->
<a href="/tasks/42">Open</a>

<!-- ✅ Router navigation: no reload -->
<a routerLink="/tasks/42">Open</a>

<!-- Array form: segments are encoded for you; useful with variables -->
<a [routerLink]="['/tasks', task.id]">{{ task.title }}</a>

<!-- Query parameters and fragment -->
<a [routerLink]="['/tasks']" [queryParams]="{ status: 'Done', page: 2 }" fragment="list">Done tasks</a>

<!-- Relative: resolved against the current route; '../' goes up a level -->
<a [routerLink]="['../', task.id]">Next</a>
```

From code, inject `Router`:

```ts
import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

@Component({ selector: 'app-task-create', template: `...` })
export class TaskCreate {
  private readonly router = inject(Router);

  async onSaved(id: string) {
    await this.router.navigate(['/tasks', id]);                     // commands, like routerLink's array
    // or: this.router.navigateByUrl(`/tasks/${id}`)                // a full URL string
  }

  setPage(page: number) {
    this.router.navigate([], { queryParams: { page }, queryParamsHandling: 'merge' });  // keep other query params
  }
}
```

Both return a `Promise<boolean>` that is `true` when navigation succeeded and `false` when a guard cancelled it.

## Route parameters and query parameters

| | Route (path) parameter | Query parameter |
| --- | --- | --- |
| Looks like | `/tasks/3f2b...` | `/tasks?status=Done&page=2` |
| Declared in the route | Yes (`tasks/:id`) | No, any query string is accepted |
| Required | Yes, or the route doesn't match | No |
| Use for | Identity: which task | Optional view state: filters, sorting, paging, search |

Putting filters in the query string makes the view shareable and bookmarkable, and back/forward step through filter changes. The Task API's `GET api/Task` takes `status`, `priority`, `dueDate`, `page` and `pageSize` as query parameters (`TaskFilterRequest`), so the client URL `/tasks?status=Done&page=2` maps straight onto the API call.

### Binding parameters to inputs

With `withComponentInputBinding()`, the router sets the component's inputs from the route: path parameters, query parameters, static `data` and resolver results, matched by name. It is the router's model binding.

```ts
import { Component, inject, input, numberAttribute } from '@angular/core';
import { httpResource } from '@angular/common/http';

interface TaskResponse { id: string; title: string; description: string; status: string }

@Component({
  selector: 'app-task-detail',
  template: `
    @if (task.value(); as t) {
      <h2>{{ t.title }}</h2>
      <p>{{ t.description }}</p>
    }
  `,
})
export class TaskDetail {
  readonly id = input.required<string>();                                // from the path: tasks/:id
  readonly tab = input<string>();                                        // from the query: ?tab=history
  readonly page = input(1, { transform: (v: unknown) => numberAttribute(v, 1) });  // ?page=2 arrives as '2'

  // Reloads whenever id() changes (Topic 21 covers httpResource and its stability status)
  readonly task = httpResource<TaskResponse>(() => `/api/Task/${this.id()}`);
}
```

Rules worth knowing:

- Every value from the URL is a string. Use an input `transform` (`numberAttribute`, `booleanAttribute` or your own) for other types. The Task API's ids are GUIDs, so `string` is the right type for `id`.
- An input with no matching value is set to `undefined`, so a removed query parameter does not leave a stale value behind. That also means the input's default (`1` above) is overwritten when `?page` is absent, so the transform supplies the fallback: plain `numberAttribute` turns `undefined` into `NaN`, while `numberAttribute(v, 1)` returns `1`.
- If names collide, resolver data wins over static data, which wins over path parameters, which win over query parameters.

### Reading `ActivatedRoute` instead

Without input binding, inject `ActivatedRoute`. Its `paramMap`, `queryParamMap` and `data` are Observables:

```ts
import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

@Component({ selector: 'app-task-detail', template: `Task {{ id() }}` })
export class TaskDetailLegacyStyle {
  private readonly route = inject(ActivatedRoute);

  // ✅ Follows changes while the component stays on screen
  readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id')!)), { initialValue: '' });

  // ❌ Read once: goes stale when navigating from /tasks/1 to /tasks/2
  readonly idOnce = this.route.snapshot.paramMap.get('id');
}
```

The snapshot trap exists because **the router reuses the component instance** when only the parameters change: going from `/tasks/1` to `/tasks/2` matches the same route config, so Angular keeps `TaskDetail` and updates its parameters instead of destroying and recreating it. Code that read the id once (in the constructor or `ngOnInit`) never sees `2`. Inputs bound by the router and `paramMap` both update; the snapshot does not. `toSignal` is covered in [Topic 14](../14-signals-and-rxjs-interop/notes.md).

## Child routes

A route with `children` renders its component, and that component's own `<router-outlet>` renders the matching child:

```ts
export const routes: Routes = [
  {
    path: 'projects/:projectId',
    component: ProjectShell,              // has a header, tabs and its own <router-outlet />
    children: [
      { path: '', redirectTo: 'tasks', pathMatch: 'full' },
      { path: 'tasks', component: ProjectTasks },        // /projects/7/tasks
      { path: 'settings', component: ProjectSettings },  // /projects/7/settings
    ],
  },
];
```

A route with `path` and `children` but no `component` is **componentless**: it only groups routes under a common prefix and lets them share guards, resolvers and `providers`, like `MapGroup` in minimal APIs.

Can `ProjectTasks` read `:projectId`, which belongs to its parent? That depends on `paramsInheritanceStrategy`. With `'always'`, children inherit their parents' parameters, data and resolved data. With `'emptyOnly'`, they inherit only through parents with an empty path or no component. The default changed between major versions (older versions default to `'emptyOnly'`; recent documentation lists `'always'`), so set it explicitly if you rely on it:

```ts
provideRouter(routes, withComponentInputBinding(), withRouterConfig({ paramsInheritanceStrategy: 'always' }));
```

## Lazy loading

By default every component referenced in `app.routes.ts` goes into the initial JavaScript bundle. Lazy loading splits a route's code into a separate chunk that is downloaded the first time the route is needed, so the first page loads faster.

```ts
export const routes: Routes = [
  { path: '', component: Home },                                     // eager: the landing page
  {
    path: 'tasks/:id',
    loadComponent: () => import('./tasks/task-detail').then((m) => m.TaskDetail),  // one lazy component
  },
  {
    path: 'admin',
    loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES), // a lazy route tree
  },
];
```

```ts
// admin/admin.routes.ts
import { Routes } from '@angular/router';
import { AdminDashboard } from './admin-dashboard';
import { AdminUsers } from './admin-users';

export const ADMIN_ROUTES: Routes = [
  { path: '', component: AdminDashboard },     // /admin
  { path: 'users', component: AdminUsers },    // /admin/users
];
```

- `import('./...')` is a dynamic import. The build tool sees it and emits a separate chunk; `ng build` lists the lazy chunks separately from the initial ones in its output.
- If the file uses `export default`, return the import directly: `loadComponent: () => import('./tasks/task-detail')`.
- The loader functions run in the route's injection context, so they can call `inject()`.
- Everything the lazy chunk imports comes with it. Importing a lazy component's file anywhere in eager code (even just for a type used as a value) pulls it back into the main bundle.
- Lazy chunks are fetched when needed, so the first visit to a lazy route waits for a download. `withPreloading(PreloadAllModules)` in `provideRouter` downloads all lazy chunks in the background after the app starts. Angular's guidance is to load the landing pages eagerly and lazy-load the rest.
- A `canMatch` guard runs before `loadChildren` fetches anything, so users who may not enter a section never download its code ([Topic 16](../16-guards-and-resolvers/notes.md)). Bundle budgets and `@defer` blocks are in [Topic 36](../36-performance-optimization/notes.md).

In NgModule-based code you will see `loadChildren: () => import('./admin/admin.module').then(m => m.AdminModule)` with `RouterModule.forChild(routes)` inside the module, and `RouterModule.forRoot(routes)` in `AppModule` instead of `provideRouter`. Same router, older wiring.

## Redirects and the 404 route

```ts
export const routes: Routes = [
  { path: '', redirectTo: 'tasks', pathMatch: 'full' },
  { path: 'task/:id', redirectTo: 'tasks/:id' },          // an old URL; parameters carry over
  // ...
  { path: '**', component: NotFound },
];
```

- **`pathMatch: 'full'` on an empty-path redirect is required.** The default, `'prefix'`, matches when the route's path is a prefix of the URL, and the empty string is a prefix of every URL, so every URL would redirect.
- `redirectTo` can also be a function that returns a string or `UrlTree` and runs in an injection context, for redirects that depend on state (the function form was added in a recent version; check yours).
- The `**` route is the client-side 404 page. The server already answered `200 OK` with `index.html`, so crawlers and monitoring see a success. If the status code matters (public sites, SEO), server-side rendering can set it ([Topic 37](../37-ssr-hydration-prerendering/notes.md)).

## Deep links need the server to fall back to `index.html`

Clicking from `/tasks` to `/tasks/5` inside the app never contacts the server. Refreshing the page, opening a bookmark or following a shared link does: the browser sends `GET /tasks/5`. No file exists at that path, so a plain static file server answers 404 and the app never starts.

The fix is an **SPA fallback** on the server: for any request that is not a real file and not an API route, return `index.html`, and let the router read the URL and render the right page.

| Server | Fallback |
| --- | --- |
| `ng serve` (development) | Built in |
| ASP.NET Core serving the built app | `app.MapFallbackToFile("index.html");` after the API endpoints |
| nginx | `try_files $uri $uri/ /index.html;` |

```csharp
// Program.cs of an API that also serves the Angular build from wwwroot
app.UseStaticFiles();
app.MapControllers();                    // api/... routes match first
app.MapFallbackToFile("index.html");     // everything else: the Angular app
```

`MapFallbackToFile` registers a lowest-priority route, so `api/...` endpoints still match first. Make sure unknown `api/...` URLs return a real 404 rather than `index.html`, or an API client receives HTML where it expected JSON. The full setup, with Docker and nginx, is [Topic 41](../41-building-and-deploying-with-aspnet-core/notes.md).

The alternative, hash routing (`/#/tasks/5`, enabled with `withHashLocation()`), needs no server configuration because the browser never sends the fragment; it is mainly for static hosts without rewrite rules. The trade-offs are in the [Phase 3 note on hash routing](../../../Phase3-FrontEnd/04-browser-platform/06-observers-history-workers/notes.md#hash-routing).

## Common Mistakes

- **Using `href` for internal links.** It reloads the whole app. Use `routerLink`.
- **Putting `tasks/:id` before `tasks/new`.** First match wins, so `new` is treated as an id.
- **Forgetting `pathMatch: 'full'` on the empty-path redirect.** Every URL redirects.
- **Routes after `**`.** They can never match.
- **Reading `route.snapshot` once.** The component is reused when only parameters change; use bound inputs or `paramMap`.
- **Treating parameters as numbers or booleans.** URL values are strings; use an input transform.
- **No server fallback.** Refreshing on `/tasks/5` returns 404 in production even though it works with `ng serve`.
- **A fallback that also catches `api/...`.** API clients get `index.html` with status 200 instead of a 404.
- **Importing a lazy component from eager code.** It ends up in the main bundle and the lazy route no longer saves anything.

## Key Takeaways

- The router maps URLs to components with the History API; `provideRouter(routes)` registers it, `<router-outlet>` shows the active component, `routerLink` navigates without reloading.
- Routes match in array order, first match wins, unlike ASP.NET Core's precedence-based endpoint routing.
- Path parameters identify a resource; query parameters hold optional view state such as filters and paging.
- `withComponentInputBinding()` binds path params, query params, data and resolver results to inputs by name; values are strings, and missing ones become `undefined`.
- The router reuses a component when only its parameters change, so never rely on a one-time snapshot.
- `loadComponent` and `loadChildren` split code into lazy chunks; keep the landing page eager.
- Empty-path redirects need `pathMatch: 'full'`; the `**` route goes last.
- Deep links need a server fallback to `index.html` (`MapFallbackToFile`, nginx `try_files`) that does not swallow API 404s.

## Interview Questions

### Junior (0–1 year)

**Q1. What does `<router-outlet>` do, and where does it go?**
It is the placeholder where the router renders the component of the active route. The root component has one for top-level routes; a component that has child routes has its own `<router-outlet>` for them. When the URL changes, the router swaps the component inside the outlet without reloading the page.

**Q2. Why use `routerLink` instead of `href` for links inside the app?**
An `href` makes the browser load a new document: the whole Angular app is downloaded (or read from cache), bootstrapped again, and all in-memory state is lost. `routerLink` intercepts the click, updates the URL with the History API and lets the router swap components, which is fast and keeps state. Use `href` only for links that leave the app.

**Q3. What is the difference between a route parameter and a query parameter, and how do you read them?**
A route parameter is part of the path declared in the route (`tasks/:id`), is required, and identifies the resource. A query parameter (`?status=Done&page=2`) is optional and not declared, and suits filters, sorting and paging. With `withComponentInputBinding()` both arrive as component inputs with the same name; otherwise read `ActivatedRoute.paramMap` and `queryParamMap`.

**Q4. What is the `**` route, and why must it be last?**
`**` matches any URL. It is used for a "not found" page (or a redirect). Because the router takes the first route that matches in array order, any route placed after `**` can never be reached, so it must be the last entry.

**Q5. Why does `{ path: '', redirectTo: 'tasks' }` need `pathMatch: 'full'`?**
The default match strategy is `'prefix'`: the route matches if its path is a prefix of the URL. The empty string is a prefix of every URL, so without `'full'` every URL would redirect to `tasks`, which itself starts with the empty prefix. `pathMatch: 'full'` makes the route match only when the whole remaining URL is empty.

### Mid-level (2–4 years)

**Q6. Navigating from `/tasks/1` to `/tasks/2` updates the URL, but the page still shows task 1. Why?**
The router reuses the `TaskDetail` instance because the same route config matches; only the parameter changed. The component read the id once, from `route.snapshot` in the constructor or `ngOnInit`, so it never sees the new id. Fix it by reading the id reactively: a router-bound `input()` (with `withComponentInputBinding`) feeding a `computed`, `httpResource` or `toObservable` + `switchMap`, or `route.paramMap` piped into `switchMap`. The same applies to query parameters.

**Q7. What does `withComponentInputBinding()` bind, and what are its pitfalls?**
It binds query parameters, path (and matrix) parameters, static route `data` and resolver results to component inputs with matching names; on a name clash resolver data wins, then static data, then path parameters, then query parameters. Pitfalls: all URL values are strings, so numeric inputs need a transform such as `numberAttribute`; an input with no matching value is set to `undefined` rather than keeping its old value; and a parameter named like an unrelated input (`id`, `page`) is bound whether you meant it or not. It is the router's version of ASP.NET Core model binding.

**Q8. What is the difference between `loadComponent` and `loadChildren`, and how do you check that lazy loading works?**
`loadComponent` lazily loads one standalone component for one route. `loadChildren` lazily loads a whole array of child routes (a feature area with several pages), typically from a `feature.routes.ts` file. To check: the `ng build` output lists lazy chunk files separately from the initial bundle, and in DevTools' network tab the chunk is requested only when you first navigate to the route. If the chunk never appears separately, something in eager code imports the lazy files.

**Q9. What are child routes and componentless routes used for?**
Child routes render inside a parent component's own `<router-outlet>`, for layouts such as a project page with tabs (`/projects/7/tasks`, `/projects/7/settings`). A componentless route (path and children, no component) only groups routes under a prefix so they can share guards, resolvers and `providers`, like `MapGroup` in minimal APIs. Whether children see the parent's parameters depends on `paramsInheritanceStrategy`; the default changed between versions, so set `'always'` explicitly with `withRouterConfig` if child components need parent parameters.

**Q10. How does route matching in Angular differ from ASP.NET Core endpoint routing?**
Angular checks routes in array order and takes the first match, so you must put `tasks/new` before `tasks/:id` and `**` last. ASP.NET Core computes precedence from the templates themselves (literals beat parameters, constrained beat unconstrained), so declaration order normally does not matter. Angular parameters are untyped strings with no constraint syntax like `{id:guid}`; validation happens in a custom `matcher`, a guard or the component. And ASP.NET routes are matched case-insensitively by default, so do not assume the same of client-side URLs: keep URLs lowercase and consistent.

**Q11. The app works with `ng serve`, but in production refreshing `/tasks/5` returns 404. Why, and how do you fix it?**
On refresh the browser asks the server for `/tasks/5`. The dev server falls back to `index.html` for unknown paths, but the production server looks for a file at that path and finds none. Configure an SPA fallback: `app.MapFallbackToFile("index.html")` in ASP.NET Core (after `MapControllers`), `try_files $uri $uri/ /index.html` in nginx, or the host's rewrite rule. Keep real API 404s intact by not falling back for `api/...` paths. Topic 41 covers the deployment setup.

**Q12. What is the difference between `router.navigate` and `router.navigateByUrl`?**
`navigate(commands, extras)` takes an array of segments like `routerLink` (`['/tasks', id]`), encodes each segment, supports relative navigation with `relativeTo`, and accepts `queryParams` and `queryParamsHandling: 'merge'`. `navigateByUrl(url)` takes a complete URL string or `UrlTree` and navigates to it as-is, always absolute. Both return `Promise<boolean>`, `false` if a guard cancelled the navigation. Prefer `navigate` with commands when building URLs from data, so ids are encoded correctly.

### Senior (5+ years)

**Q13. How would you split a large admin app into lazy routes, and which preloading strategy would you choose?**
Split along feature boundaries that users enter as a unit: each feature (tasks, projects, users, reports) gets a `feature.routes.ts` loaded with `loadChildren`, with no imports between features except through shared libraries, so each chunk stays independent. Keep the shell, the login page and the most common landing page eager. Preloading is a trade-off: `PreloadAllModules` makes later navigation instant but downloads everything on every visit, which hurts users on slow or metered connections; no preloading saves bandwidth but every first navigation waits. A custom `PreloadingStrategy` that preloads only routes flagged in `data` (or only on fast connections) is a common middle ground. Recommendation: lazy-load per feature, keep landing pages eager, start with selective preloading of the two or three most-used features, and enforce the split with bundle budgets in CI ([Topic 36](../36-performance-optimization/notes.md)).

**Q14. After each deployment, some users get blank pages or errors such as "Failed to fetch dynamically imported module" when they open a lazy route. What is happening, and how do you prevent it?**
Users still running the previous version have an old `index.html` and main bundle in memory, which reference lazy chunk files with the old content hashes. The deployment replaced those files, so the old chunk URLs return 404 (or, with a bad fallback, `index.html`, which fails to parse as JavaScript). Prevent it on several levels: keep the previous release's hashed files available for a while (deploy new files alongside old ones instead of deleting them); serve `index.html` with `Cache-Control: no-cache` and hashed assets with long-lived caching; make sure missing `.js` files return 404, not the SPA fallback; and handle the failure in the app with `withNavigationErrorHandler` or a `NavigationError` listener that does a full reload to pick up the new version. Recommendation: atomic deployments that retain old chunks for at least a release cycle, plus a "reload on chunk load failure" handler as the safety net; a service worker update prompt helps too ([Topic 38](../38-pwa-and-service-workers/notes.md)).

**Q15. Should list filters and paging live in the URL or in a state store?**
In the URL when the state describes what the user is looking at: filters, sort order, page, selected tab. Then links can be shared and bookmarked, refresh keeps the view, back/forward step through changes, and the URL maps directly onto the API's query parameters (`GET api/Task?status=Done&page=2`). Keep transient UI state (an open dropdown, unsaved form input) and data from the server out of the URL. The cost is parsing and validating strings, and deciding when a change should add a history entry (`replaceUrl: true` for every keystroke of a search box, a new entry for a page change). Recommendation: make the URL the source of truth for view state, bind it with `withComponentInputBinding()` and input transforms, derive the request from those inputs, and keep server data in signals or resources rather than in the URL or a global store.

> **Note:** Related questions answered elsewhere: [Route guards and resolvers](../16-guards-and-resolvers/notes.md) (protecting routes, `canMatch` with lazy loading, loading data before activation), [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (serving `dist/`, `MapFallbackToFile`, nginx, base href), [Performance optimization](../36-performance-optimization/notes.md) (bundle budgets, `@defer`), [Accessibility](../29-accessibility/notes.md) (focus management on route changes).

## References

- [Angular: Routing overview](https://angular.dev/guide/routing)
- [Angular: Define routes](https://angular.dev/guide/routing/define-routes)
- [Angular: Read route state](https://angular.dev/guide/routing/read-route-state)
- [Angular: Route loading strategies](https://angular.dev/guide/routing/loading-strategies)
- [Angular API: Route](https://angular.dev/api/router/Route)
- [Angular API: RouterLink](https://angular.dev/api/router/RouterLink)
- [Angular API: withComponentInputBinding](https://angular.dev/api/router/withComponentInputBinding)
- [Angular API: RouterConfigOptions](https://angular.dev/api/router/RouterConfigOptions)
- [MDN: History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API)
- [Microsoft Learn: Routing in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/routing)
- [Microsoft Learn: Static files in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/static-files)
