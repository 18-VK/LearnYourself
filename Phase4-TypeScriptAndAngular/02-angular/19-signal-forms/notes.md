# Signal Forms

> Angular · Topic 19 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Signal Forms are Angular's third forms API, built on [signals](../06-signals/notes.md). You keep the form's data in a writable signal (the **model**), call `form()` on it, and get back a **field tree**: an object with one field per property of the model, each exposing its value, validity, errors and touched state as signals. Validation rules live in a **schema function** next to the model, much like a FluentValidation `AbstractValidator<T>`. This note covers how Signal Forms work, their validation rules (built-in, custom, cross-field, async and array rules), submitting and showing server errors, custom controls, how they differ from [reactive forms](../18-reactive-forms/notes.md), and their stability status. Every API name here was checked against angular.dev; the API changed while it was experimental, so check the docs for your version.

## Stability status

Signal Forms arrived in Angular v21 as an **experimental** API: the v21 documentation says "Signal Forms are experimental" and "The API may change in future releases." In the current API reference, `form()` and `submit()` are marked **stable since v22.0**.

What that means in practice:

| Your version | Status | Advice |
| --- | --- | --- |
| Before v21 | Not available | Use reactive forms |
| v21 | Experimental | Fine for trying out; expect breaking changes, and pin the exact Angular version |
| v22 and later | Stable | A reasonable default for new signal-based forms |

Code written against the experimental API may need changes when you upgrade, and blog posts from the experimental period can show names that no longer exist. When in doubt, the API page on angular.dev shows each function's status badge for the version you select.

## From model to field tree

```ts
import { Component, signal } from '@angular/core';
import { form, FormField, maxLength, minDate, required } from '@angular/forms/signals';

type Priority = 'Low' | 'Medium' | 'High';

interface CreateTaskModel {
  title: string;
  description: string;
  projectId: string;
  dueDate: Date | null;
  priority: Priority;
}

const now = new Date();
const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

@Component({
  selector: 'app-task-create',
  imports: [FormField],
  template: `
    <form novalidate>
      <label for="title">Title</label>
      <input id="title" [formField]="taskForm.title" />

      <label for="description">Description</label>
      <textarea id="description" [formField]="taskForm.description"></textarea>

      <label for="project">Project id</label>
      <input id="project" [formField]="taskForm.projectId" />

      <label for="due">Due date</label>
      <input id="due" type="date" [formField]="taskForm.dueDate" />

      <label for="priority">Priority</label>
      <select id="priority" [formField]="taskForm.priority">
        <option value="Low">Low</option>
        <option value="Medium">Medium</option>
        <option value="High">High</option>
      </select>

      <p>Title so far: {{ taskForm.title().value() }}</p>
    </form>
  `,
})
export class TaskCreate {
  protected readonly model = signal<CreateTaskModel>({
    title: '',
    description: '',
    projectId: '',
    dueDate: null,
    priority: 'Medium',
  });

  protected readonly taskForm = form(this.model, (path) => {
    required(path.title, { message: 'Title is required' });
    maxLength(path.title, 256, { message: 'Title can have at most 256 characters' });
    required(path.description, { message: 'Description is required' });
    maxLength(path.description, 1024, { message: 'Description can have at most 1024 characters' });
    required(path.projectId, { message: 'Enter the project id' });
    required(path.dueDate, { message: 'Choose a due date' });
    minDate(path.dueDate, todayUtc, { message: 'The due date cannot be in the past' });  // API compares with UtcNow.Date
  });
}
```

The rules mirror the Task API's `CreateTaskValidator` for `POST api/Task`.

The pieces:

- **The model** is an ordinary `signal<T>()`. It is the single source of truth: typing in an input writes into it, and `model.set(...)` updates the inputs. There is no separate copy of the data inside control objects.
- **`form(model, schema)`** returns a `FieldTree<CreateTaskModel>`. `taskForm.title` is the field for `title`; nested objects and arrays give nested fields.
- **`[formField]`** (the `FormField` directive) binds a native `<input>`, `<textarea>` or `<select>`, or a custom control, to a field in both directions.
- **Calling a field** returns its state: `taskForm.title()` is a `FieldState` with signals such as `value()`.

| Field state signal | Meaning |
| --- | --- |
| `value()` | Current value of this field |
| `valid()` / `invalid()` | `invalid()` is true when there are errors; `valid()` is also false while an async check is pending |
| `errors()` | Array of errors, each with a `kind` and an optional `message` |
| `pending()` | An async validator is running |
| `touched()` / `dirty()` | The user has left the field / changed the value |
| `disabled()` / `hidden()` / `readonly()` | Results of the `disabled`, `hidden` and `readonly` rules |

