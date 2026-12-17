# Built-in Control Flow

> Angular · Topic 4 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

**Control flow** decides which parts of a template are rendered, and how many times. Angular templates have three built-in **blocks** for it: `@if` shows content when a condition is true, `@for` repeats content for each item of a collection, and `@switch` picks one of several branches. They are part of the template language, so they need no imports, and the compiler type-checks them. They replaced the older structural directives `*ngIf`, `*ngFor` and `*ngSwitch`, which you will still meet in existing code and which are now deprecated. This note covers `@if` with `@else`, `@for` with `track` and `@empty`, `@switch`, how to migrate from the old directives, and how all of it maps onto Razor's `@if`, `@foreach` and Blazor's `@key`.

## Why blocks replaced `*ngIf` and `*ngFor`

Block syntax arrived in Angular 17 and became stable in 18. The old directives keep working, but Angular 20 deprecated them, and their API documentation points to the blocks instead.

| | Structural directives (`*ngIf`, `*ngFor`) | Blocks (`@if`, `@for`) |
| --- | --- | --- |
| Import needed | Yes: `NgIf`, `NgFor` or `CommonModule` | No: part of the template syntax |
| Else branch | A separate `<ng-template #ref>` | `@else` and `@else if` inline |
| List identity | `trackBy` optional, a method on the class | `track` required, an expression |
| Empty list | Separate `*ngIf` | `@empty` |
| Type narrowing | Limited | Works like TypeScript `if` |
| Runtime cost | A directive instance per use | Compiled into the template's own instructions |

## `@if`, `@else if` and `@else`

```ts
import { Component, signal } from '@angular/core';

interface User { name: string; role: 'Admin' | 'User' }

@Component({
  selector: 'app-account-panel',
  template: `
    @if (loading()) {
      <p>Loading...</p>
    } @else if (user(); as u) {
      <p>Signed in as {{ u.name }}</p>
      @if (u.role === 'Admin') {
        <a href="/admin">Admin area</a>
      }
    } @else {
      <button type="button" (click)="signIn()">Sign in</button>
    }
  `,
})
export class AccountPanel {
  protected readonly loading = signal(false);
  protected readonly user = signal<User | null>(null);

  protected signIn() { /* ... */ }
}
```

The condition is any template expression; it is evaluated with JavaScript truthiness, so `0`, `''`, `null` and `undefined` count as false.

### `as`: naming the result, and narrowing

`@if (user(); as u)` stores the condition's value in `u`, typed without `null` and `undefined`. This matters for signals, because the compiler does not narrow a **call**: a second `user()` might return something else.

```html
@if (user()) {
  {{ user().name }}        <!-- ❌ Error: TS2532: Object is possibly 'undefined'. -->
}

@if (user(); as u) {
  {{ u.name }}             <!-- ✅ u is User -->
}
```

Plain fields and property paths do narrow, like in TypeScript:

```html
@if (task.status === 'done') { ... }   <!-- inside, task.status is 'done' -->
```

`@let` is the other way to name and narrow a value ([Topic 3](../03-templates-and-data-binding/notes.md)).

### `@if` creates and destroys; it does not hide

When the condition becomes false, Angular removes the block's DOM and **destroys** any components inside it: their state is lost and their cleanup runs ([Topic 7](../07-lifecycle-and-view-queries/notes.md)). When it becomes true again, new instances are created.

| | `@if (open()) { <app-editor /> }` | `<app-editor [hidden]="!open()" />` |
| --- | --- | --- |
| DOM when false | Removed | Present, hidden with `display: none` |
| Component when false | Destroyed | Alive, keeps its state |
| Cost | Re-created each time it opens | Created once, memory held |
| Good for | Most conditional content | Tabs and panels that must keep their state or are expensive to rebuild |

Note that a component's `:host { display: block; }` style overrides `[hidden]`, so hiding a component this way may need a `[class.hidden]` binding instead.

## `@for` with `track` and `@empty`

```ts
import { Component, signal } from '@angular/core';

interface Task { id: number; title: string; isCompleted: boolean }

@Component({
  selector: 'app-task-list',
  template: `
    <ul>
      @for (task of tasks(); track task.id; let i = $index) {
        <li [class.done]="task.isCompleted">{{ i + 1 }}. {{ task.title }}</li>
      } @empty {
        <li>No tasks yet.</li>
      }
    </ul>
  `,
})
export class TaskList {
  protected readonly tasks = signal<Task[]>([
    { id: 1, title: 'Write notes', isCompleted: false },
    { id: 2, title: 'Review PR', isCompleted: true },
  ]);
}
```

