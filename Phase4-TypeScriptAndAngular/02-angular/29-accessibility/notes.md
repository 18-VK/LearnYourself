# Accessibility in Angular

> Angular · Topic 29 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Accessibility (a11y) means people using screen readers, keyboards, voice control or zoom can use your app. The fundamentals do not change with a framework: semantic HTML, accessible names, keyboard access, visible focus, live regions and contrast, all covered in Phase 3's [Web Accessibility](../../../Phase3-FrontEnd/01-html/11-accessibility/notes.md). What Angular changes is that it is a single-page app: the browser no longer loads a new document on every navigation, so the things a page load did for free (announcing the new page, resetting focus, changing the title) become your job. This note covers the Angular-specific parts: page titles and focus management on route changes, binding ARIA in templates, the CDK `a11y` package (`FocusTrap`, `LiveAnnouncer`, `FocusMonitor`, key managers), accessible form errors with reactive forms, and the tools that catch problems early.

## What a single-page app loses

| On a full page load the browser... | In an Angular app, after a `routerLink` click... | Your fix |
| --- | --- | --- |
| Announces the new document title | The title does not change unless you change it | A `title` on every route, or a `TitleStrategy` |
| Moves focus to the top of the new document | Focus stays on the clicked link, or falls to `<body>` if the link was removed | Move focus to the new page's `<h1>` or `<main>` |
| Lets the screen reader start reading the new page | Nothing is announced | Focus on the heading reads it; a live region can add "Tasks page loaded" |
| Resets the scroll position | Scroll stays where it was | `withInMemoryScrolling({ scrollPositionRestoration: 'enabled' })` |

Angular's router does none of the focus work by default, so it belongs in the app shell, written once.

## Page titles per route

Give every route a `title`. The router sets `document.title` after each successful navigation:

```ts
import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: 'tasks', component: TaskList, title: 'Tasks' },
  { path: 'tasks/:id', component: TaskDetail, title: taskTitleResolver },   // a ResolveFn<string> for dynamic titles
  { path: 'admin', loadComponent: () => import('./admin/admin').then((m) => m.Admin), title: 'Admin' },
];
```