Calling the root, `taskForm()`, gives the state of the whole form, for example `taskForm().invalid()`. Because everything is a signal, derived UI is a `computed`, not a `valueChanges` subscription:

```ts
import { computed } from '@angular/core';

protected readonly titleLength = computed(() => this.taskForm.title().value().length);
```

## Validation rules in the schema

The schema function receives a **schema path** object with the same shape as the model (`path.title`, `path.priority`). Each rule takes a path and options:

| Rule | Example |
| --- | --- |
| `required` | `required(path.title, { message: 'Title is required' })` |
| `minLength` / `maxLength` | `maxLength(path.title, 256)` |
| `min` / `max` | `min(path.estimateHours, 1)` (number fields) |
| `minDate` / `maxDate` | `minDate(path.checkIn, today)` (`Date` fields) |
| `email` | `email(path.email, { message: 'Enter a valid email address' })` |
| `pattern` | `pattern(path.code, /^[A-Z]{3}$/)` |

Most rules accept `{ message, when }`. `when` makes the rule conditional, like FluentValidation's `.When(...)`:

```ts
required(path.dueDate, {
  message: 'A due date is required for high-priority tasks',
  when: ({ valueOf }) => valueOf(path.priority) === 'High',
});
```

The same idea controls availability: `disabled(path.couponCode, { when: ... })`, `hidden(path.publicUrl, { when: ... })` and `readonly(path.username)`.

Show errors in the template from `errors()`, after the user has touched the field:

```html
@if (taskForm.title().touched() && taskForm.title().invalid()) {
  <ul class="error-list">
    @for (error of taskForm.title().errors(); track error) {
      <li>{{ error.message }}</li>
    }
  </ul>
}
```

Unlike reactive forms, an error carries its own `message`, written in the schema. That is the same design choice as FluentValidation's `.WithMessage(...)`.

### Custom and cross-field rules: `validate`

`validate(path, fn)` runs a function that returns `null` for valid, or an error with a `kind` (your error key) and a `message`. The function receives a context with `value` (this field's value as a signal) and `valueOf(otherPath)` (another field's value), so a cross-field rule is just a rule that reads two fields:

```ts
import { validate } from '@angular/forms/signals';

// Mirrors FluentValidation's NotEmpty(), which rejects whitespace-only strings
validate(path.title, ({ value }) =>
  value().trim() === '' && value() !== '' ? { kind: 'notBlank', message: 'Title cannot be blank' } : null);

// Cross-field: a registration form's confirmation field
validate(path.confirmPassword, ({ value, valueOf }) =>
  value() !== valueOf(path.password) ? { kind: 'passwordMismatch', message: 'Passwords do not match' } : null);
```

Because the rule reads `valueOf(path.password)` through a signal, it re-runs when **either** field changes, which is the problem reactive forms solve by moving cross-field validators up to the group. `validateTree` is the variant for rules that look at a whole subtree and put the error on a chosen field (it returns an error with a `fieldTree` property). Rules can be packaged as plain functions that take a path, and reused across forms, like a shared FluentValidation rule.

### Async rules: `validateHttp`

`validateHttp` runs an HTTP request whenever the field's value changes and turns the response into an error. With the Task API, a pasted project id can be checked against `GET api/Project/{id}`:

```ts
import { validateHttp } from '@angular/forms/signals';

validateHttp(path.projectId, {
  request: ({ value }) => `/api/Project/${value()}`,
  onSuccess: () => null,                                    // 200: the project exists
  onError: () => ({ kind: 'projectNotFound', message: 'There is no project with this id' }),
});
```

As with reactive forms, async validation for a field only runs once all its synchronous rules pass, so `required(path.projectId)` keeps an empty id from being sent. While the request runs, `taskForm.projectId().pending()` is true, so the template can show "Checking…". The request goes through `HttpClient`, so [interceptors](../22-http-interceptors/notes.md) add the auth and `X-ClientId` headers. This example maps every failure to "not found"; a production rule would tell a `404` apart from a network error, since every check also counts against the API's rate limit.

### Arrays and schema libraries

`applyEach(path.items, ItemSchema)` applies a schema function to every element of an array field, like FluentValidation's `RuleForEach`. `validateStandardSchema(path, schema)` validates with any library that implements the Standard Schema interface, such as Zod, so one schema can validate both the API's JSON ([Runtime validation](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md)) and the form.

## Submitting and server errors