- `task of tasks()`: the loop variable and the collection. Any iterable works: arrays, `Set`, `Map` (each item is a `[key, value]` pair) and others.
- `track task.id`: required (see below).
- `@empty`: optional; rendered when the collection has no items.

### Why `track` is required

When the collection changes, Angular must decide which existing rows to keep, move, create or destroy. The `track` expression gives each item an identity. With a good identity, a refreshed list updates only the rows that changed, and the rows that stay keep their DOM, focus, text selection, scroll position and component state.

Forgetting it is a compile error:

```html
@for (task of tasks()) { <li>{{ task.title }}</li> }
<!-- ❌ Error: NG5002: @for loop must have a "track" expression -->
```

Blazor has the same idea in `@key`: `<li @key="task.Id">` tells the diffing algorithm which element belongs to which item.

### Choosing the `track` expression

| Expression | Behaviour | Use |
| --- | --- | --- |
| `track task.id` | Identity follows the entity's key | Default choice for data with an id (entities from an API) |
| `track $index` | Identity is the position | Static lists, or lists of primitives that are never reordered |
| `track task` | Identity is the object reference | Only when the same objects are kept and mutated in place |

`track task` looks harmless, but data from an API arrives as **new objects** on every request. Every reference is different, so Angular destroys and re-creates every row. In development mode it warns:

```text
NG0956: The configured tracking expression (track by identity) caused re-creation of the entire collection of size 500. This is an expensive operation requiring destruction and subsequent creation of DOM nodes, directives, components etc. Please review the "track expression" and make sure that it uniquely identifies items in a collection.
```

The opposite problem, keys that are not unique, gives `NG0955: The provided track expression resulted in duplicated keys for a given collection.` Rows with duplicate keys may be matched to the wrong item.

`track $index` has its own trap: insert an item at the top and every row's index shifts, so each row is updated with another item's data, and per-row state (an open menu, typed text) stays at the old position.

### Contextual variables

Inside `@for`, Angular provides these variables:

| Variable | Meaning |
| --- | --- |
| `$index` | Position of the current item, from 0 |
| `$first` / `$last` | `true` for the first / last item |
| `$even` / `$odd` | `true` for even / odd indexes |
| `$count` | Number of items in the collection |

Use them directly, or give them names with `let`. Naming is needed in nested loops, where the inner `$index` hides the outer one:

```html
@for (row of grid(); track $index; let r = $index) {
  @for (cell of row; track $index; let c = $index, last = $last) {
    <span>{{ r }}.{{ c }}{{ last ? '' : ',' }}</span>
  }
}
```

To loop over an object's properties, convert it to entries first, in the class or with the `keyvalue` pipe ([Topic 10](../10-pipes/notes.md)). Long lists have their own techniques, such as virtual scrolling ([Topic 36](../36-performance-optimization/notes.md)).

## `@switch`

```ts
type TaskStatus = 'todo' | 'doing' | 'done';
```

```html
@switch (status()) {
  @case ('todo') { <span class="badge">To do</span> }
  @case ('doing') { <span class="badge info">In progress</span> }
  @case ('done') { <span class="badge success">Done</span> }
  @default { <span class="badge">Unknown</span> }
}
```

- Each `@case` is compared with `===`.
- There is no fall-through and no `break`: exactly one branch renders, or `@default`, or nothing.
- Case values are type-checked: `@case ('nope')` against a `TaskStatus` fails with `TS2678: Type '"nope"' is not comparable to type 'TaskStatus'.`

Recent Angular versions add two conveniences; check that your version supports them before using them:

```html
<!-- consecutive cases share one body -->
@switch (status()) {
  @case ('todo') @case ('doing') { <span>Open</span> }
  @case ('done') { <span>Closed</span> }
}

<!-- exhaustiveness: compile error if a member of the union has no case -->
@switch (status()) {
  @case ('todo') { ... }
  @case ('doing') { ... }
  @default never;
}
<!-- ❌ Error: TS2322: Type '"done"' is not assignable to type 'never'. -->
```

`@default never;` is the template version of TypeScript's exhaustive `switch` with a `never` check ([TypeScript Topic 6](../../01-typescript/06-type-narrowing/notes.md)): adding a new status to the union makes every switch that forgot it fail to compile.

The same `@` syntax is used by `@defer`, which loads part of a template lazily ([Topic 36](../36-performance-optimization/notes.md)).

## Migrating from `*ngIf`, `*ngFor` and `*ngSwitch`

You will read this in existing code:

```html
<!-- Older code: needs NgIf, NgFor, NgSwitch (or CommonModule) in imports -->
<p *ngIf="user; else signedOut">Signed in as {{ user.name }}</p>
<ng-template #signedOut><p>Signed out</p></ng-template>

<li *ngFor="let task of tasks; trackBy: trackById; let i = index">{{ i + 1 }}. {{ task.title }}</li>

<ng-container [ngSwitch]="status">
  <span *ngSwitchCase="'todo'">To do</span>
  <span *ngSwitchDefault>Other</span>
</ng-container>
```

```ts
// Older code: the trackBy function lives in the class
trackById(index: number, task: Task) {
  return task.id;
}
```

| Directive syntax | Block syntax |
| --- | --- |
| `*ngIf="cond"` | `@if (cond) { }` |
| `*ngIf="cond; else other"` + `<ng-template #other>` | `@if (cond) { } @else { }` |
| `*ngIf="user$ \| async as user"` | `@if (user$ \| async; as user) { }` |
| `*ngFor="let t of tasks; trackBy: fn"` | `@for (t of tasks; track t.id) { }` |
| `let i = index` | `let i = $index` (or `$index` directly) |
| `[ngSwitch]` + `*ngSwitchCase` + `*ngSwitchDefault` | `@switch` + `@case` + `@default` |
| Empty list: extra `*ngIf="!tasks.length"` | `@empty { }` |

The `*` is shorthand: Angular wraps the element in an `<ng-template>` and hands it to the directive, which decides when to render it ([Topic 9](../09-directives/notes.md) shows how to write one). Only one `*` directive is allowed per element, which is why older code is full of `<ng-container>` wrappers. Blocks have no such limit.

### Running the migration

The CLI ships a schematic that rewrites templates:

```bash
ng generate @angular/core:control-flow                  # whole project
ng generate @angular/core:control-flow --path src/app/tasks
```

After it runs, review three things:

1. **`track` expressions.** Where the old loop had no `trackBy`, the migration writes `track task`, tracking by object identity, which re-creates every row when data is reloaded (NG0956). Replace it with `track task.id`. Where there was a `trackBy`, it writes `track trackById($index, task)`; simplify to `track task.id` and delete the method.
2. **Unused imports.** Remove `NgIf`, `NgFor`, `NgSwitch` or `CommonModule` from components that no longer need them.
3. **Formatting.** The migration can reformat templates (`--format`); run your formatter and check the diff reads well.

[Topic 42](../42-upgrading-angular/notes.md) covers migrations in general.

## Control flow vs Razor

| Task | Angular | Razor / Blazor |
| --- | --- | --- |
| Condition | `@if (x) { } @else if (y) { } @else { }` | `@if (x) { } else if (y) { } else { }` |
| Loop | `@for (t of tasks(); track t.id) { }` | `@foreach (var t in Tasks) { }` |
| Item identity | `track t.id` (required) | `@key="t.Id"` (optional) |
| Empty list | `@empty { }` | `@if (!Tasks.Any()) { }` |
| Index | `$index`, `let i = $index` | `for` loop, or `Select((t, i) => ...)` |
| Branching | `@switch` / `@case` / `@default` | `@switch` with `case ...: break;` |
| Other loops | None | Any C#: `for`, `while` |

Razor templates can contain any C# statement; Angular has exactly these blocks. Anything more (sorting, grouping, filtering) belongs in a `computed` signal in the class, which keeps the template declarative.

## Common Mistakes

- **Tracking API data by identity.** `track task` re-creates every row on each reload; use `track task.id`.
- **Using `track $index` on lists that reorder.** Row state stays in place while data moves; use a stable id.
- **Non-unique `track` keys.** NG0955 in the console means rows may be matched to the wrong item. Use a real key, or a composite such as `track task.projectId + '-' + task.id`.
- **Reading a signal twice inside `@if`.** `@if (user()) { {{ user().name }} }` does not narrow; use `@if (user(); as u)`.
- **Expecting `@if` to keep state.** It destroys components when false. Use `[hidden]` or a class when state must survive.
- **Filtering and sorting inside the template.** Compute the visible list with `computed` in the class, then loop over it.
- **Leaving `CommonModule` imported after migrating.** It is no longer needed for control flow and hides which directives a component really uses.
- **Accepting the migration's `track` output unreviewed.** It preserves behaviour, including the old performance problems.

## Key Takeaways

