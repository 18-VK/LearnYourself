# Architecture for Large Angular Apps

> Angular · Topic 40 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A ten-component app works with any folder layout. A three-hundred-component app with eight developers does not: features import each other's internals, a `shared` folder turns into a junk drawer, components call `HttpClient` directly, and a change in one screen breaks another. Architecture here means three decisions that you make early and then enforce: **where code lives**, **which code may depend on which**, and **how many apps and repositories the UI is split into**. You already know the backend version of this: the Phase 2 Task API is layered `API → Application → Domain ← Infrastructure`, by folder, inside one project. This note covers the Angular equivalents: feature folders with `core` and `shared`, smart and presentational components, facades, module boundaries and how to enforce them, monorepos with Nx, and micro-frontends (Module Federation and Native Federation), including when *not* to use them.

## Clean Architecture, translated

Most of the ideas carry over from the API. What changes is the vocabulary and what enforces the rules.

| Task API (Clean Architecture) | Angular app | May depend on |
| --- | --- | --- |
| `API/Controllers` | Smart (routed) components: read the route, call a facade, pass data down | Facades, presentational components |
| Response DTOs shaped for the client | Presentational components: `input()` in, `output()` out | Models, other presentational components |
| `Application/Services` (return `Result<T>`) | Facades or feature stores: state as signals, commands as methods | Data access, models |
| `Infrastructure` repositories | Data-access services: `HttpClient` calls, DTO-to-model mapping | `HttpClient`, models |
| `Domain/Entities` and enums | Models (`interface`, literal unions) and pure functions | Nothing |
| `Program.cs` and `AddApplicationServices()` | `app.config.ts`, `app.routes.ts`, route `providers` | Everything (the composition root) |
| Folders and namespaces in one csproj | Folders, optionally with path aliases | n/a |
| Project references, checked by the compiler | Lint rules (`no-restricted-imports`, Nx tags) | n/a |

The last two rows are the important ones. Inside the Task API's single project, nothing stops a controller from using `AppDbContext` directly: the layers hold only because people respect them. An Angular app organized by folders has exactly the same weakness. The fix is the same in both worlds: make the boundary machine-checked, with separate projects or architecture tests in .NET, and with lint rules or Nx libraries in Angular.

## Feature folders

Angular's official style guide says to **organize the project by feature areas** and to avoid folders named after the *type* of code, such as `components/`, `directives/` and `services/`. It also names files after the identifier they contain (`UserProfile` lives in `user-profile.ts`, with `user-profile.html` and `user-profile.css` next to it) and keeps tests next to the code they test.

A layout for the Phase 2 Task API's client:

```text
src/app/
  app.ts  app.html  app.config.ts  app.routes.ts
  core/                         app-wide singletons, wired once
    auth/                       auth-store.ts, auth-interceptor.ts, auth-guard.ts
    layout/                     shell.ts, nav-bar.ts
    errors/                     global-error-handler.ts
  shared/                       feature-agnostic building blocks
    ui/                         confirm-dialog/, empty-state/, status-badge/
    util/                       problem-details.ts, dates.ts
  features/
    auth/                       login-page/, register-page/
    tasks/
      tasks.routes.ts           the feature's lazy entry point
      tasks-facade.ts
      data-access/              tasks-api.ts, task.models.ts
      task-list-page/           task-list-page.ts/.html/.css/.spec.ts
      task-detail-page/
      ui/                       task-table/, task-form/
    admin/
      admin.routes.ts
      ...
```

Each feature is one lazy route, so the app shell only knows its entry point. In `app.routes.ts` the whole tasks feature is one entry, `{ path: 'tasks', canActivate: [authGuard], loadChildren: () => import('./features/tasks/tasks.routes').then((m) => m.TASKS_ROUTES) }` ([Topic 15](../15-routing-and-lazy-loading/notes.md) covers lazy loading), and the feature owns the rest:

```ts
// features/tasks/tasks.routes.ts
import { Routes } from '@angular/router';
import { TasksFacade } from './tasks-facade';

export const TASKS_ROUTES: Routes = [
  {
    path: '',
    providers: [TasksFacade], // only components under this route can inject it
    children: [
      { path: '', loadComponent: () => import('./task-list-page/task-list-page').then((m) => m.TaskListPage) },
      { path: ':id', loadComponent: () => import('./task-detail-page/task-detail-page').then((m) => m.TaskDetailPage) },
    ],
  },
];
```

