# Reactive Forms

> Angular · Topic 18 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

In a reactive form, you build the form model in TypeScript: a tree of `FormControl`, `FormGroup` and `FormArray` objects, each holding a value, a validity state and errors. The template only connects its inputs to that tree. Because the model is plain code, it is typed, testable without the DOM, and easy to change at runtime, which is why most large Angular apps use reactive forms. This note covers the building blocks and `FormBuilder`, typed forms, built-in, custom, cross-field and async validators, showing errors, custom form controls with `ControlValueAccessor`, and mapping the Task API's validation errors onto form controls. The C# parallel is FluentValidation, which the Task API uses, and DataAnnotations.

## The building blocks

| Class | Holds | Template directive |
| --- | --- | --- |
| `FormControl<T>` | One value | `formControlName="title"` (inside a group) or `[formControl]` |
| `FormGroup<{...}>` | A fixed set of named controls; its value is an object | `[formGroup]="form"`, `formGroupName` |
| `FormArray<C>` | A list of controls of the same kind; its value is an array | `formArrayName`, then `[formGroupName]="i"` |
| `FormRecord<C>` | A group whose keys are only known at runtime | `[formGroup]` |
| `FormBuilder` | A service with shorthand factories (`group`, `control`, `array`) | — |

All of them extend `AbstractControl`, which provides `value`, `status` (`'VALID'`, `'INVALID'`, `'PENDING'`, `'DISABLED'`), `errors`, `touched`, `dirty`, `valueChanges`, `statusChanges`, `setValue`, `patchValue`, `reset`, `disable` and `enable`. A group is valid only when all its children are valid.

The directives come from `ReactiveFormsModule`. Compared with [template-driven forms](../17-template-driven-forms/notes.md), the direction is reversed: the class creates the controls, and the template binds to them.

## A typed form for the Task API

`POST api/Task` takes `CreateTaskRequest` (`Title`, `Description`, `ProjectId`, `DueDate` as `DateOnly`, `Priority` as an enum name) and its `CreateTaskValidator` requires a title of at most 256 characters, a description of at most 1024, a non-empty project id, a due date not before today (UTC), and a priority of `Low`, `Medium` or `High`. The form mirrors those rules:

```ts
import { Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { notInPast } from './validators';            // the ValidatorFn from Topic 17

export type Priority = 'Low' | 'Medium' | 'High';
const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

@Component({
  selector: 'app-task-form',
  imports: [ReactiveFormsModule],
  templateUrl: './task-form.html',
})
export class TaskForm {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly http = inject(HttpClient);

  protected readonly form = this.fb.group({
    title:       ['', [Validators.required, Validators.maxLength(256)]],
    description: ['', [Validators.required, Validators.maxLength(1024)]],
    projectId:   ['', [Validators.required, Validators.pattern(GUID)]],
    dueDate:     ['', [Validators.required, notInPast]],   // <input type="date"> → 'yyyy-MM-dd'
    priority:    ['Medium' as Priority],
  });
}
```

```html
<!-- task-form.html -->
<form [formGroup]="form" (ngSubmit)="save()" #f="ngForm">
  <label for="title">Title</label>
  <input id="title" formControlName="title" />

  <label for="due">Due date</label>
  <input id="due" type="date" formControlName="dueDate" />

  <label for="priority">Priority</label>
  <select id="priority" formControlName="priority">
    <option value="Low">Low</option>
    <option value="Medium">Medium</option>
    <option value="High">High</option>
  </select>
  <!-- description and projectId follow the same pattern -->

  <button type="submit">Create task</button>
</form>
```

`#f="ngForm"` exports the `FormGroupDirective`, whose `submitted` flag is used below to show errors.

## Typed forms

Since Angular 14, controls are typed by the value you give them. Two rules are worth learning by heart:

**1. A plain `FormControl` is nullable.** `reset()` sets a control back to `null` by default, so its type includes `null`:

```ts
const a = new FormControl('');                           // FormControl<string | null>
const b = new FormControl('', { nonNullable: true });    // FormControl<string>; reset() → ''
```

`NonNullableFormBuilder` (or `inject(FormBuilder).nonNullable`) makes every control non-nullable, which is what the task form uses. With it, `form.controls.title` is a `FormControl<string>`, and a typo such as `form.controls.titel` is a compile error.

