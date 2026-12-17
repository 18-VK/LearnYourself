# Styling, Theming and UI Libraries

> Angular · Topic 28 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Angular styles an application in two layers. Each component carries its own styles, which the compiler scopes to that component's template so they cannot leak into the rest of the page (**view encapsulation**). Around them sits a small set of **global styles**: the reset, design tokens, typography and any third-party CSS. This split exists because CSS has one global namespace, and in an app with hundreds of components a selector written for one screen quietly restyles another. This note covers where styles live, how encapsulation works and its `:host` selectors, SCSS in a CLI project, theming and dark mode with CSS custom properties, and how to choose between Angular Material with the CDK, PrimeNG and Tailwind CSS. It builds on Phase 3's [CSS Variables](../../../Phase3-FrontEnd/02-css/16-custom-properties/notes.md) and [CSS Architecture at Scale](../../../Phase3-FrontEnd/02-css/21-css-architecture/notes.md).

## Where styles live

| Place | How you write it | Scope | Use it for |
| --- | --- | --- | --- |
| Component stylesheet | `styleUrl: './task-card.scss'` or `styles: [...]` in `@Component` | That component's template only | Everything specific to the component |
| Global stylesheet | `src/styles.scss`, listed in the `styles` array of `angular.json` | Whole document | Reset, tokens, typography, utility classes, third-party CSS |
| Host bindings | `host: { '[class.done]': 'done()' }` | The component's own element | State classes on the host |
| Template bindings | `[class.overdue]="isOverdue()"`, `[style.width.%]="progress()"` | One element | Dynamic values (see [Topic 3](../03-templates-and-data-binding/notes.md)) |

```ts
import { Component, input } from '@angular/core';

@Component({
  selector: 'app-task-card',
  template: `<h3 class="title">{{ title() }}</h3>`,
  styleUrl: './task-card.scss',            // one file; styleUrls: [...] is the older plural form
  host: { '[class.done]': 'status() === "Done"' },
})
export class TaskCard {
  readonly title = input.required<string>();
  readonly status = input<'Todo' | 'InProgress' | 'Done'>('Todo');
}
```

Component styles are compiled into the component's JavaScript, so a lazy-loaded route brings its own CSS with it and nothing is loaded for screens the user never opens. Global styles go into one `styles.css` file loaded up front, so keep that file small.

## View encapsulation

By default Angular **emulates** Shadow DOM scoping. At build time it gives every component a unique id, adds an attribute based on that id to every element in the component's template and to the host element, and rewrites each selector in the component's CSS to require that attribute:

```html
<!-- what you write in the TaskCard template -->
<h3 class="title">Write notes</h3>

<!-- roughly what the browser receives (the id differs per component) -->
<app-task-card _nghost-ng-c2961461410>
  <h3 _ngcontent-ng-c2961461410 class="title">Write notes</h3>
</app-task-card>
```

The rule `.title { font-weight: 600; }` in `task-card.scss` becomes `.title[_ngcontent-ng-c2961461410] { font-weight: 600; }`, so `.title` in `TaskCard` can never match a `.title` in another component. You choose the mode per component with the `encapsulation` option:

| `ViewEncapsulation` | What happens | When to use it |
| --- | --- | --- |
| `Emulated` (default) | Selectors rewritten with attributes as above | Almost always |
| `ShadowDom` | A real shadow root; outside styles cannot reach in, except inherited properties and custom properties | Components shipped as web components, or widgets that must not be affected by the host page |
| `None` | Styles are added to the page as global CSS | Rarely: a component that deliberately styles content it does not render, such as HTML inserted with `[innerHTML]`, whose elements carry no `_ngcontent` attribute |
| `ExperimentalIsolatedShadowDom` | Like `ShadowDom`, but global styles are not applied inside either | Newer and experimental; check its status for your version |

Set it with `encapsulation: ViewEncapsulation.None` (imported from `@angular/core`) in `@Component`.