- `@if`, `@for` and `@switch` are template syntax: no imports, type-checked, faster than the old directives.
- `@if` supports `@else if`, `@else` and `as` aliases; use `as` (or `@let`) to narrow signal values.
- `@if` destroys content when false; hide with `[hidden]` or a class to keep state.
- `@for` requires `track`. Use a stable id for entities, `$index` only for static lists, and identity almost never.
- `@empty` renders when the collection is empty; `$index`, `$first`, `$last`, `$even`, `$odd` and `$count` are available in the loop.
- `@switch` compares with `===`, has no fall-through, and in recent versions can be made exhaustive with `@default never;`.
- `*ngIf`, `*ngFor` and `*ngSwitch` are deprecated; `ng generate @angular/core:control-flow` migrates them, and its `track` output needs review.
- Blazor's `@key` is the closest .NET equivalent of `track`.

## Interview Questions

### Junior (0–1 year)

**Q1. What are `@if`, `@for` and `@switch`, and how do they differ from `*ngIf` and `*ngFor`?**
They are Angular's built-in control flow blocks: `@if` renders content conditionally, `@for` repeats it for each item, and `@switch` picks one branch. They are part of the template syntax, so they need no imports, and the compiler type-checks them, including narrowing. The older `*ngIf`, `*ngFor` and `*ngSwitch` are directives that must be imported, need `<ng-template>` for else branches, and are now deprecated. New code uses blocks.

**Q2. Why must every `@for` have a `track` expression?**
`track` gives each item an identity, so when the list changes Angular can tell which rows to keep, move, add or remove instead of rebuilding them all. Kept rows keep their DOM, focus and component state, and updates are cheaper. Angular made it required because forgetting `trackBy` was one of the most common performance problems with `*ngFor`. Leaving it out fails with `@for loop must have a "track" expression`.

**Q3. What does `@empty` do?**
It is an optional block after `@for` that renders when the collection has no items, for example `@empty { <li>No tasks yet.</li> }`. It replaces the separate `*ngIf="!tasks.length"` that older code needed.

**Q4. Which variables are available inside a `@for` block?**
`$index` (position from 0), `$first` and `$last`, `$even` and `$odd`, and `$count` (number of items). You can use them directly or name them with `let`, for example `let i = $index, isLast = $last`.

**Q5. How do you show a loading message, the data, or a sign-in button with one `@if`?**
Chain the branches: `@if (loading()) { ... } @else if (user(); as u) { ... } @else { ... }`. The first true condition wins. `as u` stores the value of `user()` in `u`, already narrowed to a non-null `User`, so the branch can use `u.name` safely.

**Q6. In nested `@for` loops, how do you use the outer loop's index inside the inner loop?**
Name it in the outer loop with `let`: `@for (row of grid(); track $index; let r = $index)`. Inside the inner loop, `$index` refers to the inner loop, and `r` still holds the outer index.

### Mid-level (2–4 years)

**Q7. How do you choose a `track` expression?**
Track by a stable, unique key whenever items have one, typically `track task.id` for API data. `track $index` suits static lists and primitives that are never reordered; with inserts or reordering, rows keep their old positions while data shifts through them. `track task` (identity) works only when the same object references survive updates; API responses produce new objects every time, so identity tracking rebuilds every row and Angular warns with NG0956 in development. Duplicate keys trigger NG0955 and can attach data to the wrong row.

**Q8. Does `@if` hide content or remove it, and why does that matter?**
It removes it. When the condition is false, the DOM is removed and components inside are destroyed, so their state is lost and their cleanup runs; when it becomes true, fresh instances are created. That is usually what you want: less DOM and nothing running in the background. For content that must keep its state, such as a half-filled form in a tab, or that is expensive to rebuild, keep it alive and hide it with `[hidden]` or a class, remembering that a host style like `display: block` can override `[hidden]`.

**Q9. Why does `@if (user()) { {{ user().name }} }` fail to compile, and how do you fix it?**
The template type-checker narrows like TypeScript, and TypeScript does not narrow the result of a function call, because calling it again could return a different value. So the second `user()` is still `User | undefined`, and the build fails with "Object is possibly 'undefined'". Use `@if (user(); as u) { {{ u.name }} }`, which stores the narrowed value, or declare `@let u = user();` and test `u`. Plain fields and property paths narrow normally.

**Q10. How does `@switch` compare values, and how can you make it exhaustive?**
Each `@case` value is compared with `===` against the switch expression; there is no fall-through, so exactly one case, `@default`, or nothing renders. Case values are type-checked against the expression's type. Recent versions also accept `@default never;`, which makes the compiler report every union member without a case, so adding a status to a union type breaks the build wherever a switch is incomplete. Without that, a forgotten case renders `@default` or nothing at run time.

