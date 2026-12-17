# Building and Deploying with ASP.NET Core

> Angular · Topic 41 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

In development, `ng serve` compiles the app in memory and proxies `/api` calls to the API ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)). Production has no dev server. `ng build` turns the app into a folder of static files (HTML, JavaScript, CSS and assets), and something has to serve that folder next to the API. Unless you use server-side rendering ([Topic 37](../37-ssr-hydration-prerendering/notes.md)), there is no Node process in production: Node is a build tool here, like the .NET SDK. This note covers what `ng build` produces and how budgets guard its size, two ways to host the result with an ASP.NET Core API (the API serves it from `wwwroot`, or nginx serves it in its own container), Docker Compose with the Phase 2 Task API and SQL Server, and a CI pipeline that builds and checks both halves.

## `ng build` compared with `dotnet publish`

| | `dotnet publish -c Release` | `ng build` |
| --- | --- | --- |
| Default configuration | Debug unless `-c Release` | `production` (`"defaultConfiguration": "production"` in `angular.json`) |
| Output | `bin/Release/net10.0/publish/` | `dist/<project>/browser/` |
| Result | Assemblies that need the ASP.NET Core runtime | Static files that any web server can serve |
| Per-environment settings | `appsettings.{Environment}.json`, read at runtime | `environment.ts` file replacements, fixed at build time, or a runtime `config.json` ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)) |
| Size guard | None built in | Budgets that warn or fail the build |

### What is in `dist/`

A new CLI project builds with the esbuild-based `@angular/build:application` builder:

```bash
npm run build          # runs "ng build", i.e. the production configuration
```

For a small app with a lazy `tasks` feature (the routes from [Topic 40](../40-architecture-for-large-apps/notes.md)), the CLI prints:

```text
Initial chunk files | Names            |  Raw size | Estimated transfer size
main-AWLLGABK.js    | main             | 262.18 kB |                71.26 kB
styles-5INURTSO.css | styles           |   0 bytes |                 0 bytes

                    | Initial total    | 262.18 kB |                71.26 kB

Lazy chunk files    | Names            |  Raw size | Estimated transfer size
chunk-BlfPMSzy.js   | task-list-page   |   2.27 kB |                 1.01 kB
chunk-D_SuDSJF.js   | tasks-routes     |   1.44 kB |               673 bytes
chunk-9yjASN-8.js   | task-detail-page | 305 bytes |               305 bytes
chunk-DEOHGC4z.js   | login-page       | 293 bytes |               293 bytes

Application bundle generation complete. [2.365 seconds]
```

**Initial** chunks load with the page; **lazy** chunks load when the router (or a `@defer` block) needs them. "Estimated transfer size" is roughly what travels over the network after compression. The files land here:

```text
dist/task-client/
  3rdpartylicenses.txt     licenses of the bundled packages (not served)
  browser/                 the folder you deploy
    index.html             the entry page; references the hashed files below
    main-AWLLGABK.js       initial bundle
    chunk-*.js             lazy chunks
    styles-5INURTSO.css    global styles
    favicon.ico            copied from public/ with its name unchanged
```

A production build minifies and tree-shakes the code, compiles templates ahead of time, inlines critical CSS into `index.html`, extracts third-party licenses into a separate file, and sets `"outputHashing": "all"`. Hashing puts a fingerprint of each file's content into its name (`main-<hash>.js`), so a changed file gets a new name. That one fact drives the caching rules later in this note: hashed files can be cached forever, and `index.html`, which references them, must never be cached without revalidation.

The `development` configuration turns optimization off and source maps on; `ng serve` uses it by default. To serve the app under a sub-path, such as an IIS virtual directory, build with `--base-href /tasks/` so that `<base href>` and the router agree.

> **Note:** Projects that started on the older webpack `browser` builder wrote to `dist/<project>/` directly. The `application` builder adds the `browser/` subfolder (and `server/` with SSR). Scripts and Dockerfiles that copy `dist/<project>` need updating when a project migrates ([Topic 42](../42-upgrading-angular/notes.md)).

### Budgets

A **budget** is a size limit in `angular.json` that the build checks after bundling. New projects get two in the `production` configuration:

```json
"budgets": [
  { "type": "initial", "maximumWarning": "500kB", "maximumError": "1MB" },
  { "type": "anyComponentStyle", "maximumWarning": "4kB", "maximumError": "8kB" }
]
```

| Budget type | Measures |
| --- | --- |
| `initial` | JavaScript and CSS needed to bootstrap the app |
| `anyComponentStyle` | Any one component's stylesheet |
| `bundle` | One named bundle |
| `allScript` / `anyScript` | All scripts / any one script |
| `all` / `any` | The whole app / any one file |

Crossing `maximumWarning` prints a warning; crossing `maximumError` fails the build with a non-zero exit code, which is what makes budgets useful in CI: a pull request that pushes the initial bundle past 1 MB, say by importing a charting library eagerly, fails instead of shipping. When a budget fails, find out what grew before raising the limit. Usually it is an eager import that should be a lazy route or a `@defer` block ([Topic 36](../36-performance-optimization/notes.md) covers analysis and fixes).

The build also warns when a dependency is a CommonJS module, because the bundler cannot tree-shake it well. Prefer an ES module alternative; if you must keep the package, list it in `allowedCommonJsDependencies` to silence the warning deliberately.

## Option 1: ASP.NET Core serves the app from `wwwroot`

The simplest production setup is one deployable: copy the contents of `dist/task-client/browser/` into the API's `wwwroot/` and let ASP.NET Core serve both. The browser sees one origin, so there is no CORS to configure, cookies and the XSRF header work without extra setup ([Topic 39](../39-security/notes.md)), and `/api/...` URLs need no configuration.

Two pieces of middleware do the work:

- `UseStaticFiles()` serves files that exist in `wwwroot` (`main-<hash>.js`, `favicon.ico`).
- `MapFallbackToFile("index.html")` serves `index.html` for every other URL that does not look like a file, so a deep link such as `/tasks/42` loads the app and the Angular router takes over. It registers the route pattern `{*path:nonfile}` with the lowest priority (order `int.MaxValue`), so controllers always win, and a request for a missing file such as `/main-old.js` still gets an error status instead of HTML (a 404, or a 401 in the Task API, whose fallback policy also covers requests that match no endpoint).

Added to the Task API's pipeline (`UseRequiredPipeline`), the order matters more than usual:

```csharp
var spaFiles = new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        var name = ctx.File.Name;
        if (name == "index.html")
            ctx.Context.Response.Headers.CacheControl = "no-cache";        // always revalidate
        else if (name.EndsWith(".js") || name.EndsWith(".css"))
            ctx.Context.Response.Headers.CacheControl = "public, max-age=31536000, immutable"; // hashed
    }
};

app.UseHttpsRedirection();
app.UseStaticFiles(spaFiles);   // before the rate limiter and auth: bundles are public
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

// ...health checks as before...
app.MapControllers();

app.MapFallback("api/{**path}", () => Results.NotFound()); // unknown API routes: 404 (401 without a token), never HTML
app.MapFallbackToFile("index.html", spaFiles)
   .AllowAnonymous()          // the fallback policy would demand a JWT for every deep link
   .DisableRateLimiting();    // page loads should not use the API's request budget
```

Each line fixes something that goes wrong with the Task API as it is (checked against a minimal app with the same kind of fallback policy and global limiter):

| Without | What happens |
| --- | --- |
| `UseStaticFiles` before `UseRateLimiter` | Every file request goes through the global limiter: a token bucket of 10 per 5 seconds shared by all callers without an `X-ClientId` header, chained with a concurrency limit of 5 and no queue. A page load is several requests at once (`index.html`, bundles, lazy chunks, the favicon) on top of the app's first API calls, so a reload or two, or a page with many chunks, gets 429 responses and a half-loaded app |
| `.AllowAnonymous()` on the fallback | The Task API's fallback policy requires an authenticated user for every endpoint without its own attribute, and a browser navigation carries no bearer token: `/tasks/42` returns 401 instead of the app |
| `.DisableRateLimiting()` on the fallback | Reloads and deep links count against the same anonymous bucket as API calls |
| The `api/{**path}` fallback | `/api/typo` matches `{*path:nonfile}` and returns `index.html` with status 200, so a client bug looks like a successful response containing HTML |