Two consequences of emulated encapsulation surprise people:

- **Styles do not leak out, but global styles do leak in.** A rule in `styles.scss` such as `h3 { color: red; }` still matches the `<h3>` inside `TaskCard`. Encapsulation protects the rest of the app from your component, not your component from global CSS.
- **A parent's styles do not reach a child component's template.** `.title` written in the parent's stylesheet only matches elements the parent's own template renders, so it cannot style the `<h3>` inside `<app-task-card>`. The child must expose a styling API (below).

> **Note:** Blazor's CSS isolation works the same way. A `TaskCard.razor.css` file is rewritten so each selector requires a generated `b-xxxxxxxxxx` attribute, and `::deep` plays the role of Angular's `::ng-deep`.

### `:host`, `:host-context()` and `::ng-deep`

```scss
// task-card.scss
:host {
  display: block;               // a custom element is display: inline by default
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 1rem;
}

:host(.done) .title {           // the host has the class "done"
  text-decoration: line-through;
}

:host-context(.compact) {       // any ancestor has the class "compact"
  padding: 0.5rem;
}
```

| Selector | Matches | Notes |
| --- | --- | --- |
| `:host` | The component's own element (`<app-task-card>`) | The usual place for `display`, borders and component tokens |
| `:host(.x)` | The host element when it has class `x` | Pair it with a host class binding |
| `:host-context(.x)` | The host when any ancestor has class `x` | Angular supports it in emulated mode; browsers are dropping it for native Shadow DOM |
| `::ng-deep` | Turns off encapsulation for the rest of the selector | Kept only for backwards compatibility; the Angular team strongly discourages new use |

