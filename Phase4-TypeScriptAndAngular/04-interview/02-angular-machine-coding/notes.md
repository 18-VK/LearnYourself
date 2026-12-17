# Angular Machine Coding Round

> Interview · Topic 2 · Examples run in an Angular CLI app (setup: [Topic 1](../../02-angular/01-overview-cli-and-project-structure/notes.md)) · No demo files: each build shows the files to paste into a new app

An Angular machine coding round gives you 60–90 minutes to build a small working feature in an Angular app: a typeahead, a sortable and paged table, a form generated from JSON, an infinite list, a modal service. It is graded like the vanilla round in Phase 3 (working code first, clean state, accessibility, edge cases, communication), plus one more question: do you use Angular the modern way? That means standalone components, signals for state, RxJS where time is involved, `inject()`, the built-in control flow, and knowing what the CDK would give you. This note covers what is graded, one reusable pattern, five worked builds with requirements, approach, key code and what interviewers look for, and a follow-up most rounds reach: after a delete, update the list optimistically or reload it?

> **Note:** The vanilla JavaScript version of this round, with its time plan and seven builds, is [Machine Coding Round (Vanilla JS)](../../../Phase3-FrontEnd/06-interview/02-machine-coding/notes.md). Its advice on clarifying scope and pacing applies here unchanged.

## What Interviewers Grade

| Area | What they look for in Angular | How to show it |
| --- | --- | --- |
| Working code | The core flow runs end to end early | A clickable happy path within 25 minutes, with a fake API |
| Modern Angular | Standalone components, `input()` / `output()`, signals, `@if` / `@for`, `inject()` | No `NgModule`, no `*ngFor`, no `@Input()` unless the codebase you are given uses them |
| State | One source of truth; derived values are `computed`, not copied | `sorted = computed(...)`, never a second array kept in sync by hand |
| Async | Loading, error, empty, stale and cancelled requests | `switchMap` for search, a guard for "load more", errors caught where they occur |
| Accessibility | Real buttons and labels, keyboard support, ARIA where a pattern needs it | `aria-sort`, `aria-activedescendant`, `<dialog>` focus handling, a live status line |
| Structure | Small components and services with clear inputs and outputs | A presentational component plus a service for data |
| Communication | Clarifies, names trade-offs, lists what is left | "I would use the CDK here in production; I'm building it by hand to show the logic" |

Spend the first five minutes on questions: what data, which fields, client-side or server-side paging, how many items, which browsers, is the CDK or Angular Material allowed? Then write down the state shape before any template.

## The Reusable Angular Pattern

Every build below has the same skeleton:

- **State in signals** (`signal`), **derived values in `computed`**, and changes only through a few methods.
- **RxJS only where time matters**: debouncing, cancelling, retrying. Convert to a signal with `toSignal` at the edge.
- **A data service** that the component injects, so the fake API can be swapped for `HttpClient` later.
- **A fake API that behaves like a network**: random delay, occasional failure, cancellation. Returning a plain array hides every async bug the interviewer wants to see.

```ts
// fake-api.ts: stands in for HttpClient during the round
import { Observable, defer, mergeMap, of, throwError, timer } from 'rxjs';

export function fakeResponse<T>(produce: () => T, failRate = 0): Observable<T> {
  return defer(() =>
    timer(200 + Math.random() * 800).pipe(
      mergeMap(() => (Math.random() < failRate ? throwError(() => new Error('Network error')) : of(produce()))),
    ),
  );
}
```

`defer` picks a new delay for each subscription, so two quick searches can finish in the wrong order, exactly like real requests. Unsubscribing cancels the timer, the same way unsubscribing from an `HttpClient` call aborts the request.

## Build 1: Typeahead With `switchMap`

**Requirements.** A search box that suggests people as the user types. Search after a short pause, only for two or more characters, show loading, empty and error states, never show results for an older query, and support the keyboard: arrows move through suggestions, Enter selects, Escape closes.

**Approach.** The query is a `FormControl`; its `valueChanges` stream goes through `debounceTime`, `distinctUntilChanged` and `switchMap` to the API, and `toSignal` turns the result into a signal the template reads. `switchMap` unsubscribes from the previous request when a new query arrives, which cancels it and guarantees that a slow old response can never overwrite newer results. Each request handles its own error inside the `switchMap`, so one failure does not end the whole stream.

```ts
// people-api.ts
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { fakeResponse } from './fake-api';

export interface Person { id: number; name: string; email: string; age: number }

const PEOPLE: Person[] = ['Asha Rao', 'Ben Ito', 'Chen Li', 'Dara Okafor', 'Eli Novak', 'Fatima Zahra'].map(
  (name, i) => ({ id: i + 1, name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, age: 25 + i * 3 }),
);

@Injectable({ providedIn: 'root' })
export class PeopleApi {
  search(term: string): Observable<Person[]> {
    const t = term.toLowerCase();
    return fakeResponse(() => PEOPLE.filter((p) => p.name.toLowerCase().includes(t)), 0.1);
  }
}
```