`UseStaticFiles` writes the file and ends the request before the rate limiter and authorization middleware run, so the files it serves skip both by position alone. `MapFallbackToFile` creates an endpoint, so it needs the two endpoint conventions. The cache rules follow from output hashing: bundles get a year and `immutable`, `index.html` gets `no-cache`, so a new deployment is picked up on the next page load. Passing `spaFiles` to `MapFallbackToFile` as well applies the `no-cache` header to deep links, not only to `/index.html`.

> **Note:** .NET 9 added `MapStaticAssets()`, which compresses and fingerprints `wwwroot` files at build time. It only serves files that exist in `wwwroot` when the project is built or published, so it misses an Angular build copied in afterwards (as in the Dockerfile below). Its endpoints also pass through the rate limiter and the fallback policy, so in the Task API they would need `.AllowAnonymous().DisableRateLimiting()` too. `UseStaticFiles` is the simpler fit for a folder produced by another build.

### Getting the build into `wwwroot`

Three common ways, from manual to automatic:

| Way | How | Notes |
| --- | --- | --- |
| Script | `ng build`, then copy `dist/task-client/browser/*` into `wwwroot/` before `dotnet publish` | Fine for a first deployment; easy to forget a step |
| Visual Studio's JavaScript project | An `.esproj` client project referenced from the API with `<ReferenceOutputAssembly>false</ReferenceOutputAssembly>`; publishing the API runs `npm run build` | What the "Angular and ASP.NET Core" template sets up |
| Multi-stage Dockerfile | A Node stage builds the app, an SDK stage publishes the API, the runtime image gets both | Reproducible; no Node or SDK on the server |

A Dockerfile at the folder that contains both projects:

```dockerfile
# 1. Build the Angular app
FROM node:24-alpine AS client
WORKDIR /src
COPY task-client/package.json task-client/package-lock.json ./
RUN npm ci
COPY task-client/ ./
RUN npm run build

# 2. Publish the API
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY Task_Management_System_API/Task_Management_System_API.csproj ./
RUN dotnet restore
COPY Task_Management_System_API/ ./
RUN dotnet publish -c Release -o /app --no-restore

# 3. Runtime: the API, with the Angular build as its wwwroot
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /app ./
COPY --from=client /src/dist/task-client/browser ./wwwroot
USER $APP_UID
ENTRYPOINT ["dotnet", "Task_Management_System_API.dll"]
```

```text
# .dockerignore
**/bin/
**/obj/
**/node_modules/
**/dist/
**/.angular/
**/Logs/
```

Copying `package.json` and the lock file before the source means `npm ci` reruns only when dependencies change, the same layer-caching trick as copying the `.csproj` before `dotnet restore`. The .NET 8+ images listen on port 8080 and define `APP_UID` for the built-in non-root user. That user cannot write to `/app`, so the Task API's Serilog file sinks cannot create their `Logs/` folder there. In containers, log to the console (the API already has a console sink) and let the platform collect the output, or mount a writable volume if you need files. The [Docker roadmap](../../../Redis_NginxAndDocker/03-docker-roadmap.md) covers images, layers and non-root users in more depth.

## Option 2: nginx serves the app in its own container

The second common topology gives the front end its own container: nginx serves the static files and forwards `/api/` to the API container. The browser still sees one origin, because nginx is the only thing it talks to. This lets you scale, cache and release the two halves separately, and keeps static traffic off the API's thread pool and rate limiter.

`task-client/Dockerfile`:

```dockerfile
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/task-client/browser /usr/share/nginx/html
```

`task-client/nginx.conf`:

```nginx
server {
    listen 80;
    root /usr/share/nginx/html;

    # API calls go to the API container. ^~ stops the regex below from matching /api/*.js
    location ^~ /api/ {
        proxy_pass http://api:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Hashed bundles never change
    location ~* \.(?:js|css)$ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    # Everything else: a real file, or a client-side route that gets index.html
    location / {
        add_header Cache-Control "no-cache";
        try_files $uri $uri/ /index.html;
    }
}
```