`::ng-deep` is the escape hatch people reach for to restyle a child or library component, as in `:host ::ng-deep .mat-mdc-card-title { ... }`. It works by making the rest of the selector global, which means you now depend on another component's internal class names. The next library upgrade renames them and your styles break silently. Prefer, in this order: the component's own styling API (inputs, custom properties, a library's theming mixins), a class on the host element, and only then a deliberate global rule in `styles.scss` with a specific class.

## SCSS in an Angular CLI project

Choose SCSS when you create the project (`ng new task-client --style=scss`), or switch later in `angular.json`. Two build options matter there: `"inlineStyleLanguage": "scss"` makes inline `styles` in `@Component` SCSS too, and `"stylePreprocessorOptions": { "includePaths": ["src/styles"] }` lets every component write `@use 'breakpoints'` instead of a long relative path.

```scss
// src/styles/_breakpoints.scss: variables and mixins only, no CSS rules
$tablet: 768px;

@mixin tablet-up {
  @media (min-width: $tablet) { @content; }
}

// task-card.scss
@use 'breakpoints' as bp;

:host {
  padding: 0.75rem;
  @include bp.tablet-up { padding: 1.25rem; }
}
```

Use `@use`, not `@import`: Sass has deprecated `@import`. And keep shared partials free of CSS rules. Every component compiles its stylesheet separately, so a partial that outputs rules (a reset, utility classes) is copied into **every** component that uses it, and the bundle grows with each one.

Sass variables exist only at build time; custom properties exist in the browser and can change at runtime. Use Sass for build-time constants such as breakpoints (custom properties cannot be used in media query conditions) and custom properties for anything a theme changes. The full comparison is in [CSS variables vs Sass variables](../../../Phase3-FrontEnd/02-css/16-custom-properties/notes.md#css-variables-vs-sass-variables).

## Theming with CSS custom properties

Custom properties inherit down the DOM tree, and encapsulation does not stop them: emulated encapsulation only rewrites selectors, and even a real shadow root lets custom properties through. That makes them the natural theming API for components. Define semantic tokens once in the global stylesheet and let components read them:

```scss
// src/styles.scss
:root {
  --color-surface: #ffffff;
  --color-text: #1a1a1a;
  --color-border: #d0d4da;
  --color-accent: #2563eb;
  color-scheme: light;               // native controls and scrollbars follow the theme
}

[data-theme='dark'] {
  --color-surface: #121417;
  --color-text: #e8eaed;
  --color-border: #3a3f45;
  --color-accent: #60a5fa;
  color-scheme: dark;
}

body { background: var(--color-surface); color: var(--color-text); }
```

A component can expose its own token with a default, and a parent overrides it from outside without touching the component's internals:

```scss
// task-card.scss
:host {
  --card-accent: var(--color-accent);           // public styling hook with a default
  border-top: 4px solid var(--card-accent);
}

// task-board.scss (the parent)
app-task-card.urgent {
  --card-accent: crimson;                       // works without ::ng-deep
}
```

The parent's selector targets the `<app-task-card>` element, which the parent's own template renders, so encapsulation allows it. The three-tier token model (primitive, semantic, component) is in [Design Tokens and Custom Properties](../../../Phase3-FrontEnd/02-css/21-css-architecture/notes.md#design-tokens-and-custom-properties).

### Dark mode with a theme service

The user picks light, dark or "system"; the choice is stored and applied to `<html>`:

```ts
import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark' | 'system';

const modes: readonly ThemeMode[] = ['light', 'dark', 'system'];
const isMode = (value: string | null | undefined): value is ThemeMode => modes.includes(value as ThemeMode);

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView;            // null during server-side rendering
  private readonly media = this.window?.matchMedia('(prefers-color-scheme: dark)');
  private readonly systemDark = signal(this.media?.matches ?? false);

  private readonly saved = this.window?.localStorage.getItem('theme');
  readonly mode = signal<ThemeMode>(isMode(this.saved) ? this.saved : 'system');

  constructor() {
    this.media?.addEventListener('change', (e) => this.systemDark.set(e.matches));

    effect(() => {
      const mode = this.mode();
      const dark = mode === 'dark' || (mode === 'system' && this.systemDark());
      this.document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';
      this.window?.localStorage.setItem('theme', mode);
    });
  }

  setMode(value: string) {
    if (isMode(value)) this.mode.set(value);
  }
}
```

```html
<!-- in a settings component that injects ThemeService as `theme` -->
<select #pick [value]="theme.mode()" (change)="theme.setMode(pick.value)">
  <option value="system">Use system setting</option>
  <option value="light">Light</option>
  <option value="dark">Dark</option>
</select>
```

The effect runs after Angular has started, so the first paint uses the light tokens and then flips: a "flash of the wrong theme". A few lines in `index.html` that run before Angular loads avoid it:

```html
<script>
  const t = localStorage.getItem('theme') ?? 'system';
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
</script>
```

> **Note:** An inline script needs a hash or nonce in a strict Content Security Policy (see [Security](../39-security/notes.md)). With server-side rendering there is no `window`, `localStorage` or `matchMedia` on the server, which is why the service reaches them through `DOCUMENT` and `defaultView?.` instead of the globals (see [SSR, hydration and prerendering](../37-ssr-hydration-prerendering/notes.md)).

If a theme only needs to follow the operating system, CSS alone is enough: `@media (prefers-color-scheme: dark)` around the dark tokens, or `color-scheme: light dark` plus the `light-dark()` colour function, which is what Angular Material's theme uses.

## UI libraries

### Angular Material and the CDK

Angular Material is the Angular team's own component library, built on Google's Material Design 3. `ng add @angular/material` installs it and sets up a theme. Since v19 the theme is one Sass mixin that outputs CSS custom properties:

```scss
// src/styles.scss
@use '@angular/material' as mat;

html {
  color-scheme: light dark;                      // follow the OS; set light or dark to force one
  @include mat.theme((
    color: mat.$violet-palette,
    typography: Roboto,
    density: 0,
  ));
}

body {
  background: var(--mat-sys-surface);
  color: var(--mat-sys-on-surface);
}

[data-theme='dark'] { color-scheme: dark; }      // reuse the ThemeService above
[data-theme='light'] { color-scheme: light; }

// change one component's look through its overrides mixin, not its internal classes
html {
  @include mat.card-overrides((
    elevated-container-shape: 16px,
    title-text-size: 1.25rem,
  ));
}
```

```ts
import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';

@Component({
  selector: 'app-task-summary',
  imports: [MatCardModule, MatButtonModule],
  template: `
    <mat-card>
      <mat-card-header><mat-card-title>3 tasks due today</mat-card-title></mat-card-header>
      <mat-card-actions>
        <button matButton="filled">Open board</button>   <!-- older versions: mat-flat-button -->
      </mat-card-actions>
    </mat-card>
  `,
})
export class TaskSummary {}
```

Each component's **overrides mixin** (such as `mat.card-overrides` above) validates token names and survives upgrades, unlike rules that target internal classes. Your own components can use the same system tokens (`var(--mat-sys-primary)`, `var(--mat-sys-outline-variant)`, `var(--mat-sys-body-large)`), so they follow the theme and dark mode automatically. Angular's docs are explicit that component DOM structure and class names are private and may change in any release.

The **Component Dev Kit (CDK)**, `@angular/cdk`, is the layer underneath Material: behaviour without any visual design. You can use it with any design system, including Tailwind or your own CSS.

| CDK package | What it gives you |
| --- | --- |
| `@angular/cdk/overlay` | Positioned floating panels (menus, tooltips, dialogs) attached to the body |
| `@angular/cdk/dialog` | An unstyled, accessible dialog service |
| `@angular/cdk/a11y` | Focus trapping, live announcer, focus monitoring, keyboard list navigation (see [Accessibility](../29-accessibility/notes.md)) |
| `@angular/cdk/drag-drop` | Drag-and-drop lists and sorting |
| `@angular/cdk/scrolling` | Virtual scrolling for long lists (see [Performance](../36-performance-optimization/notes.md)) |
| `@angular/cdk/layout` | `BreakpointObserver` for responsive logic in TypeScript |
| `@angular/cdk/table` | A data table with no styling |

### PrimeNG

PrimeNG is a third-party library by PrimeTek with a large catalogue (80+ components), including a feature-rich data table with filtering, column resizing, row grouping and export, plus a tree table, charts and an editor. After `npm install primeng @primeuix/themes`, it is configured with a provider and a theme preset:

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { providePrimeNG } from 'primeng/config';
import Aura from '@primeuix/themes/aura';

export const appConfig: ApplicationConfig = {
  providers: [
    providePrimeNG({
      theme: { preset: Aura, options: { darkModeSelector: '[data-theme="dark"]' } },
    }),
  ],
};
```

PrimeNG themes are also design tokens delivered as CSS custom properties (prefixed `--p-`), and `darkModeSelector` defaults to the OS setting. Its "unstyled" mode drops the theme so you can style components with your own CSS or Tailwind.

> **Note:** Check the licence before adopting it. In 2026 PrimeTek announced that future major versions of PrimeNG ship under a commercial PrimeUI licence (with a free community tier for small organisations), while every version already released under MIT stays MIT. Read the current terms on primeng.dev for the version you plan to use.

### Tailwind CSS

Tailwind is not a component library but a utility-first CSS framework: you style elements with small classes such as `p-4` and `text-gray-900` directly in templates (the trade-offs are in [Utility-First CSS (Tailwind)](../../../Phase3-FrontEnd/02-css/21-css-architecture/notes.md#utility-first-css-tailwind)). The Angular CLI supports it through PostCSS, and `ng add tailwindcss` installs `tailwindcss`, `@tailwindcss/postcss` and `postcss`, creates `.postcssrc.json` and adds the import. Done by hand, it is:

```json
{
  "plugins": { "@tailwindcss/postcss": {} }
}
```

```css
/* src/styles.css */
@import 'tailwindcss';
@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));   /* dark: follows data-theme, not only the OS */
```

```html
<article class="rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
  <h3 class="text-lg font-semibold" [class.line-through]="status() === 'Done'">{{ title() }}</h3>
</article>
```

Tailwind's utilities are global classes, so they work inside encapsulated components without conflict. Three things to know in Angular:

- **Class names must appear as complete strings** in templates or TypeScript. `` [class]="'bg-' + color() + '-500'" `` is never generated; map values to full class names instead.
- **`@apply` in a component stylesheet** needs `@reference '../../styles.css';` at the top, because each component stylesheet is compiled separately and does not see the theme. Tailwind recommends utilities in the template, or its CSS variables (`var(--color-blue-500)`), instead.
- **Tailwind v4 is not designed to be combined with Sass.** A Tailwind project normally uses plain `.css` files.

Tailwind gives you no behaviour: no dialog, menu or focus trap. Teams that choose it usually pair it with the CDK, or with a headless library, for the interactive parts.

### Comparing the options

| | Angular Material + CDK | PrimeNG | Tailwind CSS (+ CDK) |
| --- | --- | --- | --- |
| What it is | Component library + behaviour toolkit | Component library | Utility CSS framework, no components |
| Maintained by | The Angular team, released in step with Angular | PrimeTek | Tailwind Labs; the CDK by the Angular team |
| Look | Material Design 3; customisable through tokens, but recognisably Material | Several presets (Aura and others), or unstyled | Whatever you design |
| Components | Core set: forms, table, dialog, menu, datepicker, tabs, stepper | Very large: advanced data table, tree table, charts, editor | None; you build them (with CDK behaviour) |
| Theming | `mat.theme` mixin, `--mat-sys-*` tokens, `overrides` mixins | Presets and design tokens (`--p-*`), `providePrimeNG` | `@theme` tokens in CSS, `dark:` variant |
| Accessibility | Strong; built on the CDK `a11y` package | Varies by component; test the ones you use | Up to you; CDK helps for behaviour |
| Upgrades | Same cadence as Angular, with `ng update` migrations | Separate releases; check compatibility with your Angular version | Independent of Angular |
| Licence | MIT | Check the current terms (see the note above) | MIT |
| Best fit | Internal tools and products happy with Material, or that want the safest upgrade path | Data-heavy enterprise screens that need many ready-made widgets | Products with their own design system and a team that will build components |

## Common Mistakes

- **Using `::ng-deep` to restyle library components.** It makes the rule global and ties it to internal class names that change on upgrade. Use the library's tokens or overrides mixins.
- **Forgetting `:host { display: block; }`.** A component's host element is inline by default, so width, margin and padding on it behave unexpectedly.
- **Expecting a parent's CSS to style a child component's template.** It cannot; give the child an input, a host class or a custom property.
- **Putting CSS rules in a shared Sass partial** that every component `@use`s, so the rules are duplicated into every component bundle and style budgets start failing.
- **Hard-coded colours in component styles** (`#2563eb` instead of `var(--color-accent)`), so dark mode and rebranding need a find-and-replace.
- **Applying the saved theme in Angular code only**, which causes a flash of the wrong theme on load; set it in `index.html` before the app starts.
- **Building Tailwind class names by concatenation**, so the classes are never generated.
- **Mixing several UI libraries without a plan**, which doubles bundle size, resets and design languages. Pick one primary library.

## Key Takeaways

- Component styles are scoped by emulated encapsulation: the compiler adds `_ngcontent`/`_nghost` attributes and rewrites selectors. Styles do not leak out, but global styles still leak in.
- `:host` styles the component's own element; `:host(.x)` and `:host-context(.x)` react to classes on it or its ancestors; `::ng-deep` is deprecated in practice.
- Keep global styles small: reset, tokens, typography, third-party CSS. Everything else lives with its component and is lazy-loaded with it.
- In SCSS, use `@use`, share only variables and mixins, and use Sass for build-time constants such as breakpoints.
- Custom properties cross encapsulation boundaries, so semantic tokens on `:root` plus `[data-theme='dark']` overrides are the theming system, and component-level tokens are the supported way to customise a component from outside.
- Angular Material themes with `mat.theme` and `--mat-sys-*` tokens and is customised through `overrides` mixins; the CDK gives you behaviour without styles.
- PrimeNG offers the widest set of ready-made components (check its licence); Tailwind gives you a styling vocabulary but no components or behaviour.

## Interview Questions

### Junior (0–1 year)

**Q1. What is view encapsulation in Angular, and what is the default mode?**
View encapsulation keeps a component's styles from affecting elements outside its template. The default is `ViewEncapsulation.Emulated`: the compiler adds a unique attribute to each element of the component's template and rewrites the component's selectors to require it. The other modes are `ShadowDom` (a real shadow root) and `None` (styles become global).

**Q2. What is the difference between component styles and global styles, and where would you put a CSS reset?**
Component styles are declared in `@Component` (`styles` or `styleUrl`), are scoped to that component's template and are loaded with the component, including lazily. Global styles live in `src/styles.scss` (or any file in the `styles` array of `angular.json`), apply to the whole document and load up front. A reset, design tokens, base typography and third-party CSS belong in the global styles; everything specific to one component belongs in that component.

**Q3. What does `:host` do, and why do many components start with `:host { display: block; }`?**
`:host` selects the component's own element, for example `<app-task-card>`, which the component's template does not contain. Custom elements are `display: inline` by default, so width, height, vertical margins and padding on the host behave like they would on a `<span>`. Setting `display: block` (or `flex`, `grid`) makes the host behave like a normal container.

**Q4. You wrote `.title { color: red; }` in a parent component, but the title inside a child component is not red. Why?**
Emulated encapsulation rewrites the parent's selector to `.title[_ngcontent-<parent id>]`, and only elements in the parent's own template carry that attribute. The child's `<h3 class="title">` carries the child's attribute instead, so the rule does not match. The child should expose a styling hook: an input, a host class, or a custom property such as `--card-title-color`.

**Q5. How do you use SCSS in an Angular project, and how do components share variables?**
Create the project with `ng new my-app --style=scss` (or rename the files and update `angular.json`), and set `inlineStyleLanguage` to `scss` for inline styles. Put shared variables and mixins in partials such as `src/styles/_breakpoints.scss`, add `src/styles` to `stylePreprocessorOptions.includePaths`, and load them with `@use 'breakpoints' as bp;` in each component stylesheet.

### Mid-level (2–4 years)

**Q6. Encapsulation is on, yet a global rule restyles your component. How is that possible?**
Emulated encapsulation only changes *your component's* selectors; it does nothing to rules written elsewhere. A global `h3 { color: red; }` or a third-party stylesheet still matches the `<h3>` in your template. Encapsulation protects the rest of the app from your styles, not your component from global CSS. Keep global styles to element defaults and tokens, use classes in components, and if a component must be fully isolated, use `ViewEncapsulation.ShadowDom`, which blocks outside rules except inherited and custom properties.

**Q7. Why is `::ng-deep` discouraged, and what do you use instead?**
It switches off encapsulation for the rest of the selector, so the rule becomes global, and it is usually used to reach into another component's internal DOM and class names. Those are private: the next version renames them and the styles break without any error. The Angular team keeps it only for backwards compatibility. Instead: use the component's inputs or variants, style its host element from the parent, override a custom property it exposes, or use the library's theming API (Angular Material's `overrides` mixins, PrimeNG design tokens). As a last resort, a scoped global rule with a specific class is at least visible and searchable.

