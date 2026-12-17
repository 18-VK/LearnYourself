# Components

> Angular · Topic 2 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **component** is the building block of an Angular UI: a TypeScript class that holds state and behaviour, a template that describes its HTML, optional styles, and a **selector** that says where it appears. Every screen in an Angular app is a tree of components, from the root `App` down to small pieces such as a task card or a button group. Components exist so that UI can be split into small units that each own their markup, logic and styles, can be reused, and can be tested on their own. This note covers the `@Component` decorator and its main options (`selector`, `template`, `styles`), standalone components and the `imports` array, how components form a tree, and how view encapsulation and `:host` keep component styles from leaking, with Blazor's Razor components as the comparison throughout.

## What a component is

```ts
// src/app/tasks/task-card/task-card.ts
import { Component, signal } from '@angular/core';

@Component({
  selector: 'app-task-card',
  template: `
    <h3>{{ title() }}</h3>
    <p>Status: {{ done() ? 'Done' : 'Open' }}</p>
    <button (click)="toggle()">{{ done() ? 'Reopen' : 'Complete' }}</button>
  `,
  styles: `
    :host { display: block; border: 1px solid #ccc; padding: 0.5rem; }
    h3 { margin: 0; }
  `,
})
export class TaskCard {
  protected readonly title = signal('Write the Angular notes');
  protected readonly done = signal(false);

  protected toggle() {
    this.done.update((d) => !d);
  }
}
```

```html
<!-- any parent template that imports TaskCard -->
<app-task-card />
```

| Part | Here | What it does |
| --- | --- | --- |
| Class | `TaskCard` | State (`title`, `done`) and behaviour (`toggle`) |
| Decorator | `@Component({...})` | Metadata that tells the Angular compiler this class is a component |
| Selector | `app-task-card` | The element name that creates the component |
| Template | the `template` string | The HTML the component renders, with bindings |
| Styles | the `styles` string | CSS that applies only to this component's template |
| Host element | `<app-task-card>` in the DOM | The element the component renders into |

The **decorator** (`@Component`) is a function applied to the class. Angular's compiler reads its metadata at build time and generates the code that creates the component ([TypeScript Topic 15](../../01-typescript/15-decorators/notes.md)). The class itself is plain TypeScript: no base class, no interface to implement. State is held in signals so Angular knows when to update the view ([Topic 6](../06-signals/notes.md)); the template syntax (`{{ }}`, `(click)`) is covered in [Topic 3](../03-templates-and-data-binding/notes.md).

Each place a selector appears creates a **new instance** of the class. Three `<app-task-card />` elements mean three `TaskCard` objects, each with its own `done` signal.

## `@Component` metadata

| Option | Type | Purpose |
| --- | --- | --- |
| `selector` | `string` | CSS selector that matches the host element |
| `template` | `string` | Inline template |
| `templateUrl` | `string` | Path to a template file (use one of `template` or `templateUrl`) |
| `styles` | `string` or `string[]` | Inline styles |
| `styleUrl` / `styleUrls` | `string` / `string[]` | Path(s) to style files |
| `imports` | array | Components, directives and pipes the template uses |
| `changeDetection` | `ChangeDetectionStrategy` | `OnPush` limits when the view is re-checked ([Topic 35](../35-change-detection-and-zoneless/notes.md)) |
| `encapsulation` | `ViewEncapsulation` | How styles are scoped (below) |
| `providers` | array | Services scoped to this component and its children ([Topic 11](../11-dependency-injection-and-services/notes.md)) |
| `host` | object | Bindings on the host element ([Topic 9](../09-directives/notes.md)) |
| `standalone` | `boolean` | `true` by default; `false` only for components declared in an NgModule |

### `selector`

The selector is a CSS selector. For components it is almost always an **element selector**: `app-task-card` matches `<app-task-card>`. (Attribute selectors such as `[appHighlight]` are used by directives, [Topic 9](../09-directives/notes.md).)

Two naming rules apply:

- **A hyphen.** HTML reserves names without a hyphen for built-in elements, and custom element names must contain one. `task-card` is valid; `taskcard` risks clashing with a future HTML element.
- **A prefix.** The CLI adds the project's prefix (`app` by default, set in `angular.json`), so `app-task-card`. Libraries use their own (`mat-button` in Angular Material), which keeps names from different sources apart. A team can choose a meaningful prefix such as `tm-` for a task manager.

### `template` or `templateUrl`, `styles` or `styleUrl`

```ts
@Component({
  selector: 'app-task-list',
  templateUrl: './task-list.html',   // template in its own file
  styleUrl: './task-list.css',       // one style file (styleUrls takes an array)
})
export class TaskList {}
```

| Inline (`template`, `styles`) | External (`templateUrl`, `styleUrl`) |
| --- | --- |
| Everything in one file | HTML and CSS get full editor support and their own diffs |
| Good for small components (up to about 20 lines of template) | Good for anything larger |
| `ng g c x --inline-template --inline-style` | `ng g c x` (the default) |

Both compile to the same code. Paths are relative to the `.ts` file. `styleUrl` (singular) and a single `styles` string are newer conveniences; older code uses `styleUrls: ['./x.css']` and `styles: ['...']`.

### What the template can see

A template is compiled into code that reads members of the component instance, so its access to TypeScript's visibility modifiers has changed over time:

| Member | Usable in the template? |
| --- | --- |
| `public` | Yes |
| `protected` | Yes |
| `private` | Recent versions: yes. Older versions failed the build with TypeScript's "Property 'x' is private and only accessible within class" error |
| ES private field (`#code`) | No |

```ts
@Component({
  selector: 'app-secret',
  template: `<p>{{ #code }}</p>`,
  // ❌ Error: NG5002: Parser Error: Private identifiers are not supported. Unexpected private identifier: #code ...
})
export class Secret {
  #code = 'abc';
}
```

Whatever your version allows, the Angular style guide recommends `protected` for members that only the template uses, and `public` for members other code calls (for example, a parent through a view query). `protected` says "this is for my template, not part of my API", and it works in every version. Mark signals and injected services `readonly`: the reference never changes.

## Standalone components and `imports`

A **standalone component** declares its own template dependencies in an `imports` array. It needs no NgModule. This is the default (`standalone: true` is implied since Angular 19), and the CLI generates nothing else.

```ts
// src/app/tasks/task-list/task-list.ts
import { Component, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TaskCard } from '../task-card/task-card';

@Component({
  selector: 'app-task-list',
  imports: [TaskCard, DatePipe, RouterLink],   // what this template uses
  template: `
    <h2>Tasks (updated {{ updated() | date: 'shortTime' }})</h2>
    <a routerLink="/tasks/new">New task</a>
    <app-task-card />
    <app-task-card />
  `,
})
export class TaskList {
  protected readonly updated = signal(new Date());
}
```

| Put in `imports` | Do not put in `imports` |
| --- | --- |
| Components used in the template (`TaskCard`) | Services (inject them, [Topic 11](../11-dependency-injection-and-services/notes.md)) |
| Directives used in the template (`RouterLink`) | Things only the class uses (plain TypeScript `import` is enough) |
| Pipes used in the template (`DatePipe`) | Built-in control flow (`@if`, `@for`): it is part of the template syntax |
| Legacy NgModules that export these (`FormsModule`) | |

There are two different "imports" here. The TypeScript `import` statement at the top makes the class available to the file. The `imports` array tells the Angular compiler that the **template** may use it. A component used in a template needs both.

The array gives each component an explicit, compile-time list of dependencies. The compiler knows exactly which components a template can create, reports anything missing, and the bundler can drop components nobody imports.

### The "not a known element" error

Forget to add `TaskCard` to `imports` and the build fails:

```text
error NG8001: 'app-task-card' is not a known element:
1. If 'app-task-card' is an Angular component, then verify that it is included in the '@Component.imports' of this component.
2. If 'app-task-card' is a Web Component then add 'CUSTOM_ELEMENTS_SCHEMA' to the '@Component.schemas' of this component to suppress this message.
```

The fix is almost always option 1. Add `CUSTOM_ELEMENTS_SCHEMA` only for real Web Components (custom elements defined outside Angular); otherwise it hides genuine typos.

### Legacy: components declared in an NgModule

Before standalone components, every component was **declared** in exactly one NgModule, and the module's `imports` decided what all of its components' templates could use:

```ts
// Older code
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

@NgModule({
  declarations: [TaskListComponent, TaskCardComponent],  // standalone: false components
  imports: [CommonModule],
  exports: [TaskListComponent],
})
export class TasksModule {}
```

The template dependencies of one component were hidden in a module somewhere else, which made code hard to follow and to tree-shake. In Angular 19 and later such components must say `standalone: false`. The two styles interoperate: a standalone component can import an NgModule (its exported components become usable), and an NgModule can import a standalone component. New code should be standalone.

## The component tree

An Angular app is a tree of components. `bootstrapApplication` creates the root, and each template creates its children:

```text
App                          <app-root>
├── Header                   <app-header>
├── RouterOutlet             (renders the current route's component here)
│   └── TaskList             <app-task-list>
│       ├── TaskCard         <app-task-card>
│       └── TaskCard         <app-task-card>
└── Footer                   <app-footer>
```

The DOM mirrors the tree: each component instance renders into its host element, and the host element sits in its parent's template.

```html
<app-root>
  <app-header>...</app-header>
  <router-outlet></router-outlet>
  <app-task-list>
    <h2>Tasks</h2>
    <app-task-card><h3>Write the Angular notes</h3>...</app-task-card>
    <app-task-card><h3>Write the Angular notes</h3>...</app-task-card>
  </app-task-list>
  <app-footer>...</app-footer>
</app-root>
```

The tree matters for several later topics:

| The tree determines | Covered in |
| --- | --- |
| Data flows down through inputs, events flow up through outputs | [Topic 5](../05-inputs-and-outputs/notes.md) |
| Child components are created and destroyed with their parent | [Topic 7](../07-lifecycle-and-view-queries/notes.md) |
| Services provided in a component are shared with its descendants | [Topic 11](../11-dependency-injection-and-services/notes.md) |
| Change detection walks the tree from the root | [Topic 35](../35-change-detection-and-zoneless/notes.md) |

Angular DevTools (a browser extension) shows this tree for a running app, with each component's inputs and signals.

## Styles and view encapsulation

Component styles apply only to that component's template. A rule `h3 { margin: 0; }` in `TaskCard` does not touch `<h3>` elements in `TaskList` or anywhere else. Global styles in `src/styles.css` still apply everywhere ([Topic 28](../28-styling-theming-and-ui-libraries/notes.md) covers the split).

**View encapsulation** is the mechanism behind that scoping. It is set per component with `encapsulation`:

```ts
import { Component, ViewEncapsulation } from '@angular/core';

@Component({
  selector: 'app-banner',
  template: `<p>Saved</p>`,
  styles: `p { color: green; }`,
  encapsulation: ViewEncapsulation.Emulated,   // the default; usually omitted
})
export class Banner {}
```

| Mode | How it scopes styles | Use |
| --- | --- | --- |
| `Emulated` (default) | Adds generated attributes to elements and rewrites selectors to require them | Almost always |
| `None` | No scoping: styles are added to the page as global CSS | Rarely; global overrides that must live with a component |
| `ShadowDom` | Renders the component inside a browser **shadow root**, a separate DOM subtree that page CSS cannot reach | Widgets that must be isolated from the host page's CSS |

Recent Angular versions also list an experimental shadow DOM variant in `ViewEncapsulation`; check the API page for your version before using it.

### How `Emulated` works

Angular gives each component type a generated id and adds two kinds of attribute to the rendered DOM:

```html
<app-banner _nghost-ng-c1234567890>
  <p _ngcontent-ng-c1234567890>Saved</p>
</app-banner>
```

and rewrites the component's CSS to require them:

```css
/* you wrote:  p { color: green; }  */
p[_ngcontent-ng-c1234567890] { color: green; }
```

A `<p>` in another component has a different `_ngcontent-...` attribute (or none), so the rule does not match it. Nothing is truly isolated: global styles still reach into the component, and this component's rules simply cannot match outside it. The id suffix is generated and changes between builds, so never write CSS or tests that depend on it.

### `:host` and `:host-context()`

A component's own styles do not apply to its host element by default, because the host element belongs to the parent's template. The `:host` pseudo-class selects it:

```css
:host {
  display: block;            /* custom elements are inline by default */
  padding: 1rem;
}

:host(.compact) {            /* host has the class "compact" */
  padding: 0.25rem;
}

:host-context(.dark-theme) h3 {   /* any ancestor has "dark-theme" */
  color: white;
}
```

```html
<app-task-card class="compact" />
```

`:host { display: block; }` is in almost every component's styles. A browser treats an unknown element such as `<app-task-card>` as `display: inline`, so without it width, margins and borders on the host behave unexpectedly.

`:host-context()` is not supported by every browser in native shadow DOM; with `Emulated` encapsulation Angular rewrites it. For themes, CSS custom properties are usually a cleaner tool ([Topic 28](../28-styling-theming-and-ui-libraries/notes.md)).

### `::ng-deep`

`::ng-deep` turns off scoping for the rest of a selector, so a parent can style elements inside a child component:

```css
/* ❌ Global: affects every mat-label in the whole app once this component has loaded */
::ng-deep .mat-mdc-form-field-label { font-weight: bold; }

/* ✅ At least scoped to this component's subtree */
:host ::ng-deep .mat-mdc-form-field-label { font-weight: bold; }
```

Angular marks `::ng-deep` as deprecated but keeps supporting it, because no replacement exists for every case. Prefer, in order: an input on the child, a class on the child's host (`:host(.x)` inside the child), CSS custom properties the child exposes, and only then `:host ::ng-deep`.

## Components vs Razor components

Angular components and Blazor's Razor components solve the same problem in a similar way.

| Concept | Angular | Blazor (Razor component) |
| --- | --- | --- |
| Unit of UI | Class + template + styles | `.razor` file: markup + `@code` block |
| How it is used | `<app-task-card />` (element selector) | `<TaskCard />` (the class name) |
| Template dependencies | `imports: [TaskCard]` per component | `@using` directives, often in `_Imports.razor` |
| Parameters from the parent | `input()` ([Topic 5](../05-inputs-and-outputs/notes.md)) | `[Parameter]` properties |
| Events to the parent | `output()` | `EventCallback` |
| Scoped CSS | Component `styles`, rewritten with `_ngcontent-...` attributes | `TaskCard.razor.css`, rewritten with `b-...` attributes |
| Reach into a child's CSS | `::ng-deep` | `::deep` |
| Code-behind split | `templateUrl` + `.ts` class | `TaskCard.razor` + `TaskCard.razor.cs` partial class |

```razor
@* TaskCard.razor *@
<h3>@Title</h3>
<button @onclick="Toggle">@(done ? "Reopen" : "Complete")</button>

@code {
    [Parameter] public string Title { get; set; } = "";
    private bool done;
    private void Toggle() => done = !done;
}
```

Blazor's CSS isolation works almost exactly like emulated encapsulation: the build adds a scope attribute to the component's elements and rewrites its selectors to require it. One difference to remember: Razor components find each other through namespaces (`@using`), while an Angular component must list every component its template uses in `imports`.

## Common Mistakes

- **Forgetting to add a child to `imports`.** The build fails with `NG8001 ... is not a known element`. Add the component to the `imports` of the component whose template uses it, not to the root.
- **Silencing NG8001 with `CUSTOM_ELEMENTS_SCHEMA`.** It also hides typos in component names. Use it only for real Web Components.
- **Putting services in `imports`.** Services are injected, not imported into templates. Use `inject()` or `providers`.
- **Making template members `private` or `#private`.** `#private` fields fail to compile in templates, and `private` members fail in older versions and hide the fact that the template depends on them. Use `protected` for template-only members.
- **Leaving the host element inline.** Without `:host { display: block; }`, widths, margins and borders on the component behave like an inline `<span>`.
- **Using `ViewEncapsulation.None` or unscoped `::ng-deep` to fix one style.** The CSS becomes global and leaks into other components as soon as this one is loaded, so the bug depends on navigation order.
- **Styling a child's internals from the parent.** The parent then depends on the child's private markup. Expose an input, a host class or a CSS custom property instead.
- **Selectors without a prefix or hyphen.** They can clash with library components or future HTML elements.

## Key Takeaways

- A component is a class plus a template, styles and a selector; each use of the selector creates a new instance.
- `@Component` metadata is read by the compiler at build time; the class needs no base class.
- Standalone components are the default. The `imports` array lists the components, directives and pipes the template uses, which gives each component an explicit dependency list.
- An app is a tree of components. Inputs, lifecycle, DI scope and change detection all follow that tree.
- Use `protected` for template-only state and `public` for a component's API; ES `#private` fields cannot be used in templates.
- `Emulated` encapsulation scopes styles with generated attributes; `None` makes them global; `ShadowDom` uses the browser's shadow DOM.
- `:host` styles the host element; `:host { display: block; }` is a sensible default.
- `::ng-deep` is deprecated and global unless prefixed with `:host`; prefer inputs, host classes or CSS custom properties.
- Razor components are the closest .NET equivalent, down to how scoped CSS is implemented.

## Interview Questions

### Junior (0–1 year)

**Q1. What is an Angular component, and what are its parts?**
A component is a unit of UI. It has a TypeScript class with state and methods, a template with the HTML it renders, optional styles that apply only to that template, and a selector that tells Angular which element creates it. The `@Component` decorator attaches this metadata to the class. When Angular finds the selector in a template, it creates an instance of the class and renders the template into that host element.

**Q2. What does the `selector` do, and why do component selectors have a prefix and a hyphen?**
The selector is a CSS selector that matches the host element, for example `app-task-card` matching `<app-task-card>`. The hyphen is required because HTML reserves names without one for standard elements, and custom element names must contain a hyphen. The prefix (`app` by default) keeps the app's components apart from library components, such as Material's `mat-` components, and from each other's names.

**Q3. When do you use an inline `template` and when `templateUrl`?**
Both compile to the same code. Inline templates keep a small component in one file, which is convenient when the template is a few lines. External files give the HTML full editor support, cleaner diffs and an easier read once the template grows. The CLI generates external files by default; a common rule is to inline only very small templates. The same applies to `styles` and `styleUrl`.

**Q4. What is a standalone component?**
A component that lists its own template dependencies in its `imports` array and does not need to be declared in an NgModule. It is the default since Angular 19 (and the CLI default since 17). You can bootstrap it directly, route to it, lazy-load it and import it into other components. Components declared in NgModules must set `standalone: false` and are legacy.

**Q5. What goes in a component's `imports` array, and what happens if you forget something?**
Every component, directive and pipe that the component's template uses, plus legacy NgModules that export them. Services, interfaces and anything used only in the class do not go there. If a component is missing, the build fails with `NG8001: 'app-x' is not a known element`; a missing pipe or directive gives a similar compile error. The fix is to import it in the component whose template uses it.

### Mid-level (2–4 years)

**Q6. How does emulated view encapsulation work?**
At build time Angular gives each component type a generated id. At run time it adds an attribute such as `_nghost-ng-c123` to the component's host element and `_ngcontent-ng-c123` to every element in its template. It rewrites the component's CSS so each selector also requires that attribute: `p { }` becomes `p[_ngcontent-ng-c123] { }`. The component's rules therefore cannot match elements outside its template. It does not stop global styles from reaching in, which is why it is called emulated rather than real isolation.

**Q7. What does `:host` select, and why do so many components set `:host { display: block; }`?**
`:host` selects the component's host element, the `<app-x>` element in the parent's template, which the component's other rules cannot reach because it does not carry the `_ngcontent` attribute. `:host(.active)` matches when the host has a class, and `:host-context(.dark)` when an ancestor does. Browsers treat unknown elements as `display: inline`, so without `display: block` (or `flex`, `grid`) a component's host ignores width and vertical margins, which surprises people.

**Q8. Compare `Emulated`, `None` and `ShadowDom` encapsulation. When do you use each?**
`Emulated`, the default, scopes styles with attributes and lets global styles and themes apply. It is right for nearly all components. `None` adds the component's styles to the page as global CSS; it occasionally fits a component that must style elements it does not own, but it leaks once the component has loaded. `ShadowDom` uses the browser's shadow DOM, so page styles cannot get in and component styles cannot get out; it fits embeddable widgets, but global themes and utility classes stop applying, and only CSS custom properties and inherited properties cross the boundary.

**Q9. Which visibility should members used by a template have, and why?**
`protected` for members only the template needs, `public` for members other code calls (a parent through a view query, a test), and `readonly` on signals and injected services. Older Angular versions type-checked templates as code outside the class, so `private` members failed the build with TypeScript's "only accessible within class" error; recent versions accept them, but ES `#private` fields are still rejected by the template parser. `protected` works in every version and documents intent: the member belongs to the component's own view, not to its public API, so a reader knows it can be renamed by editing only the class and its template.

**Q10. How do standalone components and NgModule-declared components work together in one app?**
They interoperate in both directions. A standalone component can put an NgModule in its `imports` and then use everything that module exports. An NgModule can import a standalone component (it does not declare it) and then use it in its declared components' templates. This is what allows migrating an app gradually: new components are standalone, old modules keep working, and the CLI's standalone migration can convert the rest.

**Q11. How does an Angular component compare with a Razor component in Blazor?**
Both combine markup, logic and scoped CSS in one unit and form a tree. Angular uses an element selector (`<app-task-card>`) and a separate class and template; Blazor uses the class name (`<TaskCard>`) and a `.razor` file with an `@code` block. Parent data arrives through `input()` in Angular and `[Parameter]` properties in Blazor; events go up through `output()` and `EventCallback`. Scoped CSS is implemented the same way, with generated attributes (`_ngcontent-...` vs `b-...`), and `::ng-deep` matches Blazor's `::deep`. Angular requires each component to import what its template uses; Blazor resolves components by namespace.

**Q12. A parent needs to change how an element inside a child component looks. What are the options?**
In order of preference: give the child an input that controls the variation (for example `variant="compact"`), which makes it part of the child's API; let the child style itself from a host class with `:host(.compact)`, so the parent only adds a class; have the child read CSS custom properties (`color: var(--card-accent, blue)`), which the parent sets on the host and which cross every encapsulation mode; and, as a last resort, `:host ::ng-deep .child-class` in the parent, which ties the parent to the child's internal markup and uses a deprecated feature.

### Senior (5+ years)

**Q13. How do you decide where to split a page into components?**
Split when a piece has its own responsibility, its own state, is reused, or makes the parent template hard to read; a common smell is a template of several hundred lines or a class handling unrelated concerns. Splitting too finely has costs too: every component adds an input and output API to maintain, more files, and data passed through several layers. Component boundaries are also change detection and testing boundaries, so a component that renders a large list or updates often is worth isolating. Recommendation: start with page-level components, extract a child when it has a clear name and a small input/output API, and keep presentational pieces free of services so they are easy to test ([Topic 40](../40-architecture-for-large-apps/notes.md) covers smart and presentational components).

**Q14. After users open one lazy-loaded page, the styling of other pages changes until they reload. How do you debug it?**
This pattern points at CSS that becomes global when a component loads. Angular adds a component's styles to the document the first time the component is created and keeps them, so styles from a component with `ViewEncapsulation.None`, or rules using `::ng-deep` without `:host`, start to affect every page after that page is visited, and the bug depends on navigation order. Reproduce by navigating to the suspect page first, inspect an affected element in DevTools to see which rule wins and which style sheet it came from, then search the codebase for `ViewEncapsulation.None` and `::ng-deep`. Fix by scoping the rule with `:host`, moving deliberate global rules to `styles.css`, or replacing the override with an input or a CSS custom property. Recommendation: add a lint rule or review check that flags `ViewEncapsulation.None` and unscoped `::ng-deep`.

**Q15. You are building a component library that several applications will use. How do you design its styling surface given view encapsulation?**
The library's internal markup and class names must be free to change, so consumers must not style it with `::ng-deep`. Give each component a documented styling API instead: inputs for supported variants (size, appearance), CSS custom properties for colours, spacing and fonts, which pass through emulated and shadow DOM encapsulation alike, and the host element as a styling target for layout. Keep `Emulated` encapsulation so global tokens and fonts still apply; choose `ShadowDom` only for widgets embedded in pages you do not control, accepting that themes then work only through custom properties. Recommendation: treat custom properties and inputs as the library's public styling contract, version changes to them like API changes, and document that `::ng-deep` overrides are unsupported.

> **Note:** Related questions answered elsewhere: [Templates and data binding](../03-templates-and-data-binding/notes.md) (template syntax), [Component inputs and outputs](../05-inputs-and-outputs/notes.md) (passing data between components), [Lifecycle hooks and view queries](../07-lifecycle-and-view-queries/notes.md) (when components are created and destroyed), [Directives](../09-directives/notes.md) (`host` bindings, components vs directives), [Styling, theming and UI libraries](../28-styling-theming-and-ui-libraries/notes.md) (global styles, SCSS, themes), [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) (`OnPush`), [Architecture for large apps](../40-architecture-for-large-apps/notes.md) (smart vs presentational components).

## References

- [Angular: Anatomy of a component](https://angular.dev/guide/components)
- [Angular: Component selectors](https://angular.dev/guide/components/selectors)
- [Angular: Styling components](https://angular.dev/guide/components/styling)
- [Angular: Importing and using components](https://angular.dev/guide/components/importing)
- [Angular API: Component](https://angular.dev/api/core/Component)
- [Angular API: ViewEncapsulation](https://angular.dev/api/core/ViewEncapsulation)
- [Angular: Style guide](https://angular.dev/style-guide)
- [Angular: Extended diagnostics and error reference](https://angular.dev/errors)
- [MDN: :host](https://developer.mozilla.org/en-US/docs/Web/CSS/:host)
- [MDN: Using shadow DOM](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_shadow_DOM)
- [Microsoft Learn: ASP.NET Core Razor components](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/)
- [Microsoft Learn: ASP.NET Core Blazor CSS isolation](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/css-isolation)