To add the app name in one place, so routes only declare the page part, provide a custom `TitleStrategy` (`{ provide: TitleStrategy, useClass: AppTitleStrategy }`): a class extending `TitleStrategy` from `@angular/router` whose `updateTitle(snapshot)` override calls `this.buildTitle(snapshot)` (the deepest route's title) and passes `` `${page} · Task Manager` `` to the `Title` service from `@angular/platform-browser`.

The title is the first thing a screen-reader user hears when switching tabs, and it is how they confirm where they are, so put the specific part first ("Edit task · Task Manager", not "Task Manager · Edit task").

## Focus management on route changes

The app shell listens for `NavigationEnd`, waits until the new view is rendered, and moves focus to its `<h1>`:

```ts
import { Component, ElementRef, Injector, afterNextRender, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, skip } from 'rxjs';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  template: `
    <a class="skip-link" href="#main" (click)="skipToMain($event)">Skip to main content</a>
    <nav aria-label="Main"><a routerLink="/tasks">Tasks</a> <a routerLink="/projects">Projects</a></nav>
    <main id="main" #main tabindex="-1">
      <router-outlet />
    </main>
  `,
})
export class App {
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');

  constructor() {
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        skip(1),                         // the first navigation is the initial page load: leave focus alone
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        // NavigationEnd fires before the new component has rendered; wait for the DOM
        afterNextRender(() => this.focusPageHeading(), { injector: this.injector });
      });
  }

  protected skipToMain(event: Event) {
    event.preventDefault();              // don't let a "#main" URL change trigger the router
    this.main().nativeElement.focus();
  }

  private focusPageHeading() {
    const main = this.main().nativeElement;
    const heading = main.querySelector<HTMLElement>('h1');
    if (heading) {
      heading.tabIndex = -1;             // focusable from script, but not a Tab stop
      heading.focus();
    } else {
      main.focus();
    }
  }
}
```

The heading is not interactive, so a global `h1[tabindex='-1']:focus { outline: none; }` can hide its focus ring. Decisions worth making explicitly:

- **Skip the initial load.** The browser already announced the page, and stealing focus on load confuses users.
- **Not every URL change is a new page.** Changing a filter in the query string (`?status=Done`) or switching tabs implemented as child routes should not throw focus to the top. Mark such routes, for example with `data: { focusOnNavigate: false }`, and check `this.router.routerState.snapshot` before focusing; announce the change with `LiveAnnouncer` instead.
- **Lazy routes and resolvers** finish before `NavigationEnd`, so the heading exists by the next render. Content loaded *after* navigation (a `@defer` block, data fetched in the component) may not be there yet: focus `<main>` or a heading that is always rendered, and show a loading state inside it.

The underlying rules (why focus moves, where it should go in each situation) are in Phase 3's [Focus Management](../../../Phase3-FrontEnd/01-html/11-accessibility/notes.md#focus-management).

## ARIA in templates and host bindings

ARIA attributes are attributes, not DOM properties, so the classic binding uses the `attr.` prefix. Since v20, Angular also accepts ARIA attributes in a plain property binding:

```html
<button type="button" (click)="open.set(!open())"
        [attr.aria-expanded]="open()"
        aria-controls="filters">
  Filters
</button>
<div id="filters" [hidden]="!open()">...</div>

<!-- v20 and later also accept: [aria-expanded]="open()" -->
```

Binding `null` or `undefined` removes the attribute, which is what you want for optional ARIA such as `aria-describedby`. Note that `[attr.aria-invalid]="false"` renders `aria-invalid="false"`, which is valid but noisy; bind `null` when there is nothing to say.

Directives and components set their own roles and states through `host`, so every use of them is correct without the caller remembering:

```ts
import { Directive, input } from '@angular/core';

@Directive({
  selector: '[appTab]',
  host: {
    role: 'tab',
    '[attr.aria-selected]': 'selected()',
    '[attr.tabindex]': 'selected() ? 0 : -1',     // roving tabindex
  },
})
export class Tab {
  readonly selected = input(false);
}
```

**Prefer native elements with attribute selectors.** A component with selector `app-button` that renders a `<button>` inside an `<app-button>` element splits the accessible element from the element consumers style and bind to: `<app-button disabled>` does not disable the inner button, and `type`, `aria-*` and `form` attributes have to be forwarded by hand. A selector such as `button[appButton]` puts the component's styles and behaviour on a real `<button>`, so every native attribute keeps working:

```ts
import { Component, input } from '@angular/core';

@Component({
  selector: 'button[appButton], a[appButton]',
  template: `<ng-content />`,
  styleUrl: './button.scss',
  host: { '[class.primary]': "variant() === 'primary'" },
})
export class AppButton {
  readonly variant = input<'primary' | 'secondary'>('secondary');
}

// usage: <button appButton variant="primary" type="submit" [disabled]="saving()">Save</button>
```

For form controls, Angular's accessibility guide recommends the same idea: a container component that projects the native `<input>` with `<ng-content>` rather than re-creating it.

## The CDK `a11y` package

`@angular/cdk/a11y` (installed with `npm install @angular/cdk`, or with Angular Material) provides the hard-to-get-right accessibility behaviour as unstyled building blocks:

| Tool | Kind | What it does |
| --- | --- | --- |
| `CdkTrapFocus` (`cdkTrapFocus`) | Directive | Keeps Tab and Shift+Tab inside an element |
| `LiveAnnouncer` | Service | Announces a message through an `aria-live` region that it manages |
| `FocusMonitor` | Service | Reports *how* an element got focus (keyboard, mouse, touch, program) |
| `ListKeyManager`, `FocusKeyManager`, `ActiveDescendantKeyManager` | Classes | Arrow-key navigation, wrapping and type-ahead for lists, menus and toolbars |
| `cdk-visually-hidden` | CSS class (Sass mixin) | Hides content visually but keeps it for screen readers |

### Trapping focus

```ts
import { Component, output } from '@angular/core';
import { CdkTrapFocus } from '@angular/cdk/a11y';

@Component({
  selector: 'app-confirm-delete',
  imports: [CdkTrapFocus],
  template: `
    <div class="panel" role="dialog" aria-modal="true" aria-labelledby="confirm-title"
         cdkTrapFocus [cdkTrapFocusAutoCapture]="true"
         (keydown.escape)="cancelled.emit()">
      <h2 id="confirm-title">Delete this task?</h2>
      <p>This cannot be undone.</p>
      <button type="button" cdkFocusInitial (click)="cancelled.emit()">Cancel</button>
      <button type="button" (click)="confirmed.emit()">Delete</button>
    </div>
  `,
})
export class ConfirmDelete {
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
}
```

`cdkTrapFocus` keeps keyboard focus inside the panel. `cdkTrapFocusAutoCapture` moves focus in when the trap is created (to the `cdkFocusInitial` element, here the safe "Cancel") and gives it back to the previously focused element when the trap is destroyed. Without it, `cdkFocusInitial` does nothing.

A focus trap only handles the Tab key. It does not stop mouse clicks outside, and it does not stop a screen reader's virtual cursor from reading the page behind the panel. For a real modal, prefer a component that does the whole job: native `<dialog>` with `showModal()`, or the CDK `Dialog` service (`@angular/cdk/dialog`), which renders into an overlay, traps focus, closes on Escape, restores focus on close and sets the dialog role and its labelling. Angular Material's `MatDialog` is built on it. Use `cdkTrapFocus` directly for custom overlays that can't use those.

### Announcing changes with `LiveAnnouncer`

Changes that happen away from the focused element (a toast, "Task saved", "12 results") are silent for screen-reader users unless they go through a live region. `LiveAnnouncer` creates and manages its own visually hidden live region, so you avoid the classic bug of inserting a region together with its first message:

```ts
import { Component, inject } from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';

@Component({ /* ... */ })
export class TaskList {
  private readonly announcer = inject(LiveAnnouncer);

  protected async onSaved(title: string) {
    await this.announcer.announce(`Task "${title}" saved`);          // polite by default
  }
}
```

`announce(message, politeness?, duration?)` returns a promise that resolves once the message is in the region. Use `'assertive'` only for errors that need attention now. For results that change as the user types, debounce first (for example 500 ms after typing stops) and announce once, or every keystroke interrupts the user.

> **Note:** Content that appears later in a `@defer` block is not announced automatically either. Angular's accessibility guide suggests wrapping such blocks in a live region, or announcing the change with `LiveAnnouncer` when the content arrives.

### `FocusMonitor`: keyboard focus versus mouse focus

`inject(FocusMonitor).monitor(elementRef)` adds `cdk-focused` plus `cdk-keyboard-focused`, `cdk-mouse-focused`, `cdk-touch-focused` or `cdk-program-focused` to the element and emits the origin as an Observable, so a component can style `:host.cdk-keyboard-focused` with a focus ring that mouse clicks don't trigger; call `stopMonitoring(elementRef)` on destroy. CSS `:focus-visible` covers most cases today; `FocusMonitor` is useful when you need the origin in TypeScript, or when focus moves programmatically and you want the ring to follow the user's last input method (`focusVia(element, 'keyboard')`).

### Keyboard navigation with key managers

Composite widgets (toolbars, menus, listboxes, tabs) should be one Tab stop with arrow keys inside. `FocusKeyManager` implements that for items that receive real focus:

```ts
import { Component, Directive, ElementRef, Injector, inject, viewChildren } from '@angular/core';
import { FocusableOption, FocusKeyManager } from '@angular/cdk/a11y';

@Directive({ selector: '[appToolbarItem]', host: { tabindex: '-1' } })
export class ToolbarItem implements FocusableOption {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  focus() { this.el.nativeElement.focus(); }
}

@Component({
  selector: 'app-task-toolbar',
  imports: [ToolbarItem],
  host: { role: 'toolbar', 'aria-label': 'Task actions', '(keydown)': 'keys.onKeydown($event)' },
  template: `
    <button type="button" appToolbarItem>Edit</button>
    <button type="button" appToolbarItem>Move</button>
    <button type="button" appToolbarItem>Delete</button>
  `,
})
export class TaskToolbar {
  private readonly items = viewChildren(ToolbarItem);
  protected readonly keys = new FocusKeyManager(this.items, inject(Injector))
    .withHorizontalOrientation('ltr')    // Left/Right arrows; 'rtl' flips them
    .withWrap()
    .withHomeAndEnd();
}
```

`ActiveDescendantKeyManager` is the variant for comboboxes, where DOM focus stays in the text input and the highlighted option is exposed through `aria-activedescendant`. The keys each pattern should support are in the WAI-ARIA Authoring Practices Guide.

> **Note:** Newer Angular versions also ship `@angular/aria`, a set of headless directives for complete WAI-ARIA patterns (listbox, combobox, menu, tabs, tree, grid and others). It is new: check its stability status for your Angular version before building on it. Angular Material components remain the pre-styled option.

## Accessible form errors with reactive forms

The rules are in Phase 3's [Accessible Forms](../../../Phase3-FrontEnd/01-html/11-accessibility/notes.md#accessible-forms): a visible label, errors as text next to the field, `aria-describedby` and `aria-invalid`, an error summary that receives focus on submit, and a submit button that is not disabled. In Angular, the form model tells you *when* to show each error:

```ts
import { Component, ElementRef, Injector, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

type Field = 'title' | 'dueDate';

@Component({
  selector: 'app-task-form',
  imports: [ReactiveFormsModule],
  templateUrl: './task-form.html',
})
export class TaskForm {
  private readonly injector = inject(Injector);
  private readonly summary = viewChild<ElementRef<HTMLElement>>('summary');

  protected readonly submitted = signal(false);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(256)]],
    dueDate: ['', Validators.required],
  });

  protected showError(field: Field): boolean {      // after leaving the field, or after the first submit
    const control = this.form.controls[field];
    return control.invalid && (control.touched || this.submitted());
  }

  protected save() {
    this.submitted.set(true);
    if (this.form.invalid) {
      afterNextRender(() => this.summary()?.nativeElement.focus(), { injector: this.injector });
      return;
    }
    // send this.form.getRawValue() to the API; server errors are mapped in Topic 31
  }

  protected focusField(event: Event, id: Field) {
    event.preventDefault();
    document.getElementById(id)?.focus();
  }
}
```

```html
<!-- task-form.html -->
<form [formGroup]="form" (ngSubmit)="save()" novalidate>
  @if (submitted() && form.invalid) {
    <div #summary class="error-summary" tabindex="-1" aria-labelledby="summary-title">
      <h2 id="summary-title">There is a problem</h2>
      <ul>
        @if (form.controls.title.invalid) {
          <li><a href="#title" (click)="focusField($event, 'title')">Enter a title of up to 256 characters</a></li>
        }
        <!-- one <li> per invalid field, the same way -->
      </ul>
    </div>
  }

  <label for="title">Title</label>
  <input id="title" formControlName="title" required
         [attr.aria-invalid]="showError('title') || null"
         [attr.aria-describedby]="showError('title') ? 'title-error' : null" />
  @if (showError('title')) {
    <p id="title-error" class="field-error">
      @if (form.controls.title.hasError('required')) { Enter a title. }
      @else { The title can be at most 256 characters. }
    </p>
  }

  <!-- the dueDate field follows the same pattern -->

  <button type="submit">Save task</button>
</form>
```

What each piece does:

- `novalidate` turns off the browser's error bubbles (inconsistent for screen readers, impossible to style); the `required` attribute stays so screen readers still announce "required". On a `formControlName` input it also adds Angular's required validator, which is harmless next to `Validators.required`.
- `showError` waits for blur or the first submit, so users are not told off while typing.
- `aria-describedby` makes the screen reader read the error when the field is focused; `aria-invalid` adds "invalid entry". Both disappear when the field is fixed because the bindings return `null`.
- On a failed submit, focus moves to the summary, which is rendered only then, hence `afterNextRender`. Its links move focus to the field.
- Errors returned by the API (`400` with field errors) should go through the same `setErrors` path so they render identically; [Error handling and debugging](../31-error-handling-and-debugging/notes.md) shows the mapping.

With Angular Material, `<mat-form-field>` does the wiring for you: `<mat-label>` becomes the label, and `<mat-error>` and `<mat-hint>` are connected to the control through `aria-describedby` automatically. You still own the error summary and focus.

## Catching problems early

| Layer | Angular tool | What it catches |
| --- | --- | --- |
| Lint | angular-eslint's `templateAccessibility` config: `alt-text`, `label-has-associated-control`, `click-events-have-key-events`, `interactive-supports-focus`, `elements-content`, `valid-aria`, `role-has-required-aria`, `no-autofocus`, `table-scope` and others | Missing alt text and labels, click handlers on non-focusable elements, invalid ARIA, at write time (setup in [Topic 34](../34-linting-formatting-strict-templates/notes.md)) |
| Component tests | axe-core run against `fixture.nativeElement` (for example with `vitest-axe`), and Testing Library `getByRole` queries | Missing names and roles in each state of a component |
| End-to-end | `@axe-core/playwright` on real pages ([Topic 33](../33-end-to-end-testing/notes.md)) | Regressions in whole pages, including route changes |
| Manual | Keyboard pass and a screen reader | Focus order, focus after navigation and dialogs, whether announcements make sense |

Automated tools cannot tell whether focus went to a sensible place after a route change or a dialog closed; that is exactly the Angular-specific part, so it needs a manual keyboard check for every new flow.

## Common Mistakes

- **No focus handling on route changes**, so keyboard and screen-reader users are left on the old link or on `<body>` after every navigation.
- **Routes without a `title`**, so every page is announced with the same document title.
- **Focusing before the view has rendered**: calling `focus()` in a `NavigationEnd` subscriber or right after setting a signal, when the element does not exist yet. Use `afterNextRender`.
- **Moving focus on every URL change**, including filter and sort query parameters, which throws users back to the top of the page.
- **`<a href="#id">` skip links and summary links that trigger the router** instead of moving focus; handle the click and call `focus()`.
- **`cdkFocusInitial` without `cdkTrapFocusAutoCapture`**, so nothing gets focus when the panel opens.
- **Hand-rolled modals with only a focus trap**, leaving the background readable by screen readers and Escape unhandled; use `<dialog>` or the CDK `Dialog`.
- **Wrapper components such as `<app-button>` around a native element**, which lose `disabled`, `type` and ARIA attributes unless every one is forwarded.
- **`[aria-label]="label"` in versions before v20**, which Angular rejects as an unknown property; use `[attr.aria-label]`, which works in every version.
- **`@for` tracking by object identity in lists with focusable rows**: when the data is refetched, the rows are recreated and the focused element disappears (see Q13).

## Key Takeaways

- An SPA must do what a page load did: update the title (a `title` on each route, optionally a `TitleStrategy`), move focus to the new page's heading after it renders, and reset scroll.
- Put route-change focus handling in the app shell, skip the initial load, wait with `afterNextRender`, and don't move focus for query-parameter or tab changes.
- Bind ARIA with `[attr.aria-*]` (or plain `[aria-*]` in v20+), and let directives and components set roles and states through `host`.
- Build on native elements: attribute selectors (`button[appButton]`) and projected `<input>`s keep native semantics.
- The CDK `a11y` package covers focus trapping, live announcements, focus origin and arrow-key navigation; prefer complete components (`<dialog>`, CDK `Dialog`, Angular Material) over hand-assembled ones.
- Accessible form errors in Angular: show them after blur or submit, connect them with `aria-describedby` and `aria-invalid`, and on a failed submit focus an error summary; render server errors the same way.
- Lint templates with angular-eslint's accessibility rules, run axe in component and end-to-end tests, and still test focus behaviour with a keyboard.

## Interview Questions

### Junior (0–1 year)

**Q1. Why does an Angular app need accessibility work that a server-rendered site gets for free?**
Because navigation in a single-page app does not load a new document. On a normal page load the browser announces the new title, moves focus to the top and lets the screen reader read the new page. After a `routerLink` click in Angular, only part of the DOM changes: the title stays the same unless you set it, focus stays on the link (or drops to `<body>`), and nothing is announced. The app has to set titles and move focus itself.

**Q2. How do you give each page its own document title in Angular?**
Add a `title` property to each route: a string, or a resolver function for dynamic titles such as a task name. The router sets `document.title` after navigation. To add a suffix like the app name everywhere, provide a custom `TitleStrategy` that overrides `updateTitle`, calls `buildTitle(snapshot)` and passes the result to the `Title` service.

**Q3. How do you bind an ARIA attribute such as `aria-expanded` in a template?**
Use an attribute binding: `[attr.aria-expanded]="open()"`. ARIA attributes are HTML attributes, not DOM properties, so the `attr.` prefix tells Angular to call `setAttribute`. Binding `null` removes the attribute. Since v20, Angular also accepts plain bindings such as `[aria-expanded]="open()"`; `attr.` works in every version.

**Q4. What is `LiveAnnouncer` and when do you use it?**
It is a service from `@angular/cdk/a11y` that announces a text message to screen readers through an `aria-live` region it creates and manages. Use it for changes that happen away from the user's focus: "Task saved", "3 results found", an error after an asynchronous save. `announce(message)` is polite by default; pass `'assertive'` only for urgent errors.

**Q5. How do you make a reactive-form validation error accessible?**
Render the error as text next to the field with an `id`, point the input's `aria-describedby` at that id and set `aria-invalid="true"`, both bound so they are removed once the field is valid. Show the error after the user leaves the field (`touched`) or after the first submit attempt, not while they are typing. Keep a visible `<label for>` and the `required` attribute so the field's name and requirement are announced.

### Mid-level (2–4 years)

**Q6. How would you implement focus management on route changes in an Angular app?**
In the root component, subscribe to `Router.events`, filter for `NavigationEnd`, skip the first one (the initial load), and unsubscribe with `takeUntilDestroyed()`. `NavigationEnd` fires before the new component has rendered, so schedule the focus with `afterNextRender(..., { injector })`. Then focus the new page's `<h1>` with `tabindex="-1"`, or `<main>` if there is no heading. Let routes opt out through route `data`, so query-parameter changes such as filters or tab child routes don't move focus. Together with a `title` on every route, this gives screen-reader users the same "new page" experience as a full load.

**Q7. When do you use `cdkTrapFocus`, the CDK `Dialog`, or a native `<dialog>`?**
`cdkTrapFocus` only keeps Tab inside an element; it doesn't handle Escape, the background or labelling, and it doesn't stop a screen reader from reading content behind the panel. Native `<dialog>` with `showModal()` makes the rest of the page inert, traps focus, closes on Escape and returns focus, with no library. The CDK `Dialog` service (and `MatDialog` on top of it) adds Angular features: opening components with injected data, typed results, overlay positioning, focus capture and restore, Escape handling and the dialog role. Use the CDK or Material dialog in most Angular apps, native `<dialog>` for simple cases, and `cdkTrapFocus` only for custom overlays that can't use either.

**Q8. You are building a custom autocomplete in Angular. Which CDK pieces do you use, and how is it made accessible?**
CDK `Overlay` (or `cdkConnectedOverlay`) positions the options panel next to the input and handles scrolling and viewport edges. The input keeps DOM focus because the user is typing, so use `ActiveDescendantKeyManager`: arrow keys move a highlighted option, and the input's `aria-activedescendant` points at that option's `id`. The input gets `role="combobox"`, `aria-expanded`, `aria-controls` pointing at the listbox and `aria-autocomplete="list"`; the panel is `role="listbox"` with `role="option"` children. Enter selects, Escape closes, and a debounced `LiveAnnouncer` message tells the user how many suggestions are available. Before building it, check whether Angular Material's autocomplete or `@angular/aria` already covers the case.

**Q9. Why is `button[appButton]` a better component selector than `app-button` for a design-system button?**
With `<app-button>`, the accessible element is a `<button>` inside your component, but consumers bind to the outer custom element. `disabled`, `type="submit"`, `aria-label`, `aria-pressed` and `form` attributes land on the wrong element unless each is forwarded by hand, and the host element adds an extra node that is not focusable. An attribute selector applies the component to a real `<button>` (or `<a>`), so native semantics, keyboard behaviour, form submission and every attribute keep working, and the component only adds styles and content.

**Q10. A list filters as the user types. How do you tell screen-reader users the result count without overwhelming them?**
Don't move focus, because the user is still typing. Debounce the announcement, for example `toObservable(count)` with `debounceTime(500)`, or a timer reset on each change, then call `liveAnnouncer.announce(`${n} tasks found`)` once, politely. Announce "No tasks found" explicitly. Keep the visible count on the page too, and render loading states without announcing each one.

**Q11. A custom clickable component should show a focus ring for keyboard users but not after a mouse click. How do you do it?**
First try CSS `:focus-visible` on the host, which follows the browser's heuristics and is supported in all major browsers. If you need the origin in code, or focus is moved programmatically, use `FocusMonitor.monitor(element)`: it adds `cdk-focused` plus `cdk-keyboard-focused`, `cdk-mouse-focused`, `cdk-touch-focused` or `cdk-program-focused`, and emits the origin as an Observable. Style `:host.cdk-keyboard-focused`, use `focusVia(element, 'keyboard')` when your code moves focus after a keyboard action, and call `stopMonitoring` on destroy.

### Senior (5+ years)

**Q12. Design an accessible form-field component for your Angular design system.**
Keep the native control native: the field component projects the consumer's `<input>`, `<select>` or `<textarea>` with `<ng-content>` (or offers an attribute directive on the native element) rather than re-implementing it. The field owns the wiring: it generates ids, renders the `<label for>`, hint and error elements, and sets `aria-describedby` and `aria-invalid` on the projected control, which it finds with `contentChild(NgControl)` and reads its `invalid`, `touched` and `errors` state from. Error text comes from a single message map keyed by validator name, plus a `server` key for API errors, so client and server errors render the same way. The form component offers an error summary with focus handling and never disables submit to signal errors. Document the keyboard behaviour, test every state with axe and a screen reader, and add a harness for consumers' tests. Recommendation: the design system guarantees label, description and error wiring; consumers keep plain native controls and Angular forms directives, so autofill, password managers and validation keep working. If the team already uses Angular Material, wrapping `mat-form-field` gives most of this for free.

**Q13. Screen-reader users report that after editing a task in a dialog, focus jumps to the top of the page instead of returning to the task's Edit button. How do you investigate and fix it?**
The CDK or Material dialog returns focus to the element that was focused when it opened. If that element no longer exists, focus falls to `<body>`. So check whether the trigger survived. After saving, the list is usually refetched and replaced with new objects; if the `@for` tracks by object identity (`track task`) or `$index` after a reorder, Angular destroys and recreates the rows, and the Edit button the dialog remembered is gone. Confirm it in DevTools by watching the button's DOM node across the save, or by logging `document.activeElement` after close. Fix it at the root: `track task.id`, so rows survive refetches and only their content updates. Where the trigger can legitimately disappear (the task was deleted), restore focus explicitly in the dialog's `closed` handler to a sensible target: the next row, or the list heading. Recommendation: track by a stable id everywhere a list contains focusable elements, and add an end-to-end test that asserts focus returns to the trigger after the dialog closes.

**Q14. Your app has nested routes, tabs implemented as child routes, and filters in query parameters. How do you design focus and announcement behaviour so it helps rather than annoys?**
Classify navigations. A new page (different primary route) gets the full treatment: title change, focus to the `<h1>`, scroll to top. A change *within* a page (switching a tab child route, changing query parameters for filters, sort or paging) keeps focus where the user is, keeps scroll, and is announced politely if the visible content changed ("Showing completed tasks, 8 results"). Implement it once in the shell: compare the old and new `ActivatedRouteSnapshot` trees, or read a `data: { a11yNavigation: 'page' | 'inPage' }` flag on routes, and default to "page" for safety. Tabs should use proper `tablist`/`tab`/`tabpanel` semantics even when backed by routes. Recommendation: make "new page" versus "in-page change" an explicit route-level decision reviewed with design, covered by Playwright tests that check `document.activeElement` and the title after each kind of navigation.

**Q15. For complex widgets (combobox, tree, data grid) in a large Angular product, do you use Angular Material, build on the CDK, adopt `@angular/aria`, or use a third-party library?**
Weigh accessibility depth, design fit and maintenance. Angular Material's components implement the WAI-ARIA patterns and are tested by the Angular team, but they bring Material's look and only cover the common widgets. The CDK gives you key managers, overlays and focus tools but leaves the full pattern (roles, states, every key, screen-reader testing) to you, which is a lot of specialist work for a tree or a grid. `@angular/aria` aims at exactly this gap, headless directives for complete patterns, but it is new, so check its stability and API guarantees for your version. Third-party grids differ widely in accessibility and need an audit with real screen readers before adoption. Recommendation: Material when its look is acceptable; otherwise build the simpler widgets on the CDK, evaluate `@angular/aria` for complex patterns once it is stable in your version, and require an accessibility audit as an acceptance criterion for any third-party grid.

> **Note:** Related questions answered elsewhere: [Web Accessibility](../../../Phase3-FrontEnd/01-html/11-accessibility/notes.md#interview-questions) (WCAG levels, the first rule of ARIA, accessible names, roving tabindex, live-region pitfalls, overlays, remediation plans and keeping accessibility from regressing), [Reactive forms](../18-reactive-forms/notes.md) (validators and custom controls), [Styling, theming and UI libraries](../28-styling-theming-and-ui-libraries/notes.md) (choosing Angular Material or the CDK).

## References

- [Angular: Accessibility best practices](https://angular.dev/best-practices/a11y)
- [Angular: Router `title` and `TitleStrategy`](https://angular.dev/api/router/TitleStrategy)
- [Angular API: `afterNextRender`](https://angular.dev/api/core/afterNextRender)
- [Angular CDK: Accessibility (`a11y`)](https://material.angular.dev/cdk/a11y/overview)
- [Angular CDK: Dialog](https://material.angular.dev/cdk/dialog/overview)
- [Angular Aria overview](https://angular.dev/guide/aria/overview)
- [angular-eslint on GitHub](https://github.com/angular-eslint/angular-eslint)
- [W3C WAI-ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/)
- [W3C: WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [MDN: ARIA live regions](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions)
- [GOV.UK Design System: Error summary](https://design-system.service.gov.uk/components/error-summary/)
