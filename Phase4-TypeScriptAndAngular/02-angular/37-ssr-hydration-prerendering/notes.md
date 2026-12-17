# SSR, Hydration and Prerendering

> Angular · Topic 37 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A normal Angular build is **client-side rendered** (CSR): the server sends an almost empty `index.html`, and the browser downloads the JavaScript, runs it and only then builds the page. Search crawlers and link-preview bots that do not run JavaScript see nothing, and on a slow phone the user stares at a blank screen until the bundle has run. **Server-side rendering** (SSR) runs the same Angular app on a server to produce the full HTML for each request; **prerendering** does it once at build time; **hydration** then lets the browser take over that HTML without rebuilding it. This note covers `@angular/ssr`, render modes per route, hydration and incremental hydration, `TransferState` and the automatic HTTP transfer cache, prerendering, and how to decide whether an app needs SSR at all. The most important consequence for a .NET developer: with SSR, production needs a running Node.js server next to the ASP.NET Core API.

## Rendering modes

| Mode | Who builds the HTML, and when | Server needed at runtime | Good for |
| --- | --- | --- | --- |
| **CSR** (client-side rendering) | The browser, after downloading and running the app | Only a static file server | Apps behind a login: admin tools, dashboards |
| **SSR** (server-side rendering) | A Node.js server, on every request | Yes: Node.js | Public pages with per-request or frequently changing data |
| **Prerendering** (SSG, static site generation) | The build, once per route | No: static files | Public pages that change only when you deploy |
| **Hybrid** | A per-route mix of the three | Yes, if any route uses SSR | Real apps: a prerendered landing page, SSR product pages, a CSR account area |

