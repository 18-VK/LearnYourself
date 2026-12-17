# Angular Front-End System Design: An Admin Dashboard

> Interview · Topic 3

A front-end system design round for an Angular role often asks for the same kind of product: "design the admin app for our platform". There is a dashboard of widgets, a few large filterable tables, forms for editing records, users and permissions, an audit log, live updates, and a long-running report or two. It is a whiteboard round, not a coding round. You are judged on how you scope the problem, split the app into shell and features, decide where each kind of state lives, design the API between Angular and the ASP.NET Core back end, and reason about auth, real-time updates, performance and testing. This note applies the framework from the Phase 3 system design note to one worked design, an operations admin app over the Phase 2 Task API and the Ops Console from Project 3, with Angular-specific decisions and code sketches for the parts interviewers push on.

> **Note:** The general framework (RADIO), the building blocks and four framework-neutral designs are in [Front-end System Design](../../../Phase3-FrontEnd/06-interview/01-frontend-system-design/notes.md). This note assumes it and focuses on what changes when the answer is an Angular admin app.

## What the Round Tests

| Area | What a strong answer shows |
| --- | --- |
| Scoping | Users, scale, devices and must-haves are asked about before any box is drawn |
| Structure | A thin shell, lazy feature areas, shared UI and a data-access layer, with rules about who imports what |
| State | Server state, URL state, UI state and session state are named and placed separately |
| API design | Paged and filtered endpoints, a bulk endpoint, conflict handling, long-running jobs, one error format |
| Auth | The API enforces every rule; the client only mirrors permissions for UX |
| Real time | Events as hints, versions to reject stale data, reconnect and refetch |
| Performance | Lazy routes, deferred widgets, server paging, `track`, and change detection that does little work |
| Testing and operations | A test split by level, error reporting with trace ids, safe deployments |

## The Framework Applied to an Angular Admin App

| Step | Time (of ~45 min) | Angular-specific output |
| --- | --- | --- |
| Requirements | 5 | Who uses it, how many, desktop or mobile, which screens, live data, permissions, audit, data volume |
| Architecture | 10 | Shell and lazy feature routes, core services, shared UI library, rendering choice |
| Data model | 5–10 | State table (server, URL, UI, session, preferences), view models, cache keys |
| Interface | 5–10 | REST endpoints, hub events, error contract, and which of them the current API lacks |
| Deep dives | 15 | Auth, real time, performance, bulk work, conflicts, testing, observability: the two or three the interviewer picks |

Say the plan out loud at the start and check the clock at each step. The interviewer usually redirects you to the deep dive they care about; follow them rather than finishing your list.

## Worked Design: An Operations Admin App

The prompt: *"Design the admin app for our task and inventory platform. Around 200 internal staff use it all day on office desktops. They need a dashboard, a task list with filters and bulk changes, a product list with live stock levels, user and role management, an audit log, and exportable reports. The back end is ASP.NET Core."*

### 1. Requirements

| Functional (in scope) | Non-functional | Out of scope (say so) |
| --- | --- | --- |
| Dashboard of KPI and chart widgets, arranged per user | Desktop first, dense tables, full keyboard use | Mobile app, public pages, SEO |
| Task list: filter, sort, page, bulk status change | Lists of 100,000+ rows stay fast (server-side paging) | Offline editing |
| Product list with live stock levels | Live values within about a second | Customer-facing UI |
| Edit forms with server validation | No silent lost updates when two people edit | Building the identity provider |
| Users and roles (admins only) | Every action authorised by the API, and audited | |
| Audit log with filters, deep links, CSV export | Sessions last a working day; deployments during the day | |
| Reports that take up to a minute to produce | Accessible (WCAG 2.2 AA), English only for now | |

Two numbers drive most later choices: **200 concurrent users with a live connection each** (fine for one SignalR server, a backplane beyond one) and **100,000+ rows** in tasks and the audit log (server-side paging, never "load everything").

### 2. Architecture

