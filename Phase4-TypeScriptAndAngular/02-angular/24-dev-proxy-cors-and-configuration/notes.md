# Dev Proxy, CORS and Configuration

> Angular · Topic 24 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

During development the Angular dev server and the ASP.NET Core API run as two programs on two ports, so to the browser they are two different origins, and the browser refuses to let one read the other's responses unless the API allows it with CORS. There are two ways through: make the browser think there is only one origin (the dev-server proxy), or have the API send CORS headers. A related question is how the app knows *where* the API is in each environment: values baked in at build time (`environment.ts`), or read at startup from a `config.json`. This note covers all three, using the Phase 2 Task API, which currently has no CORS configuration at all.

## Why the App and the API Are Cross-Origin

An origin is scheme + host + port. The Task API's launch profiles listen on `https://localhost:7060` and `http://localhost:5287`; `ng serve` listens on `http://localhost:4200`:

| Page | API | Same origin? | Why |
| --- | --- | --- | --- |
| `http://localhost:4200` | `https://localhost:7060` | No | Scheme and port differ |
| `http://localhost:4200` | `http://localhost:5287` | No | Port differs |
| `https://localhost:7060/swagger` | `https://localhost:7060/api/Task` | Yes | That is why Swagger works and Angular does not |

The browser still *sends* a cross-origin request (or its preflight), but hides the response from JavaScript unless the server's `Access-Control-Allow-*` headers allow it. The protocol itself (simple vs preflighted requests, credentials, reading errors in DevTools) is covered in Phase 3's [Networking: CORS and caching](../../../Phase3-FrontEnd/04-browser-platform/03-networking-cors-caching/notes.md) and Phase 2's [CORS notes](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/cors-notes.md). This note is about the Angular and ASP.NET Core setup.

## Option 1: The Dev-Server Proxy

The Angular dev server can forward selected paths to another server. The browser only ever talks to `localhost:4200`, so every request is same-origin and CORS never comes into play. Create `src/proxy.conf.json`:

```json
{
  "/api/**": {
    "target": "https://localhost:7060",
    "secure": false,
    "changeOrigin": true
  }
}
```

Wire it to `ng serve` in `angular.json` (the `serve` target), or pass it on the command line:

```json
"serve": {
  "options": {
    "proxyConfig": "src/proxy.conf.json"
  }
}
```

```bash
ng serve --proxy-config src/proxy.conf.json
```

What each part does:

| Key | Meaning |
| --- | --- |
| `"/api/**"` | Which request paths to forward. `/api` alone matches `/api` and anything starting with it (including `/api-docs`); `/api/*` matches one level (`/api/users` but not `/api/users/123`); `/api/**` matches `/api` and everything below it |
| `target` | Where to forward. The path is kept: `/api/Task?page=1` goes to `https://localhost:7060/api/Task?page=1` |
| `secure: false` | Accept the target's self-signed development certificate. Node does not use the Windows certificate store, so it does not trust the ASP.NET Core dev certificate |
| `changeOrigin: true` | Rewrite the `Host` header to the target's host. Needed when the backend routes or validates by host name |

The Angular code then uses relative URLs, which also work unchanged in production when the SPA and the API share an origin:

```ts
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface TaskListResponse {
  tasks: TaskResponse[] | null;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}
export interface TaskResponse {
  id: string | null; projectId: string | null; title: string | null; description: string | null;
  status: string | null; priority: string | null; dueDate: string | null;
}

@Injectable({ providedIn: 'root' })
export class TaskApi {
  private readonly http = inject(HttpClient);
  list(page = 1, pageSize = 10) {
    return this.http.get<TaskListResponse>('/api/Task', { params: { page, pageSize } });  // → proxied to :7060
  }
}
```

Points to remember:

- **The proxy exists only inside `ng serve`.** `ng build` produces static files with no proxy. Production needs the same idea from real infrastructure (ASP.NET Core serving `dist/` from `wwwroot`, or nginx routing `/api`, see [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md)) or CORS.
- **Restart `ng serve` after editing the proxy file**; it is read once at startup.
- **WebSockets need `"ws": true`** on the entry that covers the SignalR hub path ([Topic 25](../25-signalr-real-time/notes.md)).
- **The dev server is built on Vite**, and the proxy entries are handed to Vite's proxy, so Vite's proxy documentation describes the remaining options.