**2. `form.value` is `Partial<...>`.** Disabled controls are left out of `value`, so TypeScript marks every key optional. `getRawValue()` includes disabled controls and returns the full type:

```ts
const v = this.form.value;           // Partial<{ title: string; ...; priority: Priority }>
const raw = this.form.getRawValue(); // { title: string; ...; priority: Priority }
```

Send `getRawValue()` (or pick fields from it) to the API when the shape must be complete.

| You need | Use |
| --- | --- |
| Fixed, known fields | `FormGroup` (via `fb.group`) |
| Keys known only at runtime (a checkbox per role) | `FormRecord<FormControl<boolean>>` |
| A list of rows | `FormArray<FormGroup<...>>` |
| Legacy code migrated from before v14 | `UntypedFormGroup` / `UntypedFormControl` (typed as `any`) |

`setValue()` requires every key of a group; `patchValue()` accepts a subset. Use `patchValue` to load an existing task into an edit form.

## Built-in validators

| Validator | Error key | Error value |
| --- | --- | --- |
| `Validators.required` | `required` | `true` |
| `Validators.requiredTrue` (checkboxes) | `required` | `true` |
| `Validators.minLength(8)` | `minlength` | `{ requiredLength, actualLength }` |
| `Validators.maxLength(256)` | `maxlength` | `{ requiredLength, actualLength }` |
| `Validators.min(1)` / `Validators.max(5)` | `min` / `max` | `{ min, actual }` / `{ max, actual }` |
| `Validators.email` | `email` | `true` |
| `Validators.pattern(re)` | `pattern` | `{ requiredPattern, actualValue }` |

The factory names are camelCase (`minLength`) but the error keys are lowercase (`minlength`). `Validators.pattern('[A-Z].*')` anchors a **string** with `^...$`; a `RegExp` object is used as written.

### Compared with FluentValidation and DataAnnotations

The Task API validates with FluentValidation: one `AbstractValidator<T>` per request DTO, registered explicitly with `AddScoped<IValidator<T>, ...>` and run by the global `ValidationFilter`. Most rules have a direct client equivalent:

| FluentValidation (Task API) | DataAnnotations | Reactive forms |
| --- | --- | --- |
| `NotEmpty()` | `[Required]` | `Validators.required` (see the whitespace note below) |
| `MaximumLength(256)` | `[MaxLength(256)]`, `[StringLength(256)]` | `Validators.maxLength(256)` |
| `MinimumLength(8)` | `[MinLength(8)]` | `Validators.minLength(8)` |
| `EmailAddress()` | `[EmailAddress]` | `Validators.email` |
| `Matches("[A-Z]")` | `[RegularExpression]` | `Validators.pattern(/[A-Z]/)` |
| `GreaterThanOrEqualTo(today)` | `[Range]` (numbers), custom attribute | `Validators.min` (numbers), custom `ValidatorFn` |
| `IsEnumName(typeof(TaskPriority))` | `[EnumDataType]` | a `<select>` with exactly those values |
| `RuleFor(x => x).Must(...)` | `IValidatableObject.Validate` | a validator on the `FormGroup` |
| `MustAsync(...)` | — | `AsyncValidatorFn` |
| `WithMessage("...")` | `ErrorMessage = "..."` | the template picks a message from the error key |

Two differences matter in practice. First, Angular validators return **error keys and data**, not messages, so the UI chooses the wording (and can translate it). Second, the rules are not identical: `Validators.required` accepts `'   '`, while FluentValidation's `NotEmpty()` rejects whitespace-only strings. Mirror the stricter rule with a custom validator (next section), and always be ready to show the server's message.

## Custom validators

A validator is a function `(control: AbstractControl) => ValidationErrors | null`. Return `null` when valid, and an object whose key becomes the error key when invalid. A parameterised rule is a factory that returns such a function.

```ts
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

// Mirrors FluentValidation's NotEmpty(): whitespace-only counts as empty
export const notBlank: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  typeof control.value === 'string' && control.value !== '' && control.value.trim() === ''
    ? { notBlank: true }
    : null;

// A factory: allowed values come in as a parameter
export function oneOf(allowed: readonly string[]): ValidatorFn {
  return (control) =>
    control.value === null || control.value === '' || allowed.includes(control.value)
      ? null
      : { oneOf: { allowed } };
}
```