What the user sees first differs a lot. With CSR, the first paint waits for the JavaScript; with SSR and prerendering the HTML arrives ready to paint, and the JavaScript loads in the background ([From URL to first paint](../../../Phase3-FrontEnd/04-browser-platform/01-rendering-pipeline/notes.md#from-url-to-first-paint)). The page looks finished before it can respond to clicks; that gap is the [hydration cost](../../../Phase3-FrontEnd/04-browser-platform/05-web-performance/notes.md#hydration-cost).

## When an app needs SSR

| Needs SSR or prerendering | Usually does not |
| --- | --- |
| Pages that must be indexed by search engines | Apps behind a login (crawlers cannot log in anyway) |
| Links shared on social media and chat (preview bots read the HTML, not the JavaScript) | Internal admin tools and dashboards |
| Public content where LCP on slow devices matters: catalogues, articles, landing pages | Highly interactive tools where the first screen is a form or a grid |
| | Pages whose content is personal to each user |

The costs are real: a Node.js process to deploy, monitor and scale; code that must run on both server and browser; a slower time to first byte (TTFB), because the server renders before it answers; and new failure modes (data leaking between requests, pages that never finish rendering). The Task API client and the Ops Console from the [projects](../../README.md) are logged-in admin apps: they do not need SSR. **Prerendering** is often enough for the public pages of an app: it gives full HTML with no runtime server.

### Why SSR means Node.js in production

Without SSR, Node.js is only a build tool: `ng build` produces static files, and ASP.NET Core serves them from `wwwroot` with `MapFallbackToFile("index.html")`. The [Angular + .NET roadmap](../../../Redis_NginxAndDocker/05-angular-dotnet-roadmap.md) explains this in "Where Node is needed, and where it isn't". With SSR, rendering a page means *running the Angular app*, which is JavaScript, so every page request needs a Node.js process:

```text
Static build (CSR or prerendered)            SSR
Browser ──► ASP.NET Core                     Browser ──► reverse proxy (nginx, YARP, ...)
            ├─ /api/*  → controllers                     ├─ /api/*  → ASP.NET Core API
            └─ other   → wwwroot/ files                  └─ other   → Node.js: node dist/my-app/server/server.mjs
                         (dist/my-app/browser)                        renders HTML, and calls the API itself
```

The Node.js server is a second deployable service with its own container, health checks, logs, memory limits and scaling. It also calls the API during rendering, so it needs a URL that reaches the API from inside your network. Hosting options (Docker, nginx, Compose) are in [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md).

### Compared with server rendering in .NET

| | Razor Pages / MVC | Blazor Web App (prerendering + interactivity) | Angular SSR + hydration |
| --- | --- | --- | --- |
| Where pages render | In the ASP.NET Core process, in C# | In ASP.NET Core, then the browser or a circuit takes over | In a Node.js process, in TypeScript |
| Same code on server and client? | No: the server renders, client JavaScript is separate | Yes: the same components | Yes: the same components |
| Handing data to the client | Not needed | `PersistentComponentState` | `TransferState` and the HTTP transfer cache |
| Separate runtime in production | No | No | Yes: Node.js |

Blazor's prerendering is the closest .NET parallel: the server renders the components to HTML, the client starts the same components, and persisted state avoids loading the data twice.

## Adding SSR with `@angular/ssr`

```bash
ng new my-app --ssr        # a new project with SSR
ng add @angular/ssr        # add SSR to an existing project
```

| File | Purpose |
| --- | --- |
| `src/server.ts` | The Node.js server: an Express app that serves static files and hands other requests to Angular |
| `src/main.server.ts` | Bootstraps the app on the server |
| `src/app/app.config.server.ts` | Server-only providers, merged with `app.config.ts` |
| `src/app/app.routes.server.ts` | The render mode of each route |

`angular.json` gets `"outputMode": "server"` and an `ssr.entry` pointing at `server.ts`, and `package.json` gets a `serve:ssr:<project>` script. The generated server config:

```ts
// app.config.server.ts (generated)
import { mergeApplicationConfig, ApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';

const serverConfig: ApplicationConfig = {
  providers: [provideServerRendering(withRoutes(serverRoutes))],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
```

The core of the generated `server.ts`:

```ts
import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import express from 'express';
import { join } from 'node:path';

const browserDistFolder = join(import.meta.dirname, '../browser');
const app = express();
const angularApp = new AngularNodeAppEngine();

// Hashed static files straight from dist/<project>/browser
app.use(express.static(browserDistFolder, { maxAge: '1y', index: false, redirect: false }));

// Everything else: render the Angular app for this URL
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
    .catch(next);
});

if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) throw error;
    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

export const reqHandler = createNodeRequestHandler(app); // used by ng serve and the build
```

`ng build` writes two folders, `dist/my-app/browser` (the client files) and `dist/my-app/server`. In production you run `node dist/my-app/server/server.mjs`, which listens on the `PORT` environment variable (default 4000). `ng serve` renders on the server in development too.

### Render mode per route

`app.routes.server.ts` sets how each route is rendered. The generated file prerenders everything (`{ path: '**', renderMode: RenderMode.Prerender }`); a real app mixes modes:

```ts
// app.routes.server.ts
import { inject } from '@angular/core';
import { PrerenderFallback, RenderMode, ServerRoute } from '@angular/ssr';
import { ProductService } from './products/product.service';

export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },          // landing page: built once
  {
    path: 'products/:id',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {                            // runs at build time
      const ids = await inject(ProductService).getIds();    // e.g. ['1', '2', '3']
      return ids.map((id) => ({ id }));                     // → /products/1, /products/2, ...
    },
    fallback: PrerenderFallback.Server,                     // ids added later: render per request
  },
  { path: 'account', renderMode: RenderMode.Client },       // personal: render in the browser
  { path: 'not-found', renderMode: RenderMode.Server, status: 404 },
  { path: '**', renderMode: RenderMode.Server },            // everything else: SSR
];
```

- `RenderMode.Server` renders on every request, `RenderMode.Prerender` at build time, `RenderMode.Client` in the browser (the server sends the empty shell).
- `getPrerenderParams` lists the parameter values to prerender; `fallback` decides what happens to other values (`Server` is the default; `None` means Angular does not handle them).
- `status` and `headers` set the HTTP status code and response headers of server-rendered routes.

## Writing code that runs on the server

On the server there is no `window`, `document`, `navigator`, `location`, `localStorage` or real DOM layout. Code that touches them at startup crashes the render.

```ts
import { Component, afterNextRender, signal } from '@angular/core';

@Component({ selector: 'app-task-filters', template: `<p>View: {{ view() }}</p>` })
export class TaskFilters {
  readonly view = signal('board');

  constructor() {
    // ❌ localStorage.getItem('task-view') here throws during SSR (localStorage is not defined)

    // ✅ afterNextRender callbacks run only in the browser, after the first render
    afterNextRender(() => {
      this.view.set(localStorage.getItem('task-view') ?? 'board');
    });
  }
}
```

| Technique | Use it for |
| --- | --- |
| `afterNextRender` / `afterEveryRender` | DOM measurement, `localStorage`, third-party browser widgets: they are skipped on the server |
| Platform-specific providers | A service with a browser implementation and a server implementation, chosen in `app.config.ts` vs `app.config.server.ts` (the approach angular.dev prefers) |
| `isPlatformBrowser(inject(PLATFORM_ID))` from `@angular/common` | A last-resort runtime check in TypeScript. Never use it with `@if` in a template: the server and client would render different HTML |

The server can also read the incoming request and shape the response, through tokens from `@angular/core`:

```ts
import { Component, REQUEST, RESPONSE_INIT, inject } from '@angular/core';

@Component({ selector: 'app-product-page', template: `...` })
export class ProductPage {
  private request = inject(REQUEST);            // the incoming Request; null in the browser and during prerendering
  private responseInit = inject(RESPONSE_INIT); // status and headers of the response; null outside SSR

  markNotFound() {
    if (this.responseInit) this.responseInit.status = 404; // crawlers see a real 404
  }
}
```

**Authentication.** When the client keeps its access token in browser memory or `localStorage` (the usual setup for JWTs like the Task API's), the server never sees it, so a server render is always anonymous. Routes that show personal data should use `RenderMode.Client`. Rendering them on the server requires cookie authentication, reading the cookie from `REQUEST`, and making sure no CDN caches the personal HTML ([Authentication and authorization](../23-authentication-and-authorization/notes.md)).

**One app instance per request, but one Node.js process for everyone.** Services provided in `root` are created fresh for each request, so they are safe. Module-level variables (`let cache = new Map()` at the top of a file) live for the whole process and are shared between all users' requests. Never keep per-user data there.

**Zoneless apps and pending work.** The server serializes the page once the app is *stable* (no pending work). Zone.js used to track async work automatically; without it, register work that must finish before rendering with `PendingTasks` (`HttpClient` and the router already do):

```ts
import { PendingTasks, inject } from '@angular/core';

const pendingTasks = inject(PendingTasks);
const done = pendingTasks.add();   // the app is not stable until done() is called
try {
  await loadConfigFromSdk();
} finally {
  done();
}
```

If the app never becomes stable (an endless timer or polling loop started during render), the render cannot finish, and Angular reports `NG0506` ("Application remains unstable") after 10 seconds.

## Hydration

**Hydration** is the browser's half of SSR: the client app starts, finds the DOM the server rendered, and **reuses** it, attaching event listeners and component state instead of recreating the nodes. Without hydration, Angular throws the server's DOM away and renders again from scratch, which causes a visible flicker and can hurt LCP and CLS.

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';

export const appConfig: ApplicationConfig = {
  providers: [provideClientHydration()],
};
```

`ng add @angular/ssr` adds this for you. Projects created by older CLI versions have `provideClientHydration(withEventReplay())`. **Event replay** records clicks and key presses that happen before hydration has finished and replays them afterwards, so an early click on "Add to cart" is not lost.

### What breaks hydration

Hydration requires the client to produce exactly the DOM structure the server sent. A mismatch gives errors such as `NG0500` (Hydration Node Mismatch), `NG0501`–`NG0503` (missing siblings, missing node, unsupported projection) or `NG0507` (HTML altered after server-side rendering).

| Cause | Fix |
| --- | --- |
| Direct DOM manipulation (`innerHTML`, `appendChild`, a jQuery-style widget) | Use template bindings and Angular APIs; move widget setup into `afterNextRender` |
| Invalid HTML the browser repairs: `<table>` without `<tbody>`, `<div>` inside `<p>`, nested `<a>` | Write valid HTML (always declare `<tbody>`) |
| Different output on server and client (`isPlatformBrowser` in a template, `Date.now()`, random ids) | Render the same thing on both; change it after hydration |
| A CDN or proxy that strips HTML comments (Angular's hydration markers) | Turn off HTML minification or comment stripping for these pages |
| A component you cannot fix (third-party) | Add `ngSkipHydration` to its host element (`<app-chart ngSkipHydration />`): it is re-rendered on the client. A last resort |

Components that use `i18n` blocks skip hydration unless you add `withI18nSupport()` to `provideClientHydration()`.

### Incremental hydration

Full hydration still downloads and runs the JavaScript for **every** component on the page, which can delay interactivity. **Incremental hydration** leaves parts of the page as server-rendered HTML (dehydrated) and hydrates each part only when a trigger fires. It reuses `@defer` blocks, with `hydrate` triggers:

```html
<!-- Rendered on the server; its code loads and hydrates when it scrolls into view -->
@defer (hydrate on viewport) {
  <app-product-reviews [productId]="id()" />
}

<!-- Hydrates on the first click; for client-side navigations it loads on idle instead -->
@defer (on idle; hydrate on interaction) {
  <app-add-to-cart [productId]="id()" />
} @placeholder {
  <button disabled>Add to cart</button>
}

<!-- Static content: stays as HTML, its JavaScript is never loaded on this page view -->
@defer (hydrate never) {
  <app-legal-footer />
}
```

- Triggers: `hydrate on idle`, `on viewport`, `on interaction`, `on hover`, `on immediate`, `on timer(500ms)`, `hydrate when <condition>` and `hydrate never`.
- On the server, a block with a `hydrate` trigger renders its **main content**, not the placeholder. The placeholder is still used when the page is rendered on the client (after a client-side navigation).
- Hydration goes top-down: triggering a nested block hydrates its dehydrated parent blocks first.
- Event replay is switched on automatically, so the click that triggers `hydrate on interaction` is replayed once the component is ready.

> **Note:** Incremental hydration was introduced in v19 as an opt-in (`provideClientHydration(withIncrementalHydration())`). Since v22 it is on by default with `provideClientHydration()`, `withIncrementalHydration()` is deprecated, and `withNoIncrementalHydration()` opts out. Check the hydration guide for your version.

## `TransferState` and the HTTP transfer cache

Without help, a server-rendered page fetches its data twice: once on the server to render the HTML, and again in the browser when the app starts. The second request costs API load and can make the content flicker. `TransferState` is a key-value store that the server serializes into the HTML as JSON and the browser reads back.

**The HTTP transfer cache** uses it automatically for `HttpClient`: responses fetched on the server are embedded in the page, and the browser's identical requests are answered from that cache until the app becomes stable. By default it caches `GET`, `HEAD` and `QUERY` requests, and skips requests that carry `Authorization`, `Proxy-Authorization` or `Cookie` headers. You can tune it globally or per request:

```ts
import { provideClientHydration, withHttpTransferCacheOptions } from '@angular/platform-browser';

provideClientHydration(
  withHttpTransferCacheOptions({
    includeHeaders: ['ETag'],                              // response headers to keep (none by default)
    filter: (req) => !req.url.includes('/api/stock'),      // never reuse live stock levels
    // includePostRequests: true,                          // e.g. POST used for searches
    // includeRequestsWithAuthHeaders: true,               // only if the response is not personal
  }),
);

// Per request: opt out
this.http.get<Price[]>('/api/prices', { transferCache: false });
```

For data that does not come through `HttpClient` (an SDK, `fetch`, a computed value), use `TransferState` directly:

```ts
import { Injectable, TransferState, inject, makeStateKey } from '@angular/core';

interface Rates { [currency: string]: number; }
const RATES_KEY = makeStateKey<Rates>('exchange-rates');

@Injectable({ providedIn: 'root' })
export class RatesService {
  private state = inject(TransferState);

  async getRates(): Promise<Rates> {
    if (this.state.hasKey(RATES_KEY)) {
      return this.state.get(RATES_KEY, {});   // browser: reuse what the server fetched
    }
    const rates = await loadRatesFromSdk();   // not HttpClient, so not cached automatically
    this.state.set(RATES_KEY, rates);         // server: serialized into the HTML
    return rates;
  }
}

declare function loadRatesFromSdk(): Promise<Rates>;
```

Values go through JSON, so only plain data survives (no class instances, `Date` objects become strings). And everything in `TransferState` is **readable in the page source**: never put secrets or another user's data in it.

## Prerendering (static site generation)

Routes with `RenderMode.Prerender` are rendered once by `ng build`, and each becomes a static `index.html` in its own folder under `dist/my-app/browser`. Parameterized routes are expanded with `getPrerenderParams`, which runs at build time.

If **every** route is prerendered or client-rendered, set `"outputMode": "static"` in `angular.json`: the build then produces no server bundle at all, and the output can be served like any static build, including from ASP.NET Core's `wwwroot` or a CDN, with no Node.js in production.

| | Prerendering | SSR |
| --- | --- | --- |
| HTML built | Once, at build time | On every request |
| Content freshness | As of the last build | Current |
| Production server | Any static file server | Node.js |
| TTFB | As fast as static files | Includes render time |
| Limits | Build time grows with the number of pages; no per-request data | Server cost, scaling, more failure modes |

Prerender pages that change when you deploy (landing pages, documentation, a few hundred product pages); use SSR for pages whose content changes between deploys or depends on the request.

## Common Mistakes

- **Adding SSR to an app behind a login.** It brings a Node.js service and server-safe coding rules for no SEO benefit; prerender the public pages instead.
- **Touching `window`, `document` or `localStorage` during construction**, which crashes the server render. Use `afterNextRender` or platform-specific providers.
- **`isPlatformBrowser` in templates**, which makes server and client HTML differ and breaks hydration.
- **Direct DOM manipulation and invalid HTML** (missing `<tbody>`), the most common causes of hydration mismatch errors.
- **Module-level caches in server code**, which share data between all users' requests.
- **Putting secrets or personal data in `TransferState`**, which ends up in the page source and possibly in a CDN cache.
- **Endless timers or polling started during render**, so the app never becomes stable and the server times out.
- **Forgetting that SSR needs a production Node.js server**, and planning to deploy only `wwwroot`.
- **A CDN that minifies HTML and strips comments**, breaking hydration only in production.

## Key Takeaways

- CSR renders in the browser, SSR on a Node.js server per request, prerendering at build time; hybrid apps choose per route in `app.routes.server.ts` with `RenderMode`.
- SSR is for public pages that need SEO, link previews or fast LCP; logged-in admin apps rarely need it, and prerendering covers many public pages without a server.
- With SSR, production runs a Node.js process next to the ASP.NET Core API; without it, Node.js is only a build tool.
- Hydration reuses the server's DOM instead of re-rendering; it needs identical DOM on both sides, valid HTML and no direct DOM manipulation.
- Incremental hydration keeps parts of the page as plain HTML until a `hydrate` trigger fires; it is the default since v22.
- The HTTP transfer cache stops `HttpClient` from fetching the same data twice; use `TransferState` for other data, and never put secrets in it.

## Interview Questions

### Junior (0–1 year)

**Q1. What is server-side rendering, and how is it different from client-side rendering?**
With client-side rendering the server sends an almost empty HTML page, and the browser builds the content after downloading and running the JavaScript. With server-side rendering the server runs the Angular app for each request and sends complete HTML, so the content is visible (and readable by crawlers) before the JavaScript has run. The browser then hydrates the page to make it interactive. In Angular, SSR comes from the `@angular/ssr` package and runs on Node.js.

**Q2. What is hydration?**
Hydration is the step where the client-side app takes over server-rendered HTML: Angular matches its components to the existing DOM nodes and attaches event listeners and state instead of creating the DOM again. It is enabled with `provideClientHydration()`. Without it, Angular would destroy the server's DOM and re-render, causing flicker and worse LCP and CLS.

**Q3. What is prerendering, and how is it different from SSR?**
Prerendering (static site generation) renders routes once at build time and saves each as a static HTML file; SSR renders on every request. Prerendered pages are as fast to serve as any static file and need no runtime server, but their content is only as fresh as the last build. In Angular you choose per route with `RenderMode.Prerender` or `RenderMode.Server`, and `getPrerenderParams` lists which parameter values to build.

**Q4. Why does `localStorage.getItem(...)` in a component constructor break SSR, and how do you fix it?**
The constructor also runs on the server, where Node.js has no `localStorage`, `window` or `document`, so the render throws. Move browser-only code into `afterNextRender` (which only runs in the browser, after rendering), into a browser-specific service implementation, or, as a last resort, behind `isPlatformBrowser(inject(PLATFORM_ID))` in TypeScript (not in the template).

**Q5. Does an Angular app need Node.js in production?**
Not normally. `ng build` produces static files, and any web server (ASP.NET Core with `MapFallbackToFile`, nginx, a CDN) can serve them; Node.js is only needed to build them. The exception is SSR: rendering pages per request means running the Angular app on the server, which needs a Node.js process in production. Prerendered (static output) apps also need no Node.js at runtime.

### Mid-level (2–4 years)

**Q6. What is incremental hydration, and how does it relate to `@defer`?**
Incremental hydration renders the whole page on the server but leaves selected parts dehydrated (plain HTML without their JavaScript) until a trigger fires. It is written with `@defer` blocks and `hydrate` triggers: `hydrate on viewport`, `on interaction`, `on idle`, `on hover`, `on immediate`, `on timer`, `hydrate when` and `hydrate never`. Unlike a plain `@defer`, the server renders the block's main content rather than its placeholder, so users and crawlers see the full page while the browser downloads less JavaScript up front. Event replay makes sure a click that triggers hydration is not lost.

**Q7. What problem do `TransferState` and the HTTP transfer cache solve? Which requests are not cached by default?**
Without them, data fetched on the server to render the page is fetched again in the browser when the app starts: extra API load, and content that can flicker. The HTTP transfer cache embeds `HttpClient` responses from the server render into the HTML and answers the browser's identical requests from it until the app is stable. By default it caches `GET`, `HEAD` and `QUERY` requests, but not `POST` and not requests with `Authorization`, `Proxy-Authorization` or `Cookie` headers, because those are usually personal; `withHttpTransferCacheOptions` changes this. `TransferState` with `makeStateKey` does the same by hand for data that does not come through `HttpClient`.

**Q8. Production logs show `NG0500` hydration mismatch errors. What causes them, and how do you fix them?**
The client found a different DOM structure from the one the server sent. Common causes: a component manipulating the DOM directly (`innerHTML`, a non-Angular widget), invalid HTML that the browser repairs while parsing (a `<table>` without `<tbody>`), content that differs between server and client (`isPlatformBrowser` in a template, timestamps, random ids), and a CDN or proxy that strips Angular's HTML comments. If errors appear only in production, check the CDN first. Fix the root cause: use template bindings, valid HTML and identical server and client output; `ngSkipHydration` on the host of a component you cannot change is a last resort.

**Q9. How do you choose the render mode for each route? Give an example.**
In `app.routes.server.ts`, each `ServerRoute` sets a `renderMode`. Content that changes only with a deploy (landing page, docs) uses `Prerender`; public pages with fresh or request-dependent data (a product page with live prices) use `Server`; personal pages behind a login use `Client`, because the server cannot see the user's in-memory token and personal HTML must not be cached. Parameterized prerendered routes list their values with `getPrerenderParams` and fall back to `Server` for new ones. Routes can also set `status` (a real 404 for crawlers) and `headers`.

**Q10. What is event replay, and why does it matter?**
A server-rendered page looks interactive before its JavaScript has loaded and hydrated. Without event replay, a click in that window is lost: the button does nothing. Event replay captures user events from the moment the HTML loads and replays them on the right handlers once hydration is done. It is enabled automatically with incremental hydration; older setups add `withEventReplay()` to `provideClientHydration()`.

**Q11. How does authentication interact with SSR?**
The server renders with no access to the browser's memory or `localStorage`, so a token kept there (as in the Task API client) is invisible to it, and the server-rendered page is the anonymous version. Options: render authenticated routes with `RenderMode.Client`; or use cookie authentication (for example a BFF), read the cookie from the `REQUEST` token and forward it to the API during rendering. With the second option, make sure personal HTML is never cached by a CDN, and note that requests with `Cookie` or `Authorization` headers are excluded from the HTTP transfer cache unless you opt in.

### Senior (5+ years)

**Q12. A stakeholder wants SSR for the internal Task Management admin client "for performance". What do you recommend?**
SSR mainly helps first paint for anonymous visitors and crawlers. In a logged-in admin app, crawlers are irrelevant, every page is personal (the server would render the anonymous shell or need cookie auth), and the slow parts are usually API calls and large grids, not the first paint. SSR would add a Node.js service to deploy and scale, server-safe coding rules for every developer, hydration constraints and new failure modes. Better levers: a smaller initial bundle (lazy routes, `@defer`), caching the hashed static files, faster API endpoints with server-side paging, and good loading states. Recommendation: keep the admin client as a static CSR build served by ASP.NET Core; if there are public marketing pages, prerender those, which needs no runtime server.

**Q13. Hours after deploying SSR, the Node.js server's memory keeps growing, and one user reports seeing another user's name in the header. How do you investigate?**
Both symptoms point to state that outlives a request. Angular creates a new app instance per request, but module-level variables, static class fields and singletons created outside Angular's injector (an SDK client with a cache, a `Map` at file scope) live for the whole process: they grow without bound and leak data between users. Also check for subscriptions or timers started during render and never cleaned up, and for a CDN or reverse proxy caching personalized HTML (look at `Cache-Control` and `Vary` on SSR responses). Take heap snapshots of the Node.js process under load to find what is retained. Fix by moving per-request state into services provided by Angular, bounding any intentional process-wide cache, marking personal responses `private, no-store`, and rendering personal routes on the client. Recommendation: treat the SSR server like any multi-tenant backend service, with a code-review rule against module-level mutable state and a load test that checks memory before each release.

**Q14. How would you host an Angular SSR app next to an ASP.NET Core API, and what are the trade-offs?**
The usual topology is a reverse proxy in front of two services: `/api/*` goes to ASP.NET Core, everything else to the Node.js SSR server (`node dist/<project>/server/server.mjs`), each in its own container. The proxy can be nginx, a cloud load balancer, or ASP.NET Core with YARP if you want a .NET entry point. Trade-offs: two runtimes to patch, monitor and scale; the SSR server calls the API over the internal network, which adds latency to every render, so API performance now directly affects TTFB; authentication must work on both hops; and static assets should be served by the proxy or a CDN, not by Node.js. Recommendation: keep the services separate (independent scaling and deploys), cache prerendered and anonymous SSR pages at the edge, and prerender anything that does not need per-request rendering, so the Node.js tier stays small.

**Q15. SSR product pages have a TTFB of 1.8 s. How do you diagnose and improve it?**
TTFB on an SSR page is roughly the time to receive the request, plus the slowest data the render waits for, plus the render itself. Add timing around the render, log the API calls each render makes (count and duration), and check whether the app becomes stable late because of an unneeded pending task or a slow third-party call. Common fixes: make the API calls faster or parallel, cache API responses on the SSR side for public data, prerender pages whose data changes rarely (with `getPrerenderParams` and a server fallback), cache rendered HTML at the CDN for anonymous users with a short lifetime, move non-critical widgets into `@defer` blocks so they do not block the render, and scale the Node.js tier if renders queue up under load. Recommendation: render on the server only what is needed for the first screen and SEO, prerender and cache aggressively, and track TTFB per route as a service-level metric alongside LCP.

> **Note:** Related questions answered elsewhere: [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) (zoneless apps and `PendingTasks`), [Performance optimization](../36-performance-optimization/notes.md) (`@defer` triggers on the client, LCP and `NgOptimizedImage`), [Authentication and authorization](../23-authentication-and-authorization/notes.md) (token storage, BFF and cookies), [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (Docker, nginx and CI), [Security](../39-security/notes.md) (XSS and CSP).

## References

- [Angular: Server and hybrid rendering](https://angular.dev/guide/ssr)
- [Angular: Hydration](https://angular.dev/guide/hydration)
- [Angular: Incremental hydration](https://angular.dev/guide/incremental-hydration)
- [Angular: Deferred loading with @defer](https://angular.dev/guide/templates/defer)
- [Angular API: TransferState](https://angular.dev/api/core/TransferState)
- [Angular API: HttpTransferCacheOptions](https://angular.dev/api/common/http/HttpTransferCacheOptions)
- [Angular API: REQUEST](https://angular.dev/api/core/REQUEST)
- [Angular: NG0500 Hydration Node Mismatch](https://angular.dev/errors/NG0500)
- [Microsoft Learn: Prerender ASP.NET Core Razor components](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/prerender)
- [Microsoft Learn: YARP reverse proxy](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/yarp-overview)
- [web.dev: Rendering on the Web](https://web.dev/articles/rendering-on-the-web)