**Q8. How would you implement a dark-mode toggle that also respects the operating system setting?**
Define semantic colour tokens on `:root` and override them under `[data-theme='dark']`, with `color-scheme` set so native controls follow. A root-provided service holds the user's choice (`light`, `dark` or `system`) in a signal, listens to `matchMedia('(prefers-color-scheme: dark)')` for the system case, and in an `effect` writes `data-theme` on `<html>` and saves the choice in `localStorage`. To avoid a flash of the wrong theme, a tiny inline script in `index.html` applies the saved theme before Angular loads (allowed by a CSP hash or nonce). Components only use `var(--token)`, so none of them knows about dark mode.

**Q9. How do you change the look of an Angular Material component without overriding its internal classes?**
Use the theming API. `mat.theme` sets palette, typography and density for the whole app or for one container; `mat.theme-overrides` changes system tokens such as `primary-container`; each component has an overrides mixin, such as `mat.card-overrides((elevated-container-shape: 16px))`, that changes its documented tokens. These are validated at build time and kept compatible across versions. Selectors like `.mat-mdc-card-title` are internal and can change in any release.

**Q10. What is the Angular CDK, and when would you use it without Angular Material?**
The Component Dev Kit is the behaviour layer underneath Angular Material: overlays and positioning, an unstyled dialog, focus trapping and other accessibility tools, drag and drop, virtual scrolling, `BreakpointObserver` and an unstyled table. Use it on its own when you have your own design system (or Tailwind) but don't want to re-implement hard interaction and accessibility logic. A custom dropdown built on CDK Overlay plus `ListKeyManager` gets positioning, scroll handling and keyboard navigation for free, styled however you like.