Validators should be pure and fast: they run on every value change. Leave "is it empty?" to `required` and return `null` for empty values in every other validator, so the user sees one message at a time.

## Cross-field validators

A rule that compares fields belongs on the **group**, because only the group sees all the values. `PATCH api/Task/{id}/Update` accepts `UpdateTaskRequest`, whose validator says "at least one of Title, Description, Priority or DueDate must be provided" with `RuleFor(T => T).Must(...)`. The same rule on the client:

```ts
import { FormGroup, ValidatorFn } from '@angular/forms';

export function atLeastOne(...names: string[]): ValidatorFn {
  return (group) => {
    const g = group as FormGroup;
    const filled = names.some((n) => {
      const v: unknown = g.get(n)?.value;
      return v !== null && v !== undefined && String(v).trim() !== '';
    });
    return filled ? null : { atLeastOne: { fields: names } };
  };
}

protected readonly editForm = this.fb.group(
  {
    title: ['', Validators.maxLength(256)],
    description: ['', Validators.maxLength(1024)],
    priority: [''],
    dueDate: [''],
  },
  { validators: atLeastOne('title', 'description', 'priority', 'dueDate') },
);
```

```html
@if (editForm.hasError('atLeastOne') && f.submitted) {
  <p role="alert">Change at least one field before saving.</p>
}
```

The error sits on the group, so show it at form level, or next to the field it concerns (a "confirm password" message goes next to the confirm field). The server reports the same rule with an empty `field` name, because a rule on the whole object has no property; the error mapper below treats it as a form-level message.

## Async validators

An async validator returns a `Promise` or an `Observable` of `ValidationErrors | null`. It is for checks only the server can answer. `CreateTaskRequest.ProjectId` must point to a real project, and `GET api/Project/{id}` answers `404` when it does not:

```ts
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { AsyncValidatorFn } from '@angular/forms';
import { catchError, map, of } from 'rxjs';

export function projectExists(http: HttpClient): AsyncValidatorFn {
  return (control) =>
    http.get(`/api/Project/${control.value}`).pipe(
      map(() => null),
      catchError((err: HttpErrorResponse) =>
        of(err.status === 404 ? { projectNotFound: true } : null)),  // other failures: let the server decide
    );
}

// in the component: replace the projectId entry
projectId: this.fb.control('', {
  validators: [Validators.required, Validators.pattern(GUID)],
  asyncValidators: [projectExists(this.http)],
  updateOn: 'blur',
}),
```

How async validators behave:

- They run **only when all sync validators pass**, so a malformed GUID never reaches the API.
- While they run, the control's status is `'PENDING'` (`control.pending` is `true`), and the form is neither valid nor invalid. Show "Checking…" and do not submit a pending form.
- The Observable must **complete**. `HttpClient` completes after one response; a `valueChanges`-based Observable does not, and leaves the control pending forever (add `take(1)`).
- When the value changes again, Angular unsubscribes from the previous check, which cancels the HTTP request.
- `updateOn: 'blur'` runs the check once per edit instead of once per keystroke. Each check also costs a token from the API's rate limiter (10 requests per 5 seconds per `X-ClientId`).

In a real UI a project dropdown filled from `GET api/Project` avoids the check entirely. The async validator is for fields the user types or pastes.

## Showing errors

Show a control's error after it was touched or after the form was submitted, and on submit mark every control as touched so the user sees all problems at once:

```ts
protected save(): void {
  if (this.form.invalid || this.form.pending) {
    this.form.markAllAsTouched();
    return;
  }
  const request = this.form.getRawValue();   // { title, description, projectId, dueDate, priority }
  // POST it (Topic 20); on 400, call applyServerErrors (below)
}
```

A small helper turns error keys into messages, so every template does not repeat the same `@if` chains:

```ts
const MESSAGES: Record<string, (data: any) => string> = {
  required: () => 'This field is required.',
  notBlank: () => 'This field cannot be blank.',
  maxlength: (e) => `Use at most ${e.requiredLength} characters.`,
  pattern: () => 'The format is not valid.',
  notInPast: () => 'The due date cannot be in the past.',
  projectNotFound: () => 'There is no project with this id.',
  server: (message: string) => message,
};

export function firstError(control: AbstractControl): string | null {
  const errors = control.errors;
  if (!errors) return null;
  const key = Object.keys(errors)[0];
  return MESSAGES[key]?.(errors[key]) ?? 'This value is not valid.';
}
```

```html
@let title = form.controls.title;
@if (title.invalid && (title.touched || f.submitted)) {
  <p class="error" id="title-error">{{ firstError(title) }}</p>
}
```

Expose `firstError` to the template as a component member (`protected readonly firstError = firstError;`).

Two more points: to disable a control, call `control.disable()` in code instead of using the `disabled` attribute on a reactive input (Angular warns in the console when you combine them), and to react to changes use `valueChanges`, `statusChanges` or the combined `events` stream, or turn them into signals with `toSignal` ([Topic 14](../14-signals-and-rxjs-interop/notes.md)).

## `FormArray`: a list of rows

`FormArray` holds a variable number of controls. A "quick add" form that creates several tasks for one project:

```ts
protected readonly bulk = this.fb.group({
  projectId: ['', Validators.required],
  rows: this.fb.array([this.newRow()]),
});

private newRow() {
  return this.fb.group({
    title: ['', [Validators.required, Validators.maxLength(256)]],
    priority: ['Medium' as Priority],
  });
}

protected addRow(): void { this.bulk.controls.rows.push(this.newRow()); }
protected removeRow(i: number): void { this.bulk.controls.rows.removeAt(i); }
```

```html
<form [formGroup]="bulk">
  <div formArrayName="rows">
    @for (row of bulk.controls.rows.controls; track row; let i = $index) {
      <div [formGroupName]="i">
        <input formControlName="title" aria-label="Task title" />
        <button type="button" (click)="removeRow(i)">Remove</button>
      </div>
    }
  </div>
  <button type="button" (click)="addRow()">Add row</button>
</form>
```

The API has no bulk endpoint, so saving means one `POST api/Task` per row. Send them one after another (`concatMap`, [Topic 13](../13-rxjs-operators/notes.md)), not all at once: the API's global concurrency limiter allows 5 requests in flight and rejects the rest with `429`.

## Custom form controls with `ControlValueAccessor`

Form directives talk to elements through a `ControlValueAccessor` (CVA): an adapter with four methods. Angular ships CVAs for inputs, selects, checkboxes and radios. To make your own component work with `formControlName` (and `ngModel`), implement the interface and register it under `NG_VALUE_ACCESSOR`:

| Method | Called by the forms API when | Your component should |
| --- | --- | --- |
| `writeValue(value)` | The model changes (`setValue`, `reset`, initial value) | Show the value; do not call `onChange` |
| `registerOnChange(fn)` | The control is attached | Store `fn`; call it when the **user** changes the value |
| `registerOnTouched(fn)` | The control is attached | Store `fn`; call it when the user leaves the control |
| `setDisabledState(isDisabled)` | `disable()` / `enable()` | Disable the UI |

A priority picker with three buttons instead of a `<select>`:

```ts
import { Component, forwardRef, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { Priority } from './task-form';

@Component({
  selector: 'app-priority-picker',
  template: `
    @for (p of priorities; track p) {
      <button type="button" [attr.aria-pressed]="value() === p" [disabled]="disabled()"
              (click)="select(p)" (blur)="onTouched()">{{ p }}</button>
    }
  `,
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => PriorityPicker), multi: true },
  ],
})
export class PriorityPicker implements ControlValueAccessor {
  protected readonly priorities: Priority[] = ['Low', 'Medium', 'High'];
  protected readonly value = signal<Priority | null>(null);
  protected readonly disabled = signal(false);
  private onChange: (value: Priority) => void = () => {};
  protected onTouched: () => void = () => {};

  writeValue(value: Priority | null): void { this.value.set(value); }
  registerOnChange(fn: (value: Priority) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  setDisabledState(isDisabled: boolean): void { this.disabled.set(isDisabled); }

  protected select(p: Priority): void {
    this.value.set(p);
    this.onChange(p);   // tell the form
    this.onTouched();
  }
}
```