### Proxy to the HTTPS URL, not the HTTP one

The Task API calls `app.UseHttpsRedirection()`. When it runs with the `https` launch profile, a proxied request to `http://localhost:5287` gets a `307` redirect to `https://localhost:7060/...`. The proxy passes the redirect back to the browser, the browser follows it to the other origin, and the request now fails with a CORS error that looks unrelated to the proxy. Target the HTTPS URL with `secure: false`, or run the API with the `http` profile, which has no HTTPS port to redirect to.

## Option 2: CORS in ASP.NET Core

The proxy hides the problem in development; any deployment where the SPA and the API live on different origins (`app.example.com` calling `api.example.com`) needs CORS on the API. A search of the Task API finds no `AddCors` or `UseCors`, so today every cross-origin call from a browser fails. This is what it needs for `http://localhost:4200`:

```csharp
// Program.cs (Task API), before builder.Build()
builder.Services.AddCors(options =>
{
    options.AddPolicy("Spa", policy => policy
        .WithOrigins(builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [])
        .WithMethods("GET", "POST", "PATCH", "DELETE")               // the verbs the controllers use
        .WithHeaders("Authorization", "Content-Type", "X-ClientId")   // X-ClientId: the rate limiter's partition key
        .WithExposedHeaders("Location", "Retry-After-Sec")            // let Angular read them
        .SetPreflightMaxAge(TimeSpan.FromMinutes(10)));
});
```

In `appsettings.Development.json`:

```json
{
  "Cors": {
    "AllowedOrigins": [ "http://localhost:4200" ]
  }
}
```

```csharp
// ApplicationPiplineExtensions.UseRequiredPipeline
app.UseHttpsRedirection();
app.UseCors("Spa");          // answer preflights before rate limiting and authentication see them
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
```

Why each line matters for this particular API:

| Setting | Reason in the Task API |
| --- | --- |
| Origins from configuration | Each environment lists its own SPA origin, like any other `appsettings.{Environment}.json` value |
| `X-ClientId` in `WithHeaders` | The global rate limiter partitions on this header; a custom header makes the request preflighted, and an unlisted one fails the preflight |
| `Authorization` in `WithHeaders` | Every endpoint except `register` and `login` needs the bearer token, and `*` never covers `Authorization` |
| `PATCH` in `WithMethods` | `api/Task/{id}/status` and `api/Task/{id}/Update` are `PATCH` endpoints |
| `Retry-After-Sec` exposed | The rate limiter's `OnRejected` sets this non-standard header on `429` responses; without exposing it, `HttpErrorResponse.headers.get('Retry-After-Sec')` returns `null` |
| `Location` exposed | `POST api/Task` returns `201 Created` with a `Location` header |
| `UseCors` before `UseRateLimiter` and auth | A preflight `OPTIONS` carries no token. If authentication or the fallback "authenticated user" policy saw it first, it would be rejected; if the limiter saw it first, each preflight would spend a token from the anonymous bucket |
| No `AllowCredentials()` | The SPA sends a bearer token in a header, not cookies, so credentialed CORS is not needed |

On the Angular side, CORS mode means absolute URLs, so the base URL becomes configuration (next section):

```ts
this.http.get<TaskListResponse>(`${this.apiBaseUrl}/api/Task`);   // apiBaseUrl = 'https://localhost:7060'
```

Only with cookie authentication do both sides need to opt into credentials: `AllowCredentials()` plus an explicit origin on the server, and `withCredentials: true` on each Angular request (or an interceptor that sets it).

### Proxy vs CORS vs Same Origin in Production

| | Dev proxy | CORS | Same origin in production |
| --- | --- | --- | --- |
| Where | `ng serve` only | The API | Reverse proxy or ASP.NET Core serving the SPA |
| Preflight requests | None | One per new method/header combination, cached for `max-age` | None |
| Cookies and Angular's XSRF header | Work (same origin) | Need `SameSite=None` or a same-site API, and the XSRF header is not added | Work |
| Risk | Hides CORS problems until the first real deployment | Misconfiguration (`SetIsOriginAllowed(_ => true)`) exposes users' data | Routing rules to maintain |
| Use it for | Local development | APIs consumed by several front ends or third parties | Your own SPA and API |

## Configuration: Where Is the API?