```text
+-------------------------------- Browser (Angular SPA) ---------------------------------+
| Shell: layout, navigation (from permissions), toasts, session banner, error page       |
|   +-- /dashboard (lazy) -- widgets, each @defer'd and loading its own data             |
|   +-- /tasks     (lazy) -- list (URL state) -> detail -> edit form                     |
|   +-- /products  (lazy) -- list + live stock badges                                    |
|   +-- /users     (lazy, canMatch: users.manage)                                        |
|   +-- /audit     (lazy, canMatch: audit.read)                                          |
| Core (root singletons): AuthService, interceptors, ApiClient, RealtimeService,         |
|                         ConfigService, NotificationService, ErrorHandler               |
| Shared UI: table, filters bar, dialog service, form field, skeletons (no data access)  |
+---------------|------------------------------------^-----------------------------------+
                | HTTPS (REST, JWT)                  | WebSocket (SignalR events)
        ASP.NET Core API  --  SQL Server  --  Redis (cache, SignalR backplane)
```

Decisions to state, each with its reason:

- **Client-side rendering.** The app is behind a login, used on desktops, and invisible to search engines, so server-side rendering adds cost without benefit ([SSR, Hydration and Prerendering](../../02-angular/37-ssr-hydration-prerendering/notes.md) covers when it pays off).
- **Feature folders, one lazy route each**, with standalone components and a thin `core`. Features never import each other; shared code goes into `shared/ui` (presentational) or a data-access service ([Architecture for Large Angular Apps](../../02-angular/40-architecture-for-large-apps/notes.md)).
- **Signals for state, RxJS at the edges** (HTTP streams, SignalR events, debouncing), with `toSignal` at the boundary.
- **A component library** (Angular Material and the CDK, or the company's design system) for tables, dialogs and form fields, because an admin app is mostly those three.

```ts
// app.routes.ts: the shell and its lazy feature areas
import { Routes } from '@angular/router';
import { authGuard, permissionGuard } from './core/auth/guards';
import { Shell } from './core/layout/shell';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./core/auth/login-page').then((m) => m.LoginPage) },
  {
    path: '',
    component: Shell,
    canMatch: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', loadComponent: () => import('./dashboard/dashboard-page').then((m) => m.DashboardPage) },
      { path: 'tasks', loadChildren: () => import('./tasks/tasks.routes').then((m) => m.TASK_ROUTES) },
      { path: 'products', loadChildren: () => import('./products/products.routes').then((m) => m.PRODUCT_ROUTES) },
      {
        path: 'users',
        canMatch: [permissionGuard('users.manage')],
        loadChildren: () => import('./users/users.routes').then((m) => m.USER_ROUTES),
      },
      {
        path: 'audit',
        canMatch: [permissionGuard('audit.read')],
        loadChildren: () => import('./audit/audit.routes').then((m) => m.AUDIT_ROUTES),
      },
    ],
  },
];
```

`canMatch` keeps an unauthorised user from even downloading the feature's code, but it is still only UX: the API must reject the same calls ([Route Guards and Resolvers](../../02-angular/16-guards-and-resolvers/notes.md)).

### 3. State and Data Model

| State | Examples | Where it lives | Why |
| --- | --- | --- | --- |
| Server state | Tasks, products, users, dashboard figures | Data-access services or resources, cached by key | The server owns it; the client keeps a copy that can go stale |
| URL state | Filters, sort, page, selected tab, open record id | Query and route parameters, read as component inputs | Shareable links, refresh-safe, Back works |
| UI state | Open panels, selection, unsaved form values | Component signals and forms | Local and short-lived |
| Session | Tokens, current user, permissions | `AuthService` signals | Needed everywhere, changes rarely |
| Preferences | Dashboard layout, page size, column choices | Saved on the server per user, cached locally | Follows the user between machines |
| Live deltas | Stock changed, task changed | Applied to server state by version | Never a separate source of truth |

```ts
// The shapes the UI works with (mapped from API DTOs in the data-access layer)
export interface Page<T> { items: T[]; page: number; pageSize: number; totalCount: number }

export interface TaskRow {
  id: string;
  title: string;
  status: 'Todo' | 'InProgress' | 'Done';
  priority: 'Low' | 'Medium' | 'High';
  dueDate: string | null;
  version: string; // concurrency token from the API, sent back on save
}

export type WidgetType = 'open-tasks' | 'stock-alerts' | 'throughput-chart';
export interface WidgetConfig { id: string; type: WidgetType; title: string; settings: Record<string, string | number> }

export interface CurrentUser { id: string; name: string; permissions: ReadonlySet<string> }
```

**Caching and invalidation.** Key server data by what was asked for (`tasks?status=Todo&page=2`). Show cached data at once and refetch in the background when a screen opens or the window regains focus (stale-while-revalidate). After a mutation, invalidate by entity type: a task edit marks every `tasks?…` page stale and patches the detail entry with the server's response. Live events go through the same path, so there is one way data changes in the client. [State Management](../../02-angular/27-state-management/notes.md) compares doing this with plain signal services and with NgRx.

### 4. Interface (API)

Start from what the API has and list what the design needs it to add. Interviewers like seeing that you checked.

| Endpoint or event | Purpose | In the Phase 2 Task API today? |
| --- | --- | --- |
| `POST api/auth/login`, `refresh`, `revoke` | Session with rotating refresh tokens | ✅ Yes ([Project 2](../../03-projects/02-task-api-angular-client/notes.md) builds the client) |
| `GET api/Task?status&priority&dueDate&page&pageSize` | Filtered, paged task list (newest first) | ✅ Yes, but without a sort parameter |
| `PATCH api/Task/{id}/status` | Change one task's status | ✅ Yes |
| `GET api/me` → `{ id, name, permissions[] }` | Permissions for menus and guards | ❌ Add (the access token has no role claims yet) |
| `POST api/tasks/bulk-status` `{ ids \| filter, status }` → per-item results | Bulk change in one request | ❌ Add |
| `If-Match` / version on `PATCH`, `409` or `412` on conflict | No lost updates | ❌ Add (Project 3 adds a row version for products) |
| `GET api/audit?cursor&actor&entity&from&to` | Audit log with cursor paging | ❌ Add |
| `POST api/reports` → `202 Accepted` + status URL; `GET` the status; download when done | Long-running reports | ❌ Add |
| Hub events `TaskChanged { id, version }`, `StockChanged { productId, stock, version }` | Live updates | ❌ Add ([Project 3](../../03-projects/03-ops-console/notes.md) adds the stock hub) |

Two existing constraints shape the design. The Task API's rate limiter allows 10 requests per 5 seconds per `X-ClientId`, so a bulk change done as 500 single `PATCH` calls would be throttled, which is one more reason for a bulk endpoint. And its error bodies come in several shapes, each carrying a `traceId`; the client maps them into one discriminated union in its data-access layer ([Project 1](../../03-projects/01-typed-api-client/notes.md) does exactly that).

### 5. Deep Dives

#### Auth and permissions

The API decides; the client mirrors. Sign-in returns tokens; an interceptor attaches the access token and refreshes it before it expires; `GET api/me` returns permissions, which drive the navigation menu, `canMatch` guards and disabled buttons. Permission names (`tasks.bulk-edit`) are better than role names in the client, because a role's meaning can change on the server without a front-end release. Every endpoint still checks authorisation, and a `403` from the API shows a "no access" message even when the UI thought the action was allowed. The Task API needs two changes first: role or permission claims in the token (or the `me` endpoint), and `[Authorize]` policies on admin endpoints. [Authentication and Authorization](../../02-angular/23-authentication-and-authorization/notes.md) and [Route Guards and Resolvers](../../02-angular/16-guards-and-resolvers/notes.md) cover both sides.

#### Dashboard widgets

Each widget loads its own data and shows its own loading, empty and error states, so one slow or failing service blanks one tile, not the page. Widget code loads only when the widget scrolls into view:

```html
<!-- dashboard-page.html -->
<section class="widget-grid" aria-label="Dashboard">
  @for (w of layout(); track w.id) {
    <app-widget-frame [title]="w.title">
      @defer (on viewport) {
        @switch (w.type) {
          @case ('open-tasks') { <app-open-tasks-widget [settings]="w.settings" /> }
          @case ('stock-alerts') { <app-stock-alerts-widget [settings]="w.settings" /> }
          @case ('throughput-chart') { <app-throughput-chart [settings]="w.settings" /> }
        }
      } @placeholder (minimum 300ms) {
        <div class="skeleton" aria-hidden="true"></div>
      }
    </app-widget-frame>
  }
</section>
```

```ts
// open-tasks-widget.ts: one widget, one request, its own states
import { Component, input } from '@angular/core';
import { httpResource } from '@angular/common/http';

interface OpenTasksSummary { open: number; overdue: number; asOfUtc: string }

@Component({
  selector: 'app-open-tasks-widget',
  template: `
    @if (summary.hasValue()) {
      <p><strong>{{ summary.value().open }}</strong> open, {{ summary.value().overdue }} overdue</p>
      <p class="muted">Updated {{ summary.value().asOfUtc }}</p>
    } @else if (summary.error()) {
      <p role="alert">Could not load open tasks. <button type="button" (click)="summary.reload()">Retry</button></p>
    } @else {
      <p>Loading…</p>
    }
  `,
})
export class OpenTasksWidget {
  readonly settings = input<Record<string, string | number>>({});
  readonly summary = httpResource<OpenTasksSummary>(() => '/api/dashboard/open-tasks');
}
```

Components used only inside `@defer` are split into their own chunks, so a heavy chart library is downloaded only by users whose dashboard shows a chart, and only when it scrolls into view. `httpResource` was experimental when it was introduced; check its status for your version ([Data Fetching with Signals](../../02-angular/21-resource-and-httpresource/notes.md)). The layout itself is a saved preference: a list of `WidgetConfig` the user edits, stored per user on the server.

#### Large tables and the URL

Every list page reads its filters, sort and page from the URL and writes them back with `router.navigate([], { queryParams, queryParamsHandling: 'merge' })`, debouncing text filters. The API pages, sorts (by an allow-listed column) and filters; the client renders one page with `track row.id`. For the audit log, use cursor paging, because new entries arrive constantly and offsets would shift; export runs on the server (see long-running work below), never by paging through 100,000 rows in the browser. [Project 3](../../03-projects/03-ops-console/notes.md) builds this end to end, including the Redis cache of pages.

#### Bulk actions and long-running work

- **Selection model.** Either explicit ids ("these 37 rows") or "everything matching this filter" (send the filter, not 100,000 ids). Show the count and confirm before acting on a filter.
- **One request, per-item results.** `POST api/tasks/bulk-status` returns which items succeeded and which failed and why, so the UI can report "35 updated, 2 failed: no permission" and keep the failed rows selected.
- **Long-running work returns `202 Accepted`** with a status URL instead of holding a request open for a minute. The UI shows the job in a "Reports" panel, polls the status with backoff (or receives a hub event), and offers the download when ready. The user can leave the page; the job continues.

#### Real-time updates

The API publishes small events through SignalR (`TaskChanged { id, version }`, `StockChanged { productId, stock, version }`); a `RealtimeService` in `core` owns the connection, and features subscribe to what they display. Rules that keep the screen correct:

- **Events are hints, HTTP is the truth.** An event either carries a complete small value with a version (stock level) or tells the client to refetch (a task changed).
- **Versions reject stale data.** Apply an event or a response only if its version is newer than what is shown; an HTTP page fetched before an event must not overwrite it.
- **Reconnect means refetch.** Events sent while disconnected are lost, so after reconnecting (or when a hidden tab becomes visible again) refetch what is on screen.
- **Bound the update rate.** When values change several times a second, collect events and apply them at most a few times per second, and only for rows on screen.

[Real-Time Updates with SignalR](../../02-angular/25-signalr-real-time/notes.md) covers the client service and the hub's authentication, and Project 3 builds the stock badge.

#### Edit conflicts

Every editable record carries a version (a SQL Server `rowversion` mapped as an EF Core concurrency token, or an ETag). The form sends it back with the save; if someone else saved first, the API answers `409 Conflict` (or `412 Precondition Failed` with `If-Match`) instead of overwriting. The client then shows what changed, with three choices: reload their version, re-apply my changes on top of theirs, or cancel. Field-level comparison makes this painless when the two people changed different fields.

#### Performance

- Initial bundle: the shell and login only; every feature and every widget lazy. Budgets in `angular.json` fail the build when it grows.
- Change detection: signals plus `OnPush` (or zoneless) so a stock update re-renders one cell, not the page ([Change Detection and Zoneless Angular](../../02-angular/35-change-detection-and-zoneless/notes.md)).
- Lists: server paging first; virtual scrolling only for long lists that must be scrollable in one piece ([Performance Optimization](../../02-angular/36-performance-optimization/notes.md)).
- Network: cache GET responses in the client for a short time, cache hot pages in Redis on the server, and avoid request waterfalls by loading a page's independent data in parallel.

#### Testing

| Level | What it covers in this app | Tools |
| --- | --- | --- |
| Unit | Mappers, permission checks, URL-to-filter parsing, version comparison | Vitest or Jasmine, no `TestBed` |
| Component | Table sorting and paging, form errors, widget states | `TestBed`, component harnesses, `HttpTestingController` |
| Contract | The client's view of each endpoint against the API's OpenAPI document | Generated client or schema checks in CI |
| End to end | Sign in, filter and bulk-edit tasks, conflict on save, admin-only areas | Playwright against a seeded API |

Most tests sit at the unit and component levels; a handful of journeys run end to end ([Unit and Component Testing](../../02-angular/32-unit-and-component-testing/notes.md), [End-to-End Testing](../../02-angular/33-end-to-end-testing/notes.md)).

#### Errors, observability and deployment

A global `ErrorHandler` and an HTTP interceptor report unexpected errors with the API's `traceId`, the route and the app version, and the user sees a short message with a reference they can give to support ([Error Handling and Debugging](../../02-angular/31-error-handling-and-debugging/notes.md)). Because people keep the app open all day, deployments must not break open sessions: hashed file names, the previous version's chunks kept available for a while, and a "new version available, reload" prompt ([Building and Deploying with ASP.NET Core](../../02-angular/41-building-and-deploying-with-aspnet-core/notes.md)).

### Decision Summary

| Decision | Chosen | Alternative | Why |
| --- | --- | --- | --- |
| Rendering | Client-side | SSR | Internal, behind login, no SEO |
| Structure | Feature folders, lazy routes, one shell | Micro-frontends | One team-sized codebase; split later only if teams need independent releases |
| Server state | Resources and data-access services with keyed caching | A global store for everything | Most data is per-screen; a store only for truly shared client state |
| List state | URL query parameters | Component signals | Shareable, refresh-safe, Back works |
| Paging | Server-side; cursor for the audit log | Load all, page in the browser | 100,000+ rows |
| Live data | SignalR events as hints, versioned | Polling | About a second of latency for 200 users |
| Conflicts | Version token, `409`, compare dialog | Last write wins | No silent data loss |
| Bulk and reports | Bulk endpoint; `202` jobs | Many single calls; long requests | Rate limits, timeouts, partial failures |

## Common Mistakes

- **Drawing components before asking questions.** Scale, users and live-data needs change the design; ask first.
- **Treating guards and hidden buttons as security.** The API must authorise every call; the client only mirrors.
- **One request that loads the whole dashboard.** One slow service blanks the page; give each widget its own data and states.
- **Loading all rows and paging in the browser.** Fine for 200 rows, broken for 200,000. Page, sort and filter on the server.
- **List state in component fields only.** Refresh loses the filters, and links cannot be shared. Use the URL.
- **Bulk actions as hundreds of single calls.** They hit rate limits and fail halfway with no clear report.
- **Applying live events blindly.** Without versions and a refetch after reconnect, the screen shows old values while claiming to be live.
- **Last write wins on edits.** Two admins editing the same record lose work silently.
- **Ignoring the "open all day" reality.** Token refresh, stale data, new deployments and memory leaks all show up after hours, not in a demo.
- **Assuming the API has what the design needs.** Check it, list the gaps (role claims, bulk, conflicts, jobs), and design them.

## Key Takeaways

- Run the round in order: requirements, architecture, data model, interface, deep dives, and follow the interviewer's lead on which deep dive matters.
- An Angular admin app is a thin shell plus lazy feature areas, core singletons, shared presentational UI and a data-access layer.
- Place each kind of state deliberately: server state cached by key, list state in the URL, UI state in components, session in an auth service.
- Design the API with the UI: paging and filtering, a bulk endpoint with per-item results, version-based conflicts, `202` jobs, one error format with a trace id, versioned events.
- The API enforces permissions; the client uses them for menus, guards and buttons.
- Each dashboard widget owns its data and states, and `@defer` loads its code when it is needed.
- Real time: events as hints, versions against stale data, refetch after reconnect, bounded update rate.
- Name the tests per level and the operational details: error reporting with trace ids and deployments that do not break open sessions.

## Interview Questions

### Junior (0–1 year)

**Q1. How do you structure your answer when asked to design an Angular admin app?**

Follow fixed steps and say them at the start: requirements (users, scale, screens, live data, permissions, data volume, out of scope), architecture (shell, lazy feature routes, core services, shared UI, rendering choice), data model (where each kind of state lives), interface (endpoints, events and error format), and deep dives (auth, real time, performance, testing). Spend about five minutes on requirements before drawing anything, check the time at each step, and let the interviewer pick the deep dives. The structure matters more than any one technology choice, because it shows you design from requirements rather than from habits.

**Q2. Which non-functional requirements matter most for an internal admin app, and how do they change the design compared with a public site?**

Admin apps are used for hours a day on desktops by trained staff, so dense tables, keyboard efficiency and fast repeated actions matter more than first-visit load time and SEO, which is why client-side rendering is usually fine. Data volumes are large, so paging, sorting and filtering happen on the server. Security and auditability are central: every action must be authorised by the API and recorded. Long sessions bring token refresh, stale data and deployments during the day into the design. Accessibility still applies; internal users include people who rely on keyboards and screen readers.

**Q3. What goes into the app shell of an admin app, and what is lazy-loaded?**

The shell holds what every screen needs: the layout, the navigation built from the user's permissions, the session banner, toasts, and the core services (authentication, interceptors, configuration, real-time connection, error handling). Each feature area (dashboard, tasks, products, users, audit) is a lazy route, so its code downloads the first time someone opens it, and admin-only areas use `canMatch` so users without the permission never download them. Heavy pieces inside a feature, such as a chart widget, are further deferred with `@defer`. The result is a small initial bundle that stays small as features are added.

**Q4. Besides the data, what should every data-loading widget on a dashboard show?**

A loading state that keeps the layout stable (a skeleton the size of the widget), an empty state that says there is nothing to show rather than a blank box, an error state with a short message and a Retry button, and when the data is from ("Updated 10:42") so users can judge freshness. If the widget is live, it should also show when the live connection is down. Each widget owning these states is what lets one failing service affect one tile instead of the whole page.

### Mid-level (2–4 years)

**Q5. Design a configurable dashboard where users add, remove and arrange widgets.**

Store the layout as data: a list of `{ id, type, title, settings }` per user, saved on the server so it follows them between machines, with a default layout per role. A registry maps each `type` to a component, and the page renders the list with `@for` and a `@switch` inside `@defer (on viewport)`, so each widget's code and data load only when visible. Each widget gets its settings as an input and owns its own request and states. Adding a widget opens a catalogue filtered by the user's permissions; arranging uses the CDK's drag and drop or keyboard-operable move buttons, and saving is debounced. Validate layouts on load, because a saved widget type may no longer exist or the user may have lost permission for it.

**Q6. How do you design caching and invalidation of server data so that lists are not stale after an edit?**

Key cached data by the request (`tasks?status=Todo&page=2`) and by entity (`task:42`). Show cached data immediately and refetch in the background when a screen opens or the window regains focus. After a mutation, update the entity entry with the server's response and mark every list key of that type stale, so the next visit refetches; refetch the visible list immediately if it is on screen. Live events go through the same invalidation path, so there is one way data changes. Keep cache lifetimes short for data that others edit, and do not cache permission-sensitive data across users.

**Q7. Design bulk actions: users select tasks across several pages and change their status.**

Model the selection as either a set of ids or "everything matching the current filter", and show the count either way; select-all on one page should offer "select all 4,812 matching". Send one request to a bulk endpoint with the ids or the filter, not hundreds of single calls, which would hit the rate limiter and fail halfway. The API applies its authorisation per item and returns per-item results; the UI reports "35 updated, 2 failed" with reasons, keeps the failed rows selected, and refetches the page. For very large sets, the bulk request becomes a background job with progress. Confirm destructive bulk actions and record them in the audit log.

**Q8. Users keep the admin app open all day. Which problems does that cause, and how do you design for them?**

Tokens expire, so refresh them before expiry and handle a failed refresh by asking the user to sign in again without losing unsaved work (save drafts, use a `canDeactivate` guard for dirty forms). Data goes stale, so refetch when the window regains focus and after the real-time connection reconnects. Deployments happen during the day, so keep old chunks available for a while, detect a new version, and prompt the user to reload at a safe moment. Memory leaks accumulate, so tie every subscription, timer and observer to `DestroyRef`, and check heap snapshots in long sessions. Finally, a laptop that sleeps loses its WebSocket; treat wake-up like a reconnect.

**Q9. Design an audit-log screen with rich filters, deep links and CSV export over millions of entries.**

Filters (actor, entity, action, date range) live in the URL so a link reproduces the exact view and support can share it. The API pages with a cursor ordered by time and id, because entries keep arriving and offsets would shift; the UI offers Next and Previous rather than "page 7,341 of 9,000". Date ranges are required or default to a recent window, so queries hit indexes. Export runs on the server as a job that returns `202 Accepted`, streams the matching rows to a file, and notifies the user when it is ready; the browser never pages through millions of rows. Entries are read-only and the screen itself is permission-protected.

**Q10. A report takes up to a minute to generate. How do you design the request flow and the UI?**

Do not keep an HTTP request open for a minute: proxies and load balancers time it out, and the user cannot leave the page. `POST` the report request and return `202 Accepted` with a job id and a status URL; a background worker on the server produces the file. The client polls the status with growing intervals or receives a SignalR event when it finishes, and shows the job in a "Reports" panel that survives navigation, with cancel and download actions. Make the request idempotent (a client-generated job key) so a double-click does not start two jobs, and expire old files.

**Q11. Power users ask for keyboard shortcuts across the admin app. How do you design them?**

A shortcut service in `core` registers shortcuts with a scope (global, a feature, an open dialog), listens on the document, and lets the innermost active scope win, so a shortcut inside a dialog does not trigger the page behind it. Ignore shortcuts while focus is in a text field unless they use a modifier. Avoid keys that browsers and screen readers already use. WCAG 2.1.4 (Character Key Shortcuts) requires that single-key shortcuts can be turned off or remapped, or work only when the relevant component has focus, so prefer modifier combinations and make shortcuts configurable. Make them discoverable with a help dialog (often `?`) and show them next to menu items, and keep every action reachable without shortcuts.

### Senior (5+ years)

**Q12. Two admins edit the same record in long forms at the same time. How should the UI and API behave when the second one saves?**

Never let the last write win silently. Each record carries a version (a `rowversion` concurrency token or an ETag); the form keeps the version it loaded and sends it with the save. If the record changed meanwhile, the API returns `409` (or `412` with `If-Match`) and the current server version. The UI then compares the three versions (what I loaded, what I changed, what is there now) and shows only the fields that both people changed; fields only I changed can be re-applied automatically. The user chooses to re-apply their changes on top, discard them, or copy them out. Live "someone else is editing" hints reduce conflicts but do not replace the version check. Recommendation: version tokens on every editable entity from day one, a shared conflict dialog in the UI library, and a test for the conflict path in every edit form.

**Q13. Walk me through the design of an admin app for the Task API, end to end. What do you decide first?**

First the requirements and the API gaps, because they constrain everything else. The Task API already gives JWT sign-in with rotating refresh tokens, per-user paged and filtered task lists and an authenticated-by-default fallback policy; it lacks role claims or a `me` endpoint, admin-only endpoints, sorting, bulk changes, conflict detection, an audit log and real-time events, and its rate limiter (10 requests per 5 seconds per client id) rules out chatty designs. Then the architecture: a client-rendered Angular app with a thin shell, lazy feature routes guarded with `canMatch` by permission, core services for auth, API access and real time, shared presentational UI on a component library, list state in the URL, server state in keyed caches, and per-widget data on the dashboard. Then the interface additions, and finally the deep dives: auth, real time with versions, conflicts, bulk jobs, testing and deployments that respect all-day sessions. Recommendation: present the API gaps as part of the design, not as obstacles, and sequence delivery so that permissions and paging come first, because every screen depends on them.

**Q14. Some features must be switched on per customer organisation or rolled out gradually. How do you design feature flags in the Angular admin app?**

Build-time flags (environment files) need a rebuild per change and cannot differ between users, so they suit only development switches. Runtime flags come from the server: load them during startup (with `provideAppInitializer`) or with the `me` response, evaluated per user and organisation, and expose them through a `FeatureFlags` service with signals. Use them in `canMatch` for whole areas, so disabled features are not even downloaded, and in templates for smaller elements. The API must enforce the same flags, as with permissions. Give every flag an owner and a removal date, because old flags turn into untested code paths, and keep a kill switch for risky features. Recommendation: runtime flags from the server, enforced on both sides, with a small number of long-lived flags and a routine to delete the rest.

> **Note:** Related questions answered elsewhere: [Front-end System Design](../../../Phase3-FrontEnd/06-interview/01-frontend-system-design/notes.md) (rendering strategies, offset vs cursor paging, where list filters live, very large tables, choosing polling, SSE or WebSocket), [Architecture for Large Angular Apps](../../02-angular/40-architecture-for-large-apps/notes.md) (feature structure, smart and presentational components, Nx and micro-frontends), [State Management](../../02-angular/27-state-management/notes.md) (choosing a store, optimistic updates), [Authentication and Authorization](../../02-angular/23-authentication-and-authorization/notes.md) (token storage, BFF, role-based UI, role removal), [Real-Time Updates with SignalR](../../02-angular/25-signalr-real-time/notes.md) (connection service, scaling, reconnect storms), [Error Handling and Debugging](../../02-angular/31-error-handling-and-debugging/notes.md) (designing error reporting), [Performance Optimization](../../02-angular/36-performance-optimization/notes.md) (virtual scrolling vs paging, INP on dashboards), [Project 3: Ops Console](../../03-projects/03-ops-console/notes.md) (server paging, Redis caching, live stock and concurrent stock edits, built end to end).

## References

- [Angular: Routing and lazy loading](https://angular.dev/guide/routing/loading-strategies)
- [Angular: Deferrable views (`@defer`)](https://angular.dev/guide/templates/defer)
- [Angular: Signals](https://angular.dev/guide/signals)
- [Angular: Route guards](https://angular.dev/guide/routing/route-guards)
- [Angular: Style guide](https://angular.dev/style-guide)
- [ASP.NET Core SignalR overview](https://learn.microsoft.com/en-us/aspnet/core/signalr/introduction)
- [EF Core: Handling concurrency conflicts](https://learn.microsoft.com/en-us/ef/core/saving/concurrency)
- [MDN: 202 Accepted](https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/202)
- [MDN: If-Match](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/If-Match)
- [WCAG 2.1 Understanding 2.1.4: Character Key Shortcuts](https://www.w3.org/WAI/WCAG21/Understanding/character-key-shortcuts.html)
- [Angular CDK: Drag and Drop](https://material.angular.dev/cdk/drag-drop/overview)
