# Dependency Injection and Services

> Angular · Topic 11 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **service** is a class that holds logic or state that components share: calling the API, holding the logged-in user, logging, formatting rules. **Dependency injection** (DI) is how a component or service gets one: it asks for a type or token with `inject()`, and an **injector** finds or creates the value. You already know the idea from ASP.NET Core's `IServiceCollection`, and the reasons are the same: classes do not `new` their dependencies, so they are easier to reuse, replace and test. The big difference is the shape. Angular's injectors form a **tree** that follows the application (root, routes, components), and *where* you provide a service decides how many instances exist and who shares them. That replaces .NET's singleton, scoped and transient lifetimes. This note covers `@Injectable` and `providedIn: 'root'`, `inject()` and the injection context, the provider types, `InjectionToken`, hierarchical injectors, and provider scope per route and per component, compared with `IServiceCollection`, service lifetimes and `IOptions<T>`.

## Services and `providedIn: 'root'`

```ts
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API_BASE_URL } from './app-tokens';

export interface TaskResponse {   // the Task API's TaskResponse, as JSON
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  dueDate: string | null;
}

@Injectable({ providedIn: 'root' })
export class TaskApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  getTask(id: string): Observable<TaskResponse> {
    return this.http.get<TaskResponse>(`${this.baseUrl}/api/Task/${id}`);
  }
}
```

```ts
// Any component (or service) asks for it
@Component({ selector: 'app-task-detail', template: `...` })
export class TaskDetail {
  private readonly taskApi = inject(TaskApi);
}
```

`@Injectable({ providedIn: 'root' })` registers the class with the application's **root injector**: the first time something injects `TaskApi`, Angular creates one instance and every later `inject(TaskApi)` gets the same one. It is also **tree-shakable**: if nothing injects the service, the build leaves it out of the bundle, which a `providers: [...]` entry cannot do. This is the default choice for almost every service. (`HttpClient` itself needs `provideHttpClient()` in the app config; see [Topic 20](../20-httpclient/notes.md).)

A "singleton" here means one instance per running application, in one browser tab for one user. It is not shared between users the way an ASP.NET Core singleton is shared by every request on the server.

> **Note:** Angular 22 added a `@Service()` decorator, documented as "an ergonomic shorthand for `@Injectable({ providedIn: 'root' })`". It supports only `inject()` (no constructor parameters), takes a single `factory` option instead of `useClass` / `useFactory`, and `@Service({ autoProvided: false })` leaves providing to you. `ng generate @angular/core:service` (from Angular 22.1) migrates eligible classes. Everything in this note works the same with either decorator; the examples use `@Injectable`, which every Angular version supports.

## `inject()` and the injection context

`inject(token)` returns the value for a token from the current injector. It can only be called in an **injection context**:

- a field initializer or the constructor of a class Angular creates (component, directive, pipe, service);
- a provider's `useFactory` function, or an `InjectionToken`'s `factory`;
- functions Angular runs in a context for you: functional route guards and resolvers, HTTP interceptors;
- code wrapped in `runInInjectionContext(injector, () => ...)`.

Anywhere else, for example in a method that runs after construction or in a `setTimeout` callback, it throws `NG0203` ("`inject()` function must be called from an injection context such as a constructor, a factory function, a field initializer, or a function used with `runInInjectionContext`"). Inject in a field and use the field later.

Older code injects through constructor parameters, as C# does:

```ts
// Legacy style: still supported with @Injectable and @Component
constructor(private readonly http: HttpClient) {}

// Preferred
private readonly http = inject(HttpClient);
```

The style guide says "Prefer using the inject function over injecting constructor parameters." It works in plain functions (guards, interceptors, helpers), it does not force subclasses to repeat the parent's constructor parameters in `super(...)`, and it infers the type from the token. `ng generate @angular/core:inject` converts constructor injection.

`inject()` takes options that change how the lookup works:

| Option | Effect | .NET parallel |
| --- | --- | --- |
| `{ optional: true }` | Returns `null` instead of throwing when nothing is provided | `GetService<T>()` instead of `GetRequiredService<T>()` |
| `{ self: true }` | Looks only in the current element's injector | |
| `{ skipSelf: true }` | Starts at the parent injector | |
| `{ host: true }` | Stops at the host component's injector | |

## Providers: telling an injector how to make a value

A **provider** maps a **token** (what is asked for) to a **recipe** (how to create it). `providers: [TaskApi]` is shorthand for `{ provide: TaskApi, useClass: TaskApi }`.

| Provider | Creates | Typical use |
| --- | --- | --- |
| `{ provide: Logger, useClass: ConsoleLogger }` | A new `ConsoleLogger`, created by the injector | Swap an implementation (a fake in tests) |
| `{ provide: API_BASE_URL, useValue: 'https://localhost:7060' }` | The value as given | Configuration, constants, prebuilt objects |
| `{ provide: Logger, useFactory: () => ... }` | Whatever the function returns; it may call `inject()` | Choose or configure at runtime |
| `{ provide: AuditLogger, useExisting: Logger }` | Nothing new: an alias for another token's instance | Expose one instance under two tokens |
| `{ provide: TOKEN, useValue: x, multi: true }` | Adds to an array; injecting the token returns all values | Plug-in lists |

```ts
import { Injectable, isDevMode } from '@angular/core';

export abstract class Logger {                      // an abstract class works as a token
  abstract log(message: string): void;
}

@Injectable()
export class ConsoleLogger extends Logger {
  log(message: string) {
    console.log(message);
  }
}

@Injectable()
export class SilentLogger extends Logger {
  log(_message: string) {}
}

// app.config.ts
providers: [
  { provide: Logger, useFactory: () => (isDevMode() ? new ConsoleLogger() : new SilentLogger()) },
]
```

Why an abstract class and not an interface? TypeScript interfaces are erased at compile time, so at runtime there is nothing to use as a key. In C#, `AddScoped<ITaskService, TaskService>()` keys the registration by the interface's runtime type; in Angular the key must be a real value: a class (often abstract) or an `InjectionToken`.

Instances made with `useClass` and `useFactory` are cached by the injector that holds the provider: one instance per provider per injector, not one per `inject()` call.

## `InjectionToken`: tokens for values

For strings, numbers, functions and configuration objects there is no class to use as a token, so you create one:

```ts
// app-tokens.ts
import { InjectionToken } from '@angular/core';

export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL');

export interface AppConfig {
  apiBaseUrl: string;
  pageSize: number;
}
export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG');

// A token with a default: no provider needed unless you want another value
export const PAGE_SIZE = new InjectionToken<number>('PAGE_SIZE', {
  providedIn: 'root',
  factory: () => 20,
});
```

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { API_BASE_URL, APP_CONFIG } from './app-tokens';

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: API_BASE_URL, useValue: 'https://localhost:7060' },
    { provide: APP_CONFIG, useValue: { apiBaseUrl: 'https://localhost:7060', pageSize: 20 } },
  ],
};

// a consumer
private readonly config = inject(APP_CONFIG);   // typed as AppConfig
```

The string passed to `new InjectionToken()` is only a description for error messages; two tokens with the same description are still different tokens. A token's `factory` can call `inject()`, so a default can be derived from other services.

### Compared with `IOptions<T>`

| ASP.NET Core | Angular |
| --- | --- |
| `services.Configure<JwtSettings>(configuration.GetSection("jwt"))` (as in the Task API's `AuthInfrastructure`) | `{ provide: APP_CONFIG, useValue: {...} }` or `useFactory` |
| `IOptions<JwtSettings>` injected, read `.Value` | `inject(APP_CONFIG)` returns the object itself |
| A strongly typed class bound from `appsettings.json` | An interface plus a typed `InjectionToken<T>` |
| `ValidateDataAnnotations()`, `ValidateOnStart()` | Validate in the factory and throw early |
| `IOptionsMonitor<T>` for reloadable config | A signal or Observable in a service |

Where the values come from is the bigger difference: `appsettings.{Environment}.json` is read at runtime, while Angular's `environment.ts` files are baked in at build time. Loading a runtime `config.json` before the app starts is in [Topic 24](../24-dev-proxy-cors-and-configuration/notes.md).

Libraries (and your own feature setup) usually wrap providers in a `provideX()` function, the way Angular offers `provideRouter()` and `provideHttpClient()`, and the way the Task API wraps registrations in `AddApplicationServices()` and `AddInfrastructure(config)`:

```ts
import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';

