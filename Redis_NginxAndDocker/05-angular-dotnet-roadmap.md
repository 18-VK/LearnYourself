# Angular + .NET Full-Stack Roadmap (for an existing .NET backend developer)

> Same four-track format as the other roadmaps: **Prerequisites → Beginner → Intermediate → Advanced**
> plus **Must-Have**. Written for someone who already builds ASP.NET Core APIs and wants to own the
> frontend with Angular. Assumes modern Angular (v20+ : standalone components, signals, new control
> flow, zoneless, Vitest), not the NgModule-era tutorials that still dominate YouTube.
>
> Backend topics (EF Core, Redis, auth server setup) are referenced, not taught. See
> [02-redis-dotnet-guide.md](02-redis-dotnet-guide.md) for the caching side.

---

## How to use this roadmap

| Track | Goal | Typical time (part-time, evenings) |
|---|---|---|
| Prerequisites | Fill the frontend gaps a backend developer usually has | 1–2 weeks |
| Beginner | Build and style a working Angular app that talks to your API | 3–4 weeks |
| Intermediate | Production features: auth, forms, state, SignalR, testing, deployment | 5–6 weeks |
| Advanced | Performance, SSR, architecture at scale, Nx, micro-frontends | 6–8 weeks |
| Must-Have | Non-negotiables for shipping Angular + .NET to production | Ongoing |

Each item: **What**, **Why**, **Practice**. The capstone project runs through all levels.

### Capstone project (build it as you go)
**"Ops Console"**: an internal admin app for a product catalogue.
- .NET 10 Web API with EF Core, Redis caching (from the Redis guide), SignalR hub for live stock updates, JWT/OIDC auth.
- Angular frontend: login, product list with server-side paging/filter/sort, product edit form with validation, live stock badge via SignalR, role-based menu, dark mode, PWA install.
- Dockerized, both sides, with Compose from [03-docker-roadmap.md](03-docker-roadmap.md).

---

## 🧰 Prerequisites

You already know C#, OOP, DI, async/await, HTTP, JSON, and REST from .NET. The table shows what transfers and what you must still learn.