Two working rules keep the structure honest:

- **Code starts inside the feature that needs it.** Move it to `shared` only when a second feature needs it, and move it as-is rather than generalizing it in advance.
- **Deleting a feature should mean deleting one folder** and one route entry. If it also breaks other features, a boundary has leaked.

### `core` and `shared`

`core` and `shared` are not in the style guide. They are a community convention from the NgModule era, when a `CoreModule` held singleton services and a `SharedModule` re-exported common components. Standalone components and `providedIn: 'root'` removed the need for both *modules*, but the two *folders* are still a useful way to say what kind of code something is.

| Folder | Holds | Used by | Must not contain |
| --- | --- | --- | --- |
| `core/` | Singleton services, interceptors, guards, the error handler, the layout shell | `app.config.ts`, `app.routes.ts`, features (by injection) | Feature-specific screens or state |
| `shared/` | Presentational components, pipes, directives, pure helpers | Any feature | `HttpClient` calls, app state, imports from `core/` or `features/` |
| `features/<name>/` | Everything one business area needs | The router only | Imports from another feature |

> **Note:** The NgModule-era `CoreModule` had a constructor check that threw if it was imported twice, because importing it into a lazy module created a second copy of its "singletons". `providedIn: 'root'` services cannot be duplicated that way, which is one reason standalone apps need no `CoreModule`. You will still meet both modules in older codebases.

## Smart and presentational components

Splitting components by responsibility is the front-end version of keeping controllers thin.

| | Smart (container) component | Presentational component |
| --- | --- | --- |
| Knows where data comes from | Yes: injects a facade, reads route parameters | No: receives everything through `input()` |
| Changes state | Calls facade methods | Emits `output()` events and lets the parent decide |
| Typical place | `features/tasks/task-list-page/` (routed) | `features/tasks/ui/`, `shared/ui/` |
| Testing | Mock the facade through DI | Set inputs, assert on the DOM and outputs |
| WPF MVVM parallel | A view plus its ViewModel | A `UserControl` with dependency properties |

The models and the presentational table (the status values are the Task API's `TaskItemStatus` names):

```ts
// features/tasks/data-access/task.models.ts
export type TaskStatus = 'Todo' | 'InProgress' | 'Done';

export interface TaskItem {
  id: string;
  title: string;
  status: TaskStatus;
  dueDate: string | null;
}
```

```ts
// features/tasks/ui/task-table/task-table.ts
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TaskItem } from '../../data-access/task.models';

@Component({
  selector: 'app-task-table',
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table>
      <thead>
        <tr><th>Title</th><th>Status</th><th>Due</th><th></th></tr>
      </thead>
      <tbody>
        @for (task of tasks(); track task.id) {
          <tr>
            <td>{{ task.title }}</td>
            <td>{{ task.status }}</td>
            <td>{{ task.dueDate | date: 'mediumDate' }}</td>
            <td>
              @if (task.status !== 'Done') {
                <button type="button" (click)="complete.emit(task.id)">Mark done</button>
              }
            </td>
          </tr>
        } @empty {
          <tr><td colspan="4">No tasks.</td></tr>
        }
      </tbody>
    </table>
  `,
})
export class TaskTable {
  readonly tasks = input.required<readonly TaskItem[]>();
  readonly complete = output<string>();
}
```

`TaskTable` injects nothing, so it can render tasks from any source: a test, a dashboard widget, a Storybook story. The routed page connects it to data:

```ts
// features/tasks/task-list-page/task-list-page.ts
import { Component, OnInit, inject } from '@angular/core';
import { TasksFacade } from '../tasks-facade';
import { TaskTable } from '../ui/task-table/task-table';

@Component({
  selector: 'app-task-list-page',
  imports: [TaskTable],
  template: `
    <h1>My tasks ({{ facade.openCount() }} open)</h1>
    @if (facade.error(); as error) {
      <p role="alert">{{ error }}</p>
    }
    @if (facade.loading()) {
      <p>Loading…</p>
    } @else {
      <app-task-table [tasks]="facade.tasks()" (complete)="facade.complete($event)" />
    }
  `,
})
export class TaskListPage implements OnInit {
  protected readonly facade = inject(TasksFacade);