| Directive | Job | ASP.NET Core equivalent |
| --- | --- | --- |
| `try_files $uri $uri/ /index.html` | Serve the file if it exists, otherwise the app's entry page | `UseStaticFiles` plus `MapFallbackToFile` |
| `try_files $uri =404` for `.js`/`.css` | A missing bundle is a 404, not HTML | The `nonfile` constraint |
| `location ^~ /api/` with `proxy_pass http://api:8080` | Same-origin API calls, forwarded with the original path | Not needed: the API is the server |
| `add_header Cache-Control` | Cache rules per kind of file | `StaticFileOptions.OnPrepareResponse` |

nginx forwards request headers by default, so the `X-ClientId` header that the Task API's rate limiter partitions on reaches the API. Two things to know when you extend this file:

- **`add_header` inheritance.** A location inherits `add_header` lines from the `server` block only if it has none of its own. Security headers ([Topic 39](../39-security/notes.md)) declared at server level silently disappear from the two locations above that set `Cache-Control`. Repeat them in each location (an `include` file keeps that tidy), or use `add_header_inherit merge;` on nginx 1.29.3 or later.
- **TLS and forwarded headers.** When nginx terminates HTTPS, the API sees plain HTTP from nginx's address. Add ASP.NET Core's forwarded-headers middleware (`UseForwardedHeaders` with `X-Forwarded-For` and `X-Forwarded-Proto`) so that `UseHttpsRedirection`, generated URLs and logged client addresses use the original request's values. More on nginx itself is in the [nginx roadmap](../../../Redis_NginxAndDocker/nginx-roadmap.md).

## Docker Compose with the API and SQL Server

Compose starts the whole stack with one command. A layout for the Task API and its client:

```text
task-app/
  compose.yaml
  .env                            local secrets, never committed
  keys/                           the API's PEM key pair, never committed
  task-client/                    Angular app, Dockerfile, nginx.conf
  Task_Management_System_API/     API and its Dockerfile (stages 2 and 3 above, without the client)
```

```yaml
# compose.yaml
services:
  web:
    build: ./task-client
    ports:
      - "8080:80"
    depends_on:
      - api

  api:
    build: ./Task_Management_System_API
    environment:
      ConnectionStrings__DefaultConnection: "Server=db;Database=TaskManagement;User Id=sa;Password=${MSSQL_SA_PASSWORD};TrustServerCertificate=True"
      jwt__PrivateKeyPath: /keys/private_key.pem
      jwt__PublicKeyPath: /keys/public_key.pem
      TASK_MNG_ADMIN_PWD: ${TASK_MNG_ADMIN_PWD}
    volumes:
      - ./keys:/keys:ro
    depends_on:
      db:
        condition: service_healthy
    restart: on-failure

  db:
    image: mcr.microsoft.com/mssql/server:2022-latest
    environment:
      ACCEPT_EULA: "Y"
      MSSQL_SA_PASSWORD: ${MSSQL_SA_PASSWORD}
    volumes:
      - sqldata:/var/opt/mssql
    healthcheck:
      test: ["CMD-SHELL", "/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P \"$$MSSQL_SA_PASSWORD\" -C -Q 'SELECT 1' || exit 1"]
      interval: 10s
      timeout: 5s
      retries: 10

volumes:
  sqldata:
```

```text
# .env (read by Compose for ${...} substitution)
MSSQL_SA_PASSWORD=<a strong password>
TASK_MNG_ADMIN_PWD=<12+ characters with upper and lower case, a digit and a symbol>
```

How this lines up with the Task API's startup requirements (see the repo's notes on the project):

| The API needs | Compose provides |
| --- | --- |
| A reachable database with migrations applied (`Database.CanConnect()` is checked at startup) | The `db` service with a health check; `depends_on` waits for it. Migrations are a separate step (below) |
| `jwt:PrivateKeyPath` and `jwt:PublicKeyPath` pointing at PEM files | The `keys/` folder mounted read-only; the `__` in `jwt__PrivateKeyPath` maps to the `:` in the configuration key |
| `TASK_MNG_ADMIN_PWD` for the admin seeder | Passed from `.env`, never written into the image |
| No public port for the API | The `api` service has no `ports:`; only `web` (nginx) can reach it on the Compose network |