**Q11. How do you add Tailwind to an Angular app, and what pitfalls are specific to Angular?**
Run `ng add tailwindcss`, or install `tailwindcss`, `@tailwindcss/postcss` and `postcss`, add a `.postcssrc.json` with the `@tailwindcss/postcss` plugin, and put `@import 'tailwindcss';` in `src/styles.css`. Pitfalls: class names built by concatenation in templates or TypeScript are never generated; `@apply` inside a component stylesheet needs `@reference` to the global stylesheet because each component's CSS is compiled separately; Tailwind v4 is not meant to be combined with Sass; and `dark:` follows the OS unless you redefine the variant with `@custom-variant` to follow your `data-theme` attribute.

### Senior (5+ years)

**Q12. You are choosing a UI library for a large internal admin application with dozens of data-heavy grids and forms. Angular Material, PrimeNG or Tailwind with the CDK?**
Start from the constraints: how much the product's look matters, which widgets are needed, how long the app will live, and the licence. Angular Material has the safest upgrade path (same release cadence as Angular, `ng update` migrations), strong accessibility and a token-based theme, but its table is deliberately basic, so advanced grid features mean extra work or a separate grid library. PrimeNG covers grids, tree tables and complex inputs out of the box, which saves months on data-heavy screens, but it is a third-party dependency on its own release schedule, accessibility should be verified per component, and its licensing for future major versions has changed, which procurement must check. Tailwind plus the CDK gives complete design freedom but means building and maintaining every component. Recommendation: for an internal admin tool, Angular Material plus a dedicated data grid where needed, or PrimeNG if the licence is acceptable; choose Tailwind with the CDK only when there is a real design system and a team to own the components. Prototype the three hardest screens before committing.