export function provideTaskApi(config: AppConfig): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: APP_CONFIG, useValue: config },
    { provide: API_BASE_URL, useValue: config.apiBaseUrl },
  ]);
}
// app.config.ts: providers: [provideTaskApi({ apiBaseUrl: 'https://localhost:7060', pageSize: 20 })]
```

`EnvironmentProviders` can only be used in application or route providers, not in a component's `providers`, which keeps app-wide setup out of components.

## Hierarchical injectors

Angular has two injector hierarchies, and a lookup walks both:

```text
Environment injectors                      Element injectors (one per element whose
                                           component or directive has providers)
NullInjector      → throws NG0201
  platform                                 <app-root>
    root  (app config providers,             <app-task-board>    providers: [BoardState]
           providedIn: 'root')                  <app-task-card>  inject(BoardState) → found here
      route 'admin' (Route.providers)
```

**Resolution order:** starting at the element that asks, Angular walks **up the element injectors** (the component tree). If none provides the token, it continues in the **environment injectors**, from the one for the current route up to root and platform. The first provider found wins. If it reaches the `NullInjector`, it throws `NG0201` ("No provider for ... found"), unless the call used `{ optional: true }`.

### Component-level providers: one instance per component

```ts
import { Component, Injectable, inject, signal } from '@angular/core';

@Injectable()                                    // no providedIn: provided by the component below
export class TaskEditorState {
  readonly dirty = signal(false);
  readonly title = signal('');
}

@Component({
  selector: 'app-task-editor',
  providers: [TaskEditorState],                 // a new instance for each <app-task-editor>
  template: `...`,
})
export class TaskEditor {
  private readonly state = inject(TaskEditorState);
}
```

Each `<app-task-editor>` gets its own `TaskEditorState`, shared by that editor's children (a toolbar, a field component) but not by a second editor on the page. When the component is destroyed, its service instance is destroyed too, and the service's `ngOnDestroy` or `DestroyRef` callbacks run. This is the closest thing to a .NET *scope*: the scope is a piece of UI instead of an HTTP request.

`viewProviders` works like `providers`, except that content projected into the component with `<ng-content>` cannot see the service; use it to keep a component's internals private.

### Route-level providers

```ts
import { Routes } from '@angular/router';
import { AdminUserApi } from './admin/admin-user-api';