```html
<app-priority-picker formControlName="priority" />
```

`forwardRef` is needed because the class is referenced inside its own decorator, before it is defined. The parallel in Blazor is a component that inherits `InputBase<T>` so it works inside an `EditForm`. Signal Forms use a simpler contract (a `value` model input); see [Signal Forms](../19-signal-forms/notes.md).

## Mapping the API's validation errors onto controls

The client cannot check everything (uniqueness, rules that change), so a `400` with field errors must end up next to the right inputs. The Task API can answer a bad request in **three shapes**, depending on which layer rejected it. All three use a property called `errors`:

| Layer | When | `errors` holds |
| --- | --- | --- |
| `ValidationFilter` (FluentValidation) | The DTO bound but a rule failed | `[{ "field": "DueDate", "errors": ["The Due Date must be in the future."] }]`; `field` is the PascalCase C# name, `""` for a rule on the whole object |
| `[ApiController]` model binding | The JSON could not be bound (e.g. `"dueDate": "tomorrow"`) | An object keyed by JSON path, e.g. `{ "$.dueDate": ["..."] }`, inside a `ValidationProblemDetails` |
| `AuthController` | Register or login failed | A plain list of messages: `["..."]` |

The binding error comes first because `[ApiController]`'s automatic `400` runs before the global `ValidationFilter`. A mapper that handles all three:

```ts
import { HttpErrorResponse } from '@angular/common/http';
import { FormGroup } from '@angular/forms';

type FieldMessages = [field: string, messages: string[]];

function readFieldErrors(body: unknown): FieldMessages[] {
  const errors = (body as { errors?: unknown } | null)?.errors;
  if (Array.isArray(errors)) {
    return errors.map((e): FieldMessages =>
      typeof e === 'string' ? ['', [e]] : [e.field ?? '', e.errors ?? []]);
  }
  if (errors && typeof errors === 'object') {
    return Object.entries(errors as Record<string, string[]>)
      .map(([key, msgs]): FieldMessages => [key.replace(/^\$\./, ''), msgs]);
  }
  return [];
}

/** Puts server messages into matching controls; returns the ones that match no control. */
export function applyServerErrors(form: FormGroup, err: HttpErrorResponse): string[] {
  if (err.status !== 400) return [];
  const formLevel: string[] = [];
  for (const [field, messages] of readFieldErrors(err.error)) {
    const name = field.charAt(0).toLowerCase() + field.slice(1);   // "DueDate" → "dueDate"
    const control = name ? form.get(name) : null;
    if (control) {
      control.setErrors({ ...control.errors, server: messages.join(' ') });
      control.markAsTouched();
    } else {
      formLevel.push(...messages);
    }
  }
  return formLevel;
}
```

```ts
this.api.create(request).subscribe({            // TaskApi from Topic 20
  next: (task) => this.router.navigate(['/tasks', task.id]),
  error: (err: HttpErrorResponse) => this.formErrors.set(applyServerErrors(this.form, err)),
});
```

`setErrors` puts the message into the control, so `firstError()` shows it like any client error. The next time the user edits the field, Angular re-runs the validators and replaces the errors, so the `server` error disappears on its own. Messages that match no control (the whole-object rule, unknown fields) go into a form-level alert. The global side of this, `ProblemDetails` from `GlobalExceptionMiddleware` and errors that are not about fields, is in [Error handling and debugging](../31-error-handling-and-debugging/notes.md).

## Common Mistakes

- **Forgetting `ReactiveFormsModule`.** `[formGroup]` then fails with `Can't bind to 'formGroup' since it isn't a known property of 'form'`.
- **Expecting `form.value` to be complete.** It omits disabled controls and is typed `Partial`; use `getRawValue()`.
- **Plain `new FormControl('')` and then fighting `string | null`.** Use `nonNullable: true` or `NonNullableFormBuilder` when the value should never be `null`.
- **Checking `hasError('minLength')`.** The key is `minlength`.
- **Putting a cross-field rule on one control.** It does not re-run when the other field changes; put it on the group.
- **An async validator built on a never-completing Observable.** The control stays `PENDING` and the form never becomes valid.
- **Submitting while `form.pending`.** The async check has not finished; wait or block the submit.
- **Mutating `form.value`.** It is a snapshot; change values with `setValue` / `patchValue`.
- **Ignoring `field: ""` from the API.** Whole-object errors match no control and silently disappear unless you show them at form level.