**Q13. The product must support several customer brands, switched at runtime after login, plus dark mode. How do you design the theming?**
Make themes data, not code. Define semantic tokens (surface, text, accent, border, radius, font) as custom properties; components, including wrappers around library components, use only those tokens. Each brand is a set of token values, loaded at runtime (a small CSS file per brand, or JSON from the API applied with `style.setProperty` on `<html>`), and dark mode is a second dimension applied with `[data-theme='dark']` overrides or `light-dark()`. If you use Angular Material, map brand tokens onto Material's system tokens with `mat.theme-overrides`, or call `mat.theme` once per brand under a brand class, so library components follow too. Validate every brand's text and surface pairs for contrast in CI, and cover key screens with screenshot tests per brand and mode. Recommendation: semantic custom properties as the only contract between brands and components, brand values loaded at runtime, and automated contrast and visual checks so a new brand cannot ship unreadable.

**Q14. After an Angular Material upgrade, custom styling broke on dozens of screens. What went wrong and how do you prevent it next time?**
The usual cause is styles that relied on Material's private DOM: `::ng-deep` rules and global overrides of internal classes such as `.mat-mdc-form-field-flex`, or `!important` fights with component CSS. Material treats DOM structure and class names as implementation details, so an upgrade that changes them breaks those rules without any compiler error. Fix the immediate damage by moving each customisation onto the theming API (`mat.theme`, `theme-overrides`, the per-component `overrides` mixins), or by wrapping the component and styling your wrapper. Prevent it by adding a lint or code-review rule against `::ng-deep` and internal `mat-mdc-` selectors, keeping all Material customisation in one theme file, and running visual regression tests on a gallery page of every customised component before merging an upgrade. Recommendation: customise only through documented tokens and mixins, and make upgrades routine by catching visual changes automatically.