  ngOnInit(): void {
    void this.facade.load();
  }
}
```

Do not split by rule. A 30-line component that loads and shows one value does not need two classes, and forms are often easier to keep in one smart component. Split when a piece of UI is reused, when a template gets long, or when you want to test rendering without HTTP.

## Facades

A **facade** is a service that a feature's smart components talk to instead of talking to `HttpClient`, a store or several services. It exposes **read-only state** (signals) and **commands** (methods), and hides how the state is stored and fetched. It plays the role of an application service in the Task API: controllers call `ITaskService`, never a repository.

First the data-access layer, which owns the wire format. The Task API returns `TaskListResponse` (`tasks`, `page`, `pageSize`, `totalCount`, `totalPages`) with nullable fields, so the mapping to the app's model happens here, once:

```ts
// features/tasks/data-access/tasks-api.ts
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { TaskItem, TaskStatus } from './task.models';

// Wire shapes of the Task API's TaskResponse and TaskListResponse (camelCase JSON)
interface TaskResponse {
  id: string | null;
  title: string | null;
  status: string | null;
  dueDate: string | null;
}
interface TaskListResponse {
  tasks: TaskResponse[] | null; // plus page, pageSize, totalCount, totalPages
}

@Injectable({ providedIn: 'root' })
export class TasksApi {
  private readonly http = inject(HttpClient);

  list(page = 1, pageSize = 10): Observable<TaskItem[]> {
    return this.http
      .get<TaskListResponse>('/api/Task', { params: { page, pageSize } })
      .pipe(map((res) => (res.tasks ?? []).map(toTaskItem)));
  }

  updateStatus(id: string, status: TaskStatus): Observable<TaskItem> {
    return this.http.patch<TaskResponse>(`/api/Task/${id}/status`, { status }).pipe(map(toTaskItem));
  }
}

// The cast trusts the server; validating API data at runtime is covered in TypeScript Topic 17.
function toTaskItem(dto: TaskResponse): TaskItem {
  return {
    id: dto.id ?? '',
    title: dto.title ?? '(untitled)',
    status: (dto.status ?? 'Todo') as TaskStatus,
    dueDate: dto.dueDate,
  };
}
```

Then the facade, which owns the feature's state:

```ts
// features/tasks/tasks-facade.ts
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TasksApi } from './data-access/tasks-api';
import { TaskItem } from './data-access/task.models';

@Injectable() // provided in TASKS_ROUTES, not in root
export class TasksFacade {
  private readonly api = inject(TasksApi);

  private readonly _tasks = signal<readonly TaskItem[]>([]);
  private readonly _loading = signal(false);
  private readonly _error = signal<string | null>(null);

  readonly tasks = this._tasks.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly openCount = computed(() => this._tasks().filter((t) => t.status !== 'Done').length);

  async load(): Promise<void> {
    this._loading.set(true);
    this._error.set(null);
    try {
      this._tasks.set(await firstValueFrom(this.api.list()));
    } catch {
      this._error.set('Could not load tasks.');
    } finally {
      this._loading.set(false);
    }
  }