```ts
// person-search.ts
import { Component, computed, inject, linkedSignal, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { catchError, debounceTime, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';
import { PeopleApi, Person } from './people-api';

type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; results: Person[] }
  | { status: 'error' };

@Component({
  selector: 'app-person-search',
  imports: [ReactiveFormsModule],
  templateUrl: './person-search.html',
})
export class PersonSearch {
  private readonly api = inject(PeopleApi);
  readonly selected = output<Person>();

  readonly query = new FormControl('', { nonNullable: true });
  readonly state = toSignal(
    this.query.valueChanges.pipe(
      map((q) => q.trim()),
      debounceTime(300),
      distinctUntilChanged(),
      switchMap((q) =>
        q.length < 2
          ? of<SearchState>({ status: 'idle' })
          : this.api.search(q).pipe(
              map((results): SearchState => ({ status: 'done', results })),
              catchError(() => of<SearchState>({ status: 'error' })), // inside: the outer stream survives
              startWith<SearchState>({ status: 'loading' }),
            ),
      ),
    ),
    { initialValue: { status: 'idle' } as SearchState },
  );

  readonly results = computed(() => {
    const s = this.state();
    return s.status === 'done' ? s.results : [];
  });
  readonly expanded = signal(false);
  readonly open = computed(() => this.expanded() && this.results().length > 0);
  readonly active = linkedSignal({ source: this.results, computation: () => -1 }); // reset on new results
  readonly activeId = computed(() => {
    const p = this.results()[this.active()];
    return p ? `person-${p.id}` : null;
  });
  readonly statusText = computed(() => {
    const s = this.state();
    if (s.status === 'loading') return 'Searching…';
    if (s.status === 'error') return 'Search failed. Keep typing to try again.';
    if (s.status === 'done') return s.results.length ? `${s.results.length} suggestions` : 'No matches';
    return '';
  });

  onKeydown(e: KeyboardEvent): void {
    const count = this.results().length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this.expanded.set(true);
        if (count) this.active.update((i) => (i + 1) % count);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (count) this.active.update((i) => (i <= 0 ? count - 1 : i - 1));
        break;
      case 'Enter': {
        const p = this.results()[this.active()];
        if (p) {
          e.preventDefault();
          this.choose(p);
        }
        break;
      }
      case 'Escape':
        this.expanded.set(false);
        break;
    }
  }

  choose(p: Person): void {
    this.query.setValue(p.name, { emitEvent: false }); // do not search for the chosen name
    this.expanded.set(false);
    this.selected.emit(p);
  }
}
```

```html
<!-- person-search.html -->
<label for="person-input">Find a person</label>
<input id="person-input" type="text" role="combobox" autocomplete="off"
       aria-autocomplete="list" aria-controls="person-listbox"
       [attr.aria-expanded]="open()" [attr.aria-activedescendant]="activeId()"
       [formControl]="query" (input)="expanded.set(true)" (keydown)="onKeydown($event)"
       (blur)="expanded.set(false)" />
<ul id="person-listbox" role="listbox" aria-label="People" [hidden]="!open()">
  @for (p of results(); track p.id; let i = $index) {
    <li role="option" [id]="'person-' + p.id" [attr.aria-selected]="i === active()"
        (mousedown)="$event.preventDefault(); choose(p)">{{ p.name }}</li>
  }
</ul>
<p role="status">{{ statusText() }}</p>
```

| Operator choice | What happens on fast typing | Verdict for search |
| --- | --- | --- |
| `switchMap` | Cancels the old request, keeps the newest | ✅ Correct |
| `mergeMap` | All requests run; whichever finishes last wins | ❌ Stale results appear |
| `concatMap` | Requests queue up one after another | ❌ Slow, and shows outdated results first |
| `exhaustMap` | Ignores new queries while one is running | ❌ Drops what the user typed last |

**What interviewers look for:**

- `switchMap` chosen and *explained* (cancellation, not just "it's the search operator").
- `catchError` inside the inner Observable; placed on the outer stream, the first error completes it and the search stops working.
- `distinctUntilChanged` after `debounceTime` and `trim`, so "abc", "abc " and a paused "abc" send one request.
- The ARIA combobox pattern: focus stays in the input, `aria-activedescendant` points at the active option, and a `mousedown` with `preventDefault` stops the input's `blur` from closing the list before the click lands.
- Text bound with interpolation, which Angular escapes, so a malicious name cannot inject HTML.
- Follow-ups you can name: cache recent queries in the service, highlight the match by splitting the text into segments (not `innerHTML`), keep the previous results visible while loading, and use the CDK's listbox or Angular Material's autocomplete in production.

## Build 2: Sortable, Paged Table

**Requirements.** Show people in a table. Clicking a column header sorts by it, and clicking again reverses the order. Show 10 rows per page with Previous and Next, "Page 2 of 5", and a rows-per-page choice. Sorting or changing the page size returns to page 1. Clarify early whether sorting and paging happen in the browser (small data) or on the server (anything large).

**Approach.** Keep three pieces of state, `sort`, `page` and `pageSize`, as signals. Everything else is `computed`: the sorted rows, the page count, the current page (clamped, so deleting the last row of the last page cannot leave you on an empty page) and the visible slice. Actions change state; they never touch the arrays.

```ts
// people-table.ts
import { Component, computed, input, signal } from '@angular/core';
import { Person } from './people-api';

type SortKey = 'name' | 'email' | 'age';
interface Sort { key: SortKey; dir: 'asc' | 'desc' }

@Component({
  selector: 'app-people-table',
  templateUrl: './people-table.html',
})
export class PeopleTable {
  readonly rows = input.required<Person[]>();

  readonly columns: { key: SortKey; label: string }[] = [
    { key: 'name', label: 'Name' },
    { key: 'email', label: 'Email' },
    { key: 'age', label: 'Age' },
  ];
  readonly sort = signal<Sort>({ key: 'name', dir: 'asc' });
  readonly page = signal(1);
  readonly pageSize = signal(10);

  private readonly collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

  readonly sorted = computed(() => {
    const { key, dir } = this.sort();
    const factor = dir === 'asc' ? 1 : -1;
    return [...this.rows()].sort((a, b) => factor * this.compare(a[key], b[key])); // copy: never sort the input
  });
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.sorted().length / this.pageSize())));
  readonly currentPage = computed(() => Math.min(this.page(), this.totalPages()));
  readonly visible = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize();
    return this.sorted().slice(start, start + this.pageSize());
  });

  toggleSort(key: SortKey): void {
    this.sort.update((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));
    this.page.set(1);
  }
  setPageSize(value: string): void {
    this.pageSize.set(Number(value));
    this.page.set(1);
  }
  ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
    const s = this.sort();
    return s.key !== key ? 'none' : s.dir === 'asc' ? 'ascending' : 'descending';
  }
  arrow(key: SortKey): string {
    const state = this.ariaSort(key);
    return state === 'ascending' ? '▲' : state === 'descending' ? '▼' : '';
  }

  private compare(a: string | number, b: string | number): number {
    return typeof a === 'number' && typeof b === 'number' ? a - b : this.collator.compare(String(a), String(b));
  }
}
```