The Task API never migrates at startup, which is the right default in production, so the first `docker compose up` loops on restarts until the schema exists. Apply migrations as an explicit step: either publish the database port temporarily and run `dotnet ef database update --connection "<connection string>"` from the API folder, or build a migrations bundle with `dotnet ef migrations bundle` and run the resulting `efbundle` executable once against the database. Both are the same tools you use without containers.

```bash
docker compose up --build -d     # build images and start the stack
docker compose logs -f api       # watch the API start (or fail fast)
docker compose down              # stop; add -v to delete the database volume too
```

With the stack running, `http://localhost:8080` serves the app and `http://localhost:8080/api/...` reaches the API through nginx.

## A CI pipeline

Continuous integration (CI) builds and checks every push and pull request, so a broken build, a failing test or a blown budget is caught before it reaches `main`. A GitHub Actions workflow for the two projects (the action versions match the ones this repository's own workflow uses):

```yaml
# .github/workflows/ci.yml
name: ci

on:
  push:
    branches: [main]
  pull_request:

jobs:
  client:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: task-client
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: task-client/package-lock.json
      - run: npm ci
      - run: npx ng lint                 # needs angular-eslint (Topic 34)
      - run: npx ng test --watch=false
      - run: npm run build               # fails when a budget's maximumError is exceeded
      - uses: actions/upload-artifact@v7
        with:
          name: client-dist
          path: task-client/dist/task-client/browser

  api:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: Task_Management_System_API
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-dotnet@v6
        with:
          dotnet-version: 10.0.x
      - run: dotnet restore
      - run: dotnet build -c Release --no-restore
      # add "dotnet test" once the API has a test project

  images:
    needs: [client, api]
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: docker compose build
      # log in to your container registry and push the images here;
      # deploy from a separate job that needs approval
```

Design points that interviewers ask about:

- **`npm ci`, not `npm install`.** `npm ci` installs exactly what `package-lock.json` says and fails if it disagrees with `package.json`, like a locked NuGet restore.
- **Fail fast and in parallel.** The client and API jobs run side by side; lint and unit tests run before the slower build.
- **Build once, deploy many.** Build the image or artifact once, tag it with the commit SHA, and promote that same artifact through test, staging and production. Rebuilding per environment means you test one thing and ship another. This is also why per-environment settings belong in runtime configuration rather than in `environment.ts` file replacements.
- **End-to-end tests** run against the composed stack (`docker compose up`, then Playwright, [Topic 33](../33-end-to-end-testing/notes.md)), usually on `main` or nightly because they are slower.

## Choosing a topology

| | API serves the SPA (`wwwroot`) | nginx container plus API container | Static host or CDN plus API on another domain |
| --- | --- | --- | --- |
| Origins seen by the browser | One | One (nginx proxies `/api`) | Two: CORS, and cookies need `SameSite=None` |
| Deployables | One | Two images, one Compose file | Two, often on different platforms |
| Scale and cache independently | No | Yes | Yes, with a CDN at the edge |
| Per-response CSP nonce ([Topic 39](../39-security/notes.md)) | Easy: an endpoint renders `index.html` | Needs nginx templating or `autoCsp` | `autoCsp` hashes |
| Good for | Internal apps, small teams, the Task API client | Most containerized deployments | Public apps with global traffic |

## Common Mistakes

- **No fallback route.** The app works from `/` but every deep link or browser refresh on `/tasks/42` returns 404, because the server looks for a file called `tasks/42`.
- **A fallback that swallows API typos.** `MapFallbackToFile` alone returns `index.html` with 200 for `/api/unknown`. Map an `api/{**path}` fallback that returns 404.
- **Static files behind the API's rate limiter and fallback policy.** With the Task API, page loads then fail with 429 or 401. Put `UseStaticFiles` first and mark the SPA fallback anonymous and unlimited.
- **Caching `index.html`.** Users keep loading an old `index.html` that points to bundles a new deployment has deleted. Send `no-cache` for it and long-lived caching only for hashed files.
- **Copying `dist/<project>` instead of `dist/<project>/browser`.** With the application builder, the files to serve are in `browser/`.
- **Rebuilding the front end for each environment** with different `environment.ts` files, so the artifact that passed tests is not the one deployed.
- **Baking secrets into images** with `ENV` lines or `appsettings.Production.json`. Pass them at runtime from the platform's secret store or a Compose `.env` that is not committed.
- **Raising a budget to make the build pass** without finding what grew.
- **Expecting the API to migrate its database on startup** in production. Run migrations as a deliberate step.

## Key Takeaways

- `ng build` produces static files in `dist/<project>/browser/`; production builds hash file names, so hashed files can be cached for a year and `index.html` must be revalidated.
- Budgets in `angular.json` turn bundle growth into a CI failure; investigate before raising them.
- ASP.NET Core serves a SPA with `UseStaticFiles` and `MapFallbackToFile("index.html")`; in the Task API, static files go before the rate limiter and the fallback needs `.AllowAnonymous()` and `.DisableRateLimiting()`.
- nginx does the same with `try_files $uri $uri/ /index.html` and proxies `/api/` to the API container, keeping one origin.
- Compose runs the client, API and database together; configuration and secrets arrive as environment variables (`__` for `:`) and mounted files, and migrations are a separate step.
- CI runs `npm ci`, lint, unit tests and the budgeted build for the client and a Release build for the API, then builds images once and promotes them.

## Interview Questions

### Junior (0–1 year)

**Q1. What does `ng build` produce, and does production need Node.js?**
It produces static files in `dist/<project>/browser/`: an `index.html`, hashed JavaScript and CSS bundles, and the files from `public/`. Any web server can serve them, so production does not need Node unless the app uses server-side rendering. Node and npm are build-time tools here, like the .NET SDK.

**Q2. Why does refreshing the page on `/tasks/42` return 404 on a newly deployed Angular app, and how do you fix it?**
The browser sends `GET /tasks/42` to the server, which looks for a file at that path and finds none. That route exists only inside the Angular router. The server must return `index.html` for any URL that is not a real file, so the app loads and the router handles the path: `MapFallbackToFile("index.html")` in ASP.NET Core, or `try_files $uri $uri/ /index.html` in nginx.

**Q3. What are budgets in `angular.json`?**
Size limits that the build checks after bundling, for example the initial JavaScript and CSS or any single component stylesheet. Each has a warning threshold and an error threshold; exceeding the error threshold fails the build. New projects get an `initial` budget (500 kB warning, 1 MB error) and an `anyComponentStyle` budget (4 kB, 8 kB) in the production configuration.

**Q4. Why do production bundles have hashes in their file names?**
The hash is derived from the file's content, so any change produces a new file name. Browsers and CDNs can then cache bundles for a year without ever serving a stale one: a new deployment references new names. Only `index.html`, which lists the current names, must be revalidated on each load.

**Q5. What is the difference between `UseStaticFiles` and `MapFallbackToFile` in ASP.NET Core?**
`UseStaticFiles` is middleware that serves a file when the request path matches a file in `wwwroot`. `MapFallbackToFile` registers an endpoint with the lowest priority and the route pattern `{*path:nonfile}`: when no other endpoint matches and the path does not look like a file name, it serves the given file, normally `index.html`. Together they serve the bundles and hand every client-side route to Angular.

### Mid-level (2–4 years)

**Q6. You add the Angular build to the Task API's `wwwroot`, and the app fails to load with 401 and 429 responses. Why, and what is the fix?**
The Task API has a fallback authorization policy that requires an authenticated user on every endpoint without its own attribute, and a global rate limiter (a token bucket of 10 requests per 5 seconds for callers without `X-ClientId`, chained with a concurrency limit of 5 and no queue). Page loads carry no token and fetch several bundles in parallel. Put `UseStaticFiles` before `UseRateLimiter` and `UseAuthorization` so files are served before either runs, and mark the fallback endpoint with `.AllowAnonymous()` and `.DisableRateLimiting()`, as the API's health checks already are.

**Q7. How do you stop the SPA fallback from returning `index.html` for unknown API routes?**
Map a more specific fallback for the API prefix, for example `app.MapFallback("api/{**path}", () => Results.NotFound())`. Both fallbacks have the lowest order, so routing picks the one with the more specific pattern, and the literal `api` segment wins over the catch-all. Without it, `/api/typo` returns HTML with status 200 and the client fails later with a JSON parse error that hides the real problem.

**Q8. What caching headers should an Angular app's files get, and why?**
Hashed bundles (`main-<hash>.js`, `chunk-<hash>.js`, `styles-<hash>.css`) get `Cache-Control: public, max-age=31536000, immutable`, because their content can never change under the same name. `index.html` gets `no-cache` (store, but revalidate every time), because it is the only file that says which bundles are current. Files in `public/` keep their names, so they should get shorter caching or none. If `index.html` is cached, users run an old version after a deployment, or get 404s for bundles that were deleted.

**Q9. Compare serving the Angular app from ASP.NET Core with serving it from an nginx container.**
From ASP.NET Core you have one deployable and one origin, and an endpoint can render `index.html` with a per-request CSP nonce; but the API process serves static traffic, the two halves release together, and API middleware (rate limiting, authorization) needs care. An nginx container is purpose-built for static files and caching, scales and releases separately from the API, and still gives one origin by proxying `/api/`; you maintain a second image and an nginx configuration. Both avoid CORS. Teams with containers usually choose nginx; small or internal apps are fine with `wwwroot`.

**Q10. How do the Task API's settings and secrets get into its container in Docker Compose?**
As environment variables and mounted files. ASP.NET Core's configuration reads environment variables and maps a double underscore to the `:` separator, so `ConnectionStrings__DefaultConnection` and `jwt__PrivateKeyPath` override `appsettings.json`. The PEM keys are mounted read-only from a host folder and the paths point at them. Passwords such as `TASK_MNG_ADMIN_PWD` and the SQL Server password come from a `.env` file that Compose reads and that is never committed, or from the platform's secret store in production. Nothing secret goes into the image.

**Q11. What belongs in a CI pipeline for an Angular front end and an ASP.NET Core API?**
For the client: `npm ci` from the lock file, lint, unit tests in single-run mode, and a production build, which also enforces budgets; then publish the build as an artifact. For the API: restore, a Release build, and tests. On `main`, build the container images once, tag them with the commit, push them, and deploy from a separate job with approvals; run end-to-end tests against the composed stack before promotion. Cache npm and NuGet downloads and run the two halves in parallel.

**Q12. Why should the same build artifact be promoted through every environment, and what does that mean for Angular's `environment.ts`?**
If you rebuild for each environment, the artifact in production is not the one you tested, and a build-time difference (a dependency update, a different flag) can slip in unnoticed. Build once and promote. That rules out putting environment-specific values such as API URLs in `environment.ts` file replacements, because those are compiled in. Use relative API URLs behind a same-origin proxy, or load a `config.json` at startup that each environment provides ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)).