  async complete(id: string): Promise<void> {
    try {
      const updated = await firstValueFrom(this.api.updateStatus(id, 'Done'));
      this._tasks.update((tasks) => tasks.map((t) => (t.id === id ? updated : t)));
    } catch {
      this._error.set('Could not update the task.');
    }
  }
}
```

What the facade buys you:

- **The page does not change when state management changes.** Replace the signals with an NgRx SignalStore ([Topic 27](../27-state-management/notes.md)) and `TaskListPage` keeps calling `facade.tasks()` and `facade.complete(id)`.
- **One place for loading and error state**, instead of every component tracking its own flags.
- **Easy tests:** provide a fake `TasksFacade` with plain signals and test the page without HTTP.

What it costs: one more class per feature. A facade whose every method forwards one call to `HttpClient` adds a layer and no value. Use facades for features with real state and several screens, not for a settings page that loads one object.

## Module boundaries

With standalone components, "module" no longer means an `NgModule`. It means **a folder or library with a public API and rules about who may import it**. Four rules cover most apps:

1. **Features never import each other.** Shared code moves to `shared/` or to a library both depend on.
2. **Dependencies point one way:** feature → data access and UI → util and models. `shared/` never imports from `features/` or `core/`.
3. **Import through a public API.** A library (or a folder that acts like one) exposes an `index.ts` that re-exports what others may use; everything else is internal.
4. **No cycles.** If A imports B and B imports A, one of them holds code that belongs in a third place.

Path aliases make imports readable, but they enforce nothing. TypeScript 6 deprecates `baseUrl`, so write `paths` relative to the `tsconfig.json`:

```json
{
  "compilerOptions": {
    "paths": {
      "@shared/*": ["./src/app/shared/*"],
      "@core/*": ["./src/app/core/*"]
    }
  }
}
```

ESLint can enforce the rules. Without Nx, the core `no-restricted-imports` rule is enough for folder boundaries. Add objects like these to the array passed to `defineConfig` in the `eslint.config.js` that angular-eslint creates ([Topic 34](../34-linting-formatting-strict-templates/notes.md)):

```js
// eslint.config.js (inside defineConfig([ ... ]))
{
  files: ['src/app/shared/**/*.ts'],
  rules: {
    'no-restricted-imports': ['error', {
      patterns: [{
        group: ['**/features/**', '**/core/**', '@core/*'],
        message: 'shared/ must not depend on features or core.',
      }],
    }],
  },
},
{
  files: ['src/app/features/tasks/**/*.ts'],
  rules: {
    'no-restricted-imports': ['error', {
      patterns: [{ group: ['**/admin/**'], message: 'Features must not import each other.' }],
    }],
  },
},
```

`ng lint` then reports a violating import:

```text
src/app/shared/ui/status-badge/status-badge.ts
  2:1  error  '../../../features/tasks/data-access/task.models' import is restricted from being used by a pattern. shared/ must not depend on features or core  no-restricted-imports