The app needs a few values that differ per environment: the API base URL, the SignalR hub URL, feature flags, an OIDC authority and client id. None of them is secret, because everything shipped to the browser can be read by anyone who loads the page.

### Build-time environment files

The CLI generates the files and the `angular.json` wiring:

```bash
ng generate environments
```

This creates `src/environments/environment.ts` (the default, used by production builds) and `environment.development.ts`, and adds a `fileReplacements` entry to the `development` build configuration:

```json
"configurations": {
  "development": {
    "fileReplacements": [
      { "replace": "src/environments/environment.ts", "with": "src/environments/environment.development.ts" }
    ]
  }
}
```

```ts
// src/environments/environment.ts
export const environment = {
  production: true,
  apiBaseUrl: '',                          // same origin in production: relative /api URLs
};

// src/environments/environment.development.ts
export const environment = {
  production: false,
  apiBaseUrl: '',                          // the dev proxy makes it same origin too
};
```

```ts
import { environment } from '../environments/environment';   // always import the base file

const url = `${environment.apiBaseUrl}/api/Task`;
```

Code always imports `environment.ts`; the build swaps the file. `ng serve` uses the `development` configuration by default, `ng build` uses `production`, and `ng build --configuration staging` selects a `staging` configuration you add yourself (with its own `environment.staging.ts`). Several configurations can be combined with commas; later ones win.

### Runtime `config.json`

Environment files are compiled into the JavaScript, so each environment needs its own build, and the artifact you tested in staging is not the artifact you deploy to production. A runtime configuration file lets you **build once and deploy the same files everywhere**, changing only one small JSON file per environment. Files in the project's `public/` folder are copied to the root of the build output, so `public/config.json` is served as `/config.json` (development values here; each environment gets its own copy at deploy time):

```json
{
  "apiBaseUrl": "",
  "hubUrl": "/hubs/tasks",
  "features": { "adminArea": true }
}
```

The simplest loader fetches the file before Angular starts and provides it through an `InjectionToken`, so every service can read it synchronously:

```ts
// app/app-config.ts
import { InjectionToken } from '@angular/core';

export interface AppConfig {
  apiBaseUrl: string;
  hubUrl: string;
  features: { adminArea: boolean };
}
export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG');
```

```ts
// main.ts
import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { APP_CONFIG, AppConfig } from './app/app-config';

fetch('/config.json', { cache: 'no-cache' })                 // always revalidate: it changes without a rebuild
  .then((res) => {
    if (!res.ok) throw new Error(`config.json: HTTP ${res.status}`);
    return res.json() as Promise<AppConfig>;
  })
  .then((config) =>
    bootstrapApplication(App, {
      ...appConfig,
      providers: [...appConfig.providers, { provide: APP_CONFIG, useValue: config }],
    }),
  )
  .catch((err: unknown) => console.error(err));
```

```ts
// task-api.ts
private readonly baseUrl = inject(APP_CONFIG).apiBaseUrl;
```

The alternative is `provideAppInitializer`, which runs inside Angular's injection context and delays startup until the returned Promise or Observable completes. If you load the file with `HttpClient` there, build the client from `HttpBackend` so the request skips the interceptors: an auth or base-URL interceptor that itself needs the configuration would otherwise run before the configuration exists.

```ts
import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, inject, provideAppInitializer, signal } from '@angular/core';
import { tap } from 'rxjs';
import { AppConfig } from './app-config';

@Injectable({ providedIn: 'root' })
export class ConfigService {
  private readonly http = new HttpClient(inject(HttpBackend));   // no interceptors
  private readonly config = signal<AppConfig | null>(null);

  get value(): AppConfig {
    const c = this.config();
    if (!c) throw new Error('Configuration not loaded yet');
    return c;
  }
  load() {
    return this.http.get<AppConfig>('/config.json').pipe(tap((c) => this.config.set(c)));
  }
}

// add to the providers in app.config.ts
export const configProviders = [provideAppInitializer(() => inject(ConfigService).load())];
```

How the right `config.json` reaches each environment:

- **The ASP.NET Core host generates it** from its own configuration, so the SPA follows `appsettings.{Environment}.json`, environment variables and Key Vault like the rest of the app:

```csharp
app.MapGet("/config.json", (IConfiguration config) => Results.Json(new
{
    apiBaseUrl = config["Spa:ApiBaseUrl"] ?? "",
    hubUrl = config["Spa:HubUrl"] ?? "/hubs/tasks",
    features = new { adminArea = config.GetValue("Spa:Features:AdminArea", false) },
})).AllowAnonymous();   // the Task API's fallback policy would otherwise demand a token
```

- **The container writes it at startup**, for example an nginx image whose entry script renders a template from environment variables.
- **The release pipeline replaces the file** in the deployed artifact.

### Build-time vs runtime, and the .NET parallel

| | `environment.ts` + `fileReplacements` | Runtime `config.json` |
| --- | --- | --- |
| Value fixed at | `ng build` | Page load |
| One artifact for all environments | No | Yes |
| Typed, available synchronously | Yes | Yes, after the loader |
| Dead-code elimination (`if (environment.production)`) | Yes | No |
| Extra request at startup | No | Yes, one small cached file |
| Good for | Build flags, values that really differ per build | URLs, feature flags, IdP settings that ops changes |

| ASP.NET Core | Angular |
| --- | --- |
| `appsettings.json` | `environment.ts` or `config.json` |
| `appsettings.{Environment}.json` | `environment.{configuration}.ts` via `fileReplacements`, or a per-environment `config.json` |
| `ASPNETCORE_ENVIRONMENT` | `ng build --configuration <name>` (build time) or whichever `config.json` was deployed |
| `IOptions<T>` injected into a service | `inject(APP_CONFIG)` |
| User secrets, Key Vault | Nothing: a SPA cannot hold secrets; keep them on the server |

## Common Mistakes

- **Fixing CORS in the front end** (browser extensions, disabling web security) instead of using the proxy locally and CORS or same-origin hosting for real deployments.
- **Proxying to the HTTP port of an API that redirects to HTTPS**, so the browser follows a `307` to a cross-origin URL.
- **Forgetting `secure: false`** when the target uses the ASP.NET Core development certificate, which fails with a certificate error in the `ng serve` console.
- **Assuming the proxy exists after `ng build`**, then discovering in staging that every call is cross-origin.
- **Leaving custom headers such as `X-ClientId` out of `WithHeaders`**, so every preflight fails even though "CORS is configured".
- **Registering `UseCors` after authentication or the rate limiter**, so preflights get `401` or `429` without CORS headers.
- **Not exposing response headers** (`Location`, `Retry-After-Sec`) and reading `null` in Angular.
- **Putting secrets in `environment.ts` or `config.json`.** Both are downloaded by every visitor.
- **Importing `environment.development.ts` directly**, which bypasses `fileReplacements` and ships development values to production.
- **Caching `config.json` for a long time** (or letting a service worker serve an old copy), so a configuration change does not reach users.

## Key Takeaways

- `localhost:4200` and the API's port are different origins; the browser blocks reading the API's responses unless the API allows it.
- In development, `proxy.conf.json` forwards `/api/**` through the dev server, so calls are same-origin; it does not exist in production builds.
- The Task API has no CORS policy. For a SPA on another origin it needs `AddCors` with the configured origins, its real methods, `Authorization`, `Content-Type` and `X-ClientId` headers, exposed `Location` and `Retry-After-Sec`, and `UseCors` before the rate limiter and authentication.
- Prefer serving the SPA and the API from one origin in production; use CORS when several front ends or third parties call the API.
- Environment files bake values into each build; a runtime `config.json` lets one build run everywhere. Neither may contain secrets.

## Interview Questions

### Junior (0–1 year)

**Q1. The Task API works in Swagger, but the Angular app on `localhost:4200` gets a CORS error for the same endpoint. Why?**
Swagger UI is served by the API itself from `https://localhost:7060`, so its calls are same-origin. The Angular app runs on `http://localhost:4200`, a different scheme and port, so its calls are cross-origin, and the API sends no `Access-Control-Allow-Origin` header (the Task API has no CORS policy). The browser therefore hides the response. The fix is the dev-server proxy during development, and CORS or same-origin hosting for real deployments.

**Q2. What does `proxy.conf.json` do, and is it used in production?**
It tells `ng serve` to forward matching request paths, such as `/api/**`, to another server. The browser talks only to the dev server, so requests are same-origin and need no CORS. It is a development feature of the dev server only: `ng build` outputs static files without any proxy, so production needs a reverse proxy, the API serving the SPA, or CORS.