### Senior (5+ years)

**Q13. Design the deployment of an Angular app and an ASP.NET Core API for a team that releases several times a day.**
Separate images for the front end (nginx) and the API, built once per commit and promoted unchanged, with runtime configuration and secrets from the platform. Keep one origin through a reverse proxy or ingress that routes `/api` to the API, to avoid CORS and keep cookies and XSRF simple. Serve hashed bundles with long-lived caching, optionally through a CDN, and `index.html` with `no-cache`. Keep the previous release's bundles available for a while after a deployment, because open tabs still lazy-load old chunk names. Run migrations as a gated step that stays backward compatible with the previous API version, so either version can run during the rollout. Recommendation: two images behind one origin, immutable artifacts, backward-compatible migrations and a fast rollback that only switches image tags.

**Q14. After a deployment, some users see a blank page and console errors saying a chunk failed to load. What is happening, and how do you prevent it?**
Users with the app already open, or with a cached `index.html`, still reference the previous build's chunk names. The new deployment replaced the files, so lazy routes request chunks that no longer exist and get 404s, or the fallback returns `index.html` for a `.js` URL and the browser rejects HTML as a script. Check the `Cache-Control` header on `index.html` and whether a CDN caches it, then check whether missing `.js` requests return 404 or HTML. Fixes: `no-cache` on `index.html`, 404 rather than the fallback for missing files, keeping one or two previous builds' assets on the server or CDN, and handling chunk load failures in the app by offering a reload. Recommendation: deploy assets additively and clean up old ones later, and treat "new version available, reload" as a normal path (the service worker update flow in [Topic 38](../38-pwa-and-service-workers/notes.md) is one way).