```html
<!-- people-table.html -->
<table>
  <caption>People</caption>
  <thead>
    <tr>
      @for (col of columns; track col.key) {
        <th scope="col" [attr.aria-sort]="ariaSort(col.key)">
          <button type="button" (click)="toggleSort(col.key)">
            {{ col.label }}
            <span aria-hidden="true">{{ arrow(col.key) }}</span>
          </button>
        </th>
      }
    </tr>
  </thead>
  <tbody>
    @for (p of visible(); track p.id) {
      <tr><td>{{ p.name }}</td><td>{{ p.email }}</td><td>{{ p.age }}</td></tr>
    } @empty {
      <tr><td colspan="3">No people to show.</td></tr>
    }
  </tbody>
</table>

<nav aria-label="Pagination">
  <button type="button" (click)="page.set(currentPage() - 1)" [disabled]="currentPage() === 1">Previous</button>
  <span aria-live="polite">Page {{ currentPage() }} of {{ totalPages() }}</span>
  <button type="button" (click)="page.set(currentPage() + 1)" [disabled]="currentPage() === totalPages()">Next</button>
  <label>
    Rows per page
    <select #size (change)="setPageSize(size.value)">
      @for (n of [10, 25, 50]; track n) {
        <option [value]="n" [selected]="n === pageSize()">{{ n }}</option>
      }
    </select>
  </label>
</nav>
```

**Server-side version.** When the data is large, the same three signals become the request. `httpResource` ([Topic 21](../../02-angular/21-resource-and-httpresource/notes.md); experimental when it was introduced, so check its status for your version) refetches whenever a signal it reads changes, and cancels the previous request:

```ts
import { httpResource } from '@angular/common/http';

interface PageResult<T> { items: T[]; totalCount: number }

readonly result = httpResource<PageResult<Person>>(() => ({
  url: '/api/people',
  params: { sortBy: this.sort().key, sortDir: this.sort().dir, page: this.page(), pageSize: this.pageSize() },
}));
```

The server must allow-list the sort column; never pass a client string into `ORDER BY`. [Project 3](../../03-projects/03-ops-console/notes.md) builds that endpoint.

**What interviewers look for:**

- Derived state in `computed`, a sorted *copy* of the input, and a clamped page instead of an `effect` that "fixes" the page.
- `track p.id`, not `$index`: with `$index`, sorting reuses rows by position, and any per-row state (an open editor, focus) ends up on the wrong person.
- Accessible sorting: a `<button>` inside each `<th>` (headers are not focusable on their own), `aria-sort` on the `<th>`, the arrow hidden from screen readers because `aria-sort` already says it.
- Locale-aware comparison with `Intl.Collator` (`"Émile"` next to `"Emile"`, `"item 10"` after `"item 9"`), and a stable sort, which `Array.prototype.sort` guarantees.
- Follow-ups: put `sort` and `page` in the URL query string so a view can be shared and survives a refresh; multi-column sort; and in production, Angular Material's table with `MatSort` and `MatPaginator`.

## Follow-Up: After a Delete, Update Optimistically or Reload?

Most table rounds end with "add a Delete button". There are two honest answers.

**Reload after success.** Call the API, then refetch the current page (`result.reload()` keeps the current rows on screen while it loads). The table always shows the server's truth: totals, ordering and rows that move into the page are all correct. The cost is one extra request and a short delay before the row disappears.

**Optimistic update.** Remove the row immediately, call the API, and put the row back if the call fails:

```ts
// In a component that owns the list: people = signal<Person[]>([]), status = signal(''), api with delete(id)
deleteRow(person: Person): void {
  const index = this.people().findIndex((p) => p.id === person.id);
  this.people.update((list) => list.filter((p) => p.id !== person.id)); // the UI changes now

  this.api.delete(person.id).subscribe({
    error: () => {
      // Re-insert only this row, at its old position, unless something else already re-added it.
      this.people.update((list) =>
        list.some((p) => p.id === person.id) ? list : [...list.slice(0, index), person, ...list.slice(index)],
      );
      this.status.set(`Could not delete ${person.name}. It has been restored.`);
    },
  });
}
```

| | Reload after success | Optimistic update |
| --- | --- | --- |
| Feels | A short wait | Instant |
| Correctness | Always matches the server | Can drift: totals, paging and server-side rules (soft delete, permissions) are guessed |
| Failure | Show the error; nothing to undo | Roll back one item and tell the user, without throwing away other changes made since |
| Code | Small | Rollback, concurrent edits, announcing the undo |
| Good fit | Paged or sorted server data, money, permissions | Toggles, likes, reordering, deleting from a short local list |

In a round, start with reload-after-success because it is correct, then say when you would switch: frequent small actions where latency hurts, a failure rate near zero, and a list the client fully owns. Rolling back by restoring a saved copy of the whole list is the classic bug, because it erases changes that happened in the meantime; roll back the one item.

## Build 3: A Form Built From JSON

**Requirements.** The server sends a list of field definitions: key, label, type (text, email, number, select, checkbox), required, minimum and maximum, options, and an optional rule "show this field only when another field has a given value". Render the form, validate it, show messages after the user leaves a field or presses Save, and emit only the values of visible fields.

**Approach.** Model the definitions as a discriminated union so each type carries only its own options. Build a `FormRecord` (a form group whose keys are only known at runtime) from the definitions, with validators derived from each definition. Hidden fields are *disabled*, which removes them from validation and from `form.value` in one step.