`submit(form, action)` is the submit helper. It marks the interactive fields as touched (so hidden errors appear), runs the action only if the form is valid, and resolves to `true` on success. While the action runs, the root's `submitting()` signal is true. The action may **return errors**, which is how server-side validation reaches the fields: an error with a `fieldTree` property is attached to that field, and one without it is attached to the submitted form. Submission errors clear automatically when the user edits the field.

The Task API's `ValidationFilter` answers `400` with `errors: [{ field: "Title", errors: ["..."] }]` (PascalCase C# names; `field` is `""` for a rule on the whole object). Mapping that onto the field tree:

```ts
import { inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { submit } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';

// inside TaskCreate
private readonly http = inject(HttpClient);

protected async save(event: Event): Promise<void> {
  event.preventDefault();
  await submit(this.taskForm, async (field) => {
    const m = this.model();
    const body = { ...m, dueDate: m.dueDate?.toISOString().slice(0, 10) };   // DateOnly wants 'yyyy-MM-dd'
    try {
      await firstValueFrom(this.http.post('/api/Task', body));
      return undefined;                                         // success
    } catch (err) {
      if (!(err instanceof HttpErrorResponse) || err.status !== 400) {
        return { kind: 'server', message: 'Could not save the task. Try again.' };  // form-level
      }
      const fieldFor = {
        Title: field.title,
        Description: field.description,
        ProjectId: field.projectId,
        DueDate: field.dueDate,
        Priority: field.priority,
      };
      const list = (err.error?.errors ?? []) as { field: string; errors: string[] }[];
      return list.map((e) => {
        const tree = fieldFor[e.field as keyof typeof fieldFor];
        const message = e.errors.join(' ');
        return tree ? { kind: 'server', message, fieldTree: tree } : { kind: 'server', message };
      });
    }
  });
}
```

```html
<form novalidate (submit)="save($event)">
  @for (error of taskForm().errors(); track error) {
    <p role="alert">{{ error.message }}</p>
  }
  <!-- fields as above -->
  <button type="submit" [disabled]="taskForm().submitting()">Create task</button>
</form>
```

The current docs also show a declarative version: pass `{ submission: { action } }` as the third argument of `form()` and bind `<form [formRoot]="taskForm">` with the `FormRoot` directive. Check that your version has it before using it. Other ways the Task API can reject a request (binding errors as `ValidationProblemDetails`, `ProblemDetails` from the middleware) are covered in [Reactive forms](../18-reactive-forms/notes.md) and [Error handling](../31-error-handling-and-debugging/notes.md).

## Custom controls

A custom control for Signal Forms is a component with a `value` [model input](../05-inputs-and-outputs/notes.md) that implements `FormValueControl<T>`; a toggle implements `FormCheckboxControl` with a `checked` model instead:

```ts
import { Component, model } from '@angular/core';
import { FormValueControl } from '@angular/forms/signals';

@Component({
  selector: 'app-priority-picker',
  template: `
    @for (p of priorities; track p) {
      <button type="button" [attr.aria-pressed]="value() === p" (click)="value.set(p)">{{ p }}</button>
    }
  `,
})
export class PriorityPicker implements FormValueControl<Priority> {
  readonly value = model<Priority>('Medium');
  protected readonly priorities: Priority[] = ['Low', 'Medium', 'High'];
}
```

```html
<app-priority-picker [formField]="taskForm.priority" />
```

Compare this with the four-method `ControlValueAccessor` in [Reactive forms](../18-reactive-forms/notes.md): writing to the model signal is the whole contract. The docs state that such controls also work with reactive and template-driven forms without extra code.

## How Signal Forms differ from reactive forms

| | Reactive forms | Signal Forms |
| --- | --- | --- |
| Source of truth | The control tree (`FormGroup`) | Your `signal<T>` model |
| Reading the value | `form.value` (`Partial`) or `getRawValue()` | `model()` |
| Reacting to changes | `valueChanges` Observables | `computed` and `effect` over field signals |
| Rules defined | Validator functions attached to each control | One schema function with path-based rules |
| Error shape | Object of `{ key: data }`; messages chosen in the template | Array of `{ kind, message }` |
| Cross-field rules | Validator on the parent group | `validate` reading `valueOf(otherPath)` |
| Conditional rules | Add or remove validators, `disable()` | `when` option; `disabled`, `hidden`, `readonly` rules |
| Async rules | `AsyncValidatorFn` returning an Observable | `validateHttp`, with `pending()` |
| Custom controls | `ControlValueAccessor` (4 methods) | `FormValueControl` (`value = model()`) |
| Server errors on submit | Your code calls `setErrors` | Returned from the `submit()` action |
| CSS state classes | `ng-valid`, `ng-touched`, ... by default | Opt-in (`provideSignalFormsConfig({ classes: NG_STATUS_CLASSES })`) |