**Q3. What are `environment.ts` and `environment.development.ts`, and how does Angular choose between them?**
They are TypeScript files that export configuration values. Code always imports `environment.ts`; the `fileReplacements` setting of a build configuration in `angular.json` swaps in another file at build time, for example `environment.development.ts` for the `development` configuration, which `ng serve` uses by default. `ng build --configuration <name>` selects other configurations.

**Q4. Can you keep an API key or a client secret in `environment.ts`?**
No. The file is compiled into the JavaScript bundle that every visitor downloads, so anyone can read the value in DevTools. A SPA cannot keep secrets at all. Calls that need a secret must go through your own server, which keeps the secret in its configuration, user secrets or a vault.

**Q5. What do `secure: false` and `changeOrigin: true` mean in a proxy entry?**
`secure: false` makes the proxy accept a target certificate it cannot verify, such as the ASP.NET Core development certificate, which Node does not trust. `changeOrigin: true` rewrites the `Host` header of the forwarded request to the target's host, so a backend that checks or routes by host name sees its own name instead of `localhost:4200`. Both are development conveniences.

### Mid-level (2–4 years)

**Q6. The proxy targets `http://localhost:5287`, and requests still fail with CORS errors. What is happening?**
The Task API runs `UseHttpsRedirection()`. Started with the `https` profile, it answers the proxied HTTP request with a `307` redirect to `https://localhost:7060/...`. The proxy returns that redirect to the browser, which follows it directly to the API's HTTPS origin, a cross-origin request with no CORS headers. The Network panel shows the `307` followed by the failed request. Point the proxy at the HTTPS URL with `secure: false`, or run the API with the `http` profile.