**Q15. The production build started failing on the `initial` budget after a dependency update. How do you handle it?**
Do not raise the budget first. Compare the build's initial chunk sizes with the previous successful build to see what grew, then analyze the bundle (the CLI can write a stats file for a bundle analyzer, [Topic 36](../36-performance-optimization/notes.md)). Typical causes: a library that became CommonJS or stopped being tree-shakable, an import of a whole package instead of one entry point, or a component that moved into the eager part of the app. Fix by importing narrower entry points, lazy-loading the feature or wrapping the heavy part in `@defer`, or choosing a lighter library. Raise the budget only for growth that is deliberate and reviewed. Recommendation: keep the error threshold in CI, record the decision when you change it, and track initial size per release so growth is visible before it hits the limit.

**Q16. Should the Angular app live in the same repository and pipeline as the ASP.NET Core API?**
One repository gives atomic changes across the contract (an API change and the client change in one pull request), one place to regenerate the OpenAPI client ([Topic 26](../26-openapi-generated-clients/notes.md)), and simple end-to-end tests. Separate repositories give independent ownership and release cadence, at the price of versioning the API contract and coordinating changes. Even in one repository, keep separate jobs and path filters so a CSS change does not rebuild the API, and separate images so each half can be released and rolled back alone. Recommendation: one repository with separate pipelines per project for a single team owning both; separate repositories with a versioned, generated API contract when different teams own them.