```ts
// field-config.ts
export type FieldValue = string | number | boolean | null;

type Common = { key: string; label: string; showWhen?: { key: string; equals: FieldValue } };
export type FieldConfig = Common &
  (
    | { type: 'text' | 'email'; required?: boolean; minLength?: number }
    | { type: 'number'; required?: boolean; min?: number; max?: number }
    | { type: 'select'; required?: boolean; options: { value: string; label: string }[] }
    | { type: 'checkbox'; mustBeChecked?: boolean }
  );
```

```ts
// dynamic-form.ts
import { Component, computed, effect, input, output, signal } from '@angular/core';
import { FormControl, FormRecord, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { startWith } from 'rxjs';
import { FieldConfig, FieldValue } from './field-config';

function validatorsFor(field: FieldConfig): ValidatorFn[] {
  const v: ValidatorFn[] = [];
  switch (field.type) {
    case 'checkbox':
      return field.mustBeChecked ? [Validators.requiredTrue] : [];
    case 'email':
      v.push(Validators.email);
      break;
    case 'number':
      if (field.min !== undefined) v.push(Validators.min(field.min));
      if (field.max !== undefined) v.push(Validators.max(field.max));
      break;
  }
  if (field.required) v.push(Validators.required);
  if ((field.type === 'text' || field.type === 'email') && field.minLength) v.push(Validators.minLength(field.minLength));
  return v;
}

function messageFor(field: FieldConfig, errors: ValidationErrors | null): string {
  if (!errors) return '';
  if (errors['required']) return field.type === 'checkbox' ? `Please tick "${field.label}".` : `${field.label} is required.`;
  if (errors['email']) return 'Enter a valid email address.';
  if (errors['minlength']) return `Use at least ${errors['minlength'].requiredLength} characters.`;
  if (errors['min']) return `The minimum is ${errors['min'].min}.`;
  if (errors['max']) return `The maximum is ${errors['max'].max}.`;
  return `${field.label} is not valid.`;
}

const isVisible = (f: FieldConfig, values: Record<string, FieldValue | undefined>) =>
  !f.showWhen || values[f.showWhen.key] === f.showWhen.equals;

@Component({
  selector: 'app-dynamic-form',
  imports: [ReactiveFormsModule],
  templateUrl: './dynamic-form.html',
})
export class DynamicForm {
  readonly fields = input.required<FieldConfig[]>();
  readonly saved = output<Partial<Record<string, FieldValue>>>();

  readonly form = computed(() => {
    const record = new FormRecord<FormControl<FieldValue>>({});
    for (const f of this.fields()) {
      const initial: FieldValue = f.type === 'checkbox' ? false : null;
      record.addControl(f.key, new FormControl<FieldValue>(initial, { validators: validatorsFor(f) }));
    }
    return record;
  });
  private readonly values = signal<Record<string, FieldValue>>({});
  readonly visibleFields = computed(() => this.fields().filter((f) => isVisible(f, this.values())));
  readonly submitAttempted = signal(false);

  constructor() {
    // Mirror the form's raw values into a signal, for the current form instance.
    effect((onCleanup) => {
      const form = this.form();
      const sub = form.valueChanges.pipe(startWith(null)).subscribe(() => this.values.set(form.getRawValue()));
      onCleanup(() => sub.unsubscribe());
    });
    // Hidden fields are disabled: no validation, and not part of form.value.
    effect(() => {
      const form = this.form();
      for (const f of this.fields()) {
        const control = form.controls[f.key];
        const show = isVisible(f, this.values());
        if (show && control.disabled) control.enable({ emitEvent: false });
        if (!show && control.enabled) control.disable({ emitEvent: false });
      }
    });
  }

  optionsOf(f: FieldConfig) {
    return f.type === 'select' ? f.options : [];
  }
  showError(f: FieldConfig): boolean {
    const c = this.form().controls[f.key];
    return c.invalid && (c.touched || this.submitAttempted());
  }
  errorFor(f: FieldConfig): string {
    return messageFor(f, this.form().controls[f.key].errors);
  }
  submit(): void {
    this.submitAttempted.set(true);
    const form = this.form();
    if (form.invalid) {
      form.markAllAsTouched();
      return;
    }
    this.saved.emit(form.value); // enabled (visible) controls only
  }
}
```

```html
<!-- dynamic-form.html -->
<form [formGroup]="form()" (ngSubmit)="submit()" novalidate>
  @for (f of visibleFields(); track f.key) {
    <div class="field">
      @switch (f.type) {
        @case ('checkbox') {
          <label><input type="checkbox" [formControlName]="f.key" /> {{ f.label }}</label>
        }
        @case ('select') {
          <label [for]="f.key">{{ f.label }}</label>
          <select [id]="f.key" [formControlName]="f.key">
            <option [ngValue]="null">Choose…</option>
            @for (o of optionsOf(f); track o.value) {
              <option [ngValue]="o.value">{{ o.label }}</option>
            }
          </select>
        }
        @case ('number') {
          <label [for]="f.key">{{ f.label }}</label>
          <input [id]="f.key" type="number" [formControlName]="f.key" />
        }
        @case ('email') {
          <label [for]="f.key">{{ f.label }}</label>
          <input [id]="f.key" type="email" [formControlName]="f.key" />
        }
        @default {
          <label [for]="f.key">{{ f.label }}</label>
          <input [id]="f.key" type="text" [formControlName]="f.key" />
        }
      }
      @if (showError(f)) {
        <p class="error" [id]="f.key + '-error'">{{ errorFor(f) }}</p>
      }
    </div>
  }
  <button type="submit">Save</button>
</form>
```

Each input type has its own `@case` with a *static* `type` attribute on purpose. Angular picks a control's value accessor by matching selectors such as `input[type=number]` against the element's static attributes, so `<input [type]="f.type">` gets the default text accessor, and a number field would report the string `"42"`.

**What interviewers look for:**

