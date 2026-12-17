# State Management

> Angular · Topic 27 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

State is the data the UI depends on: the task list, the current filter, the logged-in user, whether a request is running. While it belongs to one component, a signal in that component is enough. Once several components share it, or it must survive navigation, it needs an owner, and "state management" is the choice of that owner. This note goes from the simplest option that works, a service holding signals, to NgRx SignalStore and the Redux-style NgRx Store, using the Phase 2 Task API's task list as the running example, and ends with when you need none of them.

## Kinds of State

Most arguments about state libraries disappear once you separate the kinds of state, because each has a natural home:

| Kind | Example in the task app | Natural home |
| --- | --- | --- |
| Local UI state | Is the edit panel open? | A signal in the component |
| Form state | The values being typed into the task form | The form ([Reactive forms](../18-reactive-forms/notes.md)) |
| URL state | Page number, status filter | Query parameters, read through the router |
| Server state (a cache of the API) | The list of tasks, a project's details | A data service, `httpResource`, or a store |
| Shared client state | Current user and roles, theme, an unsaved draft | A root service or store |

Server state is special: the API is the source of truth, and the client only holds a copy that can go stale. Most "state management" code in CRUD apps is really cache management for that copy.

The .NET parallels:

| .NET | Angular |
| --- | --- |
| A WPF ViewModel with `INotifyPropertyChanged` | A component or service with signals |
| A singleton service holding shared state (in WPF, one instance for the app) | A `providedIn: 'root'` service: one instance per browser tab |
| A message bus between ViewModels (TaskFlow Studio's `IMessageBusService`) | NgRx actions or SignalStore events |
| MediatR notifications, domain events | NgRx actions ("something happened") |
| A pure `Apply(event)` method in event sourcing | An NgRx reducer |

One difference matters: an ASP.NET Core singleton is shared by every user of the server, while an Angular root service lives in one user's tab, so it can safely hold that user's data.

## Level 1: A Signal-Based Service

A root service with a private writable signal and public read-only views is a store without a library. It is the right default for most apps.

```ts
// task.models.ts
export type TaskStatus = 'Todo' | 'InProgress' | 'Done';
export interface Task { id: string; title: string; status: TaskStatus; dueDate: string; }
export interface TaskListResponse { tasks: Task[] | null; page: number; pageSize: number; totalCount: number; totalPages: number; }

export interface TasksState {
  tasks: Task[];
  status: TaskStatus | null;   // filter
  page: number;
  totalPages: number;
  loading: boolean;
  error: string | null;
}
export const initialTasksState: TasksState = { tasks: [], status: null, page: 1, totalPages: 0, loading: false, error: null };

export function taskQuery(page: number, status: TaskStatus | null): Record<string, string | number> {
  return status ? { page, pageSize: 20, status } : { page, pageSize: 20 };
}
```

```ts
// task.store.ts
import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { Task, TaskListResponse, TaskStatus, initialTasksState, taskQuery } from './task.models';

@Injectable({ providedIn: 'root' })
export class TaskStore {
  private readonly http = inject(HttpClient);
  private readonly state = signal(initialTasksState);
  private loadSub?: Subscription;

  // Read side: selectors are computed signals
  readonly tasks = computed(() => this.state().tasks);
  readonly loading = computed(() => this.state().loading);
  readonly error = computed(() => this.state().error);
  readonly doneCount = computed(() => this.state().tasks.filter((t) => t.status === 'Done').length);

  // Write side: the only way to change state
  load(page = 1, status: TaskStatus | null = this.state().status): void {
    this.state.update((s) => ({ ...s, page, status, loading: true, error: null }));
    this.loadSub?.unsubscribe();                         // a newer load cancels the older one
    this.loadSub = this.http.get<TaskListResponse>('/api/Task', { params: taskQuery(page, status) }).subscribe({
      next: (res) => this.state.update((s) => ({ ...s, tasks: res.tasks ?? [], totalPages: res.totalPages, loading: false })),
      error: () => this.state.update((s) => ({ ...s, loading: false, error: 'Could not load tasks' })),
    });
  }

  updateStatus(id: string, status: TaskStatus): void {
    const previous = this.state().tasks.find((t) => t.id === id);
    if (!previous) return;
    this.replace({ ...previous, status });              // optimistic: the UI changes immediately
    this.http.patch<Task>(`/api/Task/${id}/status`, { status }).subscribe({
      next: (saved) => this.replace(saved),             // the server's version wins
      error: () => {
        this.replace(previous);                         // roll back only this task
        this.state.update((s) => ({ ...s, error: 'Could not update the task' }));
      },
    });
  }

  private replace(task: Task): void {
    this.state.update((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === task.id ? task : t)) }));
  }
}
```

Rules that make this work:

- **One private writable signal, public `computed` views.** Components cannot call `set` on the state, just as a C# class exposes properties with private setters.
- **Immutable updates.** `update` returns a new object and a new array, so every `computed` and every `OnPush` component sees the change. Mutating `s.tasks.push(...)` keeps the same reference and nothing updates.
- **Methods describe intent** (`load`, `updateStatus`), and all writes go through them.
- **Handle races.** Two quick filter changes start two requests; without cancelling the first, the slower response can overwrite the newer one. Here `unsubscribe` cancels it; `switchMap` or `rxResource` do the same declaratively.
- **Roll back precisely.** Restoring a snapshot of the whole list would also undo changes that arrived meanwhile (for example a SignalR push); restore only the item you changed.

A component just injects and reads:

```ts
import { Component, OnInit, inject } from '@angular/core';
import { TaskStore } from './task.store';

@Component({
  selector: 'app-task-list',
  template: `
    @if (store.loading()) { <p>Loading...</p> }
    @if (store.error(); as error) { <p role="alert">{{ error }}</p> }
    <p>{{ store.doneCount() }} done</p>
    @for (task of store.tasks(); track task.id) {
      <label>
        <input type="checkbox" [checked]="task.status === 'Done'"
               (change)="store.updateStatus(task.id, task.status === 'Done' ? 'Todo' : 'Done')" />
        {{ task.title }}
      </label>
    }
  `,
})
export class TaskList implements OnInit {
  protected readonly store = inject(TaskStore);
  ngOnInit(): void { this.store.load(); }
}
```

## Level 2: NgRx SignalStore

`@ngrx/signals` gives the same idea a standard structure: state, computed values, methods and lifecycle hooks are declared as features, and the result is an injectable class. State is protected by default: only the store's own methods can call `patchState` on it.

```bash
npm install @ngrx/signals @ngrx/operators
```

```ts
// tasks.signal-store.ts
import { HttpClient } from '@angular/common/http';
import { computed, inject } from '@angular/core';
import { tapResponse } from '@ngrx/operators';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { pipe, switchMap, tap } from 'rxjs';
import { TaskListResponse, TaskStatus, initialTasksState, taskQuery } from './task.models';

export const TasksStore = signalStore(
  { providedIn: 'root' },
  withState(initialTasksState),                     // creates a signal per property: tasks(), status(), page(), ...
  withComputed(({ tasks }) => ({
    doneCount: computed(() => tasks().filter((t) => t.status === 'Done').length),
  })),
  withMethods((store, http = inject(HttpClient)) => ({
    setFilter(status: TaskStatus | null): void {
      patchState(store, { status, page: 1 });
    },
    setPage(page: number): void {
      patchState(store, { page });
    },
    load: rxMethod<{ page: number; status: TaskStatus | null }>(
      pipe(
        tap(() => patchState(store, { loading: true, error: null })),
        switchMap(({ page, status }) =>             // a newer query cancels the older request
          http.get<TaskListResponse>('/api/Task', { params: taskQuery(page, status) }).pipe(
            tapResponse({
              next: (res) => patchState(store, { tasks: res.tasks ?? [], totalPages: res.totalPages, loading: false }),
              error: () => patchState(store, { loading: false, error: 'Could not load tasks' }),
            }),
          ),
        ),
      ),
    ),
  })),
  withHooks({
    onInit(store) {
      // Reload whenever page or filter changes: rxMethod accepts a function that reads signals
      store.load(() => ({ page: store.page(), status: store.status() }));
    },
  }),
);
```

```ts
// in a component
protected readonly store = inject(TasksStore);
// template: store.tasks(), store.loading(), store.doneCount(); (click)="store.setFilter('Done')"
```

| SignalStore piece | What it replaces in the plain service |
| --- | --- |
| `withState(initial)` | The private `signal(initialState)` plus one `computed` per property |
| `withComputed` | Derived `computed` selectors |
| `withMethods` + `patchState` | Methods that call `state.update(...)` with spread objects |
| `rxMethod` | Manual `subscribe` and `unsubscribe` for async work; cleaned up with the store's injector |
| `tapResponse` | `next`/`error` handling that keeps the stream alive after an error |
| `withHooks({ onInit, onDestroy })` | Constructor or `DestroyRef` logic |
| `{ providedIn: 'root' }` or `providers: [TasksStore]` | `@Injectable({ providedIn: 'root' })` or component-level providers |

Provided in a component's `providers` instead of `root`, a SignalStore is created and destroyed with that component, which suits state for one page or one dialog.

### Collections: `withEntities`

`@ngrx/signals/entities` stores a collection as `ids` plus an `entityMap`, with an `entities` computed array, and provides updaters such as `setAllEntities`, `addEntity`, `updateEntity`, `upsertEntity` and `removeEntity`. Updating one task by id is then a lookup instead of a `map` over the list, which is what you want when SignalR pushes changes ([Topic 25](../25-signalr-real-time/notes.md)):

```ts
import { patchState, signalStore, withMethods } from '@ngrx/signals';
import { setAllEntities, updateEntity, withEntities } from '@ngrx/signals/entities';
import { Task, TaskStatus } from './task.models';

export const TaskEntitiesStore = signalStore(
  { providedIn: 'root' },
  withEntities<Task>(),                                   // entities(), entityMap(), ids()
  withMethods((store) => ({
    loaded(tasks: Task[]): void { patchState(store, setAllEntities(tasks)); },
    remoteStatusChanged(id: string, status: TaskStatus): void {
      patchState(store, updateEntity({ id, changes: { status } }));   // idempotent: safe to apply twice
    },
  })),
);
```

> **Note:** SignalStore also has an Events plugin (`@ngrx/signals/events`) that adds Redux-style events, reducers and event handlers on top of SignalStore. It was experimental when it was introduced and its API was renamed between releases (`withEffects` became `withEventHandlers`), so check its status for your NgRx version before adopting it.

## Level 3: NgRx Store (Redux)

NgRx Store applies the Redux pattern: one immutable state tree, changed only by **actions** (events), through pure **reducers**, read through memoized **selectors**, with side effects isolated in **effects**.

```text
component ──dispatch(action)──▶ reducer(state, action) ──▶ new state ──selector──▶ component
                    │
                    └──▶ effect (HTTP call) ──dispatch(success/failure action)──▶ reducer
```

| Piece | Role | .NET analogy |
| --- | --- | --- |
| Action | A plain object describing something that happened: `[Tasks Page] Opened` | A MediatR notification or domain event |
| Reducer | Pure function `(state, action) => newState` | `Apply(event)` in event sourcing |
| Selector | Memoized function reading a slice or derived value | A LINQ projection over the state |
| Effect | Listens for actions, does I/O, dispatches new actions | A notification handler that calls an external service |
| Store | Holds the state, dispatches actions, exposes selectors | The mediator plus the in-memory state |

```bash
npm install @ngrx/store @ngrx/effects @ngrx/operators @ngrx/store-devtools
```

```ts
// tasks.actions.ts
import { createActionGroup, emptyProps, props } from '@ngrx/store';
import { Task, TaskStatus } from './task.models';

export const TasksPageActions = createActionGroup({
  source: 'Tasks Page',
  events: {
    'Opened': emptyProps(),
    'Status Filter Changed': props<{ status: TaskStatus | null }>(),
  },
});

export const TasksApiActions = createActionGroup({
  source: 'Tasks API',
  events: {
    'Tasks Loaded Success': props<{ tasks: Task[]; totalPages: number }>(),
    'Tasks Loaded Failure': props<{ error: string }>(),
  },
});
// creators are camelCased: TasksPageActions.opened(), TasksPageActions.statusFilterChanged({ status })
```

```ts
// tasks.feature.ts
import { createFeature, createReducer, createSelector, on } from '@ngrx/store';
import { initialTasksState } from './task.models';
import { TasksApiActions, TasksPageActions } from './tasks.actions';

export const tasksFeature = createFeature({
  name: 'tasks',
  reducer: createReducer(
    initialTasksState,
    on(TasksPageActions.opened, (state) => ({ ...state, loading: true, error: null })),
    on(TasksPageActions.statusFilterChanged, (state, { status }) => ({ ...state, status, page: 1, loading: true })),
    on(TasksApiActions.tasksLoadedSuccess, (state, { tasks, totalPages }) => ({ ...state, tasks, totalPages, loading: false })),
    on(TasksApiActions.tasksLoadedFailure, (state, { error }) => ({ ...state, error, loading: false })),
  ),
  extraSelectors: ({ selectTasks }) => ({
    selectDoneCount: createSelector(selectTasks, (tasks) => tasks.filter((t) => t.status === 'Done').length),
  }),
});
// generated: tasksFeature.selectTasksState, selectTasks, selectStatus, selectLoading, ... plus selectDoneCount
```

```ts
// tasks.effects.ts
import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { catchError, map, of, switchMap } from 'rxjs';
import { TaskListResponse, taskQuery } from './task.models';
import { TasksApiActions, TasksPageActions } from './tasks.actions';
import { tasksFeature } from './tasks.feature';

export const loadTasks = createEffect(
  (actions$ = inject(Actions), store = inject(Store), http = inject(HttpClient)) =>
    actions$.pipe(
      ofType(TasksPageActions.opened, TasksPageActions.statusFilterChanged),
      concatLatestFrom(() => [store.select(tasksFeature.selectPage), store.select(tasksFeature.selectStatus)]),
      switchMap(([, page, status]) =>
        http.get<TaskListResponse>('/api/Task', { params: taskQuery(page, status) }).pipe(
          map((res) => TasksApiActions.tasksLoadedSuccess({ tasks: res.tasks ?? [], totalPages: res.totalPages })),
          catchError(() => of(TasksApiActions.tasksLoadedFailure({ error: 'Could not load tasks' }))),
        ),
      ),
    ),
  { functional: true },
);
```

```ts
// app.config.ts (providers)
import { isDevMode } from '@angular/core';
import { provideEffects } from '@ngrx/effects';
import { provideState, provideStore } from '@ngrx/store';
import { provideStoreDevtools } from '@ngrx/store-devtools';
import * as tasksEffects from './tasks/tasks.effects';
import { tasksFeature } from './tasks/tasks.feature';

export const storeProviders = [
  provideStore(),
  provideState(tasksFeature),               // or in a lazy route's providers
  provideEffects(tasksEffects),
  provideStoreDevtools({ maxAge: 25, logOnly: !isDevMode() }),
];
```

```ts
// in a component
private readonly store = inject(Store);
protected readonly tasks = this.store.selectSignal(tasksFeature.selectTasks);       // Signal<Task[]>
protected readonly doneCount = this.store.selectSignal(tasksFeature.selectDoneCount);
ngOnInit(): void { this.store.dispatch(TasksPageActions.opened()); }
```

What you get for the ceremony: every change is an action you can log, replay and inspect with time travel in the Redux DevTools; reducers are trivially testable pure functions; and in a large team, the rule "components dispatch events, effects do I/O, reducers change state" keeps code predictable. Write actions as **events** (`[Tasks Page] Opened`, `[Task Board] Status Changed`) rather than commands (`setTasks`, `loadTasks`), so one action can be handled by several reducers and effects and the action log reads like a story of what the user did.

## Choosing

| | Signal service | NgRx SignalStore | NgRx Store |
| --- | --- | --- | --- |
| Extra dependency | None | `@ngrx/signals` | `@ngrx/store`, `@ngrx/effects` (+ devtools) |
| Boilerplate | Lowest | Low | Highest: actions, reducer, selectors, effects |
| Structure | Whatever you write | Standard features, consistent across stores | Strict unidirectional flow |
| Async work | `subscribe`, `rxResource`, manual cancelling | `rxMethod` with RxJS operators | Effects |
| DevTools, action log, time travel | No | Limited (community add-ons) | Yes |
| Scope | Root or component providers | Root or component providers | Global tree, features registered per route |
| Fits | Most apps; small and medium teams | Medium to large apps wanting consistency without Redux ceremony | Large apps and teams that value auditability and strict patterns |

### When you don't need a store

- **Most server data** is a cache of the API. `httpResource` or `rxResource` ([Data fetching with signals](../21-resource-and-httpresource/notes.md)) or a small data service gives loading, error and reload states without a global store.
- **Filters, sorting and paging** belong in the URL, so the back button, bookmarks and shared links work; read them with `withComponentInputBinding` ([Routing](../15-routing-and-lazy-loading/notes.md)).
- **Form values** belong to the form until they are submitted.
- **Parent-child communication** is inputs and outputs, not a store.

Reach for a shared store when several unrelated components must read and change the same client-side data, when changes arrive from several sources (user actions, SignalR, polling) and must be reconciled in one place, or when a team needs one enforced pattern.

## Common Mistakes

- **Putting everything in a global store**, including form drafts and "is this dropdown open", which makes simple components depend on global plumbing.
- **Mutating state** (`state().tasks.push(task)`), so signals and `OnPush` components never see the change.
- **Exposing the writable signal** so any component can `set` it, which turns the store into a global variable.
- **Keeping two copies of the same data** (a component's own list and the store's), which drift apart.
- **Ignoring request races**: an older, slower response overwriting a newer one; use `switchMap`, `rxMethod` or cancellation.
- **Rolling back an optimistic update by restoring the whole list**, discarding changes that arrived in the meantime.
- **Using `effect()` to copy one signal into another** instead of `computed` or `linkedSignal`.
- **Command-style NgRx actions** (`setLoading`, `setTasks`) dispatched in sequence, which recreates imperative code with extra steps.
- **Doing HTTP in reducers or components** in an NgRx Store app instead of effects, breaking reducer purity and testability.
- **Treating the client copy as the truth** and never re-fetching after reconnecting or returning to a page.

## Key Takeaways

- Separate local, form, URL, server and shared client state; most of it has a natural home that is not a global store.
- A root service with a private signal, `computed` selectors and intent-named methods is the default store, with no library needed.
- NgRx SignalStore standardises that pattern (`withState`, `withComputed`, `withMethods`, `patchState`, `rxMethod`, `withHooks`, `withEntities`) and protects state from outside writes.
- NgRx Store adds actions, pure reducers, memoized selectors and effects: more code, in exchange for an action log, DevTools time travel and strict structure for large teams.
- Update immutably, cancel stale requests, roll back precisely, and treat server data as a cache that the API owns.

## Interview Questions

### Junior (0–1 year)

**Q1. What kinds of state does an Angular app have, and where does each belong?**
Local UI state (a panel is open) belongs in a component signal; form state in the form; URL state (page, filter) in route and query parameters; server state, the client's copy of API data, in a data service, `httpResource` or a store; and shared client state such as the current user in a root service or store. Choosing the right home for each kind avoids most state-management complexity.

**Q2. How do two components that are not parent and child share state without a library?**
Through a service provided in root that holds the state in signals. Both components inject it, read its `computed` signals in their templates, and call its methods to change it. Because there is one instance per application, both see the same data, and signals update both views when it changes. It is the Angular version of a singleton service holding state in .NET.

**Q3. Why should a store expose read-only signals and update its state immutably?**
Read-only views (`computed` or `asReadonly()`) mean only the store's methods can change state, so every change has one entry point that can enforce rules and be debugged. Immutable updates create new objects and arrays; signals compare by reference, so `computed` values and `OnPush` components update only when the reference changes. Mutating an array in place keeps the old reference, and the UI does not update.

**Q4. What are actions, reducers, selectors and effects in NgRx Store?**
An action is a plain object describing an event, such as `[Tasks Page] Opened`. A reducer is a pure function that takes the current state and an action and returns the new state. A selector is a memoized function that reads part of the state or derives a value from it. An effect listens to the action stream, performs side effects such as HTTP calls, and dispatches new actions with the results. Components only dispatch actions and read selectors.

**Q5. What is NgRx SignalStore, and how does it differ from a plain signal service?**
It is a function, `signalStore(...)`, that builds an injectable store from features: `withState` for state (one signal per property), `withComputed` for derived values, `withMethods` for operations using `patchState`, `withHooks` for initialisation, and extensions such as `withEntities`. Compared with a hand-written service it is more uniform across a codebase, protects state from outside writes by default, and integrates RxJS through `rxMethod`; underneath it is still signals.

### Mid-level (2–4 years)

**Q6. How do you implement an optimistic update with rollback, and what can go wrong?**
Apply the change to the state immediately, send the request, replace the item with the server's version on success, and restore the previous version on failure while showing an error. Pitfalls: restoring a snapshot of the whole list discards changes that arrived meanwhile, so roll back only the affected item; two quick changes to the same item can complete out of order, so use the server's response or a version number; and the server may reject the change for business reasons, so the UI must make the rollback visible rather than silently flicking back.

**Q7. Why does the SignalStore example load tasks with `rxMethod` and `switchMap`?**
`rxMethod` turns a signal-driven input into an RxJS pipeline that is cleaned up with the store. Passing it a function that reads `page()` and `status()` re-runs the pipeline whenever either changes. `switchMap` cancels the in-flight request when a new query arrives, so a slow response for an old filter cannot overwrite the result for the new one. The plain service has to do the same by hand by unsubscribing the previous request; forgetting it is a classic race condition.

**Q8. Should a store be provided in root, in a route or in a component?**
It depends on the lifetime of the state. Root (`providedIn: 'root'`) suits state that lives for the whole session: the current user, reference data, a cache shared by several pages. A route's `providers` scope it to a lazy feature, created when the route is first activated. A component's `providers` create a fresh store per component instance, destroyed with it, which suits one page or dialog with its own state and avoids stale data from a previous visit. Over-using root leaks memory and stale data; over-using component scope loses state on navigation.

**Q9. How do you apply real-time updates from SignalR to a store?**
Feed hub events into store methods that update by id: in SignalStore, `patchState(store, updateEntity({ id, changes }))` with `withEntities`; in NgRx Store, dispatch a `[Task Hub] Task Changed` action handled by the reducer. The update must be idempotent (applying the same event twice is harmless) and must not overwrite newer data, so compare a version or timestamp when the payload carries one. After a reconnect, reload the data, because events sent while disconnected are lost.

**Q10. What is the difference between server state and client state, and why does it matter for choosing a store?**
Client state is owned by the browser: UI preferences, a draft, a selection. Server state is a copy of data the API owns, and it has cache problems: staleness, refetching, deduplicating requests, invalidating after a write. A global store handles client state well but leaves the cache problems to you; resource APIs (`httpResource`, `rxResource`) or a small data service handle the common server-state cases with less code. Many apps that reach for NgRx mostly have server state and would be simpler with resources plus URL-driven filters.

**Q11. Why should NgRx actions describe events rather than commands?**
An event (`[Tasks Page] Status Filter Changed`) records what happened and where; any number of reducers and effects can react to it, and the DevTools log reads as a history of user actions. Commands (`setFilter`, `loadTasks`, `setLoading`) couple the component to the store's internals, tend to be dispatched in sequence from components, and are reused from many places, so the log no longer tells you where a change came from. Event-style actions keep components ignorant of how the state reacts.

### Senior (5+ years)

**Q12. You are choosing state management for a new enterprise Angular app with 15 developers. What do you pick?**
Decide per kind of state, not one library for everything. Server data goes through typed data services and resources; filters and paging live in the URL; shared client state needs one standard so that 15 developers write it the same way. NgRx SignalStore gives that standard with little ceremony and fits signal-based, zoneless Angular; NgRx Store is worth its boilerplate when auditability, an action log and DevTools time travel are requirements, or when the team already knows Redux well. Document the decision, provide a reference feature, and enforce boundaries with lint rules (components never call `HttpClient`). Recommendation: SignalStore per feature, provided at route level, plus resources for read-mostly server data, with NgRx Store only for domains that genuinely need an event log.

**Q13. How would you migrate a large app from NgRx Store with RxJS selectors to signals?**
Incrementally, without a rewrite. First consume existing selectors as signals with `store.selectSignal`, which removes `async` pipes and subscriptions in components without touching the store. Then build new features with SignalStore, and move existing features one at a time when they are changed for other reasons, keeping the action names as public events if other features listen to them. Keep effects that orchestrate complex flows; move simple "load and store" effects into `rxMethod`. Measure behaviour with the existing tests before each move. Recommendation: `selectSignal` everywhere first (cheap, immediate benefit), then feature-by-feature migration driven by normal work, never a big-bang rewrite.

**Q14. Users report that after editing a task and navigating back, the list sometimes shows the old status. How do you debug and fix it?**
This is usually two sources of truth or a stale cache. Check whether the list page and the edit page use the same store instance (a component-scoped store on the list page is recreated, and a route-scoped one may be a different instance), whether the edit wrote to the API but not to the store (or to a second copy), and whether a reload on return raced with the save and an older response won. Angular DevTools shows the injector tree and signal values; NgRx DevTools shows the action sequence; the Network panel shows the order of requests and responses. Fix by giving the data one owner, writing the server's response into that owner after every mutation, invalidating or reloading on return, and cancelling stale requests. Recommendation: one store per entity type, provided at the scope that spans every page that shows it, with "server response wins" as the only write path.

**Q15. A dashboard driven by a large store re-renders far too often. How do you find and fix the cause?**
Find what changes: the Angular DevTools profiler shows which components run change detection and why. Common causes: components read the whole state object (`state()`) instead of narrow `computed` selectors, so any change re-renders everything; reducers or `patchState` calls recreate unchanged arrays and objects, defeating reference equality; derived arrays are rebuilt by `computed` on every change of an unrelated field; and `@for` loops lack a stable `track`. Fix by selecting narrowly, normalising collections into entities so one update touches one item, giving `computed` a custom `equal` function where a derived value is recreated but unchanged, keeping unchanged references in updates, and batching bursts of updates from SignalR. Recommendation: narrow selectors and entity normalisation by default, and profile before optimising anything else.

> **Note:** Related questions answered elsewhere: [Signals](../06-signals/notes.md) (`signal`, `computed`, `effect`, `linkedSignal`); [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (choosing signals or Observables); [Data fetching with signals](../21-resource-and-httpresource/notes.md) (`resource` and `httpResource`); [Architecture for large apps](../40-architecture-for-large-apps/notes.md) (facades and feature boundaries).

## References

- [Angular: Signals](https://angular.dev/guide/signals)
- [NgRx: SignalStore](https://ngrx.io/guide/signals/signal-store)
- [NgRx: Entity management in SignalStore](https://ngrx.io/guide/signals/signal-store/entity-management)
- [NgRx: RxJS integration (rxMethod)](https://ngrx.io/guide/signals/rxjs-integration)
- [NgRx: Store](https://ngrx.io/guide/store)
- [NgRx: Feature creators](https://ngrx.io/guide/store/feature-creators)
- [NgRx: Effects](https://ngrx.io/guide/effects)
- [NgRx: Store DevTools](https://ngrx.io/guide/store-devtools)