```

The patterns are matched against the import path **as written**, not against the file it resolves to. From inside `features/tasks`, an import of the admin feature reads `../admin/ui/user-picker`, with no `features/` in it, so the second rule uses `**/admin/**`. Path aliases make the patterns simpler, because an alias looks the same from every folder.

This scales to a handful of features. Past that, writing one block per pair becomes its own maintenance problem, which is one of the reasons teams move to Nx tags (below). In .NET the same checks are done by project references, or by architecture tests (NetArchTest, ArchUnitNET) when the layers share a project.

> **Note:** Barrel files (`index.ts` that re-export a folder) define a public API, but a barrel at the root of a big folder, imported from inside that same folder, is a common source of circular imports. Inside a library, import siblings by relative path; use the barrel only from outside.

## Monorepos with Nx

A **monorepo** keeps several apps and libraries in one repository with one dependency tree. The Angular CLI supports this on its own (`ng new tasks-workspace --no-create-application`, then `ng generate application` and `ng generate library`). **Nx** is a build system on top of such a workspace that adds what large repos need:

| Nx feature | What it does | .NET parallel |
| --- | --- | --- |
| Project graph (`nx graph`) | Works out which apps and libraries depend on which, from the imports | A solution's project references |
| Affected commands (`nx affected -t lint test build`) | Runs targets only for projects changed since the base branch, and their dependents | Incremental build, but across the whole repo |
| Computation caching | Replays the output of a task whose inputs have not changed, locally or from a shared cache | Incremental build outputs in `obj/` |
| Generators (`nx g ...`) | Creates apps, libraries and components with the workspace's conventions | `dotnet new` templates |
| Tags and `@nx/enforce-module-boundaries` | Lint rule that checks imports against tag rules | Project references plus architecture tests |

Nx's documentation describes four library types, which map onto the layers above:

| Library type | Holds | Example |
| --- | --- | --- |
| `feature` | Smart components and routes for one use case | `libs/tasks/feature-list` |
| `ui` | Presentational components, no injected services | `libs/tasks/ui` |
| `data-access` | HTTP services, state, facades | `libs/tasks/data-access` |
| `util` | Pure functions, types, constants | `libs/shared/util` |

Each project gets tags in its `project.json`, typically one for the layer and one for the business area:

```json
{
  "name": "tasks-feature-list",
  "tags": ["type:feature", "scope:tasks"]
}
```

The lint rule then states who may import whom:

```js
// eslint.config.mjs (workspace root)
{
  files: ['**/*.ts'],
  rules: {
    '@nx/enforce-module-boundaries': ['error', {
      depConstraints: [
        { sourceTag: 'type:feature', onlyDependOnLibsWithTags: ['type:feature', 'type:ui', 'type:data-access', 'type:util'] },
        { sourceTag: 'type:ui', onlyDependOnLibsWithTags: ['type:ui', 'type:util'] },
        { sourceTag: 'type:data-access', onlyDependOnLibsWithTags: ['type:data-access', 'type:util'] },
        { sourceTag: 'type:util', onlyDependOnLibsWithTags: ['type:util'] },
        { sourceTag: 'scope:tasks', onlyDependOnLibsWithTags: ['scope:tasks', 'scope:shared'] },
        { sourceTag: 'scope:admin', onlyDependOnLibsWithTags: ['scope:admin', 'scope:shared'] },
      ],
    }],
  },
},
```

Two constraints apply to each import, one per tag: a `tasks` feature may import `scope:shared` UI, but not `scope:admin` anything, and not another library's internal files. Projects without tags cannot depend on anything unless a constraint allows it, so tag every project when you adopt the rule.

When Nx is worth adopting:

- several apps share code (a customer app and an admin app on the same API),
- CI time grows with the repo and most changes touch a small part of it,
- several teams need boundaries that a reviewer cannot police by eye.

For one app and one team, feature folders plus a lint rule give most of the benefit with no new tool to learn.

## Micro-frontends

A **micro-frontend** architecture splits the UI into separately built and separately deployed apps, called **remotes**, that a **host** (or shell) loads at runtime. Each team can release its part without rebuilding the others. It is the front-end version of microservices, and it has the same costs.

| Approach | How remotes are loaded | Fits |
| --- | --- | --- |
| Module Federation | A webpack 5 feature: each build publishes a `remoteEntry` file and shares dependencies at runtime | Apps already on webpack; Nx supports it too |
| Native Federation | The same programming model built on browser standards (ES modules and import maps); works with the Angular CLI's esbuild-based application builder | Current Angular CLI projects |
| Web components (`@angular/elements`) or iframes | Each part is a custom element or a separate page | Mixing frameworks, or strong isolation |

The Angular CLI's default builder is esbuild-based, so classic Module Federation needs a webpack-based build. Native Federation (`@angular-architects/native-federation`, a community package) keeps the Module Federation API and uses the CLI's own builder. With it, the host loads a remote's exposed component like any lazy route:

```ts
// shell: app.routes.ts
import { Routes } from '@angular/router';
import { loadRemoteModule } from '@angular-architects/native-federation';