export const routes: Routes = [
  {
    path: 'admin',
    providers: [AdminUserApi],                  // a child environment injector for this route tree
    loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES),
  },
];
```

The route's components, guards and resolvers can inject `AdminUserApi`; the rest of the app cannot. With a lazy-loaded route, the service's code also moves into the lazy chunk. The route injector is created the first time the route is used and, by default, is **not** destroyed when the user navigates away, so the instance behaves like a singleton for that part of the app, not one per visit. (Angular 22.2 added an opt-in router feature, `withAutoCleanupInjectors()`, to destroy unused route injectors.)

### Choosing where to provide

| Provide in | Instances | Use for |
| --- | --- | --- |
| `providedIn: 'root'` | One per app; tree-shakable | Almost all services: API clients, auth, app-wide state |
| `ApplicationConfig.providers` | One per app | Configuration tokens, `provideX()` setup, overriding a root service |
| `Route.providers` | One per route subtree, kept after leaving by default | Feature services and state shared by one area |
| `@Component({ providers })` | One per component instance, destroyed with it | Per-instance state: an editor, a wizard, a form |

## Compared with `IServiceCollection` and service lifetimes

```csharp
// Task API, ServiceCollectionExtensions.AddApplicationServices()
services.AddScoped<ITaskService, TaskService>();
services.AddScoped<IValidator<CreateTaskRequest>, CreateTaskValidator>();
```

| ASP.NET Core | Angular | Notes |
| --- | --- | --- |
| `AddSingleton<T>()` | `providedIn: 'root'` | Angular's "singleton" is per app instance in one tab, not shared across users |
| `AddScoped<T>()` (one per HTTP request) | Component or route `providers` | No request scope in the browser; the scope is a component or a route subtree |
| `AddTransient<T>()` | No direct equivalent | An injector caches one instance per provider; inject a factory function, or create the object yourself |
| Interface as the key | Abstract class or `InjectionToken` | Interfaces do not exist at runtime |
| `IEnumerable<T>` for several registrations | `multi: true` | |
| Keyed services | One `InjectionToken` per key | |
| `IOptions<T>` | Typed `InjectionToken<T>` | |
| `GetService<T>()` / `GetRequiredService<T>()` | `inject(T, { optional: true })` / `inject(T)` | `Injector.get()` for service-locator code |
| `IDisposable` at scope end | `ngOnDestroy` / `DestroyRef` when the injector is destroyed | |
| `ValidateOnBuild`, `ValidateScopes` | No container validation at startup | A missing provider fails when first injected (`NG0201`) |

Two consequences for .NET developers. First, the **captive dependency** problem (a scoped service held by a singleton) turns into a lookup error: a root service cannot inject a component-provided service at all, because root lookups never see element injectors. Second, during server-side rendering each request bootstraps its own application, so on the server a root service lives for one request ([Topic 37](../37-ssr-hydration-prerendering/notes.md)). The .NET side of DI and lifetimes is in Phase 1's [Dependency Injection](../../../Phase1-CSharp_And_DotNet_core_fundamental/15.C%23_AdvanceTopics/Dependency_Injection.md) note, the options pattern in [IConfiguration and appsettings](../../../Phase1-CSharp_And_DotNet_core_fundamental/15.C%23_AdvanceTopics/IConfigurationNAppsetting.md), and the lifetime bugs TaskFlow Studio ran into (a scoped service inside a singleton, `ValidateOnBuild`) in its [Notes.md](../../../Phase1-CSharp_And_DotNet_core_fundamental/21.TaskFlow%20Studio/TaskFlowStudio/Notes.md).

## Common Mistakes

- **Adding a `providedIn: 'root'` service to a component's `providers` as well.** The component then gets its own separate instance, and state seems to "reset" or not be shared.
- **Calling `inject()` in a method, callback or `async` continuation.** It throws `NG0203`; inject into a field.
- **Using an interface as a token.** It does not exist at runtime; use an abstract class or `InjectionToken`.
- **Expecting route-provided services to reset on each visit.** By default the route injector lives on.
- **Injecting a component-provided service from a root service**, which fails with `NG0201`.
- **Listing services in `ApplicationConfig.providers` out of habit**, which loses tree shaking; prefer `providedIn: 'root'`.
- **Reading configuration from `environment.ts` all over the code** instead of one typed token, which makes it hard to override in tests and impossible to change without a rebuild.
- **Putting per-instance state in a root service**, so two editors on one page overwrite each other's state. Provide it in the component.

## Key Takeaways

- Services hold shared logic and state; components get them with `inject()`, called in an injection context.
- `providedIn: 'root'` gives one tree-shakable instance per app and is the default choice.
- Providers map tokens to recipes: `useClass`, `useValue`, `useFactory`, `useExisting`, optionally `multi`.
- `InjectionToken<T>` is the token for values and configuration, the Angular counterpart of `IOptions<T>`.
- Lookups walk element injectors (the component tree) first, then environment injectors (route, root, platform); the first provider wins.
- Where you provide decides the lifetime: root for the app, a route for a feature area, a component for one instance. There is no request scope and no transient lifetime.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a service in Angular, and why use dependency injection?**
A service is a class for logic or state that does not belong to one component: API calls, the current user, logging. With DI, components ask for a service with `inject()` instead of creating it, so they share one instance, stay small, and can be given a different implementation, such as a fake in tests.

**Q2. What does `@Injectable({ providedIn: 'root' })` do?**
It registers the service with the root injector, so the whole app shares one instance, created the first time something injects it. It is tree-shakable: if nothing injects the service, the build removes it.

**Q3. What is the difference between `inject()` and constructor injection?**
Both get a dependency from the injector. Constructor injection declares it as a constructor parameter; `inject()` is a function called in a field initializer or the constructor. `inject()` is the recommended style: it also works in functions such as guards and interceptors, avoids repeating parameters in subclasses, and infers types from tokens.

**Q4. What are `useClass`, `useValue`, `useFactory` and `useExisting`?**
They are the recipes of a provider. `useClass` creates an instance of a class, `useValue` hands out a given value, `useFactory` calls a function (which may use `inject()`) and uses its result, and `useExisting` makes one token an alias for another, so both return the same instance.

**Q5. What is an `InjectionToken`, and why is it needed?**
It is a token for injecting something that is not a class, such as a URL string or a configuration object: `new InjectionToken<AppConfig>('APP_CONFIG')`. TypeScript interfaces and primitive types do not exist at runtime, so they cannot be used as keys; the token is a real object that carries the type for `inject()`.

**Q6. What is the "injection context"?**
The places where `inject()` may be called: class field initializers and constructors of classes Angular creates, provider and token factories, functional guards, resolvers and interceptors, and code inside `runInInjectionContext()`. Outside it, `inject()` throws `NG0203`.

### Mid-level (2–4 years)

**Q7. Explain Angular's hierarchical injectors and how a dependency is resolved.**
There are environment injectors (platform, root, and child injectors for routes with `providers`) and element injectors (created for components and directives with `providers` or `viewProviders`). A lookup starts at the requesting element and walks up the element injectors through the component tree; if nothing is found it continues through the environment injectors from the current route up to root and platform. The first provider found wins; reaching the `NullInjector` throws `NG0201` unless the injection is optional.

**Q8. What happens if you provide a service in a component's `providers`?**
Each instance of that component gets its own instance of the service, shared with its child components, and the service is destroyed with the component (running its `ngOnDestroy`). Use it for per-instance state such as an editor or wizard. If the same service is also `providedIn: 'root'`, the component's subtree now sees a different instance from the rest of the app, which is a common source of "state not shared" bugs.

**Q9. How do Angular's provider scopes map to .NET's singleton, scoped and transient lifetimes?**
Singleton maps to `providedIn: 'root'`, but one per browser tab rather than one per server. There is no HTTP-request scope; the nearest equivalents are component providers (one per component instance) and route providers (one per route subtree). There is no transient lifetime, because an injector caches one instance per provider; for a new object per use, inject a factory function or create the object directly.

**Q10. How would you model typed configuration, like `IOptions<T>`, in Angular?**
Define an interface for the configuration and an `InjectionToken<AppConfig>`, provide it once in the app config (`useValue`, or `useFactory` to build or validate it), and inject it where needed. Wrap the setup in a `provideX(config)` function that returns `EnvironmentProviders`. For values that must change without a rebuild, load a `config.json` at startup and provide it from that.

**Q11. What is the difference between `providers` and `viewProviders`?**
Both register a service in the component's element injector. Services in `providers` are visible to the component's own template and to content projected into it with `<ng-content>`; services in `viewProviders` are visible only to the component's own view, not to projected content. Use `viewProviders` to keep internal services from leaking into content supplied by the parent.

**Q12. What do `multi: true` providers do, and where does Angular use them?**
Several providers for the same token are collected, and injecting the token returns an array of all the values, like resolving `IEnumerable<T>` in .NET. Angular uses this for extension points such as the older class-based `HTTP_INTERCEPTORS` and validator tokens; your own code can use it for plug-in lists, for example a set of task validators contributed by different features.

### Senior (5+ years)

**Q13. In a large app, a user reports that after visiting the Admin area, the filters on the Tasks page reset unexpectedly, and sometimes two open editors overwrite each other's draft. How do you investigate, and how should providers be organized?**
Both symptoms usually come from instances not being where you think they are. Use Angular DevTools' injector tree to see which injector provides each service: a filter service provided both at root and in a route or component gives some screens a fresh instance, and editor draft state in a root service makes all editors share one object. Search for services listed in `providers` arrays that are also `providedIn: 'root'`. Then organize by lifetime: app-wide state in root services, feature state in route `providers` (aware that route injectors persist by default), per-instance state in component `providers`, and configuration in typed tokens provided once. Recommendation: make the provider location part of the service's design (document it in the class), never provide a root service a second time, and add a component test that renders two editors to prove their state is isolated.

**Q14. How would you design swappable implementations, for example a real API client versus a mock backend for demos and tests, across a large codebase?**
Define the contract as an abstract class (it is both the token and the type), have components inject only the abstract class, and register the implementation in one place: `{ provide: TaskGateway, useClass: HttpTaskGateway }` in the app config, or a `useFactory` that chooses by configuration. Wrap the choice in `provideTaskGateway(options)` so the composition root stays readable, like the Task API's extension methods. Tests override it with `TestBed` providers. Avoid `isDevMode()` checks scattered in components, and avoid `useValue` with partial objects in production code, since it skips type checks of missing members unless typed. Recommendation: abstract-class tokens for every external boundary (HTTP, storage, time), one `provideX()` per boundary, and the decision made only in the app config.

**Q15. Startup is slow, and profiling shows many services constructed eagerly at bootstrap. What are the causes, and what do you change?**
Typical causes: services listed in `ApplicationConfig.providers` or in app initializers that inject large graphs, root services whose constructors start work (subscriptions, HTTP calls, timers), and eager imports of feature services into the main bundle. A `providedIn: 'root'` service costs nothing until first injected, and its code can be dropped if unused, so move registrations from `providers` arrays to `providedIn: 'root'` where possible; keep constructors cheap and start work lazily (on first use, or from a route resolver); move feature-only services behind lazy routes with route `providers` so their code loads with the feature; and keep `provideAppInitializer` work limited to what must finish before the first render. Recommendation: treat the app config like `Program.cs` in .NET, a list of registrations with no work in constructors, and check with the bundle analyzer and a startup performance trace after each large feature.

> **Note:** Related questions answered elsewhere: [Signals](../06-signals/notes.md) (signal-based state in services), [Routing and lazy loading](../15-routing-and-lazy-loading/notes.md) (lazy routes), [HTTP interceptors](../22-http-interceptors/notes.md) (functional interceptors and `inject()`), [Dev proxy, CORS and configuration](../24-dev-proxy-cors-and-configuration/notes.md) (runtime `config.json`, environments), [State management](../27-state-management/notes.md) (state services and stores), [Unit and component testing](../32-unit-and-component-testing/notes.md) (overriding providers with `TestBed`).

## References

- [Angular: Dependency injection overview](https://angular.dev/guide/di)
- [Angular: Creating and using services](https://angular.dev/guide/di/creating-and-using-services)
- [Angular: Defining dependency providers](https://angular.dev/guide/di/defining-dependency-providers)
- [Angular: Injection context](https://angular.dev/guide/di/dependency-injection-context)
- [Angular: Hierarchical injectors](https://angular.dev/guide/di/hierarchical-dependency-injection)
- [Angular API: InjectionToken](https://angular.dev/api/core/InjectionToken)
- [Angular: Migration to the inject function](https://angular.dev/reference/migrations/inject-function)
- [Angular: Migration from @Injectable to @Service](https://angular.dev/reference/migrations/injectable-to-service)
- [Microsoft Learn: Dependency injection in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/dependency-injection)
- [Microsoft Learn: Options pattern in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/configuration/options)
