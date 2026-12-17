# Performance Optimization

> Angular · Topic 36 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

An Angular app can be slow in two different ways. **Load performance** is how much JavaScript, CSS and image data the browser has to download and run before the page is visible and usable. **Runtime performance** is how much work each interaction costs once the app is running: change detection, DOM updates and long JavaScript tasks. Angular gives you tools for both: lazy routes and `@defer` blocks split the code, bundle budgets stop it from growing unnoticed, `NgOptimizedImage` handles the largest image on the page, and virtual scrolling and correct `track` expressions keep long lists cheap. This note covers those tools, how to analyse a bundle, and how each one maps onto Core Web Vitals. It builds on [Web performance](../../../Phase3-FrontEnd/04-browser-platform/05-web-performance/notes.md), which explains the browser side (metrics, loading, caching) without a framework.

## Measure first

Optimizing without a measurement usually fixes the wrong thing. Start from the user-facing metrics and work back to the cause.

### Core Web Vitals in an Angular app

Core Web Vitals are Google's three user-experience metrics, measured at the 75th percentile of real visits. [SEO and Core Web Vitals](../../../Phase3-FrontEnd/01-html/10-seo-and-core-web-vitals/notes.md#core-web-vitals) defines them; this table maps them onto Angular:

| Metric | "Good" threshold | What it measures | Angular levers |
| --- | --- | --- | --- |
| **LCP** (Largest Contentful Paint) | ≤ 2.5 s | When the main content (often a hero image or heading) appears | Small initial bundle, lazy routes, `NgOptimizedImage` with `priority`, SSR or prerendering ([Topic 37](../37-ssr-hydration-prerendering/notes.md)) |
| **INP** (Interaction to Next Paint) | ≤ 200 ms | How long the page takes to respond visibly to clicks, taps and key presses | Less change detection work (`OnPush`, signals, zoneless), `track` in lists, virtual scrolling, moving heavy work off the main thread |
| **CLS** (Cumulative Layout Shift) | ≤ 0.1 | How much visible content jumps while loading | `width` / `height` on images, `@defer` placeholders the same size as the content, not deferring content in the first viewport |

### Tools