> **Note:** Related questions answered elsewhere: [Dev proxy, CORS and configuration](../24-dev-proxy-cors-and-configuration/notes.md) (the dev-server proxy, CORS in ASP.NET Core, build-time vs runtime configuration), [Security](../39-security/notes.md) (CSP nonces when ASP.NET Core serves `index.html`, security headers), [SSR, hydration and prerendering](../37-ssr-hydration-prerendering/notes.md) (when production does need Node), [Performance optimization](../36-performance-optimization/notes.md) (bundle analysis, lazy loading, `@defer`), [End-to-end testing](../33-end-to-end-testing/notes.md) (Playwright against the composed stack).

## References

- [Angular: Building Angular apps](https://angular.dev/tools/cli/build)
- [Angular: Deployment](https://angular.dev/tools/cli/deployment)
- [Angular: Migrating to the new build system](https://angular.dev/tools/cli/build-system-migration)
- [Microsoft Learn: StaticFilesEndpointRouteBuilderExtensions.MapFallbackToFile](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.builder.staticfilesendpointroutebuilderextensions.mapfallbacktofile)
- [Microsoft Learn: Static files in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/static-files)
- [Microsoft Learn: Create an ASP.NET Core app with Angular in Visual Studio](https://learn.microsoft.com/en-us/visualstudio/javascript/tutorial-asp-net-core-with-angular)
- [Microsoft Learn: Configure ASP.NET Core to work with proxy servers and load balancers](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer)
- [Microsoft Learn: EF Core migrations bundles](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/applying#bundles)
- [nginx: ngx_http_core_module (`try_files`, `location`)](https://nginx.org/en/docs/http/ngx_http_core_module.html)
- [nginx: ngx_http_headers_module (`add_header`)](https://nginx.org/en/docs/http/ngx_http_headers_module.html)
- [Docker Docs: Compose file reference](https://docs.docker.com/reference/compose-file/)
- [GitHub Docs: Building and testing Node.js](https://docs.github.com/en/actions/use-cases-and-examples/building-and-testing/building-and-testing-nodejs)