**Q15. The build starts warning that dozens of components exceed the `anyComponentStyle` budget after someone added a shared SCSS file. How do you find the cause and fix it?**
Component styles are compiled per component, so anything a shared partial *outputs*, as opposed to variables and mixins that produce nothing until used, is copied into every component that `@use`s it. A partial that `@forward`s a reset, utility classes or a whole theme multiplies that CSS by the number of components. Confirm by inspecting one component's compiled styles in the browser's DevTools or the build output and finding the duplicated rules, then check the partial's import chain. Fix it by splitting the partial: tokens, functions and mixins stay shareable, and any real rules move to the global stylesheet, which is loaded once. If components need theme values at runtime, use custom properties instead of re-emitting Sass. Recommendation: a rule that shared Sass files must emit no CSS, and treat component style budgets as an early warning, not a number to raise (budgets in general are covered in [Performance optimization](../36-performance-optimization/notes.md)).

> **Note:** Related questions answered elsewhere: [CSS Architecture at Scale](../../../Phase3-FrontEnd/02-css/21-css-architecture/notes.md#interview-questions) (BEM, CSS Modules, cascade layers, Stylelint, design-system packaging), [CSS Variables](../../../Phase3-FrontEnd/02-css/16-custom-properties/notes.md#interview-questions) (custom property mechanics, `@property`), [Accessibility](../29-accessibility/notes.md) (the CDK `a11y` package), [Performance optimization](../36-performance-optimization/notes.md) (bundle budgets, virtual scrolling).

## References

- [Angular: Styling components](https://angular.dev/guide/components/styling)
- [Angular: Using Tailwind CSS with Angular](https://angular.dev/guide/tailwind)
- [Angular: Workspace configuration (angular.json)](https://angular.dev/reference/configs/workspace-config)
- [Angular Material: Theming](https://material.angular.dev/guide/theming)
- [Angular CDK overview](https://material.angular.dev/cdk/categories)
- [PrimeNG documentation](https://primeng.dev/)
- [Tailwind CSS: Dark mode](https://tailwindcss.com/docs/dark-mode)
- [Tailwind CSS: Compatibility (Sass, component styles)](https://tailwindcss.com/docs/compatibility)
- [Sass: `@use`](https://sass-lang.com/documentation/at-rules/use/)
- [MDN: Using CSS custom properties](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Cascading_variables/Using_custom_properties)
- [MDN: `color-scheme`](https://developer.mozilla.org/en-US/docs/Web/CSS/color-scheme)
- [Microsoft Learn: ASP.NET Core Blazor CSS isolation](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/css-isolation)
