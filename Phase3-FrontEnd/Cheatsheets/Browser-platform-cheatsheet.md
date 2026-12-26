# Browser Platform Cheatsheet

Practical model for rendering, storage, networking, security, performance, observers, routing, and workers.

## Rendering Pipeline

`HTML → DOM`, `CSS → CSSOM`, then style calculation → layout → paint → composite. HTML parsing is incremental; classic scripts block parsing, CSS in `<head>` blocks first paint, and CSS can also delay classic scripts that inspect style/layout. `defer` and modules download in parallel and run after parsing; `async` is unordered.

| Cost | Examples |
|---|---|
| Layout + paint + composite | Width/height, padding, text, DOM structure, flex/grid geometry. |
| Paint + composite | Color, background, shadow, border radius. |
| Often composite-only | `transform`, `opacity` on composited layer. |

Batch layout reads then writes. Reading `offsetWidth`, `getBoundingClientRect()`, etc. after a style write can force synchronous layout; alternating read/write causes layout thrash. `requestAnimationFrame` is for pre-paint visual work, not a timer. Keep `will-change` rare: layers consume memory and can create containing/stacking contexts.

## Storage Choices

| Store | Scope / lifetime | Contents / cost | Typical use |
|---|---|---|---|
| Cookie | Domain/path and expiration; sent on matching requests | Small (~4 KB); request overhead | Server session identifier. Prefer `HttpOnly; Secure; SameSite=Lax`, host-only; `__Host-` requires Secure, Path=/, no Domain. |
| `localStorage` | Origin, until removal | String-only, sync, ~5 MB, XSS-readable | Preferences and small non-sensitive state. |
| `sessionStorage` | Per tab session | String-only, sync | Per-tab wizard/temporary state. |
| IndexedDB | Origin, persistent/evictable | Async transactions, structured clone, larger quota | Structured/offline data, files, workers. |
| Cache API | Origin, persistent/evictable | Request/Response pairs | Service-worker HTTP/offline cache. |

`no-store` is not stored; `no-cache` may store but must revalidate. Do not put auth tokens/secrets in Web Storage. Cookies are ambient credentials and create CSRF risk; XSS can still act as the user even if tokens are HttpOnly. Handle IndexedDB version migrations and blocked upgrades; do network work outside active write transactions.

## Networking and Caching

Origin = scheme + host + port. Site is scheme + registrable domain. Same-origin policy allows many cross-origin sends/embeds but blocks reading response/DOM/storage.

| Request | CORS behavior |
|---|---|
| Simple GET/HEAD/POST with safelisted headers/content types | Sent; browser may hide response if ACAO missing. Side effect may already have occurred. |
| PUT/PATCH/DELETE, `Authorization`, JSON content type/custom header | Browser preflights with `OPTIONS`; real request waits for successful allow response. |
| Credentialed | Client `credentials: "include"` plus exact ACAO and `Access-Control-Allow-Credentials: true`; wildcard origin forbidden. |

CORS is a browser read policy, not API authentication or CSRF protection. Debug the Network panel: preflight status, redirect, middleware order, and error response headers. `mode: "no-cors"` yields unreadable opaque response; it does not fix CORS.

| Cache directive / validator | Effect |
|---|---|
| `max-age=N` / `s-maxage=N` | Freshness for private/shared cache. |
| `private` / `public` | User cache only / shared cache permitted. |
| `no-cache` / `no-store` | Revalidate before reuse / do not store. |
| `immutable` | Do not revalidate while fresh; useful for hashed assets. |
| `stale-while-revalidate=N` | May serve stale while refresh happens. |
| `ETag` / `If-None-Match` | Entity validation; 304 reuses stored body. |
| `Last-Modified` / `If-Modified-Since` | Date validator, one-second granularity. |

Typical deploy strategy: HTML revalidate (`no-cache`), fingerprinted assets long-lived immutable; vary cache key correctly (`Vary: Origin`, content encoding, etc.).