The schema function will feel familiar from the backend: `required(path.title, { message })` reads like `RuleFor(x => x.Title).NotEmpty().WithMessage(...)`, `when` like `.When(...)`, `applyEach` like `RuleForEach`, and a reusable rule function like a shared validator. The difference is that the schema runs in the browser for feedback only; the API's FluentValidation still decides.

For gradual migration, the docs describe a compatibility package, `@angular/forms/signals/compat`, with `compatForm` (a signal form whose model contains existing `FormControl`s) and `SignalFormControl` (a signal-backed control that sits inside a `FormGroup`). Check its status for your version before relying on it.

## Common Mistakes

- **Using Signal Forms in a version where they are experimental without pinning Angular.** A minor update can rename functions; pin the version and read the release notes.
- **Following an old blog post.** Names changed during the experimental phase; trust the angular.dev page for your version.
- **Forgetting to import `FormField`.** `[formField]` is then an unknown property binding and the template does not compile.
- **Copying the model into another signal to edit it.** The model passed to `form()` is the data; edit it directly or through the fields.
- **Showing errors without checking `touched()`.** The form opens full of "required" messages.
- **Reading `valid()` as "not invalid".** While an async rule is pending, both `valid()` and `invalid()` are false.
- **Throwing from the `submit()` action for expected API errors.** A thrown error rejects `submit()`; return field errors instead, and keep throwing for real bugs.
- **Assuming `ng-invalid` classes exist.** Signal Forms do not add them unless configured.

## Key Takeaways

- Signal Forms keep the data in your own signal; `form(model, schema)` returns a field tree whose fields expose state as signals.
- `[formField]` binds inputs and custom controls; `taskForm.title().value()`, `errors()`, `touched()` read the state.
- Rules live in one schema function: built-in rules with `{ message, when }`, `validate` for custom and cross-field rules, `validateHttp` for server checks, `applyEach` for arrays.
- `submit()` marks fields touched, exposes `submitting()`, and lets the action return server errors that attach to fields through `fieldTree`.
- Custom controls implement `FormValueControl` with a `value` model instead of `ControlValueAccessor`.
- Experimental in v21, stable since v22.0 according to the API reference; check the status badge for your version.

## Interview Questions

### Junior (0–1 year)

**Q1. What are Signal Forms?**
A forms API built on signals. You keep the form data in a writable signal, pass it to `form()`, and get a field tree that mirrors the model's shape. Each field exposes its value, errors, validity and touched state as signals, and `[formField]` connects inputs to fields.

**Q2. How do you read a field's value and errors?**
Call the field to get its state, then call the signal: `taskForm.title().value()` and `taskForm.title().errors()`. Each error has a `kind` and usually a `message`. The whole form's state is `taskForm()`, for example `taskForm().invalid()`.

**Q3. Where do validation rules go?**
In the schema function, the second argument of `form()`. It receives a path object shaped like the model, and you call rules on paths: `required(path.title, { message: 'Title is required' })`, `maxLength(path.title, 256)`.

**Q4. Are Signal Forms safe to use in production?**
It depends on the version. They were introduced as experimental in v21, where the API could change between releases. The API reference marks them stable since v22.0. Check the status badge on angular.dev for your version, and pin the Angular version if you use an experimental API.

**Q5. How do you show an error only after the user has interacted with a field?**
Check `touched()` together with `invalid()`: `@if (taskForm.title().touched() && taskForm.title().invalid())`, then loop over `errors()` and print each `message`. `submit()` marks the fields as touched, so errors appear on submit too.

### Mid-level (2–4 years)

**Q6. How does Signal Forms' model differ from a reactive form's model?**
A reactive form owns its data inside `FormControl` objects, and you read it back with `value` or `getRawValue()`. In Signal Forms your signal is the data: inputs write into it and code reads it directly, with no copy to keep in sync. Derived state uses `computed` instead of subscribing to `valueChanges`.

**Q7. How do you write a cross-field rule?**
With `validate` on the field that should show the error, reading the other field through `valueOf`: `validate(path.confirmPassword, ({ value, valueOf }) => value() !== valueOf(path.password) ? { kind: 'passwordMismatch', message: '...' } : null)`. Because both values are signals, the rule re-runs when either changes. `validateTree` handles rules over a whole subtree.