**Q7. What exactly must the Task API configure so an Angular app on `http://localhost:4200` can call it directly?**
`AddCors` with a policy whose origins come from configuration (`http://localhost:4200` in Development), the methods the controllers use (`GET`, `POST`, `PATCH`, `DELETE`), the request headers the client sends (`Authorization`, `Content-Type` and the rate limiter's `X-ClientId`), and exposed response headers the client must read (`Location`, `Retry-After-Sec`). In the pipeline, `UseCors` goes before `UseRateLimiter`, `UseAuthentication` and `UseAuthorization`, so preflights are answered before the fallback "authenticated user" policy or the limiter can reject them. `AllowCredentials` is not needed while authentication uses a bearer header.

**Q8. When do you need `AllowCredentials()` on the server and `withCredentials: true` in Angular?**
Only when the browser must send or receive cookies (or HTTP authentication) on a cross-origin request, for example cookie-based authentication against an API on another origin. Both sides must opt in, the server must name the origin explicitly instead of `*`, and the cookie needs suitable `SameSite` and `Secure` attributes. A JWT in the `Authorization` header is not a "credential" in the CORS sense, so token-based apps do not need either setting.

**Q9. Compare build-time environment files with a runtime `config.json`.**
Environment files are compiled in: values are typed and available immediately, and `if (environment.production)` branches can be removed by the optimizer, but every environment needs its own build, so the artifact tested in staging differs from the one shipped to production. A runtime file is fetched at startup: one build runs everywhere and operations can change URLs or flags without a rebuild, at the cost of one extra request and a loading step before the app can use the values. A common split is build flags in environment files and deployment-specific values (API and hub URLs, IdP settings, feature flags) in `config.json`.

**Q10. How do you make runtime configuration available before services and interceptors use it?**
Either fetch `config.json` in `main.ts` before `bootstrapApplication` and provide it with an `InjectionToken`, so every injection sees a complete value; or use `provideAppInitializer`, which delays startup until its Promise or Observable completes. With the initializer, load the file through `new HttpClient(inject(HttpBackend))`, which bypasses interceptors; otherwise an interceptor that needs the base URL or a token runs before the configuration exists, or the load triggers itself in a loop. Fail visibly if the file is missing instead of starting with `undefined` URLs.

**Q11. After changing `config.json` in production, some users still use the old values. Why?**
The file was cached: a long `Cache-Control: max-age`, a CDN that ignored the change, or a service worker that serves it from its cache (Angular's service worker caches files listed in its configuration). Fix by serving `config.json` with `Cache-Control: no-cache` (revalidate on every load, cheap with an `ETag`), fetching it with `cache: 'no-cache'`, excluding it from service worker asset groups or using a freshness strategy, and purging the CDN on change.

### Senior (5+ years)

**Q12. The app works locally through the proxy but fails in the first staging deployment. How do you prevent this class of problem?**
The proxy makes development same-origin, so CORS, cookie `SameSite` rules, Angular's same-origin-only XSRF header, redirects and absolute URLs are never exercised until staging, where the SPA and the API sit on different hosts. Either make every environment same-origin (the SPA behind the same reverse proxy or host as the API, matching the dev proxy), or make development look like staging (call the API by absolute URL from `config.json`, with CORS enabled for `localhost:4200`), and run end-to-end tests in CI against the deployed topology. Recommendation: pick one topology, preferably same origin through a reverse proxy, use it in every environment, and add a smoke test after each deployment that calls a protected endpoint from a real browser.

**Q13. Should the production SPA be served by the API, by a separate reverse proxy, or from its own domain with CORS?**
Served by the ASP.NET Core API (`wwwroot` plus `MapFallbackToFile`): one origin, one deployment, no CORS, cookies and XSRF just work, but UI and API releases are coupled and static files compete with API traffic. A reverse proxy or CDN in front (`/` to static hosting, `/api` and `/hubs` to the API): still one origin, independent deployments, edge caching for static files, at the cost of routing configuration and WebSocket support in the proxy. A separate domain with CORS: fully independent, but every non-simple call pays for preflights, cookies become third-party cookies if the sites differ, and the CORS allowlist becomes security-critical configuration. Recommendation: a reverse proxy or CDN that presents one origin, with CORS reserved for APIs that genuinely serve several front ends or external consumers.

**Q14. You run a multi-tenant SaaS where each tenant has its own subdomain, API region and IdP settings. How do you design the front-end configuration?**
One build for all tenants, with configuration resolved at runtime: the host serves `config.json` (or a `/tenant-config` endpoint) computed from the request's host name, containing the API base URL, hub URL, OIDC authority and client id, and branding. The API's CORS policy, if CORS is needed, validates origins against the tenant registry instead of a static list, and never reflects arbitrary origins. Cache the configuration per host with short revalidation, validate it at startup with a schema so a broken tenant entry fails loudly, and keep secrets out of it entirely. Recommendation: build once, resolve tenant configuration from the host name on the server, and treat the tenant registry as the single source for routing, CORS and identity settings.

**Q15. A security review flags `AllowAnyOrigin()` on an internal API "because it only accepts JWTs". Is that acceptable?**
Partly. Without cookies the browser sends no ambient credentials, so a malicious site cannot ride on the user's session; it would need a token, and `AllowAnyOrigin` cannot be combined with `AllowCredentials` anyway. But the API then allows any web page to call it with whatever token that page has, any future switch to cookie authentication silently becomes dangerous, and an internal API reachable from the browser leaks data to any origin if some endpoints are anonymous (health details, configuration, the Task API's `register`). An explicit allowlist costs one configuration value per environment. Recommendation: replace `AllowAnyOrigin` with configured origins, list only the methods and headers in use, and add a test that an unknown origin receives no `Access-Control-Allow-Origin` header.

> **Note:** Related questions answered elsewhere: [Networking: CORS and caching](../../../Phase3-FrontEnd/04-browser-platform/03-networking-cors-caching/notes.md) (preflight triggers, `Access-Control-Allow-Origin: *` with credentials, the `SetIsOriginAllowed(_ => true)` mistake, reading CORS errors in DevTools); [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (serving `dist/` from `wwwroot`, nginx); [Authentication and authorization](../23-authentication-and-authorization/notes.md) (cookies, CSRF and the XSRF header).

## References

- [Angular: Serving Angular apps for development (proxying to a backend server)](https://angular.dev/tools/cli/serve)
- [Angular: Configuring application environments](https://angular.dev/tools/cli/environments)
- [Angular: provideAppInitializer](https://angular.dev/api/core/provideAppInitializer)
- [Vite: Server options](https://vite.dev/config/server-options)
- [Microsoft Learn: Enable Cross-Origin Requests (CORS) in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/cors)
- [Microsoft Learn: Use multiple environments in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/environments)
- [Microsoft Learn: Configuration in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/configuration/)
- [MDN: Cross-Origin Resource Sharing (CORS)](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS)
- [The Twelve-Factor App: Config](https://12factor.net/config)