| Tool | Answers |
| --- | --- |
| `ng build` output | How big is the initial bundle, and which lazy chunks exist? |
| Bundle analysis (`--stats-json`, source maps) | *Why* is a chunk big: which packages and files are in it? |
| Lighthouse, Chrome Performance panel | Lab measurements of LCP, CLS, long tasks, layout and paint |
| Angular DevTools Profiler | How many change detection runs an interaction causes and which components take the time |
| Field data (the `web-vitals` library, CrUX) | What real users on real devices experience ([lab vs field data](../../../Phase3-FrontEnd/04-browser-platform/05-web-performance/notes.md#lab-data-vs-field-data)) |

## Load performance

### Read the build output

A production `ng build` lists the chunks it produced. The numbers below are illustrative; the shape is what matters:

```text
Initial chunk files   | Names         |  Raw size | Estimated transfer size
main-HASH.js          | main          | 312.10 kB |                84.55 kB
styles-HASH.css       | styles        |  18.02 kB |                 3.90 kB

                      | Initial total | 330.12 kB |                88.45 kB

Lazy chunk files      | Names         |  Raw size | Estimated transfer size
chunk-HASH.js         | admin-routes  |  96.40 kB |                22.10 kB
chunk-HASH.js         | task-chart    |  71.85 kB |                19.70 kB
```

**Initial chunk files** are downloaded before the app can start, so they drive LCP on a cold load. **Lazy chunk files** are loaded later, by a lazy route or a `@defer` block. The job is to move everything the first screen does not need from the first list to the second.

### Lazy routes and preloading

Each route loaded with `loadComponent` or `loadChildren` becomes its own chunk. The syntax is covered in [Routing and lazy loading](../15-routing-and-lazy-loading/notes.md); the performance rules are:

- **Lazy-load every feature that is not on the first screen**, especially large, rarely used ones (admin, reports, settings).
- **Never import a lazy component's file statically elsewhere.** One `import { AdminPage } from './admin/admin-page'` in an eagerly loaded file pulls it back into `main`.
- **Preload when the network is idle** so later navigation is instant. The router can fetch all lazy chunks in the background after the app starts:

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { PreloadAllModules, provideRouter, withPreloading } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [provideRouter(routes, withPreloading(PreloadAllModules))],
};
```

`PreloadAllModules` suits apps with a handful of features. With dozens of large features, write a custom `PreloadingStrategy` that preloads only the routes users are likely to visit next.

### `@defer` blocks: lazy loading inside a template

A lazy route splits code at the page level. A `@defer` block splits it **inside a template**: the components, directives and pipes used only in the block go into a separate chunk, which is loaded when a trigger fires.

```ts
import { Component } from '@angular/core';
import { TaskHistoryChart } from './task-history-chart';

@Component({
  selector: 'app-task-details',
  imports: [TaskHistoryChart],
  template: `
    <h2>Task details</h2>
    <!-- ... the fields users came for ... -->

    @defer (on viewport; prefetch on idle) {
      <app-task-history-chart />
    } @placeholder (minimum 300ms) {
      <div class="chart-skeleton"></div>
    } @loading (after 100ms; minimum 500ms) {
      <p>Loading chart…</p>
    } @error {
      <p>The chart could not be loaded.</p>
    }
  `,
})
export class TaskDetails {}
```

| Block | Shown | Options |
| --- | --- | --- |
| `@defer` | After the chunk has loaded | One or more triggers, plus `prefetch` triggers |
| `@placeholder` | Before loading starts | `minimum` keeps it on screen at least that long, to avoid a flash |
| `@loading` | While the chunk downloads | `after` waits before showing it (fast loads skip it); `minimum` avoids flicker |
| `@error` | If loading fails | — |

The triggers (several can be combined with `;`, and the block loads when any one fires):

| Trigger | Loads when | Typical use |
| --- | --- | --- |
| `on idle` (the default) | The browser is idle | Secondary content that should be ready soon |
| `on viewport` | The placeholder (or a referenced element) scrolls into view | Content below the fold |
| `on interaction` | The user clicks or presses a key on the element | Tabs, "show history" panels |
| `on hover` | The pointer moves over it or it gets focus | Previews, menus |
| `on immediate` | Right after the non-deferred content has rendered | Splitting a heavy widget out of the main bundle |
| `on timer(2s)` | After the given time | Low-priority extras |
| `when condition` | A template expression becomes truthy (one way: it never reverts) | Feature flags, "user expanded the section" |

`on viewport`, `on interaction` and `on hover` watch the placeholder by default, or an element you name with a template reference variable (`on interaction(showHistoryButton)`).

**`prefetch`** separates *downloading* from *rendering*: `@defer (on interaction; prefetch on idle)` fetches the chunk while the browser is idle, so the click renders immediately.

Rules that decide whether deferring actually works:

- **Dependencies must be standalone** components, directives and pipes. NgModule-based dependencies are loaded eagerly.
- **They must not be used outside `@defer` blocks in the same file**, including `viewChild` queries; otherwise they stay in the main chunk.
- **Do not defer what is visible in the first viewport.** It delays LCP and causes layout shift when it appears; give placeholders the same size as the content.
- **Nested `@defer` blocks need different triggers**, otherwise they load one after another in a waterfall.
- **On the server, the placeholder is rendered** and triggers do not run. Rendering the real content on the server needs incremental hydration's `hydrate` triggers ([Topic 37](../37-ssr-hydration-prerendering/notes.md)).

### Bundle budgets

A **budget** is a size limit in `angular.json` that turns bundle growth into a build warning or a build failure. A new project starts with these (the built-in defaults):

```json
"budgets": [
  { "type": "initial", "maximumWarning": "500kB", "maximumError": "1MB" },
  { "type": "anyComponentStyle", "maximumWarning": "4kB", "maximumError": "8kB" }
]
```

| Budget type | Limits |
| --- | --- |
| `initial` | JavaScript and CSS needed to start the app (the "Initial total" line) |
| `bundle` | One named chunk, e.g. `"name": "admin-routes"` for a lazy route |
| `anyComponentStyle` | Any single component's styles |
| `allScript`, `anyScript` | All scripts together / any single script |
| `all`, `any` | All output files together / any single file |

Each budget takes `maximumWarning` / `maximumError` (and `minimumWarning` / `minimumError`), or a `baseline` with relative `warning` / `error`. Because CI runs `ng build`, `maximumError` makes the pipeline fail when someone adds a large dependency to the initial bundle. Set the limits a little above today's size and lower them as you optimize; a budget nobody hits protects nothing. [Performance budgets in CI](../../../Phase3-FrontEnd/04-browser-platform/05-web-performance/notes.md#performance-budgets-in-ci) covers budgets beyond bundle size.

### Bundle analysis: finding out why a chunk is big

```bash
# Writes stats.json (an esbuild metafile) into the output folder
ng build --stats-json

# Or: build with source maps and inspect the files they describe
ng build --source-map
npx source-map-explorer "dist/my-app/browser/*.js"
```

Load `stats.json` into esbuild's bundle analyzer (esbuild.github.io/analyze) to see which packages and source files make up each chunk. What to look for:

- **One large library used for one function**: a full date or utility library, an entire icon set, a charting library on a page few users open. Replace it, import only what you use, or move its users behind `@defer` or a lazy route.
- **The same library twice** in different versions.
- **CommonJS dependencies.** The CLI warns when a package is not an ES module, because CommonJS cannot be tree-shaken (unused code removed). Prefer an ES module alternative; `allowedCommonJsDependencies` in `angular.json` only silences the warning.
- **Barrel files** (`index.ts` that re-exports a whole folder) that drag unrelated code into a chunk.
- **Lazy code in `main`**: a component you meant to lazy-load that is imported statically somewhere.

### Images: `NgOptimizedImage`

Images are usually the largest bytes on a page and often the LCP element. `NgOptimizedImage` is a directive that applies image best practices for you and warns in development when you get them wrong.

```ts
import { Component, input } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';

@Component({
  selector: 'app-project-header',
  imports: [NgOptimizedImage],
  template: `
    <!-- The LCP image: fetched early, never lazy -->
    <img ngSrc="/images/project-banner.jpg" width="1200" height="400" priority />

    <!-- Avatars further down: lazy by default -->
    <img [ngSrc]="avatarUrl()" width="40" height="40" alt="Project owner" />

    <!-- Fills its positioned parent; sizes drives the generated srcset -->
    <div class="cover">
      <img ngSrc="/images/cover.jpg" fill sizes="(max-width: 768px) 100vw, 50vw" alt="" />
    </div>
  `,
  styles: `.cover { position: relative; height: 240px; }`,
})
export class ProjectHeader {
  readonly avatarUrl = input.required<string>();
}
```

| Feature | What it does |
| --- | --- |
| `ngSrc` instead of `src` | Turns the directive on |
| `width` and `height` required (or `fill`) | The browser reserves space, which prevents layout shift (CLS) |
| `priority` | Sets `fetchpriority="high"` and `loading="eager"`, and adds a preload link when rendered on the server; use it on the LCP image |
| Lazy by default | Every other image gets `loading="lazy"` |
| `sizes`, automatic `srcset` | Generates a responsive `srcset` so small screens download small files |
| `placeholder` | Shows a blurred low-resolution version while loading (needs an image loader, or a small data URL) |
| Image loaders | `provideImgixLoader(...)`, `provideCloudinaryLoader(...)` and others, or a custom `IMAGE_LOADER`, build CDN URLs with the right width |

In development it warns when the LCP image has no `priority`, when the rendered aspect ratio distorts the image, and when the image's origin has no preconnect link.

## Runtime performance

### Less change detection work

Change detection is the main runtime cost Angular adds. [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) explains the mechanics; the practical rules are:

- Use `OnPush` and signals, so a change refreshes only the components that read it. Zoneless apps skip the runs Zone.js triggered after every async event.
- **Do not call expensive methods in templates.** A template expression runs on every check of its component:

```ts
import { Component, computed, signal } from '@angular/core';

interface TaskRow { id: string; title: string; done: boolean; }

@Component({
  selector: 'app-task-summary',
  template: `
    <!-- ❌ Filters the whole array on every check -->
    <p>{{ openTasks().length }} open</p>

    <!-- ✅ Recomputed only when tasks() changes -->
    <p>{{ openCount() }} open</p>
  `,
})
export class TaskSummary {
  readonly tasks = signal<TaskRow[]>([]);
  readonly openCount = computed(() => this.tasks().filter((t) => !t.done).length);

  openTasks() {
    return this.tasks().filter((t) => !t.done);
  }
}
```

Reading a signal or a `computed` in a template is cheap, because the value is cached until a dependency changes. A **pure pipe** gives the same caching for formatting work ([Pipes](../10-pipes/notes.md)).

### Lists: a correct `track`

`@for` requires a `track` expression ([Built-in control flow](../04-control-flow/notes.md)). Angular uses it to match each item to its DOM nodes when the array changes, so it can move, insert and remove rows instead of rebuilding the list.

| `track` | When the list changes | Use it for |
| --- | --- | --- |
| `track task.id` | Rows are matched by identity, even when the API returns new objects | Almost everything: data with a unique id |
| `track $index` | Rows are matched by position | Static lists that never reorder, insert or delete |
| `track task` (the object itself) | Rows are matched by reference; new objects mean new DOM | Last resort; the angular.dev guide warns it can make updates much slower |

The two common bugs:

```html
<!-- ❌ Every refetch returns new objects: with `track task` the whole table is destroyed and rebuilt -->
@for (task of tasks(); track task) { <app-task-row [task]="task" /> }

<!-- ❌ A sortable list tracked by position: after sorting, row components and their
     state (an open editor, focus, an expanded panel) stay at the old position -->
@for (task of tasks(); track $index) { <app-task-row [task]="task" /> }

<!-- ✅ Identity from the data -->
@for (task of tasks(); track task.id) { <app-task-row [task]="task" /> }
```

### Virtual scrolling with the CDK

A list of 5,000 rows creates 5,000 sets of DOM nodes and bindings, even though only about 20 are visible. **Virtual scrolling** renders only the rows in (and just around) the viewport and swaps them as the user scrolls. Angular's Component Dev Kit provides it (`npm install @angular/cdk`):

```ts
import { Component, input } from '@angular/core';
import { ScrollingModule } from '@angular/cdk/scrolling';

interface AuditEntry { id: string; message: string; }

@Component({
  selector: 'app-audit-log',
  imports: [ScrollingModule],
  template: `
    <cdk-virtual-scroll-viewport itemSize="48" class="log">
      <div *cdkVirtualFor="let entry of entries(); trackBy: trackById" class="row">
        {{ entry.message }}
      </div>
    </cdk-virtual-scroll-viewport>
  `,
  styles: `
    .log { height: 600px; }   /* the viewport needs a fixed height */
    .row { height: 48px; }    /* must match itemSize */
  `,
})
export class AuditLog {
  readonly entries = input.required<AuditEntry[]>();
  readonly trackById = (_: number, entry: AuditEntry) => entry.id;
}
```

- `*cdkVirtualFor` replaces the loop inside the viewport and takes the same `trackBy` idea as `track`.
- `itemSize` is the row height in pixels; the built-in strategy assumes every row has the same height. A strategy for variable heights has been in `@angular/cdk-experimental` and was not production-ready.
- `minBufferPx` / `maxBufferPx` control how much is rendered beyond the visible area (more buffer means fewer blank rows during fast scrolling, more DOM).
- Rows outside the viewport are not in the DOM, so the browser's find-in-page and some screen-reader navigation cannot see them.

Virtual scrolling solves a *rendering* problem. If the data set is large, the better first step is usually not to download it all: the Task API already pages on the server (`GET api/Task?Status=...&Page=1&PageSize=10`).

### Long tasks and responsiveness

INP suffers when one task blocks the main thread for longer than about 50 ms ([Long tasks and yielding](../../../Phase3-FrontEnd/04-browser-platform/05-web-performance/notes.md#long-tasks-and-yielding)). In Angular apps the usual causes are change detection over huge templates, synchronous processing of large API responses, and handlers that run on every keystroke.

- **Debounce input** that triggers filtering or requests (`debounceTime` in [RxJS operators](../13-rxjs-operators/notes.md)).
- **Move heavy computation to a Web Worker.** `ng generate web-worker <name>` creates a worker file and configures the build for it.
- **Let the server do it.** Sorting, filtering and aggregating thousands of records belongs in the ASP.NET Core API and the database, not in the browser.

### The server side of load performance

Angular's production build gives every JavaScript and CSS file a content hash in its name, so the server can cache them for a year while `index.html` is revalidated on each visit. Compression, cache headers and serving `dist/` from ASP.NET Core are covered in [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md).

## Common Mistakes

- **Deferring above-the-fold content.** It delays LCP and shifts the layout when it appears.
- **Referencing a deferred component outside the `@defer` block** (or a lazy route's component from an eager file), which silently keeps it in the main bundle. Check the build output after adding `@defer`.
- **Placeholders with a different size than the content**, which turns every deferred block into a layout shift.
- **Budgets set far above the real size**, or warnings nobody reads. A budget is only useful if crossing it fails CI.
- **`track $index` on lists that sort, filter or insert**, or `track item` on data refetched from an API.
- **Expensive method calls and getters in templates** instead of `computed` values or pure pipes.
- **Virtual scrolling with rows of varying height**, which makes the scrollbar jump; fix row heights or use pagination.
- **Images without dimensions or a missing `priority` on the LCP image.** `NgOptimizedImage` warns about both in development; read the console.
- **Optimizing without measuring**, for example memoizing components while the real problem is a 600 kB initial bundle.

## Key Takeaways

- Separate load performance (bytes and parsing before the first screen) from runtime performance (work per interaction), and measure each before optimizing.
- Lazy routes split by page, `@defer` splits inside a template; both only work if nothing else imports the deferred code eagerly.
- `@defer` triggers control *when* code loads, `prefetch` controls *when it downloads*; keep first-viewport content out of `@defer`.
- Budgets in `angular.json` make bundle growth fail the build; `--stats-json` and source maps show what is inside a chunk.
- `NgOptimizedImage` enforces dimensions, lazy loading, responsive `srcset` and `priority` for the LCP image.
- At runtime: `OnPush` and signals, `computed` instead of template method calls, `track` by a unique id, and virtual scrolling (or server paging) for long lists.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a `@defer` block, and how is it different from a lazy-loaded route?**
A `@defer` block lazy-loads part of a template: the standalone components, directives and pipes used only inside it are put in a separate chunk and loaded when a trigger fires (idle, viewport, interaction, hover, immediate, timer or a condition). A lazy route does the same for a whole page, when the user navigates to it. Use lazy routes for features and `@defer` for heavy parts of a page that is already loaded, such as a chart below the fold or a rarely opened panel.

**Q2. What does `track` do in `@for`, and what should you track by?**
It tells Angular how to recognise the same item between two versions of the array, so it can keep, move or remove existing DOM nodes instead of recreating them. Track by a unique, stable property such as `task.id`. Use `$index` only for static lists that never reorder, and the object itself only as a last resort, because refetched data creates new objects and forces a full rebuild.

**Q3. What are bundle budgets?**
They are size limits in `angular.json` (for example `initial`, `bundle`, `anyComponentStyle`) with a warning and an error threshold. When the build output crosses the error threshold, `ng build` fails, so a CI pipeline catches a dependency that bloats the initial bundle before it reaches users. A new project starts with 500 kB warning / 1 MB error for the initial bundle.

**Q4. What does `NgOptimizedImage` give you over a plain `<img>`?**
It requires `width` and `height` (or `fill`) so the browser reserves space and the layout does not shift, lazy-loads images by default, generates a responsive `srcset`, and with `priority` loads the LCP image early (`fetchpriority="high"`, eager loading, a preload link when rendered on the server). It also warns in development about common mistakes, such as an LCP image without `priority` or a distorted aspect ratio.

**Q5. What is virtual scrolling, and when do you need it?**
Virtual scrolling renders only the list items currently visible (plus a small buffer) and reuses them as the user scrolls, so a list of thousands of rows costs about as much as a list of twenty. The CDK provides it with `<cdk-virtual-scroll-viewport>` and `*cdkVirtualFor`. You need it when a page must show a very long list at once; when you can, server-side paging is simpler and also avoids downloading all the data.

### Mid-level (2–4 years)

**Q6. Explain `@defer (on interaction; prefetch on idle)`. Why separate the two triggers?**
`on interaction` decides when the block *renders*: when the user clicks or presses a key on the placeholder. `prefetch on idle` decides when the chunk *downloads*: as soon as the browser is idle. Without prefetching, the download starts at the click, and the user waits for the network. With it, the code is usually already in the cache, so the click renders immediately while the initial load stays small. The same split works with other triggers, such as `prefetch on hover`.

**Q7. You wrapped a heavy component in `@defer`, but the build output shows it is still in the main bundle. What are the likely causes?**
The component is referenced outside a `@defer` block in the same file (in another part of the template, or by a `viewChild` query), it is imported statically by another eagerly loaded file, or it is not standalone (it is declared in an NgModule), in which case it is loaded eagerly. Also check that heavy libraries it uses are not imported by eager code as well, because a shared dependency stays in the main chunk. The fix is to make the deferred block the only place that uses it, then confirm with the build output and `--stats-json`.

**Q8. The initial bundle grew by 300 kB in one release. How do you find out why?**
Compare the build output of the two releases to see which chunk grew, then analyse that chunk: `ng build --stats-json` and esbuild's analyzer, or source maps with `source-map-explorer`. Typical causes are a new library imported in an eager file, a whole library imported for one function, a CommonJS package that cannot be tree-shaken, a barrel import, or a lazy feature that became eager through a static import. After fixing it, tighten the `initial` budget so the next regression fails the build.

**Q9. How do Angular features map onto LCP, INP and CLS?**
LCP improves with a smaller initial bundle (lazy routes, `@defer` for below-the-fold content), `priority` on the hero image through `NgOptimizedImage`, and SSR or prerendering for public pages. INP improves with less work per interaction: `OnPush` and signals, zoneless change detection, `computed` instead of template method calls, `track` by id, virtual scrolling, debounced input and Web Workers for heavy computation. CLS improves when images have dimensions (which `NgOptimizedImage` enforces), `@defer` placeholders match the content size, and nothing in the first viewport is deferred.

**Q10. Why can a method call in a template hurt performance, and what is the fix?**
Template expressions run every time Angular checks the component, which can be many times per interaction. A method that filters, sorts or formats a large array repeats that work on every check, even if the data has not changed. Use a `computed` signal (cached until a dependency changes) or a pure pipe (re-run only when its input changes). Cheap reads, such as calling a signal, are fine.

**Q11. A sortable task table uses `@for (task of tasks(); track $index)`. After sorting, a row's inline editor shows up next to the wrong task. Why?**
With `track $index`, Angular matches rows by position. After sorting, position 3 still has the same component instance, with its internal state (the open editor), but now receives a different task as input. Tracking by `task.id` makes Angular move the existing row components with their tasks, so the editor follows the task, and only rows that really changed are touched.

### Senior (5+ years)

**Q12. Lighthouse scores an internal dashboard well, but users complain it is sluggish and field data shows poor INP. How do you investigate?**
Lab tests usually measure the first load on a fast machine with an empty account; INP comes from real interactions on real data and devices. Collect field data per interaction (the `web-vitals` library with attribution, sent to your logging) to find which interactions are slow and on which pages. Reproduce them with realistic data volumes and CPU throttling, record with the Chrome Performance panel and the Angular DevTools profiler, and see whether the time goes to change detection, your own JavaScript (filtering, mapping large responses) or rendering. Typical fixes: `OnPush` and signals on the hot path, moving filtering and paging to the API, virtualizing long lists, debouncing input, and breaking long tasks up. Recommendation: treat INP as a field metric with an owner and a dashboard, and use lab tools to explain regressions, not to declare success.

**Q13. Several teams contribute to one large Angular app, and the initial bundle keeps growing. How do you put a performance budget process in place?**
Make size visible and enforced in CI: an `initial` budget slightly above today's size with `maximumError`, `bundle` budgets for key lazy routes, and a per-pull-request report of chunk size changes from the build output or the stats file. Add structural rules: every feature behind a lazy route, lint rules or architecture boundaries that stop features importing each other's internals, an approved list of heavy dependencies, and `@defer` for heavy widgets. Track field Core Web Vitals per release so budgets connect to user impact. Recommendation: budgets fail the build, raising one requires a reviewed justification, and each team owns the budget of its own lazy chunks, so growth becomes a decision rather than an accident.

**Q14. A screen must show 50,000 audit log entries. Compare virtual scrolling, infinite scroll and server-side paging.**
Virtual scrolling with all 50,000 rows in memory keeps the DOM small, but the browser still downloads and holds the whole data set, needs fixed row heights, and breaks find-in-page. Infinite scroll loads pages as the user nears the bottom; it suits feeds, but the DOM grows without limit unless combined with virtualization, positions are hard to share or restore, and the footer is unreachable. Server-side paging (with filters, sorting and search done by the API and database) transfers only what is shown, keeps links shareable, and scales to millions of rows, at the cost of a request per page. For an audit log, people search and filter rather than scroll through 50,000 entries. Recommendation: server-side paging and filtering as the base, as the Task API's `Page` / `PageSize` parameters already do, with virtual scrolling only for the loaded page if pages are large.

**Q15. A product manager asks to "wrap everything below the fold in `@defer`" to improve performance. What do you advise?**
Deferring helps when the deferred code is large and not needed immediately; it hurts when it splits small components into many tiny chunks (more requests, more latency), when content appears late and shifts the layout, or when users need the content right away and then wait for a network round trip. It also has rules (standalone dependencies, not referenced elsewhere) that make careless use silently ineffective. Measure first: find which components contribute real bytes to the initial bundle, defer those with a trigger that matches how users reach them, prefetch on idle when they are likely to be used, and give placeholders a fixed size. Recommendation: defer the few heavy, rarely used widgets that the bundle analysis points to, verify the chunk moved and that LCP and CLS improved, and leave light content eager.

> **Note:** Related questions answered elsewhere: [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) (`OnPush`, zone pollution, profiling change detection), [Routing and lazy loading](../15-routing-and-lazy-loading/notes.md) (`loadComponent`, `loadChildren`), [Built-in control flow](../04-control-flow/notes.md) (`@for` syntax and `track` basics), [SSR, hydration and prerendering](../37-ssr-hydration-prerendering/notes.md) (`hydrate` triggers, server-side LCP), [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (compression and cache headers).

## References

- [Angular: Deferred loading with @defer](https://angular.dev/guide/templates/defer)
- [Angular: Control flow (`@for` and `track`)](https://angular.dev/guide/templates/control-flow)
- [Angular: Getting started with NgOptimizedImage](https://angular.dev/guide/image-optimization)
- [Angular: Building Angular apps (budgets)](https://angular.dev/tools/cli/build)
- [Angular: Lazy-loading routes](https://angular.dev/guide/routing)
- [Angular: Runtime performance overview](https://angular.dev/best-practices/runtime-performance)
- [Angular: Background processing using web workers](https://angular.dev/ecosystem/web-workers)
- [Angular CDK: Scrolling](https://material.angular.dev/cdk/scrolling/overview)
- [web.dev: Web Vitals](https://web.dev/articles/vitals)
- [web.dev: Optimize Interaction to Next Paint](https://web.dev/articles/optimize-inp)
- [esbuild: Bundle size analyzer](https://esbuild.github.io/analyze/)