**Q8. How are server-side validation errors shown with Signal Forms?**
The `submit()` action returns them. An error object with `kind`, `message` and a `fieldTree` pointing at a field is attached to that field; without `fieldTree` it attaches to the submitted form. For the Task API, map each PascalCase `field` from the `400` body to the matching field of the tree, and return unmatched messages without `fieldTree`. The errors clear when the user edits the field.

**Q9. How do you make a custom component work as a Signal Forms control?**
Implement `FormValueControl<T>` with a `value` model input (`value = model<T>(...)`), or `FormCheckboxControl` with a `checked` model for toggles. Writing to the model updates the form. That replaces the four `ControlValueAccessor` methods, and the docs say such components work with reactive and template-driven forms too.

**Q10. How do async checks work, and what does `pending()` mean?**
`validateHttp` sends a request built from the field's value and maps the response (`onSuccess`) or failure (`onError`) to an error or `null`. While it runs, the field's `pending()` is true and `valid()` is false, so the template can show "Checking…" and avoid treating the form as valid. Requests go through `HttpClient`, so interceptors apply.

**Q11. How do you make a rule depend on another field, or disable a field based on another one?**
Most rules take a `when` option that receives the field context, so `required(path.dueDate, { when: ({ valueOf }) => valueOf(path.priority) === 'High' })` only applies to high-priority tasks. Availability works the same way with the `disabled`, `hidden` and `readonly` rules. Because `valueOf` reads a signal, the condition re-evaluates by itself when the other field changes; in reactive forms you would subscribe to `valueChanges` and add or remove validators by hand.

### Senior (5+ years)

**Q12. A large app has 200 reactive forms. Would you migrate them to Signal Forms?**
Not as a project of its own. Reactive forms are stable and supported, and a big-bang rewrite risks regressions in the most user-visible code for little user benefit. Write new forms with Signal Forms once they are stable in your version, migrate a form when you are rewriting it anyway, and use the compatibility helpers (`compatForm`, `SignalFormControl`) where old and new must meet. Shared custom controls written as `FormValueControl` work in both. Recommendation: adopt for new forms, migrate opportunistically, and measure the cost on a pilot feature before committing to any wholesale change.

**Q13. Your team wants to use Signal Forms on a version where they are experimental. What risks do you raise and how do you contain them?**
Experimental APIs can change or be removed in any release, docs and community examples may disagree, third-party component libraries may not support them yet, and every upgrade may need code changes. Contain it: pin the exact Angular version, keep form logic behind your own small wrappers (field components, a server-error mapper) so renames touch a few files, prefer reactive forms for business-critical flows, and plan the upgrade work when the API stabilises. Recommendation: allow it for low-risk forms with a written upgrade plan, not for the checkout or payment flow.

**Q14. An edit form loads a task with `httpResource` and edits it with Signal Forms. How do you connect the two, and what goes wrong in production?**
`form()` needs a writable signal, so derive the model with `linkedSignal` from the resource's value (falling back to an empty model while loading): it resets whenever the loaded task changes, and the user's edits write into it in between. The failure mode is a reload while the user is typing (after another save, a refetch on focus, polling): the linked model resets and silently discards the edits. Reload only when the task id changes, skip refetches while `taskForm().dirty()`, call `reset()` with the saved value after a successful `submit()`, and protect against two users editing the same task with a concurrency token on the server (the Task API has none, so the last write wins). Recommendation: link the model to the record's identity, not to every refetch, and add optimistic concurrency (a `409` on stale writes) to the API.

> **Note:** Related questions answered elsewhere: [Reactive forms](../18-reactive-forms/notes.md) (`ControlValueAccessor`, typed forms, the three error shapes the Task API sends), [Template-driven forms](../17-template-driven-forms/notes.md) (choosing a forms API for a whole app), [Signals](../06-signals/notes.md) (`signal`, `computed`, `model`).

## References

- [Angular: Signal Forms overview](https://angular.dev/guide/forms/signals/overview)
- [Angular: Signal Forms form models](https://angular.dev/guide/forms/signals/models)
- [Angular: Signal Forms validation](https://angular.dev/guide/forms/signals/validation)
- [Angular: Signal Forms form submission](https://angular.dev/guide/forms/signals/form-submission)
- [Angular: Signal Forms custom controls](https://angular.dev/guide/forms/signals/custom-controls)
- [Angular: Comparing forms approaches](https://angular.dev/guide/forms/signals/comparison)
- [Angular API: `form`](https://angular.dev/api/forms/signals/form) and [`submit`](https://angular.dev/api/forms/signals/submit)
- [FluentValidation documentation](https://docs.fluentvalidation.net/en/latest/)
