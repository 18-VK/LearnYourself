# TypeScript and Angular

> Phase 4 · Index

The study order for TypeScript and then Angular, written for a .NET developer who already knows HTML, CSS and JavaScript ([Phase 3](../Phase3-FrontEnd/README.md)) and builds ASP.NET Core APIs (Phase 2). Each topic is a folder with a `notes.md` on the same template as Phase 3: explanation, common mistakes, key takeaways, interview questions in three tiers (Junior, Mid-level, Senior) and references. The [Angular + .NET roadmap](../Redis_NginxAndDocker/05-angular-dotnet-roadmap.md) has the time estimates, practice tasks and the capstone project.

## How to use this index

- **Order:** TypeScript first. Angular is written in it, and its classes, decorators, generics and strict null checks appear in every Angular file. Then Angular in the order below; each group builds on the ones before it.
- **Before you start:** Phase 3's [JavaScript](../Phase3-FrontEnd/README.md#javascript) section, especially functions, objects, `this`, classes, closures, modules, promises, `async`/`await` and the event loop (topics 05 and 09–19).
- **Shortcut to a working app:** TypeScript 01–09 and 13, then Angular 01–06, 11, 12, 15, 18, 20, 22 and 23 are enough to build the Task API client (Project 02).
- **The C# / .NET column** names the closest thing you already know. Where the match is loose, the difference is part of the topic.
- **Running demos:** every TypeScript topic has a demo that Node 24 runs directly, for example `node "01-typescript/03-functions/script.ts"`; the breadcrumb at the top of each note gives the exact command (topics 07 and 08 need `--experimental-transform-types`, and topic 15 must be compiled first). Angular topics have no demo files: run their examples in an app created as in Angular [Topic 01](02-angular/01-overview-cli-and-project-structure/notes.md).
- **Versions:** the Angular notes were checked against Angular 22 and say which version each newer feature or default arrived in; the TypeScript notes were checked with TypeScript 6.0.

Layout (same naming rules as Phase 3: `NN-kebab-case` folders, every note named `notes.md`):

```text
Phase4-TypeScriptAndAngular/
  README.md          this index
  01-typescript/     one folder per topic, e.g. 01-why-typescript-and-setup/notes.md
  02-angular/
  03-projects/
  04-interview/
```

## TypeScript