## Security Model

| Threat | First-line defense |
|---|---|
| XSS | Render text with safe DOM APIs/framework escaping; sanitize allowed rich HTML; strict CSP and Trusted Types as defense-in-depth. |
| CSRF | For cookie auth use anti-forgery token, SameSite, Origin checks; never mutate on GET. |
| Clickjacking | CSP `frame-ancestors`; allow only required embed origins. |
| Unsafe link | Parse URL and allowlist `http:`/`https:` (and intentional schemes); use noopener for new tabs. |
| Supply chain | Minimise/pin/review dependencies and third-party scripts; SRI for fixed CDN assets. |
| `postMessage` | Exact `targetOrigin`; receiver checks `event.origin` and validates payload. |

CSP: prefer nonce/hash strict policy; avoid `unsafe-inline` and `unsafe-eval`; deploy Report-Only first. Never rely on client validation for authorization, file safety, or data integrity. The separate [Web Application Security Notes](../Web%20Application%20Security%20Notes.md) adds server-side controls and a release checklist.

## Performance and Core Web Vitals

| Metric | Meaning | Good |
|---|---|---|
| LCP | Largest contentful paint | ≤ 2.5 s |
| INP | Interaction-to-next-paint over visit | ≤ 200 ms |
| CLS | Unexpected visual movement | ≤ 0.1 |
| TTFB / FCP | First response byte / first content paint | Diagnose server and render-blocking work. |
| TBT | Lab proxy: long-task blocking beyond 50ms | Useful in Lighthouse, not field INP. |

Find the LCP element and split TTFB, resource delay, resource transfer, render delay. Put critical assets in HTML, size/compress images, give LCP image high priority (never lazy-load it), reserve dimensions, reduce blocking CSS/JS. Keep JS small, split noncritical code, chunk long tasks or use workers. Field data answers whether users suffer; lab traces help explain why. Use RUM segmented by route/device/release and CI budgets.

## Observers, Navigation, Workers

| API | Watches / use |
|---|---|
| `IntersectionObserver` | Visibility thresholds; lazy loading, sentinel-based pagination, impression tracking. |
| `ResizeObserver` | Element size; charts/canvas, responsive measurements. Use container queries for CSS layout changes. |
| `MutationObserver` | Batched DOM mutation records; third-party DOM integration, not app state substitute. |
| `PerformanceObserver` | Performance entries and RUM. Check supported entry types. |
| History API | `pushState`/`replaceState` modify same-origin URL without load; `popstate` for back/forward, not push. |
| Navigation API | Unified navigation interception where supported; feature-detect/fallback. |
| Dedicated Worker | Separate thread, `postMessage`; no DOM. Transfer large buffers where practical. |
| Service Worker | Proxy/cache/offline/PWA lifecycle; secure context, explicit update/cache version strategy. |
| BroadcastChannel | Same-origin tabs/workers message each other without storage polling. |

SPA router must handle same-origin eligible links only, modifier/middle-click/download/target cases, back/forward, focus/title/scroll, abort stale requests, and server fallback for direct route loads. Infinite scroll should keep a “Load more” alternative; keyboard users need access to content.

## Topic Index

| # | Original note |
|---|---|
| 01 | [Rendering pipeline](../04-browser-platform/01-rendering-pipeline/notes.md) |
| 02 | [Storage and cookies](../04-browser-platform/02-storage-and-cookies/notes.md) |
| 03 | [Networking, CORS, caching](../04-browser-platform/03-networking-cors-caching/notes.md) |
| 04 | [XSS, CSRF, CSP](../04-browser-platform/04-security-xss-csrf-csp/notes.md) |
| 05 | [Web performance](../04-browser-platform/05-web-performance/notes.md) |
| 06 | [Observers, History, workers](../04-browser-platform/06-observers-history-workers/notes.md) |