| # | Prerequisite | Transfers from .NET? | What to actually learn | Time |
|---|---|---|---|---|
| 1 | **HTML5 semantics** | No | `header/nav/main/section/form/table`, forms and inputs, accessibility attributes (`aria-*`, `label for`), the DOM tree | 2 days |
| 2 | **CSS fundamentals** | No | Box model, Flexbox, Grid, responsive units (`rem`, `%`, `vw`), media queries, CSS variables, specificity. You do not need to be a designer; you need to lay out a page without fighting it | 4–5 days |
| 3 | **Modern JavaScript (ES2020+)** | Partially (syntax is C-like) | `let/const`, arrow functions, destructuring, spread, template literals, modules (`import/export`), `Promise`, `async/await`, array methods (`map/filter/reduce/find`), optional chaining, `fetch`, the event loop and why JS is single-threaded, `this` pitfalls, truthy/falsy, `===` | 4–5 days |
| 4 | **TypeScript** | Strongly (closest thing to C# on the frontend) | Type annotations, interfaces vs type aliases, union and literal types, generics, `unknown` vs `any`, enums (prefer union types), utility types (`Partial`, `Pick`, `Record`), type narrowing, `strict` mode, decorators (Angular uses them), `tsconfig.json`. Think of it as C# with structural typing and no runtime types | 3–4 days |
| 5 | **Node.js and npm** | Like the .NET SDK + NuGet | Install Node LTS (use `nvm-windows` or `fnm` for version switching), `npm install`, `package.json` scripts, `node_modules`, lockfiles, semantic versioning, `npx`. You will not write Node servers, only use the toolchain | 1 day |
| 6 | **Browser DevTools** | Like the VS debugger, but you must learn the UI | Elements, Console, Network (request/response, CORS errors, preflight), Sources (breakpoints in TS via source maps), Application (storage, service workers), Performance | 1 day |
| 7 | **HTTP from the client side** | Mostly yes | CORS (why your API rejects the browser), preflight `OPTIONS`, cookies vs bearer tokens, `SameSite`, caching headers, status codes as the browser sees them | 1 day |
| 8 | **Git and a terminal** | Yes | Branching, PRs, `.gitignore` for `node_modules`/`dist`. PowerShell or Git Bash is fine | 0 |
| 9 | **Reactive thinking (Observables)** | Partially (`IObservable`/Rx.NET if you have used it, otherwise `IAsyncEnumerable`) | Streams of values over time, subscribe/unsubscribe, operators. RxJS is taught inside the roadmap; just know the concept exists | 0 |
| 10 | **An editor set up for frontend** | Yes (VS Code or Rider/VS 2026) | VS Code with Angular Language Service, ESLint, Prettier, Error Lens extensions. Rider and Visual Studio 2026 also support Angular well | 0.5 day |

**Prerequisite checkpoint:** you can hand-write a responsive HTML/CSS page, write a small TypeScript program with interfaces and generics that calls `fetch` against your .NET API, debug a CORS error in DevTools, and run npm scripts.

Recommended free material for the gaps:
- MDN Web Docs for HTML/CSS/JS reference: https://developer.mozilla.org/
- TypeScript Handbook (read it fully, it is short): https://www.typescriptlang.org/docs/handbook/intro.html
- Flexbox Froggy / Grid Garden (interactive CSS games): https://flexboxfroggy.com/ , https://cssgridgarden.com/
- "JavaScript for C# developers" articles: search for the differences in equality, `this`, closures, prototypes

### Why Node.js and npm are needed (even with an ASP.NET Core backend)

The browser can't run Angular source code directly, and the tools that turn it into something the browser can run are JavaScript programs. **Node.js runs those tools, and npm downloads them.** The production server needs neither, unless you use server-side rendering.

**Why Angular needs a build step.** A plain HTML/CSS/JS page needs no build: open `index.html` and the browser already understands it. Angular source is different:

- It is written in **TypeScript**, which browsers can't run.
- It uses **decorators** (`@Component`) and **template syntax** (`@if`, `[prop]`, `(click)`) that only the Angular compiler understands.
- It is split across hundreds of files and imports packages such as `@angular/core` and `rxjs`.

Something has to compile the TypeScript, compile the templates, bundle everything and minify it into plain `.js`, `.css` and `index.html`. Those compilers and bundlers (the TypeScript compiler, the Angular compiler, esbuild) are written in JavaScript, and **Node.js** is what runs JavaScript outside a browser.

| Tool | Job | .NET equivalent |
|---|---|---|
| **Node.js** | Runs JavaScript tools on your machine | The .NET SDK / runtime that runs `dotnet build` |
| **npm** | Downloads packages and runs scripts | NuGet + `dotnet` CLI commands |
| `package.json` | Lists the dependencies and scripts | `<PackageReference>` in `.csproj` |
| `package-lock.json` | Pins the exact versions | `packages.lock.json` |
| `node_modules/` | The downloaded packages, stored per project | The NuGet packages folder |
| `ng build` | Compiles the app into `dist/` | `dotnet publish` |
| `ng serve` | Dev server on `localhost:4200` that rebuilds and reloads on save | `dotnet watch` |

Angular itself (`@angular/core`, `@angular/router`, ...), RxJS, Angular Material, ESLint, Prettier, Vitest and Playwright all come from npm, and all of them run on Node.

#### Where Node is needed, and where it isn't

```text
Your machine (development)              Production server
───────────────────────────             ─────────────────────────────
Node + npm  →  ng build  →  dist/   →   ASP.NET Core serves dist/ from wwwroot
                            index.html  (or nginx / static hosting)
                            main-XYZ.js
                            styles.css   No Node here: just static files
```

After `ng build`, the output is static files. ASP.NET Core can serve them with `UseStaticFiles()` and `MapFallbackToFile("index.html")` (hosting option 1 in Intermediate §11). The browser downloads them, runs them, and the app calls the API with `HttpClient`. So the running Angular app does **not** need Node: the end user's browser runs the compiled JavaScript, and users never install anything. Node is needed only where the app is **built**: on the developer's machine and on the CI build agent.

**The exception is Angular SSR** (server-side rendering, `@angular/ssr`, Advanced §2). With SSR, the server renders the HTML for each request, so production needs a Node process running next to the ASP.NET API. Internal and admin apps usually don't use SSR.

**What to learn.** You won't write Node code, only use it as tooling, so this is about a day (prerequisite 5): installing Node LTS, `npm install` vs `npm ci`, what `package.json` and its `scripts` section are for, why `node_modules` goes in `.gitignore`, and `npx`.

---

## 🟢 Beginner

### 1. Angular mental model
- **What:** Components (class + template + styles), templates with bindings, dependency injection (Angular has a hierarchical DI container like .NET's), services, the CLI, how the app boots (`bootstrapApplication`), standalone components as the default (no `NgModule`).
- **Why:** The DI and class-based structure is why Angular feels natural to .NET developers.
- **Practice:** Map each Angular concept to its .NET counterpart in a table: component ↔ Razor component/View, service ↔ scoped/singleton service, `inject()` ↔ constructor injection, `@Input` ↔ parameter, router ↔ endpoint routing.

### 2. Angular CLI and project setup
- **What:** `npm i -g @angular/cli`, `ng new ops-console --style=scss --ssr=false`, `ng serve`, `ng generate component|service|guard|interceptor`, project layout, `angular.json`, environments, strict mode, ESLint + Prettier.
- **Why:** The CLI generates everything correctly; learn to lean on it.
- **Practice:** Create the project, run it, generate a `ProductListComponent` and a `ProductService`.

### 3. Components, templates, and the new control flow
- **What:** Interpolation `{{ }}`, property binding `[prop]`, event binding `(click)`, two-way `[(ngModel)]`, `@if / @else`, `@for (item of items; track item.id)`, `@switch`, `@let`, template reference variables, component inputs/outputs with `input()` / `output()` (signal-based), `model()` for two-way.
- **Why:** This is 60% of daily Angular work.
- **Practice:** Render a hard-coded product array as a table with an "out of stock" badge via `@if`, and a child `ProductRowComponent` that emits a `select` output.

### 4. Signals (the modern reactivity model)
- **What:** `signal()`, `computed()`, `effect()`, `linkedSignal()`, `untracked()`, signal inputs, `viewChild()` / `contentChild()` as signals, when to use signals vs RxJS.
- **Why:** Signals are now the primary state primitive; zoneless Angular depends on them. Learn them first, RxJS second.
- **Practice:** A cart component where `total` is a `computed` of `items`, and an `effect` logs changes.

### 5. Services, DI, and `inject()`
- **What:** `@Injectable({ providedIn: 'root' })`, `inject()` function vs constructor injection, provider scopes (root, route, component), `InjectionToken` for config, environment providers in `app.config.ts`.
- **Why:** Same ideas as `IServiceCollection`, different syntax.
- **Practice:** An `ApiConfig` injection token holding the API base URL, provided from `environment.ts`.

### 6. HttpClient and talking to your .NET API
- **What:** `provideHttpClient()`, `HttpClient.get/post/put/delete<T>()`, typed responses, `HttpParams`, error handling, `httpResource()` / `resource()` for signal-based data fetching, converting Observables to signals with `toSignal()`.
- **Why:** The bridge to your backend. Also where CORS bites you.
- **Practice:** Add `builder.Services.AddCors(...)` to the .NET API for `http://localhost:4200`; load `/api/products` into a signal and render it. Deliberately break CORS and read the DevTools error.

### 7. Routing
- **What:** `provideRouter(routes)`, `RouterOutlet`, `routerLink`, route parameters, `withComponentInputBinding()` (route params as inputs), lazy loading with `loadComponent`, child routes, `ActivatedRoute`, programmatic navigation, 404 route.
- **Why:** Multi-page apps and lazy loading for performance.
- **Practice:** Routes for `/products`, `/products/:id`, `/login`, with a lazy-loaded admin area.

### 8. Pipes and basic formatting
- **What:** Built-in pipes (`date`, `currency`, `number`, `json`, `async`), custom pure pipes, locale registration.
- **Why:** Display formatting without cluttering components.
- **Practice:** Format prices in INR and dates in the user's locale; write a `truncate` pipe.

### 9. Styling: SCSS, component encapsulation, and a UI library
- **What:** View encapsulation (styles scoped per component), global styles, SCSS variables and mixins, `:host`, CSS custom properties for theming. Pick one UI library: **Angular Material** (official, Material 3, strong a11y) or **PrimeNG** (richer data tables, common in Indian enterprise). Optional: Tailwind CSS for utilities.
- **Why:** Backend developers lose the most time on styling. A component library removes 80% of that.
- **Practice:** Add Angular Material; build the product table with `MatTable`, paginator, sort header; add a toolbar and side nav.

### 10. Debugging and the Angular DevTools extension
- **What:** Angular DevTools (component tree, signals, profiler), source-map breakpoints, `console.table`, common error messages (`NG0100` expression changed, `NG0201` no provider, `NG8001` unknown element).
- **Why:** Reading Angular errors is a skill.
- **Practice:** Trigger `NG0201` by forgetting a provider; fix it.

### Beginner checkpoint
Ops Console lists products from your .NET API with Material table, paging on the client, routing to a detail page, and a consistent layout. You can read Angular error codes and fix CORS.

---

## 🟡 Intermediate

### 1. RxJS where it still matters
- **What:** `Observable`, `Subject`/`BehaviorSubject`, operators (`map`, `switchMap`, `debounceTime`, `distinctUntilChanged`, `catchError`, `retry`, `takeUntilDestroyed`), hot vs cold, unsubscribe hygiene, `toSignal()`/`toObservable()` interop, when signals are enough.
- **Why:** HTTP, router events, SignalR streams, and typeahead search are naturally Observable-shaped.
- **Practice:** Typeahead product search: `debounceTime(300)` → `distinctUntilChanged()` → `switchMap(api.search)`, cancel in-flight requests.

### 2. Forms: Reactive Forms (and Signal Forms)
- **What:** `FormGroup`, `FormControl`, `FormArray`, typed forms, validators (built-in and custom), async validators (e.g. "SKU already exists" calling the API), `valueChanges`, error display patterns, `FormBuilder`. Then learn **Signal Forms**, the newer signal-based API (experimental in v21, stable since v22); learn Reactive Forms first because every existing codebase has them.
- **Why:** Admin apps are forms. Mirrors FluentValidation/DataAnnotations thinking.
- **Practice:** Product edit form with nested `FormArray` for variants, custom validator, async SKU validator, and server-side `ValidationProblemDetails` (RFC 9457) mapped back onto form controls.

### 3. Authentication and authorization with a .NET backend
- **What:** Three common patterns:
  1. **OIDC/OAuth2 with an identity provider** (Microsoft Entra ID via `@azure/msal-angular`, Keycloak/Duende/Auth0 via `angular-auth-oidc-client`), Authorization Code + PKCE, silent refresh. Preferred for enterprise.
  2. **Cookie auth with BFF** (Backend-for-Frontend): Angular never sees tokens, .NET holds them, same-site cookies, antiforgery. Most secure for same-domain apps.
  3. **JWT bearer from ASP.NET Core Identity** (`MapIdentityApi` or custom endpoints) with refresh tokens stored in memory, not `localStorage`.
  Plus: `HttpInterceptorFn` to attach tokens, functional route guards (`CanActivateFn`), role/claim-based UI (`@if (auth.hasRole('Admin'))`), 401 handling and redirect, logout everywhere (see Redis guide §14).
- **Why:** The single most security-sensitive piece of the stack and the most common interview topic.
- **Practice:** Implement pattern 1 with Entra ID or Keycloak in Docker, or pattern 3 against your API. Protect `/admin` with a guard and the API with `[Authorize(Roles = "Admin")]`.

### 4. Interceptors and cross-cutting concerns
- **What:** Functional interceptors (`HttpInterceptorFn`) for auth header, correlation ID, global error toasts, loading indicator, retry with backoff, API base URL rewriting, caching GET responses in-memory.
- **Why:** Same idea as ASP.NET Core middleware, on the client side.
- **Practice:** Interceptor chain: correlation ID → auth → error handler. Verify the correlation ID appears in your .NET structured logs.

### 5. Error handling, logging, and user feedback
- **What:** Global `ErrorHandler`, mapping `ProblemDetails` from .NET to user messages, snackbars/toasts, retry UX, offline detection, client-side logging to the API or to Application Insights / Sentry.
- **Why:** Production apps fail gracefully and tell you why.
- **Practice:** Return `ProblemDetails` from the API on validation and server errors; display them consistently.

### 6. State management
- **What:** Start with **signal-based services** (a service holding `signal`s and `computed`s is enough for most apps). Scale to **NgRx SignalStore** or NgRx Store when you have shared, complex, cross-feature state. Know when you do not need a store.
- **Why:** Over-engineering state is the classic Angular mistake; under-engineering leads to prop drilling and duplicated fetches.
- **Practice:** Cart and current-user state as signal services. Convert the product list to NgRx SignalStore with `withEntities` and `rxMethod` for loading.

### 7. Server-side paging, sorting, filtering with the API
- **What:** Query-string contracts (`?page=2&size=25&sort=name,desc&filter=...`), a paged response envelope (`items`, `totalCount`), Material table `MatPaginator` + `MatSort` driving server calls, debounced filters, URL state sync (filters in query params so links are shareable).
- **Why:** Real datasets do not fit in the browser. Also the point where your Redis cache earns its keep on the API.
- **Practice:** Implement `GET /api/products?page=&size=&sort=&q=` in .NET with EF Core and HybridCache; drive it from the Material table; keep state in the URL.

### 8. Real-time with SignalR
- **What:** `@microsoft/signalr` client, `HubConnectionBuilder`, automatic reconnect, auth on the hub connection (access token factory), wrapping hub events as Observables or signals, groups, the Redis backplane on the server (Redis guide §15).
- **Why:** Live dashboards and notifications; a natural .NET strength.
- **Practice:** `StockHub` pushes `StockChanged(sku, qty)`; the product list updates a badge live; run two API instances behind the Redis backplane and prove both push.

### 9. OpenAPI-driven client generation
- **What:** .NET 10 built-in OpenAPI document (`AddOpenApi()`), Scalar/Swagger UI, generating a typed Angular client with **openapi-generator** (`typescript-angular`), **NSwag**, or **Kiota**; wiring generation into `npm run gen:api`; keeping DTOs in sync.
- **Why:** Eliminates hand-written DTO drift between C# and TypeScript.
- **Practice:** Generate the client, delete your hand-written `ProductService` HTTP code, commit the generation script.

### 10. Testing
- **What:** Unit tests with **Vitest** (default runner in Angular 21+; Karma is deprecated), `TestBed`, component harnesses (Material CDK harnesses), testing signals and HttpClient with `provideHttpClientTesting()`, mocking services. E2E with **Playwright** against the real API + Redis in Docker Compose.
- **Why:** The same discipline you apply with xUnit; Angular's TestBed is its WebApplicationFactory.
- **Practice:** Unit test the product form validators and the typeahead; a Playwright test that logs in, edits a product, and sees the live stock badge update.

### 11. Build, environments, and deployment with .NET
- **What:** `ng build` (esbuild/Vite-based), budgets, `environment.*.ts` and `fileReplacements`, runtime config (fetch `config.json` at startup so one build serves all environments). Hosting options:
  1. Serve from ASP.NET Core `wwwroot` with `MapFallbackToFile("index.html")` (single deployable, simplest).
  2. Separate static hosting (Azure Static Web Apps, nginx container, S3 + CloudFront) with the API on its own domain (needs CORS and careful auth cookies).
  Dev-time: Angular dev server proxy (`proxy.conf.json`) to avoid CORS locally; Visual Studio "ASP.NET Core with Angular" JavaScript project template; `.NET Aspire` `AddJavaScriptApp` / `AddNpmApp` to run both together.
- **Why:** Ship something.
- **Practice:** Option 1 first; then option 2 with an nginx Dockerfile for Angular and Compose with the API and Redis.

### 12. Accessibility and internationalization
- **What:** Keyboard navigation, focus management, ARIA via Material/CDK, colour contrast, `@angular/localize` or Transloco/ngx-translate for runtime i18n, locale data for `date`/`currency` pipes, RTL awareness.
- **Why:** Enterprise and government clients require WCAG; Indian products often need multiple languages.
- **Practice:** Run Lighthouse accessibility audit to 95+; add Hindi as a second language with Transloco.

### 13. Security on the client
- **What:** XSS and Angular's sanitization (`DomSanitizer`, `bypassSecurityTrust*` is a smell), CSP headers from .NET, CSRF strategy per auth pattern, never store tokens in `localStorage` when avoidable, dependency auditing (`npm audit`), Subresource integrity, clickjacking headers.
- **Why:** The frontend is attacker-facing.
- **Practice:** Add a strict CSP in the .NET middleware and fix everything it breaks.

### Intermediate checkpoint
Ops Console has real auth, server-driven table, validated forms with server error mapping, live SignalR updates, generated API client, unit and E2E tests, and runs in Docker Compose with the API and Redis.

---

## 🔴 Advanced

### 1. Change detection, zoneless, and performance
- **What:** How Angular change detection works, `OnPush` (the default for components since v22), zoneless mode (`provideZonelessChangeDetection()`, stable since v20.2), why signals make zoneless possible, `@defer` blocks for lazy rendering, `trackBy`/`track` correctness, virtual scrolling (CDK), image optimization (`NgOptimizedImage`), bundle analysis (`source-map-explorer`), Core Web Vitals.
- **Why:** Enterprise tables with thousands of rows and dashboards expose slow apps.
- **Practice:** Go zoneless; use `@defer (on viewport)` for below-the-fold widgets; get Lighthouse performance to 90+.

### 2. Server-side rendering and hydration
- **What:** Angular SSR (`ng add @angular/ssr`), full and incremental hydration, prerendering, `TransferState`, when SSR matters (public pages, SEO) and when it does not (internal admin apps), hosting the Node SSR server vs .NET.
- **Why:** Public-facing Angular needs it; internal apps usually do not. Know how to decide.
- **Practice:** Add SSR to a public product page; measure first paint before and after.

### 3. Architecture for large apps
- **What:** Feature-based folder structure, smart vs presentational components, facades, barrel files and their pitfalls, strict module boundaries with ESLint rules, shared UI kit, domain-driven slicing that mirrors your .NET bounded contexts.
- **Why:** Angular apps rot into giant shared folders without rules.
- **Practice:** Reorganize Ops Console into `features/`, `core/`, `shared/`; enforce boundaries with `eslint-plugin-boundaries`.

### 4. Monorepos with Nx
- **What:** Nx workspace with Angular apps and libraries, affected builds and tests, caching, generators, optionally .NET projects in the same repo with `@nx-dotnet`.
- **Why:** Multiple Angular apps sharing libraries, plus CI speed.
- **Practice:** Move Ops Console into Nx with `ui`, `data-access`, `feature-products` libs.

### 5. Micro-frontends and Module Federation
- **What:** Native Federation / Module Federation, shell and remotes, shared dependencies, independent deployment, when the complexity is justified (multiple teams) and when it is not.
- **Why:** Large enterprises (banks, telcos) ask for this; most apps should not do it.
- **Practice:** Split the admin area into a remote loaded by a shell. Then write down why you would avoid it on a one-team project.

### 6. Advanced forms and dynamic UI
- **What:** Dynamic forms from JSON schema (metadata from the .NET API), custom `ControlValueAccessor` components, cross-field validation, large-form performance, Signal Forms migration path.
- **Why:** Configurable enterprise screens.
- **Practice:** A form renderer that builds a product form from a schema endpoint.

### 7. PWA and offline
- **What:** `@angular/pwa`, service worker, app shell, caching strategies, background sync for queued writes, install prompt, push notifications.
- **Why:** Field and warehouse apps lose connectivity.
- **Practice:** Make Ops Console installable; cache the product list; queue stock adjustments offline and replay on reconnect.

### 8. Advanced RxJS and data flow
- **What:** Higher-order mapping (`mergeMap`/`concatMap`/`exhaustMap` semantics), custom operators, multicasting (`share`, `shareReplay`), backpressure concepts, marble testing, combining SignalR streams with HTTP snapshots consistently.
- **Why:** Correctness in real-time UIs.
- **Practice:** Reconcile SignalR deltas with periodic HTTP snapshots without flicker or lost updates.

### 9. CI/CD for the full stack
- **What:** GitHub Actions / Azure Pipelines: lint, unit tests, build with budgets, Playwright against Compose, Docker image build for Angular (nginx) and API, deploy to Azure Container Apps / App Service / Static Web Apps, cache `node_modules` and NuGet, preview environments per PR.
- **Why:** Automate what you have been doing by hand.
- **Practice:** A pipeline that fails on bundle budget or Lighthouse regression.

### 10. Observability for the frontend
- **What:** Application Insights JS SDK or OpenTelemetry web SDK, correlation of browser traces with .NET server traces (W3C `traceparent`), real-user monitoring, error tracking (Sentry), feature flags (Azure App Configuration / OpenFeature).
- **Why:** You already trace the API; trace the click that caused the request.
- **Practice:** One trace from a button click through the API to Redis and SQL.

### 11. Upgrades and migrations
- **What:** `ng update` cadence (one major every 12 months since v22, every 6 months before that; each major is supported for about 24 months: 12 months active, then 12 months LTS with only critical and security fixes), migration schematics (NgModule → standalone, `*ngIf` → `@if`, decorators → signal inputs, zone → zoneless), reading the Angular update guide, dealing with third-party library lag.
- **Why:** Enterprise Angular codebases are frequently 2–4 versions behind; migrating them is paid work.
- **Practice:** Clone an older Angular 15 sample and bring it to the current version with the schematics.

### 12. Blazor awareness (for .NET shops)
- **What:** What Blazor Server/WebAssembly/United offer, when a .NET-only team should pick it over Angular, interop boundaries, hosting Angular and Blazor side by side.
- **Why:** Your stakeholders will ask. Have a reasoned answer.
- **Practice:** One-page decision memo: Angular vs Blazor for Ops Console.

### Advanced checkpoint
You can make an Angular app fast and zoneless, decide on SSR rationally, structure a large codebase or monorepo, run full-stack CI/CD, trace requests end to end, and upgrade legacy Angular apps.

---

## ⭐ Must-Have (regardless of level)

| # | Must-have | One-line rule |
|---|---|---|
| 1 | **TypeScript `strict: true` and no `any`** | Treat `any` like `dynamic` in C#: a last resort with a comment. |
| 2 | **Standalone components, signals, new control flow** | Do not write new code with `NgModule`, `*ngIf`, or `@Input()` decorators when the modern equivalent exists. |
| 3 | **Shared contract between C# and TypeScript** | Generate the client from OpenAPI, or at least generate DTOs. Never hand-maintain both sides. |
| 4 | **CORS configured deliberately** | Explicit origins, no `AllowAnyOrigin` with credentials. |
| 5 | **Tokens never in `localStorage` when a BFF or memory + refresh is possible** | XSS turns stored tokens into account takeover. |
| 6 | **Every HTTP call handles errors and loading state** | Interceptor for global cases, component for local ones. |
| 7 | **Unsubscribe or use `takeUntilDestroyed` / `toSignal`** | Leaks are silent until the app slows down. |
| 8 | **`track` on every `@for`** | Wrong track expressions cause re-renders and lost input focus. |
| 9 | **Lazy-load routes by feature** | Initial bundle size is the first thing users feel. |
| 10 | **Server-side paging for any list that can grow** | The browser is not a database. |
| 11 | **Validation on both sides** | Angular validators for UX, .NET validation for truth. Map `ProblemDetails` back to the form. |
| 12 | **Lint + format in CI** | ESLint with `angular-eslint`, Prettier, fail the build on warnings you care about. |
| 13 | **Unit tests for logic, E2E for flows** | Validators, pipes, stores get unit tests; login-to-save gets Playwright. |
| 14 | **Runtime config, one build artifact** | API URL and auth settings from `config.json` or injected env, not baked per environment. |
| 15 | **Accessibility baseline** | Keyboard navigable, labelled inputs, Lighthouse a11y 90+. |
| 16 | **Keep Angular within one major of current** | Schedule `ng update` once a year, a few months after each major release (majors come every 12 months since v22). |
| 17 | **Know your auth pattern and why** | OIDC+PKCE, BFF cookies, or JWT+refresh. Write it down with its threat model. |
| 18 | **Mirror backend boundaries in the frontend structure** | A feature folder per bounded context keeps both sides understandable. |

---

## Suggested resources

- Angular official docs and tutorials (modern, signals-first): https://angular.dev/
- Angular update guide: https://angular.dev/update-guide
- Angular Material: https://material.angular.dev/
- RxJS docs and operator decision tree: https://rxjs.dev/operator-decision-tree
- NgRx SignalStore: https://ngrx.io/guide/signals
- SignalR JavaScript client: https://learn.microsoft.com/aspnet/core/signalr/javascript-client
- MSAL Angular: https://github.com/AzureAD/microsoft-authentication-library-for-js/tree/dev/lib/msal-angular
- angular-auth-oidc-client: https://github.com/damienbod/angular-auth-oidc-client
- BFF pattern for SPAs with .NET (Duende docs, concept applies generally): https://docs.duendesoftware.com/bff/
- OpenAPI in .NET 10: https://learn.microsoft.com/aspnet/core/fundamentals/openapi/
- Vitest in Angular: https://angular.dev/guide/testing
- Playwright: https://playwright.dev/
- Nx for Angular: https://nx.dev/getting-started/intro
- YouTube: Angular official channel (https://www.youtube.com/@Angular), Joshua Morony (signals and modern Angular), Deborah Kurata (RxJS and signals), Decoded Frontend (advanced Angular), Fireship "Angular in 100 seconds" for a first look

---

## Progress tracker

```
Prerequisites [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10
Beginner      [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10
Intermediate  [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10  [ ] 11  [ ] 12  [ ] 13
Advanced      [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10  [ ] 11  [ ] 12
Must-Have     [ ] 1-18 reviewed and applied
Capstone      [ ] Beginner version  [ ] Intermediate version  [ ] Advanced version
```