The type system on top of the JavaScript you already know, from setup to advanced types, plus the differences that trip up C# developers.

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 01 | [Why TypeScript, and setup](01-typescript/01-why-typescript-and-setup/notes.md) | JavaScript plus static types that are erased when compiled; installing Node and npm ([why they are needed](../Redis_NginxAndDocker/05-angular-dotnet-roadmap.md)); `tsc` and a first `tsconfig.json`; running `.ts` files (Node's built-in type stripping, `tsx`); editor support | Roslyn compiling C#, except TypeScript types disappear completely at runtime |
| 02 | [Basic types and type inference](01-typescript/02-basic-types-and-inference/notes.md) | `string`, `number`, `boolean`, `bigint`, `symbol`; `null` and `undefined`; arrays and tuples; `any`, `unknown`, `never`, `void`; inference; literal types and `as const` | `var`; `dynamic` ≈ `any`; one `number` type, no `int` or `decimal` |
| 03 | [Functions](01-typescript/03-functions/notes.md) | Parameter and return types; optional, default and rest parameters; function types; overloads; typing `this`; callbacks that return `void` | `Func<>` / `Action<>` delegates, method overloads |
| 04 | [Object types: interfaces and type aliases](01-typescript/04-interfaces-and-type-aliases/notes.md) | Object shapes; optional and `readonly` properties; index signatures; `interface` vs `type`; extending and declaration merging; structural typing; excess property checks | Interfaces, but **structural**: any object with the right shape fits, no `implements` needed |
| 05 | [Unions, intersections and literal types](01-typescript/05-unions-intersections-literals/notes.md) | Union and intersection types; string literal unions; discriminated unions; exhaustiveness checks with `never` | C# 15 union types; before that, a record hierarchy plus `switch` pattern matching (closed with C# 15's `closed` modifier) |
| 06 | [Type narrowing](01-typescript/06-type-narrowing/notes.md) | `typeof`, `instanceof`, `in`, equality and truthiness checks; control-flow analysis; user-defined type guards (`x is T`); assertion functions | `is` and `switch` pattern matching |
| 07 | [Enums and their alternatives](01-typescript/07-enums-and-alternatives/notes.md) | Numeric and string enums; `const enum`; why many codebases prefer literal unions or `as const` objects; `erasableSyntaxOnly` | `enum` |
| 08 | [Classes](01-typescript/08-classes/notes.md) | Fields and constructors; parameter properties; `public`/`private`/`protected` vs JavaScript `#private`; `readonly`, `static`, `abstract`; `implements` and `override`. Builds on [Prototypes and classes](../Phase3-FrontEnd/03-javascript/11-prototypes-and-classes/notes.md) | C# classes; parameter properties ≈ primary constructors; TypeScript `private` is compile-time only |
| 09 | [Generics](01-typescript/09-generics/notes.md) | Generic functions, interfaces and classes; constraints with `extends`; default type arguments; `keyof` constraints; type argument inference | Generics with `where`, but erased at runtime (no `typeof(T)`) |
| 10 | [Type operators](01-typescript/10-type-operators/notes.md) | `keyof`; `typeof` in a type position; indexed access types (`T["id"]`); the `satisfies` operator | `nameof`, loosely |
| 11 | [Utility types](01-typescript/11-utility-types/notes.md) | `Partial`, `Required`, `Readonly`, `Pick`, `Omit`, `Record`, `Exclude`, `Extract`, `NonNullable`, `ReturnType`, `Parameters`, `Awaited` | Writing each DTO variant by hand |
| 12 | [Mapped, conditional and template literal types](01-typescript/12-mapped-conditional-template-types/notes.md) | Mapped types and their modifiers; key remapping with `as`; conditional types and `infer`; distributive conditionals; template literal types | No direct equivalent |
| 13 | [Modules and declaration files](01-typescript/13-modules-and-declaration-files/notes.md) | ES modules in TypeScript; `import type`; module resolution (`bundler`, `nodenext`); `.d.ts` files; `@types/*` packages; `declare` and global augmentation. Builds on [JavaScript modules](../Phase3-FrontEnd/03-javascript/15-modules/notes.md) | `.d.ts` ≈ reference assemblies: types without code |
| 14 | [Async code and resource management](01-typescript/14-async-and-resource-management/notes.md) | Typing promises and `async` functions; `Promise<T>` and `Awaited<T>`; typing `fetch` responses; `unknown` in `catch`; `using` and `await using`. Builds on [async/await and fetch](../Phase3-FrontEnd/03-javascript/18-async-await-and-fetch/notes.md) | `Task<T>`; `using` / `await using` declarations |
| 15 | [Decorators](01-typescript/15-decorators/notes.md) | Standard (TC39) decorators vs the older `experimentalDecorators`; class, method, field and accessor decorators; how Angular's compiler reads its decorators at build time | Attributes, except that decorators are functions that run code |
| 16 | [tsconfig and strict mode](01-typescript/16-tsconfig-and-strict-mode/notes.md) | The `strict` family (`strictNullChecks`, `noImplicitAny`, ...); `noUncheckedIndexedAccess`; `exactOptionalPropertyTypes`; `target`, `lib` and `module`; `paths`; project references; `skipLibCheck` | `<Nullable>enable</Nullable>`, `TreatWarningsAsErrors` |
| 17 | [Runtime validation and API contracts](01-typescript/17-runtime-validation-and-api-contracts/notes.md) | Why types can't check data at runtime; validating API JSON with a schema library (Zod, Valibot); generating TypeScript types from the ASP.NET Core OpenAPI document; keeping them in sync with C# DTOs | Model binding + FluentValidation; NSwag |
| 18 | [TypeScript for C# developers: pitfalls](01-typescript/18-typescript-for-csharp-developers/notes.md) | Structural vs nominal typing; no runtime types or reflection; `null` vs `undefined`; one `number` type; `==` vs `===`; `this`; overloads; compile-time-only `private` | Summary of the differences above |

## Angular

Modern Angular (v20 and later: standalone components, signals, built-in control flow, zoneless change detection), from the first component to deploying next to an ASP.NET Core API.

### Fundamentals

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 01 | [Angular overview, CLI and project structure](02-angular/01-overview-cli-and-project-structure/notes.md) | What Angular is (a full framework, not a library); Angular vs React vs Blazor; `ng new`, `ng serve`, `ng build`, `ng generate`; project layout and `angular.json`; how the app boots (`main.ts`, `bootstrapApplication`, `app.config.ts`) | `dotnet new`; `Program.cs` as the composition root |
| 02 | [Components](02-angular/02-components/notes.md) | `@Component` (`selector`, `template`, `styles`); standalone components and `imports`; the component tree; view encapsulation and `:host` | Razor components |
| 03 | [Templates and data binding](02-angular/03-templates-and-data-binding/notes.md) | Interpolation; property, attribute, class and style binding; event binding; two-way binding; template reference variables; `@let` | Razor syntax and `@bind` |
| 04 | [Built-in control flow](02-angular/04-control-flow/notes.md) | `@if`/`@else`; `@for` with `track` and `@empty`; `@switch`; migrating from `*ngIf` and `*ngFor` | Razor `@if` and `@foreach` |
| 05 | [Component inputs and outputs](02-angular/05-inputs-and-outputs/notes.md) | `input()`, `input.required()`, `output()`, `model()`; input transforms; the older `@Input`/`@Output` decorators | Blazor `[Parameter]` and `EventCallback` |
| 06 | [Signals](02-angular/06-signals/notes.md) | `signal`, `computed`, `effect`, `linkedSignal`, `untracked`; how signals drive change detection; signals vs RxJS | `INotifyPropertyChanged` in WPF MVVM |
| 07 | [Lifecycle hooks and view queries](02-angular/07-lifecycle-and-view-queries/notes.md) | `ngOnInit`, `ngOnChanges`, `ngOnDestroy`, `ngAfterViewInit`; `DestroyRef`; `afterNextRender` and `afterRenderEffect`; `viewChild`, `viewChildren`, `contentChild` | Blazor `OnInitializedAsync`; `IDisposable` |
| 08 | [Content projection and templates](02-angular/08-content-projection-and-templates/notes.md) | `<ng-content>` and multi-slot projection; `ng-template` and `ngTemplateOutlet`; creating components dynamically | Blazor `RenderFragment` / `ChildContent` |
| 09 | [Directives](02-angular/09-directives/notes.md) | Attribute directives; `host` bindings; `NgClass`/`NgStyle` vs class and style bindings; custom structural directives; host directives | Tag helpers, loosely |
| 10 | [Pipes](02-angular/10-pipes/notes.md) | Built-in pipes (`date`, `currency`, `number`, `json`, `async`); pure vs impure; custom pipes; locale data | Format strings such as `ToString("C")` |
| 11 | [Dependency injection and services](02-angular/11-dependency-injection-and-services/notes.md) | `@Injectable` and `providedIn: 'root'`; `inject()`; providers (`useClass`, `useValue`, `useFactory`, `useExisting`); `InjectionToken`; hierarchical injectors and provider scope | `IServiceCollection`, service lifetimes, `IOptions<T>` |

### RxJS

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 12 | [RxJS fundamentals](02-angular/12-rxjs-fundamentals/notes.md) | Observable, Observer and Subscription; cold vs hot; `Subject`, `BehaviorSubject`, `ReplaySubject`; the `async` pipe | `IObservable<T>` (Rx.NET), `IAsyncEnumerable<T>` |
| 13 | [RxJS operators](02-angular/13-rxjs-operators/notes.md) | `map`, `filter`, `tap`; `switchMap`, `mergeMap`, `concatMap`, `exhaustMap`; `debounceTime`, `distinctUntilChanged`; `combineLatest`, `forkJoin`; `catchError`, `retry`; `shareReplay` | LINQ operators, over values that arrive over time |
| 14 | [Signals and RxJS together](02-angular/14-signals-and-rxjs-interop/notes.md) | `toSignal` and `toObservable`; unsubscribing with `takeUntilDestroyed`; memory leaks; choosing between signals and Observables | `CancellationToken`, `IDisposable` |

### Routing

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 15 | [Routing and lazy loading](02-angular/15-routing-and-lazy-loading/notes.md) | `provideRouter`, `RouterOutlet`, `routerLink`; route and query parameters; `withComponentInputBinding`; child routes; lazy loading with `loadComponent` and `loadChildren`; redirects and a 404 route | Endpoint routing, `[Route]` attributes |
| 16 | [Route guards and resolvers](02-angular/16-guards-and-resolvers/notes.md) | Functional guards (`CanActivateFn`, `CanMatchFn`, `CanDeactivateFn`); resolvers; redirecting with a `UrlTree`; role-based routes. Guards are for UX only: the API must still check every request | `[Authorize]` policies, which do the real check |

### Forms

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 17 | [Template-driven forms](02-angular/17-template-driven-forms/notes.md) | `FormsModule` and `ngModel`; validation attributes; when they are enough. Builds on [HTML Forms](../Phase3-FrontEnd/01-html/07-forms/notes.md) | — |
| 18 | [Reactive forms](02-angular/18-reactive-forms/notes.md) | `FormControl`, `FormGroup`, `FormArray`, `FormBuilder`; typed forms; built-in, custom, cross-field and async validators; showing errors; custom form controls with `ControlValueAccessor` | FluentValidation, DataAnnotations |
| 19 | [Signal Forms](02-angular/19-signal-forms/notes.md) | The newer signal-based forms API: how it differs from reactive forms, and its stability status in your Angular version | — |

### Working with the ASP.NET Core API

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 20 | [HttpClient](02-angular/20-httpclient/notes.md) | `provideHttpClient` and `withFetch`; typed `get`, `post`, `put`, `delete`; `HttpParams` and headers; `HttpErrorResponse`; uploading files with `FormData` and progress events (builds on [Uploading files](../Phase3-FrontEnd/01-html/07-forms/notes.md#uploading-files)) | `HttpClient`, `IHttpClientFactory` |
| 21 | [Data fetching with signals](02-angular/21-resource-and-httpresource/notes.md) | `resource`, `rxResource`, `httpResource`; loading, error and reload states | — |
| 22 | [HTTP interceptors](02-angular/22-http-interceptors/notes.md) | Functional interceptors (`HttpInterceptorFn`); attaching the access token; correlation IDs; global error and loading handling; retry; interceptor order | The middleware pipeline |
| 23 | [Authentication and authorization](02-angular/23-authentication-and-authorization/notes.md) | JWT access tokens with rotating refresh tokens (what the Phase 2 Task API issues); cookie auth with a BFF; OIDC with PKCE; where to keep tokens; refreshing on 401; role-based UI; CSRF with cookies ([CSRF protection for cookie-based SPAs](../Phase2-ASP.NetAndBackend/ASP.Net%20Core/CSRF%20Protection%20for%20Cookie-Based%20SPA%20in%20ASP.NET%20Core.md)) | `AuthController`, `[Authorize(Roles = ...)]` |
| 24 | [Dev proxy, CORS and configuration](02-angular/24-dev-proxy-cors-and-configuration/notes.md) | The dev-server proxy (`proxy.conf.json`); CORS in ASP.NET Core ([CORS notes](../Phase2-ASP.NetAndBackend/ASP.Net%20Core/cors-notes.md)); build-time environments vs a runtime `config.json` | `appsettings.{Environment}.json` |
| 25 | [Real-time updates with SignalR](02-angular/25-signalr-real-time/notes.md) | `@microsoft/signalr`; connection lifecycle and automatic reconnect; sending the access token; hub events as signals or Observables | SignalR hubs |
| 26 | [OpenAPI-generated clients](02-angular/26-openapi-generated-clients/notes.md) | The ASP.NET Core OpenAPI document; generating typed services and DTOs (openapi-generator, NSwag, Kiota); regenerating from a build script | Swagger, NSwag |

### State, UI and UX

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 27 | [State management](02-angular/27-state-management/notes.md) | Signal-based services first; NgRx SignalStore; NgRx Store (actions, reducers, effects, selectors); when you don't need a store | Singleton services that hold state |
| 28 | [Styling, theming and UI libraries](02-angular/28-styling-theming-and-ui-libraries/notes.md) | Component styles vs global styles; SCSS; CSS custom properties for themes and dark mode; Angular Material and the CDK; PrimeNG; Tailwind CSS | — |
| 29 | [Accessibility](02-angular/29-accessibility/notes.md) | Focus management on route changes; CDK `FocusTrap` and `LiveAnnouncer`; accessible forms and error messages. Builds on [Web accessibility](../Phase3-FrontEnd/01-html/11-accessibility/notes.md) | — |
| 30 | [Internationalization](02-angular/30-internationalization/notes.md) | `@angular/localize` (build-time) vs runtime libraries (Transloco, ngx-translate); locale data for pipes; right-to-left layouts | `IStringLocalizer`, `.resx` files |

### Quality

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 31 | [Error handling and debugging](02-angular/31-error-handling-and-debugging/notes.md) | Global `ErrorHandler`; mapping the API's `ProblemDetails` and validation errors onto the UI; Angular DevTools; common `NGxxxx` error codes | `GlobalExceptionMiddleware`, `ProblemDetails` |
| 32 | [Unit and component testing](02-angular/32-unit-and-component-testing/notes.md) | `TestBed`; testing components, services, signals and pipes; `provideHttpClientTesting`; mocking through DI; component harnesses; Vitest (and Karma/Jasmine in older projects) | xUnit, `WebApplicationFactory` |
| 33 | [End-to-end testing](02-angular/33-end-to-end-testing/notes.md) | Playwright against the Angular app and the real API; test data and login setup | Integration tests |
| 34 | [Linting, formatting and strict templates](02-angular/34-linting-formatting-strict-templates/notes.md) | angular-eslint; Prettier; `strictTemplates` and type-checked templates | Roslyn analyzers, `TreatWarningsAsErrors` |

### Performance and rendering

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 35 | [Change detection and zoneless Angular](02-angular/35-change-detection-and-zoneless/notes.md) | How change detection works; Zone.js; `OnPush`; zoneless change detection and why signals make it possible; the `NG0100` "expression changed after it was checked" error | — |
| 36 | [Performance optimization](02-angular/36-performance-optimization/notes.md) | `@defer` blocks; lazy routes; bundle budgets and analysis; `NgOptimizedImage`; virtual scrolling; correct `track` expressions; Core Web Vitals. Builds on [Web performance](../Phase3-FrontEnd/04-browser-platform/05-web-performance/notes.md) | — |
| 37 | [SSR, hydration and prerendering](02-angular/37-ssr-hydration-prerendering/notes.md) | `@angular/ssr`; hydration and incremental hydration; `TransferState`; prerendering; when an app needs SSR, and why it then needs Node in production | Server-rendered Razor Pages |
| 38 | [PWA and service workers](02-angular/38-pwa-and-service-workers/notes.md) | `@angular/pwa`; caching strategies; offline support; prompting users to update | — |

### Architecture and delivery

| # | Topic | What it covers | C# / .NET parallel |
| --- | --- | --- | --- |
| 39 | [Security](02-angular/39-security/notes.md) | Built-in sanitization and `DomSanitizer`; why `bypassSecurityTrust*` is a warning sign; XSS; CSP with Angular; `HttpClient`'s XSRF support; token storage. Builds on [Front-end security](../Phase3-FrontEnd/04-browser-platform/04-security-xss-csrf-csp/notes.md) | Antiforgery, security-header middleware |
| 40 | [Architecture for large apps](02-angular/40-architecture-for-large-apps/notes.md) | Feature folders, `core` and `shared`; smart vs presentational components; facades; module boundaries; monorepos with Nx; micro-frontends (Module Federation, Native Federation) and when to avoid them | Clean Architecture layers |
| 41 | [Building and deploying with ASP.NET Core](02-angular/41-building-and-deploying-with-aspnet-core/notes.md) | `ng build` output and budgets; serving `dist/` from `wwwroot` with `MapFallbackToFile`; nginx in Docker; Docker Compose with the API; a CI pipeline | `dotnet publish`, Docker |
| 42 | [Upgrading Angular](02-angular/42-upgrading-angular/notes.md) | Release cadence and LTS; `ng update`; migration schematics (standalone, control flow, signal inputs); third-party libraries that lag behind | Moving between .NET LTS versions |

## Projects

Builds that apply the topics above to the APIs from Phase 2.

| # | Project | What it covers |
| --- | --- | --- |
| 01 | [Typed API client in TypeScript](03-projects/01-typed-api-client/notes.md) | After the TypeScript section: a small TypeScript program with interfaces and generics that calls the Task API with `fetch` and validates the JSON it gets back |
| 02 | [Angular client for the Task Management API](03-projects/02-task-api-angular-client/notes.md) | Login and register against `api/auth`; an interceptor that attaches the access token, refreshes it on 401 and sends the `X-ClientId` header the API's rate limiter uses; a task list; a create/edit form that shows the API's validation errors next to each field; an admin-only area. Backend: [Task Management System API](../Phase2-ASP.NetAndBackend/ASP.Net%20Core/Examples/Task_Management_System_API/ProjectRelatedStuff.md) |
| 03 | [Ops Console](03-projects/03-ops-console/notes.md) | The roadmap's capstone: a product catalogue admin app with server-side paging, live stock updates through SignalR, Redis caching and Docker Compose |

## Interview

Round-specific preparation, like Phase 3's Interview section.

| # | Topic | What it covers |
| --- | --- | --- |
| 01 | [TypeScript type challenges](04-interview/01-typescript-type-challenges/notes.md) | Implementing `Partial`, `Pick`, `DeepReadonly` and similar types yourself; predicting compiler errors and narrowed types |
| 02 | [Angular machine coding round](04-interview/02-angular-machine-coding/notes.md) | Typeahead search with `switchMap`, a sortable paged table, a form built from JSON, infinite scroll, a modal service |
| 03 | [Angular front-end system design](04-interview/03-angular-system-design/notes.md) | Designing an admin or dashboard app: structure, state, auth, real-time updates, performance and testing |

66 notes and 1004 interview questions in total: 18 TypeScript topics, 42 Angular topics, 3 projects and 3 interview rounds.
