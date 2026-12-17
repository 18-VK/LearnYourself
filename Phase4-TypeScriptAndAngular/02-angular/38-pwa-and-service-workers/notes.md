# PWA and Service Workers

> Angular · Topic 38 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **service worker** is a script the browser runs separately from your pages. It sits between the app and the network, so it can answer requests from a cache: the app then loads instantly on repeat visits and keeps working offline. A **Progressive Web App** (PWA) is a web app with a web app manifest and, usually, a service worker, so it can be installed and launched like a native app. Writing a service worker by hand is error-prone (caching, versioning, updates), so Angular ships its own: `@angular/service-worker`, driven by a JSON configuration instead of code. This note covers adding it with `@angular/pwa`, the `ngsw-config.json` file, caching strategies, offline support, telling users that a new version is ready with `SwUpdate`, and running it behind ASP.NET Core. The browser mechanics (lifecycle, Cache API, install prompts) are in Phase 3: [Service Workers](../../../Phase3-FrontEnd/04-browser-platform/06-observers-history-workers/notes.md#service-workers) and the [Cache API](../../../Phase3-FrontEnd/04-browser-platform/02-storage-and-cookies/notes.md#cache-api).

## What the Angular service worker does

- **Caches the app as one version.** At build time the CLI writes `ngsw.json`, a manifest listing every file with a hash of its content. The service worker downloads and caches the files of one manifest together, and a running tab always uses files from a single version, never a mix of old and new.
- **Serves the app from the cache.** Repeat visits load `index.html`, JavaScript and CSS from the cache, without waiting for the network. Navigation requests (a typed URL, a refresh on `/tasks/42`) are answered with the cached `index.html`, so deep links work offline.
- **Checks for updates in the background.** Every time the app is opened or refreshed, it fetches `ngsw.json`. If the hashes changed, it downloads only the changed files and uses the new version on the next load.
- **Caches selected API responses** if you configure `dataGroups`.
- **Requires HTTPS.** Service workers only register on secure origins; `localhost` is exempt for development.

The angular.dev guide calls it "a basic caching utility for simple offline support with a limited featureset". That is the trade-off:

| | Hand-written service worker (or Workbox) | Angular service worker |
| --- | --- | --- |
| Configuration | JavaScript code | `ngsw-config.json` |
| Versioning and atomic updates | You build it | Built in, from the build's file hashes |
| Update notifications in the app | `postMessage` plumbing | `SwUpdate` service |
| Custom logic (background sync, request queueing, custom routing) | Anything | Not supported |

## Adding it: `ng add @angular/pwa`

```bash
ng add @angular/pwa
```

The schematic:

- adds the `@angular/service-worker` package;
- creates `ngsw-config.json` and sets `"serviceWorker": "ngsw-config.json"` in the **production** build configuration of `angular.json`;
- creates `manifest.webmanifest` and a set of icons (72 to 512 px), and links the manifest from `index.html`;
- registers the service worker in `app.config.ts`:

```ts
// app.config.ts
import { ApplicationConfig, isDevMode } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';

export const appConfig: ApplicationConfig = {
  providers: [
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),                          // off in development
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
```

`registerWhenStable:30000` registers the worker once the app is stable (no pending work), or after 30 seconds at most, so registration and its downloads do not compete with the first render. The alternatives are `registerImmediately` and `registerWithDelay:<milliseconds>`.

The generated manifest describes how the installed app looks (`name`, `short_name`, `display: "standalone"`, `scope`, `start_url`, icons); edit the names and colours. Which browsers offer installation, and when, is covered in [PWA basics](../../../Phase3-FrontEnd/04-browser-platform/06-observers-history-workers/notes.md#pwa-basics).

### Testing it locally

`ng serve` uses the development configuration, which has no service worker. Test against a production build:

```bash
ng build
npx http-server -p 8080 -c-1 dist/my-app/browser   # -c-1 disables http-server's own caching
```

Open `http://localhost:8080`, then in Chrome DevTools: **Application → Service workers** shows the registered worker; **Network → Throttling → Offline** and a reload shows the app loading from the worker (requests show `(ServiceWorker)` in the Size column). `ng serve --configuration=production` also enables the worker during development. The worker's own state is at `/ngsw/state` (for example `http://localhost:8080/ngsw/state`).

## `ngsw-config.json`

The file the schematic generates:

```json
{
  "$schema": "./node_modules/@angular/service-worker/config/schema.json",
  "index": "/index.html",
  "assetGroups": [
    {
      "name": "app",
      "installMode": "prefetch",
      "resources": {
        "files": [
          "/favicon.ico",
          "/index.csr.html",
          "/index.html",
          "/manifest.webmanifest",
          "/*.css",
          "/*.js"
        ]
      }
    },
    {
      "name": "assets",
      "installMode": "lazy",
      "updateMode": "prefetch",
      "resources": {
        "files": [
          "/**/*.(svg|cur|jpg|jpeg|png|apng|webp|avif|gif|otf|ttf|woff|woff2)"
        ]
      }
    }
  ]
}
```

| Top-level property | Purpose |
| --- | --- |
| `index` | The file served for navigation requests, usually `/index.html` |
| `assetGroups` | Files that belong to the app version: JavaScript, CSS, images, fonts |
| `dataGroups` | API and other data requests, with their own caching strategy |
| `navigationUrls` | Which URLs count as navigations to the app (and get `index.html`) |
| `navigationRequestStrategy` | `performance` (default: serve the cached `index.html`) or `freshness` (try the network first) |
| `appData` | Free-form data about this version, included in update events (e.g. release notes) |

### Asset groups

| Setting | `prefetch` | `lazy` |
| --- | --- | --- |
| `installMode` (first install) | Download every matching file up front | Cache a file the first time it is requested |
| `updateMode` (new version) | Download the changed files up front | Fetch them again only when requested |

The generated `app` group prefetches all root-level JavaScript, including lazy-route and `@defer` chunks, so the whole app works offline after the first visit. Images and fonts are cached lazily but refreshed eagerly once cached. Files listed in asset groups belong to the version: they are checked against the hashes in `ngsw.json` and updated together.

### Data groups

Data groups cache API responses. Only `GET` and `HEAD` requests are cached; anything else always goes to the network.

```json
"dataGroups": [
  {
    "name": "catalogue",
    "urls": ["/api/categories", "/api/products/**"],
    "cacheConfig": {
      "strategy": "performance",
      "maxSize": 100,
      "maxAge": "1d"
    }
  },
  {
    "name": "news",
    "urls": ["/api/news"],
    "cacheConfig": {
      "strategy": "freshness",
      "maxSize": 20,
      "maxAge": "3d",
      "timeout": "3s"
    }
  }
]
```

| `cacheConfig` field | Meaning |
| --- | --- |
| `strategy` | `performance` (cache first) or `freshness` (network first) |
| `maxSize` | Maximum number of cached responses; the oldest are evicted |
| `maxAge` | How long a cached response may be used: `d`, `h`, `m`, `s` and `u` (milliseconds) units, e.g. `3d12h` |
| `timeout` | With `freshness`: how long to wait for the network before falling back to the cache |
| `refreshAhead` | How long before `maxAge` expires to refresh the response from the network |
| `version` (on the group) | Bump it when the response format changes, to discard incompatible cached data |

### Navigation URLs and server routes

By default every URL without a file extension counts as a navigation into the app (`navigationUrls` defaults to `/**` minus paths with a `.` or `__`). When Angular is served by the same ASP.NET Core app as the API, that includes server pages such as `/swagger` or an authentication callback: typed into the address bar, the worker answers them with the Angular `index.html`. Exclude them:

```json
"navigationUrls": [
  "/**",
  "!/**/*.*",
  "!/**/*__*",
  "!/**/*__*/**",
  "!/api/**",
  "!/swagger/**"
]
```

A single request can skip the worker entirely with an `ngsw-bypass` header or query parameter, for example `this.http.get(url, { headers: { 'ngsw-bypass': '' } })`.

## Caching strategies

The generic strategies from [Caching strategies](../../../Phase3-FrontEnd/04-browser-platform/06-observers-history-workers/notes.md#caching-strategies) map onto Angular's settings like this:

| Generic strategy | Angular setting | Use it for |
| --- | --- | --- |
| Cache first, versioned (precache) | `assetGroups` with `installMode: prefetch` | The app shell: hashed JavaScript and CSS, `index.html` |
| Cache on first use | `assetGroups` with `installMode: lazy` | Images, fonts, large rarely used assets |
| Cache first with expiry | `dataGroups` with `strategy: performance` and `maxAge` | Data that changes rarely: categories, country lists |
| Network first, cache as fallback | `dataGroups` with `strategy: freshness` and `timeout` | Data that should be current but is still useful offline |
| Network only | No matching group (or `ngsw-bypass`) | Writes, personal data, anything live |

**Personal data deserves care.** The service worker's cache belongs to the browser profile and the origin, not to the logged-in user, and it survives logout. The Task API's `GET api/Task` and `GET api/Project` return the caller's own data behind a bearer token; caching them in a data group would let the next person on a shared computer see them offline. Leave personal API data network-only, or keep it in IndexedDB that your code clears on logout ([Storage and cookies](../../../Phase3-FrontEnd/04-browser-platform/02-storage-and-cookies/notes.md)).

## Offline support

What works offline with the default configuration: the whole app shell, every route (lazy chunks are prefetched), and the images and fonts already visited. What does not: API calls, unless a data group caches them.

Design the offline experience explicitly:

```ts
import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class NetworkStatus {
  // navigator.onLine === true only means "has a network connection", not "the API is reachable"
  readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);

  constructor() {
    if (typeof window === 'undefined') return; // nothing to watch during SSR
    window.addEventListener('online', () => this.online.set(true));
    window.addEventListener('offline', () => this.online.set(false));
  }
}
```

- **Show the state.** A banner when offline, disabled "Save" buttons, and cached data labelled with its age.
- **Treat a failed request as possibly offline**, whatever `navigator.onLine` says: a captive portal or a down API looks "online".
- **Writes need your own code.** The Angular service worker does not queue failed `POST`/`PUT` requests. An offline-capable form has to store pending changes in IndexedDB, replay them when the connection returns, and cope with conflicts; the API should accept an idempotency key so a replayed request is not applied twice.

## Updates: telling users a new version is ready

After a deploy, the flow is:

1. A user opens or refreshes the app; it still loads the **old** version from the cache.
2. The worker fetches `ngsw.json`, sees new hashes and downloads the changed files in the background.
3. Open tabs keep running the old version. The next load, in any tab, gets the new one.

So by default users run the previous version for one extra visit, and a tab that stays open for days never changes. The `SwUpdate` service lets the app notice and offer a reload:

```ts
import { ApplicationRef, Injectable, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { concat, filter, first, interval } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class AppUpdates {
  private readonly swUpdate = inject(SwUpdate);
  private readonly appRef = inject(ApplicationRef);

  readonly updateReady = signal(false);
  readonly mustReload = signal<string | null>(null);

  constructor() {
    if (!this.swUpdate.isEnabled) return; // false in development and in browsers without service workers

    // A new version has been downloaded and is ready
    this.swUpdate.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
      .subscribe(() => this.updateReady.set(true));

    // The cached version is broken (e.g. an evicted chunk the server no longer has)
    this.swUpdate.unrecoverable.subscribe((e) => this.mustReload.set(e.reason));

    // Long-lived tabs: check every 6 hours, starting only once the app is stable
    const appIsStable$ = this.appRef.isStable.pipe(first((stable) => stable));
    concat(appIsStable$, interval(6 * 60 * 60 * 1000)).subscribe(() => {
      this.swUpdate.checkForUpdate().catch((err) => console.error('Update check failed', err));
    });
  }

  reload() {
    document.location.reload();
  }
}
```

```ts
import { Component, inject } from '@angular/core';
import { AppUpdates } from './app-updates';

@Component({
  selector: 'app-update-banner',
  template: `
    @if (updates.mustReload(); as reason) {
      <div role="alert">The app must reload ({{ reason }}). <button (click)="updates.reload()">Reload</button></div>
    } @else if (updates.updateReady()) {
      <div role="status">A new version is available. <button (click)="updates.reload()">Reload</button></div>
    }
  `,
})
export class UpdateBanner {
  protected readonly updates = inject(AppUpdates);
}
```

| `versionUpdates` event `type` | Meaning |
| --- | --- |
| `VERSION_DETECTED` | A new version was found and is downloading |
| `VERSION_READY` | It is downloaded and will be used on reload (`currentVersion`, `latestVersion` carry the hashes and `appData`) |
| `VERSION_INSTALLATION_FAILED` | Downloading it failed |
| `NO_NEW_VERSION_DETECTED` | An update check found nothing new |

Notes on the details:

- **Reload, do not hot-swap.** `activateUpdate()` switches the tab to the new version without a reload, but the page keeps the old JavaScript already in memory while new lazy chunks would come from the new version. angular.dev recommends a reload unless you are certain this is safe.
- **Ask before reloading**, so a user does not lose a half-filled form. Reloading silently is acceptable only on screens without unsaved state.
- **Wait for stability before polling.** Starting `interval` at startup keeps the app from ever becoming stable, which delays the worker's registration until the 30-second limit.

## Running behind ASP.NET Core

- **HTTPS everywhere** except `localhost`; the service worker will not register over plain HTTP.
- **Keep the worker files out of long-lived caches.** `ngsw-worker.js`, `ngsw.json` and `index.html` must always be revalidated; the hashed JavaScript and CSS files can be cached for a year. A CDN that caches `ngsw.json` for hours delays every update by hours.

```csharp
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        if (ctx.File.Name is "ngsw-worker.js" or "ngsw.json")
            ctx.Context.Response.Headers.CacheControl = "no-cache";
    }
});
```

- **Do not let anything rewrite the built files.** If a proxy or CDN minifies or injects content into JavaScript or HTML, the file no longer matches its hash in `ngsw.json`. The worker then treats that version as broken and falls back to the network (a degraded state such as `EXISTING_CLIENTS_ONLY` or `SAFE_MODE`, visible at `/ngsw/state`).
- **Content types:** ASP.NET Core's static file middleware already serves `.webmanifest` as `application/manifest+json`.
- **Exclude server routes** (`/api`, `/swagger`, authentication callbacks) from `navigationUrls`, as shown above.

### The kill switch

A service worker can keep serving a broken release from its cache even after the server is fixed. Angular provides two ways out:

- **Delete or rename `ngsw.json` on the server.** When the worker's request for it returns `404`, the worker removes all its caches and unregisters itself.
- **Deploy `safety-worker.js`** (shipped in `@angular/service-worker`) at the URL of the worker script, `ngsw-worker.js`. Browsers install it as an update; it unregisters itself and clears the caches. angular.dev advises leaving it in place permanently once used, because users who have not visited since may still run the old worker.

Rehearse this before you need it; the deploy pipeline should be able to do either within minutes.

## Common Mistakes

- **Testing with `ng serve`** and concluding the service worker does not work: the development configuration does not include it. Use a production build.
- **Serving `ngsw.json` or `ngsw-worker.js` with long cache headers** (on the server or a CDN), which delays every update.
- **Caching personal API responses in `dataGroups`**, which survive logout and are shared by everyone using that browser profile.
- **Expecting the Angular service worker to queue offline writes.** It does not; offline writes need IndexedDB and your own sync code.
- **Not handling `VERSION_READY`**, so users run an old version until they happen to reload twice, and long-lived tabs never update.
- **Calling `activateUpdate()` without a reload**, mixing old in-memory code with new chunks.
- **Leaving `navigationUrls` at its default** when the API, Swagger or login callbacks share the origin: the worker answers them with `index.html`.
- **A CDN or proxy that modifies built files**, so hashes stop matching and the worker falls back to degraded mode.
- **No rehearsed kill switch**, so a bad release stays cached for users even after the server is fixed.

## Key Takeaways

- The Angular service worker caches the app as one versioned unit, described by `ngsw.json` hashes, and updates it atomically in the background.
- `ng add @angular/pwa` adds the package, the manifest and icons, `ngsw-config.json`, and `provideServiceWorker` (disabled in development).
- `assetGroups` cache the app's own files (`prefetch` or `lazy`); `dataGroups` cache API `GET`s with `performance` (cache first) or `freshness` (network first with a timeout).
- Offline reads come from the cache; offline writes need your own IndexedDB queue and an idempotent API.
- A new version is used on the next load; listen for `VERSION_READY` with `SwUpdate`, ask the user, and reload.
- In production: HTTPS, no long caching of `ngsw.json`, `ngsw-worker.js` and `index.html`, no rewriting of built files, server routes excluded from navigation, and a tested kill switch.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a PWA, and what does `ng add @angular/pwa` add to an Angular project?**
A Progressive Web App is a web app that can be installed and launched like a native app and can work offline; it needs HTTPS, a web app manifest and usually a service worker. The schematic adds `@angular/service-worker`, creates `ngsw-config.json` and `manifest.webmanifest` with a set of icons, links the manifest from `index.html`, sets the `serviceWorker` option in the production build configuration, and registers the worker with `provideServiceWorker('ngsw-worker.js', ...)` in `app.config.ts`.

**Q2. What is `ngsw-config.json`, and what is the difference between `assetGroups` and `dataGroups`?**
It is the configuration the CLI turns into `ngsw.json` at build time. `assetGroups` list the app's own files (JavaScript, CSS, `index.html`, images, fonts); they belong to an app version, are checked against content hashes and update together. `dataGroups` describe API and other data URLs, each with its own caching strategy, maximum size and maximum age; they are not part of the app version, and only `GET` and `HEAD` requests are cached.

**Q3. Why doesn't the service worker run with `ng serve`?**
The schematic registers the worker with `enabled: !isDevMode()` and adds the `serviceWorker` option only to the production build configuration, so a development build neither generates nor registers `ngsw-worker.js`. That is deliberate: a caching worker during development would serve stale code after every change. Test with `ng build` and a static server (`npx http-server -c-1 dist/<project>/browser`), or `ng serve --configuration=production`.

**Q4. Why do service workers require HTTPS?**
A service worker can intercept and answer every request of its origin, and it stays installed between visits. If it could be installed over plain HTTP, an attacker on the network (public Wi-Fi) could inject a malicious worker that keeps controlling the site long after the user leaves that network. So browsers only register service workers on secure origins, with `localhost` exempt for development.

**Q5. What is the difference between `installMode: prefetch` and `installMode: lazy`?**
`prefetch` downloads and caches every file in the group as soon as the worker installs, so everything is available offline immediately, at the cost of bandwidth on the first visit. `lazy` caches a file only the first time the app requests it, which suits large or rarely used assets. `updateMode` makes the same choice for new versions: the default `assets` group is `lazy` to install but `prefetch` to update, so files already cached are refreshed eagerly.

### Mid-level (2–4 years)

**Q6. When do you use `performance` and when `freshness` in a data group?**
`performance` is cache first: a cached response younger than `maxAge` is served without contacting the network, which is fast but can be stale; use it for data that changes rarely, such as categories or settings. `freshness` is network first: it tries the network and falls back to the cache when the request fails or takes longer than `timeout`; use it for data that should be current but is still useful offline, such as a news list. Live or personal data should match no data group at all.

**Q7. After a deploy, users report they still see the old version. Why, and what do you do?**
That is the default behaviour: when the app is opened, the worker serves the cached old version immediately and downloads the new one in the background, which is used on the next load; open tabs never switch on their own. It gets worse if `ngsw.json` or `ngsw-worker.js` is cached by the server or a CDN, because then the worker does not even see the new version. Fix the caching headers, listen for `VERSION_READY` with `SwUpdate` and offer a reload, and call `checkForUpdate()` periodically (after the app is stable) for tabs that stay open for days.

**Q8. How do you implement a "new version available" prompt?**
Inject `SwUpdate`, return early if `isEnabled` is false, and filter `versionUpdates` for events of type `VERSION_READY`; set a signal that a banner component shows, with a button that calls `document.location.reload()`. Add a periodic `checkForUpdate()` that starts only after `ApplicationRef.isStable` (polling from startup would delay the worker's registration), and handle `checkForUpdate()` rejections. Prefer a reload over `activateUpdate()`, and let the user choose the moment so unsaved work is not lost.

**Q9. What is the `unrecoverable` event in `SwUpdate`?**
It fires when the worker cannot keep serving the version a tab is running: for example, the browser evicted a lazy-loaded chunk from the cache to save space, and the server no longer has that file because a newer version was deployed. Loading that chunk would fail. The only safe recovery is a full reload onto the current version, so subscribe to `swUpdate.unrecoverable`, tell the user (the event has a `reason`) and reload.

**Q10. Is it safe to cache API responses in `dataGroups`?**
For public, non-personal data with a known freshness requirement, yes. Personal data is the problem: the cache belongs to the browser profile and origin, not to the user, survives logout, and the URL (for example the Task API's `GET api/Task`) is the same for every user, so the next person on a shared computer could see the previous user's tasks offline. Mutations are never cached (only `GET` and `HEAD`). For personal offline data, use IndexedDB with explicit clearing on logout, and keep data groups for public reference data.

**Q11. The app is served by the same ASP.NET Core site as the API. After adding the service worker, opening `/swagger` in the browser shows the Angular app. Why?**
The worker treats any same-origin URL without a file extension as a navigation into the app (`navigationUrls` defaults to `/**` minus paths containing a `.` or `__`) and answers it with the cached `index.html`. `/swagger`, `/api/...` and authentication callbacks match that pattern. Add exclusions such as `"!/api/**"` and `"!/swagger/**"` to `navigationUrls` (keeping the default entries), or serve those endpoints from a different origin.

### Senior (5+ years)

**Q12. A release with a broken bundle went out, and users who loaded it are stuck even after you deployed a fix. How do you recover, and how do you prevent it?**
Users stuck on a cached broken version usually recover on the next load once the fixed `ngsw.json` is reachable, so first check that `ngsw.json` and `ngsw-worker.js` are not cached by a CDN or the server, and purge them. If the worker itself is the problem, use a kill switch: make `ngsw.json` return 404 (the worker deletes its caches and unregisters), or serve `safety-worker.js` at the `ngsw-worker.js` URL, which unregisters itself and clears the caches; leave it in place long enough to reach infrequent users. Prevention: correct cache headers for the worker files, never rewrite built files after the build, a `VERSION_READY` prompt and `unrecoverable` handling in the app, smoke tests that load the previous release and then update to the new one, and a documented, rehearsed kill-switch step in the pipeline. Recommendation: treat the service worker as deployment infrastructure with its own rollback plan, not as a build flag.

**Q13. Field technicians need to create and edit tasks offline and sync later. How would you design it with Angular and the Task API?**
The Angular service worker covers the app shell and cached reads, but not offline writes, so the core is application code. Keep the user's tasks in IndexedDB as the local source of truth, write changes there first, and record each change in an outbox with a client-generated id. When the connection returns (and on app start), replay the outbox in order, sending an idempotency key so the API ignores duplicates, and pull server changes since the last sync. Decide the conflict rule with the business (last-write-wins per field, or a conflict list for the user) and add a version or timestamp to the API's task model so conflicts can be detected. Encrypt or clear local data on logout, because devices are shared. Recommendation: only build this if offline editing is a real requirement; it touches the API contract (idempotency, versions, delta queries) as much as the front end, so design both together and test with flaky networks, not just "offline" mode.

**Q14. Should an internal admin app, used only on office desktops, become a PWA?**
The benefits are faster repeat loads (the shell comes from the cache), installation as a desktop window, and resilience to brief network drops. The costs are an extra component in every deploy: update prompts, cache headers, kill-switch planning, `navigationUrls` exclusions when the API shares the origin, and the risk that users run an old version against a newer API. For an office app on a reliable network, good HTTP caching of the hashed bundles already gives most of the load-time benefit. Recommendation: skip the service worker unless offline use or installation is an actual requirement; if you add it, also make the API tolerate the previous client version for a while, because some users will run it.

**Q15. After moving behind a new CDN, the `/ngsw/state` page reports `EXISTING_CLIENTS_ONLY` or `SAFE_MODE` and the app loads from the network every time. What is happening?**
The worker validates each downloaded file against its hash in `ngsw.json`. If a file does not match, even after a cache-busting retry, it treats the whole version as invalid and degrades: `EXISTING_CLIENTS_ONLY` keeps existing tabs on their cached version and sends new loads to the network; `SAFE_MODE` sends all traffic to the network. A new CDN commonly causes this by changing file content (HTML or JavaScript minification, script injection, rewriting URLs) or by serving a mix of old and new files during a rolling deploy. Check the response bodies against the build output, turn off content-modifying features for the app's files, purge or version-pin the CDN on deploy so `ngsw.json` and the files it lists come from the same release, and verify `/ngsw/state` after each deploy. Recommendation: make "built files are served byte-for-byte, and `ngsw.json` is published last" an explicit deployment rule, checked by a smoke test.

> **Note:** Related questions answered elsewhere: [Observers, history and workers](../../../Phase3-FrontEnd/04-browser-platform/06-observers-history-workers/notes.md) (the service worker lifecycle, generic caching strategies and install prompts), [Storage and cookies](../../../Phase3-FrontEnd/04-browser-platform/02-storage-and-cookies/notes.md) (IndexedDB, the Cache API and quotas), [Authentication and authorization](../23-authentication-and-authorization/notes.md) (where to keep tokens), [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (cache headers, nginx and CI).

## References

- [Angular: Service worker overview](https://angular.dev/ecosystem/service-workers)
- [Angular: Getting started with service workers](https://angular.dev/ecosystem/service-workers/getting-started)
- [Angular: Service worker configuration](https://angular.dev/ecosystem/service-workers/config)
- [Angular: Service worker communication (`SwUpdate`)](https://angular.dev/ecosystem/service-workers/communications)
- [Angular: Service worker devops (safety worker, degraded states)](https://angular.dev/ecosystem/service-workers/devops)
- [Angular API: SwUpdate](https://angular.dev/api/service-worker/SwUpdate)
- [MDN: Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)
- [MDN: Progressive web apps](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps)
- [web.dev: Learn PWA](https://web.dev/learn/pwa)
- [Microsoft Learn: Static files in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/static-files)