export const routes: Routes = [
  {
    path: 'reports',
    loadComponent: () => loadRemoteModule('reports', './Component').then((m) => m.App),
  },
];
```

The host finds `reports` through a federation manifest, a JSON file read at startup that maps each remote's name to the URL of its `remoteEntry.json`, so a remote can move or release without rebuilding the shell. Notice what the route has lost: `'./Component'` and `m.App` are strings and a property access that the compiler cannot check across two separately built apps. A contract that was a TypeScript import is now a runtime agreement.

What micro-frontends cost:

| Cost | Why |
| --- | --- |
| Version coupling | Angular and RxJS are shared as singletons, so host and remotes must stay on compatible versions; upgrades ([Topic 42](../42-upgrading-angular/notes.md)) need coordinating anyway |
| Runtime failures instead of build errors | A renamed export or a remote that is down breaks the page in production |
| Duplicated or larger bundles | Dependencies that are not shared, or shared at mismatched versions, are downloaded twice |
| Consistency | Design system, auth, routing and error handling must be agreed across teams |
| Local development and testing | Running a feature now means running the shell and several remotes |

When they are worth it: **several teams that must release independently**, on a product too large for one release train, or a gradual migration where a new shell hosts parts of an old app. When to avoid them: one team, one release schedule, or a problem that is really slow builds (use Nx caching), tangled code (use boundaries) or a large initial bundle (use lazy routes and `@defer`, [Topic 36](../36-performance-optimization/notes.md)). The backend advice applies here too: start with a well-structured monolith and split only along boundaries that have already proved stable.

| Problem | Right tool |
| --- | --- |
| Features import each other's internals | Feature folders and lint boundaries |
| Several apps share code | Monorepo libraries (CLI workspace or Nx) |
| CI is slow on a big repo | Nx affected commands and caching |
| The initial download is too big | Lazy routes, `@defer` |
| Teams block each other's releases | Micro-frontends, after the options above |

## Common Mistakes

- **Treating `shared/` as the default home.** Code that one feature uses belongs in that feature; `shared/` grows into a folder every feature depends on.
- **Features importing each other's internals.** `tasks` importing `admin/ui/user-picker` couples two release paths. Move the component to `shared/` or a library.
- **Presentational components that inject services.** Once `TaskTable` injects `HttpClient`, it can no longer be reused or tested without a backend.
- **Facades that only forward calls.** A layer with no state and no logic is ceremony; add the facade when the feature has state to manage.
- **Folder rules without enforcement.** Like layers inside the Task API's single project, they erode one convenient import at a time. Add a lint rule.
- **Adopting Nx without tags.** You get the graph and caching, but no boundary checks.
- **Using micro-frontends to fix a code-organization problem.** They add deployment and runtime complexity and leave the tangled code tangled.
- **Keeping a `CoreModule`/`SharedModule` in a standalone app** out of habit. Use `providedIn: 'root'` and import standalone components directly.

## Key Takeaways

- Organize by feature: one folder and one lazy route per business area, with `core/` for app-wide singletons and `shared/` for feature-agnostic UI and helpers.
- Smart components get data and handle events; presentational components use only `input()` and `output()`, which makes them reusable and easy to test.
- A facade gives a feature one API of read-only signals and commands, so components survive changes in state management.
- Module boundaries need enforcement: `no-restricted-imports` for folders, Nx tags with `@nx/enforce-module-boundaries` for libraries.
- Nx pays off with several apps, several teams or slow CI; a single app needs only folders and a lint rule.
- Micro-frontends solve independent deployment for independent teams; they cost type safety, version freedom and simplicity. Use Native Federation with the CLI's esbuild builder if you need them.

## Interview Questions

### Junior (0–1 year)

**Q1. Why organize an Angular app by feature instead of by type (`components/`, `services/`)?**
Because work happens by feature. A change to "tasks" touches its page, its table, its API service and its models; with feature folders they sit together, and with type folders they are scattered across the tree. Feature folders also make boundaries visible: a feature can be lazy-loaded as one route, owned by one team, and deleted as one folder. Angular's style guide recommends organizing by feature areas and avoiding type-named folders.

**Q2. What goes in `core` and what goes in `shared`?**
`core` holds app-wide singletons that are wired once: the authentication store, interceptors, guards, the global error handler and the layout shell. `shared` holds reusable, feature-agnostic building blocks: presentational components, pipes, directives and pure helper functions. `shared` must not call the API, hold app state, or import from `core` or any feature. Neither folder is required by Angular; they are a convention that makes the kind of code obvious.

**Q3. What is the difference between a smart and a presentational component?**
A smart (container) component knows where data comes from: it injects a facade or services, reads route parameters and reacts to events by calling methods. A presentational component receives everything through `input()` and reports user actions through `output()`, injecting nothing app-specific. Presentational components are reusable and can be tested by setting inputs; smart components are usually the routed pages.

**Q4. Why should a presentational component not inject `HttpClient` or a store?**
Because that ties it to one data source. A table that takes tasks as an input can show them from the API, a cache, a test or another page; a table that fetches its own data can only show what it fetches, needs a backend or mocks in every test, and fetches again wherever it is reused. Keeping data access in smart components or facades also keeps loading and error handling in one place.

**Q5. What is a barrel file, and what problem can it cause?**
A barrel is an `index.ts` that re-exports a folder's public pieces, so other code imports from the folder (`@shared/ui`) instead of from deep paths. It defines a public API: whatever it does not export is internal. The common problem is circular imports: if files inside the folder import from their own barrel, or barrels import each other, modules can be evaluated before their dependencies and values come back `undefined`. Use barrels only from outside the folder.

### Mid-level (2–4 years)

**Q6. What is a facade in Angular, and when is it worth adding one?**
A facade is a service that a feature's components use instead of talking to `HttpClient`, a store or several services directly. It exposes read-only state as signals and commands as methods, and hides how state is stored and fetched. It is worth it when a feature has real state shared by several components, or when you may change state management later (plain signals now, NgRx SignalStore later) without rewriting components. It is not worth it as a pass-through wrapper around single HTTP calls.

**Q7. How do you stop one feature from importing another feature's code?**
State the rule, then enforce it with tooling, because reviews miss imports. In a plain CLI app, add ESLint `no-restricted-imports` blocks per folder: files under `features/tasks` may not import paths matching `**/admin/**`, and `shared` may not import `features` or `core` (the patterns match the import path as written, so path aliases make them simpler). In an Nx monorepo, tag projects with `scope:` and `type:` tags and let `@nx/enforce-module-boundaries` reject imports that break the constraints. Code that two features need moves to `shared` or a library that both may depend on.

**Q8. How would you map the Clean Architecture layers of an ASP.NET Core API onto an Angular app?**
Controllers become smart, routed components: thin, they read input and call the next layer. Application services become facades or feature stores that own state and expose commands. Infrastructure repositories become data-access services that wrap `HttpClient` and map wire DTOs to models, the way an AutoMapper profile maps entities to DTOs. Domain entities become models and pure functions. `Program.cs` becomes `app.config.ts` and the route configuration. The main difference is enforcement: .NET can use project references, while Angular folders need lint rules or Nx libraries.

**Q9. Where should the mapping from API DTOs to UI models live, and why?**
In the data-access layer, right next to the HTTP call. The API's wire format (nullable fields, string enums, `TaskListResponse` with paging fields) is an external contract that changes for reasons the UI does not control. Mapping it once into the app's own types means a renamed field or a new envelope changes one file, and components work with clean, non-null models. Runtime validation of the payload belongs at the same boundary.

**Q10. What does Nx add over a plain Angular CLI workspace?**
A project graph built from imports, `nx affected` to run lint, test and build only for projects changed since the base branch and their dependents, computation caching (local or shared) that replays unchanged tasks, generators that follow the workspace's conventions, and the `@nx/enforce-module-boundaries` lint rule driven by project tags. A CLI workspace can hold several apps and libraries, but runs every target for every project and has no boundary rules.

**Q11. What do Nx library types (`feature`, `ui`, `data-access`, `util`) mean, and what rules usually go with them?**
They classify libraries by layer. `feature` libraries hold smart components and routes for a use case; `ui` libraries hold presentational components with no injected services; `data-access` libraries hold HTTP services, state and facades; `util` libraries hold pure functions and types. The usual rules: `feature` may depend on all of them, `ui` only on `ui` and `util`, `data-access` only on `data-access` and `util`, and `util` only on `util`. A second tag dimension, such as `scope:tasks`, stops business areas from depending on each other.

**Q12. You join a project with a `SharedModule` that imports and re-exports 60 components. What is wrong with it, and how do you move away from it?**
Every module that imports `SharedModule` depends on all 60 components, so the dependency graph tells you nothing, any change to it touches every feature, and lazy chunks may pull in code they never use. With standalone components the module is unnecessary: each component imports exactly what its template uses. Run the standalone migration (`ng generate @angular/core:standalone`, [Topic 42](../42-upgrading-angular/notes.md)), then replace `SharedModule` imports with direct component imports feature by feature, and delete the module when nothing imports it. Move components that only one feature uses back into that feature.

### Senior (5+ years)

**Q13. Leadership wants to adopt micro-frontends for a growing Angular product. How do you decide?**
Start from the problem, not the pattern. Micro-frontends solve one thing well: several teams that must build, test and release parts of the UI independently. They cost compile-time type safety across the host-remote contract, freedom to upgrade Angular separately (shared singletons must stay compatible), consistent UX without extra effort, and simple local development. If the real pain is slow CI, tangled code or a large bundle, Nx caching, enforced boundaries and lazy loading fix it more cheaply. If teams really are blocked by a shared release train, start with one remote on a stable boundary, use Native Federation with the CLI's builder, version the remote's exposed API, and have the shell handle a failed remote load. Recommendation: a modular monolith with enforced boundaries by default; micro-frontends only for independent teams on boundaries that have already held for a while.

**Q14. A 300-component app has tangled imports, slow builds and frequent regressions in unrelated screens. What is your restructuring plan?**
Measure first: generate the import graph (Nx's graph, or a tool such as madge) to find cycles and the most-imported files, and look at build and test times per area. Agree on target boundaries with the team: features, `ui`, `data-access` and `util`. Then move incrementally, feature by feature, behind lazy routes, never in one big-bang branch. Add the lint rule early in warning mode so new violations stop while old ones are fixed, then turn it into an error. Introduce facades for features with complex state so components stop depending on services directly. If several apps or teams are involved, move the folders into an Nx workspace so `affected` and caching cut CI time. Recommendation: enforce boundaries first and restructure second, so the cleanup does not erode while it is happening.

**Q15. Compare a monorepo with libraries, Module Federation and Native Federation for an organization with four front-end teams.**
A monorepo with libraries keeps one build and one deployment: imports are type-checked, there is a single Angular version, refactoring across teams is one pull request, and Nx gives affected builds and boundary rules. The cost is a shared release train. Module Federation adds independent deployment, but is built into webpack, so on current Angular it means a webpack-based build outside the CLI's default. Native Federation gives the same model with the CLI's esbuild builder, using import maps. Both federation options move contracts to runtime and require coordinated version policies for shared dependencies. Recommendation: one Nx monorepo with scope tags for four teams that can share a release schedule; Native Federation, still inside one monorepo for shared libraries and tooling, if teams truly need separate deployments.

**Q16. After a remote team deployed a new version, the shell shows a blank area where their feature used to be. How do you debug it?**
Open the browser console and network tab. Check that the federation manifest and the remote's `remoteEntry.json` load (a 404, a CORS error or a stale cached manifest points to deployment or caching). Check the console for a failed import of the exposed module, which means a renamed or removed export, and for errors that suggest two copies of Angular, which means shared dependency versions no longer match. Compare the shell's and remote's versions of Angular and other shared libraries. Make sure the manifest and remote entry files are served with `no-cache` so clients do not mix old and new builds. Recommendation: catch remote load failures in the route and show a fallback, version the exposed API, test the shell against each remote's release candidate in CI, and agree on a shared-dependency upgrade policy.

> **Note:** Related questions answered elsewhere: [Routing and lazy loading](../15-routing-and-lazy-loading/notes.md) (lazy routes and `loadChildren`), [Dependency injection and services](../11-dependency-injection-and-services/notes.md) (route-level providers and injector hierarchy), [State management](../27-state-management/notes.md) (signal services vs NgRx SignalStore vs NgRx Store), [Performance optimization](../36-performance-optimization/notes.md) (bundle size and `@defer`), [Angular front-end system design](../../04-interview/03-angular-system-design/notes.md) (designing a whole admin app).

## References

- [Angular: Style guide](https://angular.dev/style-guide)
- [Angular: Lazy-loaded routes](https://angular.dev/guide/routing/loading-strategies)
- [Angular: Creating libraries](https://angular.dev/tools/libraries/creating-libraries)
- [Angular: File structure (workspaces and libraries)](https://angular.dev/reference/configs/file-structure)
- [ESLint: no-restricted-imports](https://eslint.org/docs/latest/rules/no-restricted-imports)
- [Nx: Enforce module boundaries](https://nx.dev/docs/features/enforce-module-boundaries)
- [Nx: Library types](https://nx.dev/concepts/more-concepts/library-types)
- [Native Federation for Angular (npm)](https://www.npmjs.com/package/@angular-architects/native-federation)
- [webpack: Module Federation](https://webpack.js.org/concepts/module-federation/)
- [Microsoft Learn: Common web application architectures](https://learn.microsoft.com/en-us/dotnet/architecture/modern-web-apps-azure/common-web-application-architectures)