- A typed config (a discriminated union, not `any`) and validators derived from it in one function.
- Hidden fields disabled rather than only hidden, so a hidden required field cannot block Save, and its stale value is not submitted.
- Errors shown at the right time (`touched` or after a submit attempt), not while the user is still typing the first character.
- Accessible messages: in a full answer, bind `[attr.aria-invalid]` and `[attr.aria-describedby]` to the error's id ([Accessibility in Angular](../../02-angular/29-accessibility/notes.md) covers this).
- Follow-ups: server-side validation errors mapped onto the controls (Project 2's `applyServerErrors`), cross-field rules, field types added through a registry, and [Signal Forms](../../02-angular/19-signal-forms/notes.md) as the signal-based alternative (experimental when it was introduced; check its status for your version).

## Build 4: Infinite Scroll

**Requirements.** An activity feed loads 20 items, then loads the next 20 when the user nears the bottom. Show loading, an error with Retry, and "You have reached the end". Never fire two requests for the same page, keep working when the first page is too short to scroll, and give keyboard users a way to load more without scrolling.

**Approach.** Put an invisible *sentinel* element after the list and watch it with an `IntersectionObserver`, wrapped in a small directive. The sentinel is rendered only when the feed is ready for more (not loading, no error, not finished). That one rule prevents duplicate requests, and it also fixes the "short first page" bug: every new sentinel is observed from scratch, and the observer reports its initial state, so a sentinel that is already visible triggers the next load at once.

```ts
// in-view.ts
import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input, output } from '@angular/core';

@Directive({ selector: '[appInView]' })
export class InView {
  readonly rootMargin = input('200px'); // start loading a little before the end is visible
  readonly inView = output<void>();

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      // Browser only, after the element is in the DOM; never runs during server rendering.
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) this.inView.emit();
        },
        { rootMargin: this.rootMargin() },
      );
      observer.observe(element);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
```

```ts
// activity-feed.ts
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivityApi, Activity } from './activity-api'; // page(cursor, size) → { items, nextCursor }
import { InView } from './in-view';

@Component({
  selector: 'app-activity-feed',
  imports: [InView],
  template: `
    <ul aria-label="Activity" [attr.aria-busy]="loading()">
      @for (item of items(); track item.id) {
        <li>{{ item.text }}</li>
      }
    </ul>
    <p role="status">{{ statusText() }}</p>
    @if (error()) {
      <button type="button" (click)="loadMore()">Retry</button>
    } @else if (!loading() && !done()) {
      <div appInView (inView)="loadMore()"></div>
      <button type="button" (click)="loadMore()">Load more</button>
    }
  `,
})
export class ActivityFeed {
  private readonly api = inject(ActivityApi);
  private readonly destroyRef = inject(DestroyRef);
  private nextCursor: string | null = null;

  readonly items = signal<Activity[]>([]);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly done = signal(false);
  readonly statusText = computed(() =>
    this.error() ? 'Could not load more activity.'
    : this.loading() ? 'Loading more activity…'
    : this.done() ? 'You have reached the end.'
    : `${this.items().length} items loaded`,
  );

  constructor() {
    this.loadMore();
  }

  loadMore(): void {
    if (this.loading() || this.done()) return; // the guard: one request at a time
    this.loading.set(true);
    this.error.set(false);
    this.api
      .page(this.nextCursor, 20)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.items.update((list) => {
            const seen = new Set(list.map((i) => i.id));
            return [...list, ...page.items.filter((i) => !seen.has(i.id))]; // de-duplicate defensively
          });
          this.nextCursor = page.nextCursor;
          this.done.set(page.nextCursor === null);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }
}
```

| Choice | Why |
| --- | --- |
| `IntersectionObserver`, not a `scroll` listener | The browser tracks visibility and calls you only when it changes: no handler per scroll event, no throttling, no layout reads |
| A cursor (`nextCursor`), not `page=3` | With offsets, items added at the top shift every page, so the user sees duplicates or misses items |
| A persistent `role="status"` line | A live region announces changes reliably only when it already exists before its text changes |
| A visible "Load more" button | Keyboard and switch users can't "scroll near the bottom"; the button is the accessible path |
| `exhaustMap` alternative | A `Subject<void>` of "load more" requests piped through `exhaustMap` ignores triggers while one is in flight: the RxJS version of the guard |

**What interviewers look for:**

- The duplicate-request guard, the end condition and the error path with Retry.
- Cleanup: the observer disconnected through `DestroyRef`, the request tied to the component's lifetime.
- Browser-only code in `afterNextRender`, so the component also works with server-side rendering.
- Awareness of the cost: thousands of rows in the DOM get slow. Name virtual scrolling (the CDK's `cdk-virtual-scroll-viewport`) and when paging is the better UX ([Performance Optimization](../../02-angular/36-performance-optimization/notes.md) compares them).
- Returning to the list after opening an item: keep the loaded items in a service so they survive navigation, and restore the scroll position.

## Build 5: A Modal Service

**Requirements.** Any component can call `modal.open(SomeComponent, data)` and await a result: `true` from a confirm dialog, a value from a small form, or `undefined` when the user presses Escape. The modal must trap focus, close on Escape, return focus to the button that opened it, block the page behind it, and clean up after itself. This is the service Project 2 uses before deleting a task.

**Approach.** Use the native `<dialog>` element with `showModal()`: the browser puts it in the top layer, makes the rest of the page inert, keeps Tab inside it and closes it on Escape. The service creates the content component with the standalone `createComponent()` function, gives it an injector that provides the data and a `ModalRef`, attaches its view to the application so change detection reaches it, and tears everything down when the dialog closes, however it was closed.

```ts
// modal.ts
import { ApplicationRef, EnvironmentInjector, Injectable, InjectionToken, Injector, Type, createComponent, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';

export const MODAL_DATA = new InjectionToken<unknown>('MODAL_DATA');

export class ModalRef<R = unknown> {
  #result: R | undefined;
  #resolve!: (value: R | undefined) => void;
  readonly #dialog: HTMLDialogElement;
  /** Resolves when the dialog closes: with the value passed to close(), or undefined after Escape. */
  readonly closed = new Promise<R | undefined>((resolve) => (this.#resolve = resolve));

  constructor(dialog: HTMLDialogElement) {
    this.#dialog = dialog;
  }
  close(result?: R): void {
    this.#result = result;
    this.#dialog.close(); // fires the dialog's 'close' event, which finishes the cleanup
  }
  finish(): void {
    this.#resolve(this.#result);
  }
}

@Injectable({ providedIn: 'root' })
export class ModalService {
  private readonly appRef = inject(ApplicationRef);
  private readonly environmentInjector = inject(EnvironmentInjector);
  private readonly document = inject(DOCUMENT);

  open<R, D = unknown>(component: Type<unknown>, data: D, options: { label: string; injector?: Injector }): ModalRef<R> {
    const opener = this.document.activeElement as HTMLElement | null;
    const dialog = this.document.createElement('dialog');
    dialog.setAttribute('aria-label', options.label);
    this.document.body.append(dialog);

    const ref = new ModalRef<R>(dialog);
    const elementInjector = Injector.create({
      providers: [
        { provide: MODAL_DATA, useValue: data },
        { provide: ModalRef, useValue: ref },
      ],
      parent: options.injector ?? this.environmentInjector, // let callers pass their own injector
    });
    const componentRef = createComponent(component, { environmentInjector: this.environmentInjector, elementInjector });
    dialog.append(componentRef.location.nativeElement);
    this.appRef.attachView(componentRef.hostView);

    dialog.addEventListener(
      'close',
      () => {
        this.appRef.detachView(componentRef.hostView);
        componentRef.destroy();
        dialog.remove();
        ref.finish();
        if (opener?.isConnected) opener.focus(); // the opener may be gone (its row was deleted)
      },
      { once: true },
    );
    dialog.showModal();
    return ref;
  }
}
```

```ts
// confirm-dialog.ts
import { Component, inject } from '@angular/core';
import { MODAL_DATA, ModalRef } from './modal';

export interface ConfirmData { message: string; confirmText: string }

@Component({
  selector: 'app-confirm-dialog',
  template: `
    <p>{{ data.message }}</p>
    <button type="button" autofocus (click)="ref.close(false)">Cancel</button>
    <button type="button" (click)="ref.close(true)">{{ data.confirmText }}</button>
  `,
})
export class ConfirmDialog {
  protected readonly data = inject(MODAL_DATA) as ConfirmData;
  protected readonly ref = inject(ModalRef) as ModalRef<boolean>;
}
```

```ts
// a caller
const confirmed = await this.modal.open<boolean, ConfirmData>(
  ConfirmDialog,
  { message: `Delete "${task.title}"?`, confirmText: 'Delete' },
  { label: 'Confirm delete' },
).closed;
if (confirmed) this.deleteTask(task);
```

`autofocus` puts initial focus on Cancel, the safe choice for a destructive action. For click-outside-to-close, listen for `click` on the dialog and close when `event.target === dialog` (a click on the backdrop targets the dialog element itself; give the dialog no padding and wrap the content so clicks inside never hit it). A modal `<dialog>` does not stop the page behind it from scrolling; `body:has(dialog[open]) { overflow: hidden; }` does.

**What interviewers look for:**

- A small, typed API: data in through an injection token, a result out through a promise or Observable, and `undefined` for "dismissed".
- Cleanup on *every* close path (button, Escape, backdrop): detached view, destroyed component, removed element. A missed `destroy()` is a memory leak that grows with every dialog.
- Focus: initial focus inside the dialog, Tab kept inside, focus returned to the opener, and a fallback when the opener no longer exists.
- Knowing the production answer: the CDK's `Dialog` service (or Angular Material's `MatDialog` built on it) does all of this, plus positioning, stacking and configuration. Build it by hand in the round to show you understand it, and say you would use the CDK in a real app.

## Common Mistakes

- **Returning a plain array from the fake API.** Without a delay you cannot show loading states, races or cancellation, which is what the round is testing.
- **`mergeMap` for search, or `catchError` on the outer stream.** The first gives stale results; the second kills the search after one failed request.
- **Copying derived data into signals and syncing it with `effect`.** Sorted rows, page counts and visible fields are `computed`.
- **Sorting the input array in place.** `rows().sort(...)` mutates the parent's data; sort a copy.
- **`track $index` in a sortable list.** Row state and focus move to the wrong item after sorting.
- **Hiding a JSON-form field without disabling it.** A hidden required field blocks Save, or a stale hidden value is submitted.
- **Binding `[type]` on an input with `formControlName`.** The number accessor never applies, and numbers arrive as strings.
- **Infinite scroll without a guard or an end condition**, or a `scroll` listener that reads layout on every event.
- **A modal that cleans up only when its own button is clicked.** Escape and backdrop clicks leak the component.
- **Starting with styling.** Behaviour first; a few lines of CSS at the end.

## Key Takeaways

- Clarify first, write the state shape, build the happy path against a fake API that behaves like a network, then handle edge cases and accessibility.
- Signals hold state, `computed` derives everything else, RxJS handles time (debounce, cancel), and `toSignal` joins the two.
- Typeahead: `debounceTime`, `distinctUntilChanged`, `switchMap`, `catchError` inside, and the ARIA combobox pattern.
- Table: sort a copy, clamp the page in a `computed`, `track` by id, `aria-sort` on headers with buttons inside.
- JSON form: a typed config, validators derived from it, hidden fields disabled, static input types.
- Infinite scroll: a sentinel rendered only when ready, an `IntersectionObserver` cleaned up through `DestroyRef`, a cursor, an end and a Retry.
- Modal service: native `<dialog>`, `createComponent` with a custom injector, cleanup on every close path, focus returned; the CDK `Dialog` in production.
- After a mutation, reload by default; go optimistic only where latency matters and rollback is simple.

## Interview Questions

### Junior (0–1 year)

**Q1. You have 75 minutes to build a feature in Angular. What do you do before writing code?**

Clarify scope: which data and fields, how much data, client-side or server-side work, required states (loading, empty, error), keyboard and screen-reader expectations, and whether Angular Material or the CDK may be used. Agree on what is out of scope. Then write down the state shape (the signals and what is derived from them) and the component and service split, and build a fake API. Saying this plan out loud takes five minutes and prevents most of the ways candidates fail: building the wrong thing, or reaching the last 15 minutes with nothing working.

**Q2. Why should the fake API in a machine coding round return an Observable with a random delay instead of an array?**

Because the round is about async behaviour. An array hides loading states, out-of-order responses, cancellation and errors, so the interviewer cannot see whether you handle them. `timer` with a random delay makes two quick searches finish in the wrong order, and an occasional `throwError` exercises the error path. Wrapping it in `defer` gives each subscription its own delay, and because unsubscribing cancels the timer, it behaves like `HttpClient`, whose requests are cancelled when you unsubscribe. Swapping in the real service later changes one class.

**Q3. In the sortable table, why are the sorted rows and the visible page `computed` signals instead of arrays you update in the click handler?**

They are derived from `rows`, `sort`, `page` and `pageSize`. If you store them, every action must remember to update every copy, and one missed update shows stale data. A `computed` recalculates only when something it reads changes and caches the result, so there is one source of truth. The same applies to clamping the page: `currentPage = computed(() => Math.min(page(), totalPages()))` handles the case where a delete removes the last row of the last page, with no `effect` needed.

**Q4. How do you make a sortable table header accessible?**

Put a `<button type="button">` inside each `<th scope="col">`, because a header cell is not focusable or clickable for keyboard users on its own. Set `aria-sort` on the `<th>` (not the button) to `ascending`, `descending` or `none`, so screen readers announce the current order. Hide decorative arrows with `aria-hidden="true"`, since `aria-sort` already conveys the state. A `<caption>` names the table, and the page indicator ("Page 2 of 5") can sit in a polite live region so a page change is announced.

**Q5. In a form generated from JSON, a number field bound with `<input [type]="field.type" [formControlName]="field.key">` reports strings. Why?**

Angular chooses the `ControlValueAccessor` for a control by matching directive selectors against the element. The number accessor's selector is `input[type=number]`, which matches only a static `type="number"` attribute, not a property binding. With `[type]`, the default accessor is used, and it writes the input's string value. Render each input type in its own `@case` with a static `type` attribute, as Build 3 does, and the number accessor reports numbers (or `null` when empty).

### Mid-level (2–4 years)

**Q6. Walk through how you would build a typeahead component end to end.**

Clarify first: minimum characters, debounce time, number of results, what selecting does. State: the query in a `FormControl` (or a signal converted with `toObservable`), and the search state as a discriminated union (`idle`, `loading`, `done`, `error`) produced by `valueChanges.pipe(map(trim), debounceTime(300), distinctUntilChanged(), switchMap(q => q.length < 2 ? of(idle) : api.search(q).pipe(map(done), catchError(() => of(error)), startWith(loading))))` and read through `toSignal`. `switchMap` cancels the previous request, so stale results cannot win, and the inner `catchError` keeps the stream alive after a failure. The template follows the ARIA combobox pattern: focus stays in the input, `aria-expanded`, `aria-controls` and `aria-activedescendant` point at the list and the active option, arrows and Enter and Escape are handled in `keydown`, and a `mousedown` with `preventDefault` on options stops `blur` from closing the list first. A persistent `role="status"` line announces counts and errors. Finish by naming extensions: caching, match highlighting without `innerHTML`, and the CDK or Material version for production.

**Q7. In the JSON-driven form, a field should appear only when another field has a certain value. How do you implement it?**

Describe the rule in the config (`showWhen: { key, equals }`), mirror the form's raw values into a signal, and compute the visible fields from it. Then disable the controls of hidden fields and enable them when they reappear. Disabling matters more than hiding: a disabled control is skipped by validation and left out of `form.value`, so a hidden required field cannot block Save, and a stale hidden value is not submitted. Use `getRawValue()` for the visibility check, because `value` omits disabled controls, and pass `emitEvent: false` when toggling so the change does not trigger another round of updates.

**Q8. How would you let other teams add new field types to your JSON form renderer without editing it?**

Turn the `@switch` into a registry. Define an `InjectionToken` holding a map from field type to a component, provide the built-in types, and let feature code add entries. Each field component implements `ControlValueAccessor` (or receives its `FormControl` as an input), so it plugs into the form like a native input. The renderer looks up the component by `field.type` and renders it with `NgComponentOutlet`, passing the field config and control as inputs. Unknown types should fail loudly in development. The trade-off: more indirection, so keep the `@switch` while the set of types is small and fixed.

**Q9. How do you stop infinite scroll from firing duplicate requests, or from stopping before the screen is full?**

Guard the load: return early while a request is in flight or after the last page, and render the sentinel only when the feed is ready for more. Removing the sentinel during a load also solves the second problem: when the next sentinel is created, the `IntersectionObserver` reports its initial state, so if the page is still not full, the sentinel is visible at once and triggers another load. Use a cursor from the server instead of page numbers so inserted items cannot cause duplicates, and de-duplicate by id as a safety net. An `exhaustMap` over a "load more" `Subject` is the RxJS form of the same guard.

**Q10. Why use an `IntersectionObserver` for infinite scroll instead of a `scroll` event listener?**

A scroll listener runs on every scroll event and usually reads layout (`scrollTop`, `getBoundingClientRect`) to decide whether the end is near, which costs main-thread time and needs throttling. An `IntersectionObserver` lets the browser track visibility itself and calls you only when the sentinel crosses the threshold, and `rootMargin` starts loading before the user reaches the end. It works the same for page scrolling and for scrolling containers (pass the container as `root`). Create it in `afterNextRender` so it never runs during server rendering, and disconnect it through `DestroyRef`.

**Q11. Design the API of a modal service. How does the caller pass data in and get a result back?**

The caller calls `open(component, data, options)` and gets a `ModalRef<R>` with a `closed` promise (or Observable) that resolves to the result, or `undefined` when the user dismissed the dialog. Data goes in through an `InjectionToken` provided by an injector created for that dialog, and the content component injects both the data and the `ModalRef`, calling `ref.close(value)` to answer. Keep it typed with generics for the data and result. Internally the service owns the lifecycle: create the component, attach its view, show the dialog, and on the dialog's `close` event (button, Escape or backdrop alike) detach, destroy, remove the element, resolve the result and restore focus. The CDK `Dialog` has the same shape (`DIALOG_DATA`, `DialogRef.closed`), which is a good sign the design is right.

**Q12. A component opened by your modal service cannot inject a service that the current route provides. Why, and how do you fix it?**

The modal's component is created outside the page's component tree, with the root environment injector as its parent, so providers declared on the route or on the page component are not visible to it. Only root-level services resolve. Fix it by letting the caller pass an injector: `open(..., { injector: inject(Injector) })`, and use it as the parent of the dialog's own injector, as the service in Build 5 does. The CDK `Dialog` and `MatDialog` accept an `injector` or `viewContainerRef` in their config for the same reason. The symptom is a `NullInjectorError` that only appears when the component is shown in a modal.

### Senior (5+ years)

**Q13. After a delete or status change in a list, do you update the UI optimistically or reload from the server?**

Reloading after success is simple and always correct: totals, sort order, paging and server-side rules (soft deletes, permission checks, computed fields) come from the server. Its cost is one request and a short delay. An optimistic update feels instant but has to guess the server's result, needs a rollback that restores only the affected item (restoring a saved copy of the whole list erases concurrent changes), and must tell the user when it rolls back. It also interacts badly with paged and sorted server data, where removing a row should pull in the next one. Recommendation: reload by default, especially for paged server data and anything involving money or permissions; use optimistic updates for frequent, low-risk actions on data the client fully owns (toggles, reordering a short list), with per-item rollback and an announced undo.

**Q14. Where should the table's sort, page and page size live: in component signals, in the URL, or in a store?**

Component signals are the simplest and are fine for a table inside a dialog or a throwaway view. The URL (query parameters read with `withComponentInputBinding` or `ActivatedRoute`, written with `router.navigate([], { queryParams, queryParamsHandling: 'merge' })`) makes the view shareable and bookmarkable, survives refresh, and makes Back restore the previous sort and page, at the cost of parsing and validating strings. A store helps only when several distant components need the same table state. Recommendation: for a main list page, the URL is the source of truth, with signals derived from it; keep component signals for local tables; do not add a store just for table state.

**Q15. In a machine coding round, would you use Angular Material or the CDK, or build the widget yourself?**

Ask, because the answer depends on what the interviewer wants to see. If the task is "build an autocomplete" or "build a modal service", they usually want the logic: building it shows you understand focus, ARIA and cleanup, which a library would hide. If the task is a feature ("an admin page that lists and edits users"), using Material's table, paginator and dialog is what you would do at work and frees time for data flow and edge cases. Either way, name the library equivalent and what it adds (positioning, stacking, tested accessibility). Recommendation: build the core widget by hand when the widget is the task, use the CDK or Material when the feature is the task, and state which one you chose and why in the first five minutes.

**Q16. With 20 minutes left, the happy path works but sorting, error handling and accessibility are unfinished. What do you do?**

Stop adding features and make what exists solid and demonstrable. Prioritise by what is graded and what is cheap: the error and empty states (a few lines, and their absence is noticed), keyboard access and labels on what you built, and removing dead code. Leave a short `// TODO:` list of what is missing and how you would do it, then use the last minutes to walk through the code and trade-offs. An unfinished extra feature counts for less than a finished core with a clear explanation of the rest. Recommendation: reserve the final 10 minutes for the walkthrough no matter what, and decide at the 20-minute mark what you will not do.

> **Note:** Related questions answered elsewhere: [RxJS Operators](../../02-angular/13-rxjs-operators/notes.md) (the four flattening operators, what happens to the old request, where `catchError` goes), [Signals and RxJS Together](../../02-angular/14-signals-and-rxjs-interop/notes.md) (a search driven by a signal, `toSignal` and `takeUntilDestroyed`), [Reactive Forms](../../02-angular/18-reactive-forms/notes.md) (designing forms from a server's JSON definition, server errors on fields), [Accessibility in Angular](../../02-angular/29-accessibility/notes.md) (CDK autocomplete, choosing between native `<dialog>` and the CDK `Dialog`, focus return after a dialog), [Performance Optimization](../../02-angular/36-performance-optimization/notes.md) (`track`, virtual scrolling vs infinite scroll vs paging), [State Management](../../02-angular/27-state-management/notes.md) (implementing optimistic updates with rollback), [Content Projection and Templates](../../02-angular/08-content-projection-and-templates/notes.md) (dynamic component APIs, designing a reusable data table).

## References

- [Angular: Signals](https://angular.dev/guide/signals)
- [Angular: RxJS interop](https://angular.dev/ecosystem/rxjs-interop)
- [Angular: Reactive forms](https://angular.dev/guide/forms/reactive-forms)
- [Angular: Built-in control flow](https://angular.dev/guide/templates/control-flow)
- [Angular API: `createComponent`](https://angular.dev/api/core/createComponent)
- [Angular API: `afterNextRender`](https://angular.dev/api/core/afterNextRender)
- [Angular CDK: Dialog](https://material.angular.dev/cdk/dialog/overview)
- [RxJS: `switchMap`](https://rxjs.dev/api/operators/switchMap)
- [MDN: Intersection Observer API](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API)
- [MDN: `<dialog>` element](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog)
- [WAI-ARIA APG: Combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)
- [WAI-ARIA APG: Sortable table example](https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/)