## Key Takeaways

- Reactive forms build the model in code: `FormControl`, `FormGroup`, `FormArray`, `FormRecord`, usually through `NonNullableFormBuilder`.
- Typed forms catch control-name typos at compile time; `value` is `Partial`, `getRawValue()` is complete.
- Validators return error keys and data; the template turns them into messages. Error keys are lowercase (`minlength`).
- Cross-field rules go on the group; async rules return a completing Observable or Promise and leave the control `PENDING` while they run.
- `ControlValueAccessor` lets any component act as a form control.
- Map the API's `400` bodies onto controls with `setErrors`, handle all three shapes the Task API sends, and show unmatched messages at form level.

## Interview Questions

### Junior (0–1 year)

**Q1. What are `FormControl`, `FormGroup`, `FormArray` and `FormBuilder`?**
`FormControl` tracks one value with its validity and state. `FormGroup` holds named controls and its value is an object. `FormArray` holds a variable-length list of controls and its value is an array. `FormBuilder` is a service with shorthand methods (`group`, `control`, `array`) that create them with less code.

**Q2. How does a reactive form differ from a template-driven form?**
In a reactive form the class creates the control tree and the template binds to it with `[formGroup]` and `formControlName`. In a template-driven form the `ngModel` directives create the controls from the template. Reactive forms are synchronous, typed and testable without the DOM; template-driven forms need less code for simple cases.

**Q3. How do you connect an input to a control in a reactive form?**
Import `ReactiveFormsModule`, bind the group with `<form [formGroup]="form">`, and use `formControlName="title"` on each input inside it. For a standalone control outside a group, use `[formControl]="titleControl"`.

**Q4. Name the built-in validators and the error keys they produce.**
`required` and `requiredTrue` (`required`), `minLength` and `maxLength` (`minlength`, `maxlength` with `requiredLength` and `actualLength`), `min` and `max` (`min`, `max`), `email` (`email`) and `pattern` (`pattern` with `requiredPattern` and `actualValue`). The keys are lowercase even when the factory name is camelCase.

**Q5. Why is `new FormControl('')` typed `FormControl<string | null>`?**
Because `reset()` sets a control to `null` unless it is non-nullable. Pass `{ nonNullable: true }`, or use `NonNullableFormBuilder`, to get `FormControl<string>`; `reset()` then returns to the initial value.

**Q6. What is the difference between `form.value` and `form.getRawValue()`?**
`value` leaves out disabled controls, so its type is `Partial<...>`. `getRawValue()` includes every control, disabled or not, and returns the full type. Use `getRawValue()` when you build a request that needs every field.

### Mid-level (2–4 years)

**Q7. How do you write a custom validator?**
Write a function `(control: AbstractControl) => ValidationErrors | null` that returns `null` when valid and an object such as `{ notBlank: true }` when invalid. For parameters, write a factory that returns that function. Return `null` for empty values and let `required` handle emptiness, so the user sees one message at a time.

**Q8. Where does a cross-field validator go, and why?**
On the `FormGroup` that contains both fields, through the `validators` option of `fb.group(...)`. A validator on one control only re-runs when that control changes, so it would miss changes to the other field. The error then appears on the group (`form.hasError('atLeastOne')`), and the template decides where to show it.

**Q9. How do async validators behave?**
They return a Promise or a completing Observable of errors or `null`. They run only after all sync validators pass, they put the control into `PENDING` while running, and Angular cancels the previous check when the value changes. Use `updateOn: 'blur'` to avoid one request per keystroke, and handle network failures (usually by returning `null` and letting the server decide).

**Q10. What is a `ControlValueAccessor`, and when do you write one?**
It is the adapter between a form control and a UI element: `writeValue` pushes the model into the UI, `registerOnChange` and `registerOnTouched` give the component callbacks to report user changes and blur, and `setDisabledState` handles disabling. You write one when a custom component (a date picker, a priority picker, a rich text editor) should work with `formControlName` and `ngModel`. Register it with `NG_VALUE_ACCESSOR`, `useExisting` and `multi: true`.