**Q11. How do you migrate a codebase from `*ngIf` and `*ngFor` to blocks, and what do you check afterwards?**
Run `ng generate @angular/core:control-flow`, for the whole project or one `--path` at a time. Then review the `track` expressions: loops without `trackBy` become `track item`, which rebuilds rows on every data refresh, and loops with `trackBy` become calls like `track trackById($index, item)`, which can be simplified to `track item.id`. Remove `NgIf`, `NgFor` and `CommonModule` imports that are no longer needed, run the formatter, and run the tests, since `else` templates and `as` aliases are restructured.

**Q12. In older code, why can an element not have both `*ngIf` and `*ngFor`, and how do blocks change that?**
The `*` prefix makes Angular wrap the element in an `<ng-template>` and give it to that one directive, which decides when to render it. Two `*` directives would both need to own the same template, so Angular allows only one per element, and older code adds `<ng-container>` wrappers to nest them. Blocks wrap content instead of decorating an element, so `@for` inside `@if` (or the reverse) nests naturally without extra elements.

### Senior (5+ years)

**Q13. A task list of about 500 rows flickers, loses scroll position and the focused input on every 30-second refresh. How do you debug and fix it?**
The symptoms say that rows are being destroyed and re-created instead of updated. Check the browser console in a development build for NG0956, which reports a track-by-identity re-creation of the whole collection, and inspect the `@for`: `track task` with new objects from each API response, or `track $index` combined with a list that changes order. In Chrome DevTools, the Elements panel flashes re-created nodes, and the Performance panel shows the cost. Fix with `track task.id`; if the API returns duplicates, fix the data or use a composite key, since NG0955 would follow. If rows are still heavy, look at what each row renders and consider virtual scrolling. Recommendation: make `track <entity>.id` a review rule for any list of API data, and fail CI on NG0955 and NG0956 warnings in end-to-end tests.

**Q14. When would you keep a component alive with `[hidden]` instead of `@if`, and what does that cost at scale?**
`@if` frees memory and stops everything inside (subscriptions, timers, effects) when hidden, at the cost of rebuilding the component and refetching or restoring its state when shown. `[hidden]` keeps the component, its DOM and its subscriptions alive, which preserves state and makes switching instant, but a screen with many hidden tabs or panels keeps doing work and holding memory, and its change detection and effects keep running. Alternatives sit between the two: keep the state in a service or the URL so a destroyed component can be rebuilt cheaply, or use `@defer` to create heavy content only when first needed. Recommendation: default to `@if` and move state that must survive into a service; use `[hidden]` only for a small number of expensive views where users switch back and forth often, and measure.

**Q15. The API adds a new task status, `Blocked`. In production, blocked tasks show an empty badge. How do you prevent this class of bug?**
The template's `@switch` had no case for the new value and no visible default, so the UI failed silently. Fix it in layers. Generate or define the status as a union type from the API contract ([TypeScript Topic 17](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md)), so a backend change shows up as a type change. Use `@default never;` in switches over that union so every incomplete switch fails to compile, and keep a separate visible fallback for values that arrive at run time without a type update. Validate responses at the boundary and log unknown values. Recommendation: make status rendering exhaustive at compile time and defensive at run time, and regenerate API types as part of the build so contract changes reach the compiler.

> **Note:** Related questions answered elsewhere: [Templates and data binding](../03-templates-and-data-binding/notes.md) (`@let`, template expressions), [Lifecycle hooks and view queries](../07-lifecycle-and-view-queries/notes.md) (what runs when `@if` destroys a component), [Directives](../09-directives/notes.md) (custom structural directives and the `*` syntax), [Pipes](../10-pipes/notes.md) (`async`, `keyvalue`), [Performance optimization](../36-performance-optimization/notes.md) (`@defer`, virtual scrolling, `track` and rendering cost), [Upgrading Angular](../42-upgrading-angular/notes.md) (running migrations across a project).

## References

- [Angular: Control flow](https://angular.dev/guide/templates/control-flow)
- [Angular API: @for](https://angular.dev/api/core/@for)
- [Angular API: @if](https://angular.dev/api/core/@if)
- [Angular API: @switch](https://angular.dev/api/core/@switch)
- [Angular: Migration to control flow syntax](https://angular.dev/reference/migrations/control-flow)
- [Angular: Error NG0955](https://angular.dev/errors/NG0955)
- [Angular: Error NG0956](https://angular.dev/errors/NG0956)
- [Angular API: NgFor (deprecated)](https://angular.dev/api/common/NgFor)
- [Microsoft Learn: Razor syntax reference for ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/razor)
- [Microsoft Learn: Retain element, component and model relationships in ASP.NET Core Blazor (@key)](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/key)