**Q11. The API returns field errors in a `400`. How do you show them on the form?**
Parse the body into field and message pairs, convert each server field name into the control name (the Task API sends PascalCase C# names), find the control with `form.get`, call `setErrors({ ...control.errors, server: message })` and mark it touched. The error clears when the user edits the field, because the validators run again. Messages with no matching control go into a form-level alert.

**Q12. What is the difference between `setValue` and `patchValue`?**
`setValue` on a group requires a value for every control and throws if one is missing or unknown. `patchValue` updates only the keys you pass. Use `patchValue` when loading a partial DTO into an edit form, `setValue` when you want the compiler and runtime to insist on a complete value.

**Q13. Why does Angular warn when you put `[disabled]` on an input that uses `formControlName`?**
In reactive forms the control owns the disabled state. A `disabled` attribute in the template fights with it and can get out of sync with `form.value` and validity. Call `control.disable()` and `control.enable()` in code, or create the control disabled (`{ value: '', disabled: true }`).

### Senior (5+ years)

**Q14. You must build forms from a JSON definition returned by the server (fields, types, required flags). How do you design it?**
Build the controls at runtime: a `FormRecord` (or a `FormGroup` built from a loop) keyed by field id, with validators mapped from the definition through a registry of known rule names. Render with `@for` over the definition and a `@switch` on field type that picks one of a fixed set of field components, each a `ControlValueAccessor`. Keep the definition typed with a discriminated union, validate it at runtime when it arrives ([Runtime validation](../../01-typescript/17-runtime-validation-and-api-contracts/notes.md)), and never evaluate code from the server. Recommendation: a small, closed set of field components and named validators driven by data, not arbitrary dynamic templates.

**Q15. The backend returns validation errors in several different shapes depending on which layer fails. How do you handle that across a large app?**
Normalise once, at the edge: one function turns every known error body (here FluentValidation's array, `ValidationProblemDetails`' dictionary and the auth controller's message list) into one client type, such as a list of field and message pairs plus form-level messages. Forms only ever call `applyServerErrors(form, err)`. Then work with the backend team to converge on one contract, ideally `ValidationProblemDetails`, which ASP.NET Core already produces for binding errors. Recommendation: one normaliser with tests for every shape, and a single error contract on the server as the long-term fix.

**Q16. After adding an async "project exists" validator, the API's logs show bursts of requests and users sometimes see a stale "not found" error. What is wrong and how do you fix it?**
The validator probably runs on every keystroke (default `updateOn: 'change'`), so each character sends a request, and with a rate limiter of 10 requests per 5 seconds users also start getting `429`. A stale error appears when an older response wins, which happens if the validator builds its own subscription instead of returning the Observable (Angular can only cancel what it subscribed to). Fix: return the HTTP Observable directly so Angular cancels outdated checks, use `updateOn: 'blur'` or debounce inside the validator with a timer, skip the check when sync validators fail, and treat network errors as "unknown" rather than "invalid". Recommendation: run server checks on blur, let Angular manage cancellation, and keep the server as the final check on submit.

> **Note:** Related questions answered elsewhere: [Template-driven forms](../17-template-driven-forms/notes.md) (keeping client and server rules aligned, slow large forms), [Signal Forms](../19-signal-forms/notes.md) (the signal-based alternative), [Error handling and debugging](../31-error-handling-and-debugging/notes.md) (`ProblemDetails` and app-wide error display), [Unit and component testing](../32-unit-and-component-testing/notes.md) (testing forms and validators).

## References

- [Angular: Reactive forms](https://angular.dev/guide/forms/reactive-forms)
- [Angular: Typed forms](https://angular.dev/guide/forms/typed-forms)
- [Angular: Validating form input](https://angular.dev/guide/forms/form-validation)
- [Angular API: `Validators`](https://angular.dev/api/forms/Validators)
- [Angular API: `ControlValueAccessor`](https://angular.dev/api/forms/ControlValueAccessor)
- [Microsoft Learn: Model validation in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/validation)
- [FluentValidation documentation](https://docs.fluentvalidation.net/en/latest/)
- [Model binding and validation notes](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/4.ASP_ModelBindingNMore.md) (Phase 2: DataAnnotations and FluentValidation)
