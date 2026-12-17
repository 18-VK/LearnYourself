# Template-Driven Forms

> Angular · Topic 17 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A template-driven form is a normal HTML form in which Angular directives do the bookkeeping. You put `ngModel` on each control and Angular creates the form model for you: one `FormControl` per control, grouped under an `NgForm` that sits on the `<form>` element. Validation comes from attributes you already know from HTML (`required`, `minlength`, `pattern`, `email`), so a login or search form needs almost no TypeScript. This note builds on [HTML Forms](../../../Phase3-FrontEnd/01-html/07-forms/notes.md) and [Input types and validation](../../../Phase3-FrontEnd/01-html/08-input-types-and-validation/notes.md). It covers `FormsModule` and `ngModel`, the `NgForm` model, validation attributes and their error objects, the CSS state classes, custom validator directives, showing the Task API's errors, and when template-driven forms are enough.

## Angular's three forms APIs

Angular has three ways to build forms. They all end in the same place (a value, a validity state, and errors to show), but they differ in where the form model lives.

| | Template-driven (this note) | [Reactive forms](../18-reactive-forms/notes.md) | [Signal Forms](../19-signal-forms/notes.md) |
| --- | --- | --- | --- |
| Model created by | Directives in the template (`ngModel`) | Your class (`FormGroup`, `FormControl`) | Your class (`form()` over a signal) |
| Data lives in | Your component fields, copied into hidden controls | The control objects | The signal you pass in |
| Validation | Attributes and validator directives | Validator functions in code | A schema function |
| Typing of the value | `any` | Typed (`FormGroup<...>`) | Inferred from the model |
| Good for | Login, search, small settings forms | Large, dynamic or heavily validated forms | New signal-based code (check its status for your version) |

All three can run in one app, one per form. Do not mix two APIs on the same control.

## Setup: `FormsModule`

Template-driven forms live in `FormsModule`. A standalone component imports it:

```ts
import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-task-search',
  imports: [FormsModule],
  template: `
    <label for="q">Search tasks</label>
    <input id="q" [(ngModel)]="query" />
    <p>Searching for: {{ query() }}</p>
  `,
})
export class TaskSearch {
  protected readonly query = signal('');
}
```

Without the import, the template fails to compile with `NG8002: Can't bind to 'ngModel' since it isn't a known property of 'input'.`

## `ngModel`: two-way binding to a field

`[(ngModel)]` is the "banana in a box" two-way binding from [Topic 3](../03-templates-and-data-binding/notes.md). It is shorthand for a property binding plus an event binding:

```html
<input [(ngModel)]="title" />

<!-- is the same as -->
<input [ngModel]="title" (ngModelChange)="title = $event" />
```

The target can be a plain field or a writable signal, as in `query` above. With a signal, Angular reads it with `query()` and writes it with `query.set($event)` for you.

Behind each `ngModel`, Angular creates a `FormControl` and a `ControlValueAccessor` (the adapter that reads and writes the DOM element; see [Reactive forms](../18-reactive-forms/notes.md)). That control holds the validity, the error object and the touched and dirty flags.

### Inside a `<form>`, `name` is required

Inside a `<form>`, each `ngModel` registers its control with the parent `NgForm` **under its `name` attribute**. Without `name`, Angular throws at runtime with a message telling you to set the `name` attribute or mark the control as `standalone` in `ngModelOptions`.

```html
<form>
  <input [(ngModel)]="model.email" />                <!-- ❌ throws: no name -->
  <input name="email" [(ngModel)]="model.email" />   <!-- ✅ registered as "email" -->
  <input [(ngModel)]="showHelp" [ngModelOptions]="{ standalone: true }" />  <!-- ✅ not part of the form -->
</form>
```

Two controls with the same `name` share one entry, which is right for a radio group and a bug anywhere else. Like in plain HTML, `name` is the key of the submitted value; `id` is for the `<label for>`.

`ngModelOptions` also takes `updateOn: 'blur'` (or `'submit'`), which delays updating the model and running validators until that event. Use it for expensive validation, not to hide errors.

## The `NgForm` model and submitting

When `FormsModule` is imported, every `<form>` element gets an `NgForm` directive automatically. Export it with a template reference variable (`#loginForm="ngForm"`) to read the whole form's state:

| Member | Meaning |
| --- | --- |
| `value` | An object built from every named control, e.g. `{ email: '...', password: '...' }` (typed `any`) |
| `valid` / `invalid` / `pending` | Combined status of all controls |
| `submitted` | `true` after the first submit, until `resetForm()` |
| `controls` | The `FormControl`s, keyed by `name` |
| `resetForm(value?)` | Resets values, touched/dirty flags and `submitted` |

`(ngSubmit)` fires when the form is submitted (button click or Enter in a field). Angular also cancels the browser's default submit, so there is no page reload and no need for `event.preventDefault()`.

The Task API's `POST api/auth/login` takes `LoginUserRequest(Email, Password)` and returns `AuthResponse(AccessToken, RefreshToken, ExpiredAtUtc)`. ASP.NET Core writes JSON in camelCase, so the client sends `{ email, password }`. A login form is the textbook case for a template-driven form:

```ts
import { Component, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule, NgForm } from '@angular/forms';

interface LoginRequest { email: string; password: string; }
interface AuthResponse { accessToken: string; refreshToken: string; expiredAtUtc: string; }

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  templateUrl: './login.html',
})
export class Login {
  private readonly http = inject(HttpClient);

  protected readonly model: LoginRequest = { email: '', password: '' };
  protected readonly serverError = signal<string | null>(null);
  protected readonly submitting = signal(false);

  protected onSubmit(form: NgForm): void {
    if (form.invalid) {
      form.control.markAllAsTouched();   // show every field's error, not only visited ones
      return;
    }
    this.serverError.set(null);
    this.submitting.set(true);

    this.http.post<AuthResponse>('/api/auth/login', this.model).subscribe({
      next: (tokens) => { /* store tokens and navigate: Topic 23 */ },
      error: (err: HttpErrorResponse) => {
        this.submitting.set(false);
        // 401 → { errors: ["..."] } from AuthController; 400 → the ValidationFilter body
        this.serverError.set(
          err.status === 401 ? 'Email or password is incorrect.' : 'Login failed. Try again.');
      },
    });
  }
}
```

```html
<!-- login.html -->
<form #loginForm="ngForm" (ngSubmit)="onSubmit(loginForm)">
  @if (serverError(); as message) {
    <p role="alert">{{ message }}</p>
  }

  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="username"
         [(ngModel)]="model.email" #email="ngModel" required email
         [attr.aria-invalid]="email.invalid && (email.touched || loginForm.submitted)"
         aria-describedby="email-error" />
  @if (email.invalid && (email.touched || loginForm.submitted)) {
    <p id="email-error">
      @if (email.hasError('required')) { Email is required. }
      @else { Enter a valid email address. }
    </p>
  }

  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password"
         [(ngModel)]="model.password" #password="ngModel" required />
  @if (password.invalid && (password.touched || loginForm.submitted)) {
    <p>Password is required.</p>
  }

  <button type="submit" [disabled]="submitting()">Log in</button>
</form>
```

`#email="ngModel"` exports the control's directive, which exposes `valid`, `errors`, `touched`, `dirty`, `hasError()` and `getError()`. Showing the message only after `touched` (the user left the field) or after the first submit follows the timing advice in the [HTML Forms](../../../Phase3-FrontEnd/01-html/07-forms/notes.md) note: do not flag a field while the user is still typing in it for the first time.

The login error message is deliberately generic. The API returns the same 401 whether the email is unknown or the password is wrong, so the UI should not guess which.

## Validation attributes

Angular ships a validator directive for each standard HTML validation attribute. Each one adds an entry to the control's `errors` object when it fails:

| Attribute | Error key | Error value |
| --- | --- | --- |
| `required` | `required` | `true` |
| `minlength="8"` | `minlength` | `{ requiredLength: 8, actualLength: 3 }` |
| `maxlength="256"` | `maxlength` | `{ requiredLength: 256, actualLength: 300 }` |
| `pattern="[A-Z].*"` | `pattern` | `{ requiredPattern: '^[A-Z].*$', actualValue: 'abc' }` |
| `email` | `email` | `true` |
| `min="1"` / `max="5"` (number inputs) | `min` / `max` | `{ min: 1, actual: 0 }` / `{ max: 5, actual: 9 }` |

The error keys are all lowercase (`minlength`, not `minLength`). A string `pattern` is anchored for you (`^...$`), so it must match the whole value.

Angular adds `novalidate` to every `<form>` it manages, so the browser's own validation bubbles do not appear and Angular's validators run instead. Add `ngNativeValidate` to the form if you want the browser's behaviour back. The attributes can be bound, for example `[required]="isDraft === false"` or `[minlength]="minLength"`.

### Mirroring the Task API's rules

The Task API validates with **FluentValidation** (registered explicitly in `ServiceCollectionExtensions`). The client should repeat the simple rules so users get instant feedback, and still expect the server to have the final word. The `RegisterValidator` for `POST api/auth/register` translates like this:

| FluentValidation rule | Template attribute |
| --- | --- |
| `RuleFor(x => x.Email).NotEmpty().EmailAddress()` | `required email` |
| `RuleFor(x => x.Password).NotEmpty().MinimumLength(8)` | `required minlength="8"` |
| Four `Matches(...)` rules: uppercase, lowercase, digit, special character | `pattern="(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^a-zA-Z0-9]).+"` |
| `RuleFor(x => x.FirstName).NotEmpty().MaximumLength(100)` | `required maxlength="100"` |

The four `Matches` rules give the server four separate messages; a single `pattern` attribute gives the client one generic `pattern` error. When each rule needs its own message, use one custom validator per rule (next section) or a [reactive form](../18-reactive-forms/notes.md). The two email checks are also different implementations, so the server may reject an address the client accepted. That is fine: the server's answer is shown like any other error.

## Control state and CSS classes

Every control (and the form) carries three pairs of state flags, and Angular mirrors them as CSS classes on the element:

| State | Classes | Becomes true when |
| --- | --- | --- |
| Visited | `ng-untouched` → `ng-touched` | The control loses focus once (blur) |
| Changed | `ng-pristine` → `ng-dirty` | The user changes the value in the UI (not when code sets it) |
| Validity | `ng-valid` / `ng-invalid` / `ng-pending` | Validators pass / fail / an async validator is running |
| Submitted | `ng-submitted` (on the `<form>`) | The form was submitted |

```css
input.ng-invalid.ng-touched,
form.ng-submitted input.ng-invalid {
  border-color: #b00020;
}
```

This is Angular's version of the CSS `:user-invalid` idea from Phase 3: style an error only after the user had a chance to fill the field. Colour alone is not an error message; the text message and `aria-invalid` / `aria-describedby` are what screen readers announce (more in [Accessibility](../29-accessibility/notes.md)).

## Custom validators as directives

A rule with no built-in attribute becomes a directive that implements `Validator` and registers itself in the `NG_VALIDATORS` multi-provider. The Task API rejects a task whose `DueDate` is before today's UTC date ("The Due Date must be in the future."). The same rule on the client:

```ts
import { Directive } from '@angular/core';
import { AbstractControl, NG_VALIDATORS, ValidationErrors, ValidatorFn, Validator } from '@angular/forms';

// The rule as a plain function, so reactive forms can reuse it (Topic 18)
export const notInPast: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const value = control.value as string | null;            // <input type="date"> gives 'yyyy-MM-dd'
  if (!value) return null;                                  // empty is the job of `required`
  const todayUtc = new Date().toISOString().slice(0, 10);  // the API compares with UtcNow.Date
  return value < todayUtc ? { notInPast: { min: todayUtc } } : null;
};

@Directive({
  selector: '[appNotInPast]',
  providers: [{ provide: NG_VALIDATORS, useExisting: NotInPast, multi: true }],
})
export class NotInPast implements Validator {
  validate(control: AbstractControl): ValidationErrors | null {
    return notInPast(control);
  }
}
```

```html
<input type="date" name="dueDate" [(ngModel)]="draft.dueDate" #due="ngModel" required appNotInPast />
@if (due.hasError('notInPast') && due.touched) {
  <p>The due date cannot be before {{ due.getError('notInPast').min }}.</p>
}
```

Return `null` for "valid" and an object for "invalid"; the object's key becomes the error key. Comparing `'yyyy-MM-dd'` strings works because that format sorts like a date. For checks that need the server (is this name taken?), the directive registers in `NG_ASYNC_VALIDATORS` instead; [Reactive forms](../18-reactive-forms/notes.md) covers async validators.

## Template-driven forms are asynchronous

`ngModel` creates its control when the view is created, and it writes model values into the control a microtask later. Two consequences surprise people:

- In `ngOnInit`, `NgForm.controls` is still empty, so `form.setValue(...)` or `form.controls['email']` fails there. Set the component fields instead and let the bindings carry the values.
- Right after code changes `model.email`, `loginForm.value.email` still holds the old value until change detection has run and the microtask has finished.

The rule: in a template-driven form, **your component fields are the source of truth**. Read and write them, not the `NgForm`. If you find yourself reaching into `form.controls` from TypeScript, the form wants to be a reactive form.

## Showing the API's validation errors

When a request passes the client checks but fails the server's FluentValidation, the Task API's `ValidationFilter` answers `400` with this body (shape checked by serializing the filter's anonymous object):

```json
{
  "message": "Validation Failed",
  "instance": { "value": "/api/Task", "hasValue": true },
  "traceId": "0HN...:00000001",
  "errors": [
    { "field": "Title", "errors": ["Title should be provided and cannot be empty"] },
    { "field": "DueDate", "errors": ["The Due Date must be in the future."] }
  ]
}
```

`field` is the C# property name (PascalCase), and `instance` is an object because the filter puts a `PathString` into an anonymous type. In a template-driven form, the simplest approach is to keep the messages in a signal keyed by field and show them next to each input:

```ts
protected readonly fieldErrors = signal<Record<string, string[]>>({});

private showServerErrors(err: HttpErrorResponse): void {
  const list = (err.error?.errors ?? []) as { field: string; errors: string[] }[];
  this.fieldErrors.set(Object.fromEntries(list.map((e) => [e.field, e.errors])));
}
```

```html
@for (message of fieldErrors()['Title'] ?? []; track message) {
  <p class="server-error">{{ message }}</p>
}
```

This keeps server messages outside the controls, so they do not clear when the user edits the field. Clear them yourself on the next submit. Reactive forms can put server errors **into** the controls with `setErrors`, which clears them automatically on edit; that version, with the PascalCase-to-camelCase mapping, is in [Reactive forms](../18-reactive-forms/notes.md).

## A filter bar: template-driven forms with signals

A filter bar for `GET api/Task?Status=...&Priority=...` has no submit button and no cross-field rules: a good fit. Bind each control to a signal and let a resource refetch when they change ([Topic 21](../21-resource-and-httpresource/notes.md)):

```html
<select name="status" [(ngModel)]="status">
  <option value="">Any status</option>
  <option value="Todo">To do</option>
  <option value="InProgress">In progress</option>
  <option value="Done">Done</option>
</select>
```

```ts
protected readonly status = signal('');   // '' means "no filter"
```

The option values match the API's `TaskItemStatus` enum names, which its `TaskFilterValidator` checks with `IsEnumName`.

## When template-driven forms are enough

Template-driven forms are enough when the form is small, its fields are fixed, and each rule concerns one field: login, register, contact, search and filter bars, simple settings pages. Choose [reactive forms](../18-reactive-forms/notes.md) (or [Signal Forms](../19-signal-forms/notes.md) where your version has them stable) when you need any of these:

- fields added or removed at runtime (a list of rows);
- rules that compare fields (end date after start date) or call the server;
- a typed form value instead of `any`;
- unit tests of the validation logic without rendering a template;
- reacting to value changes as a stream (debounce, `switchMap`).

There is no direct C# parallel, but the feel is close to a Razor view with `asp-for` and validation attributes: the markup declares the rules, and the framework wires them up.

## Common Mistakes

- **Forgetting `FormsModule` in `imports`.** The template fails with `NG8002: Can't bind to 'ngModel' since it isn't a known property of 'input'.`
- **`ngModel` without `name` inside a `<form>`.** Angular throws at runtime; give every control a unique `name` (or `[ngModelOptions]="{ standalone: true }"`).
- **Reusing a `name` by accident.** Two inputs with the same `name` share one control, so typing in one overwrites the other.
- **Checking `minLength` instead of `minlength`.** Template-driven error keys are lowercase; `hasError('minLength')` is always `false`.
- **Reading `form.controls` or `form.value` in `ngOnInit`.** The controls do not exist yet; work with the component fields.
- **Showing errors immediately.** Without the `touched || submitted` check, an empty form opens full of red text.
- **Disabling the submit button as the only feedback.** A disabled button explains nothing; let the user submit, then show every error with `markAllAsTouched()`.
- **Treating client validation as security.** Anyone can call `POST api/Task` with curl. The API's `ValidationFilter` must, and does, check again.

## Key Takeaways

- Template-driven forms are HTML forms plus directives: `ngModel` creates one `FormControl` per control, `NgForm` groups them by `name`.
- `[(ngModel)]` is `[ngModel]` + `(ngModelChange)`, and it works with plain fields and writable signals.
- Validation attributes (`required`, `minlength`, `pattern`, `email`, `min`, `max`) add lowercase error keys; custom rules are directives that provide `NG_VALIDATORS`.
- Show errors after `touched` or submit; the `ng-*` classes and `submitted` flag make that easy.
- The form model is created asynchronously; your component fields are the source of truth.
- Use them for small, fixed forms; move to reactive or Signal Forms for dynamic fields, cross-field or async rules, and typed values.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a template-driven form, and what do you import to use one?**
It is a form whose model Angular builds from directives in the template. Each `ngModel` creates a `FormControl`, and the `NgForm` directive on the `<form>` element groups them. You import `FormsModule` in the standalone component's `imports`. Validation comes from attribute directives such as `required` and `minlength`.

**Q2. What does `[(ngModel)]="title"` expand to?**
`[ngModel]="title" (ngModelChange)="title = $event"`: a property binding that pushes the field's value into the input, plus an event binding that writes the user's input back. If `title` is a writable signal, Angular reads it with `title()` and writes it with `title.set(...)`.

**Q3. Why must an `ngModel` inside a `<form>` have a `name`?**
`NgForm` registers each control under its `name`, and that name becomes the key in `form.value`. Without it Angular cannot register the control and throws. A control that should not be part of the form can opt out with `[ngModelOptions]="{ standalone: true }"`.

**Q4. How do you show a validation message only after the user has interacted with the field?**
Export the control (`#email="ngModel"`) and the form (`#f="ngForm"`), then show the message when `email.invalid && (email.touched || f.submitted)`. `touched` becomes true on blur, and `submitted` covers fields the user never visited.

**Q5. What CSS classes does Angular put on form controls?**
`ng-touched`/`ng-untouched`, `ng-dirty`/`ng-pristine`, and `ng-valid`/`ng-invalid`/`ng-pending`; the form also gets `ng-submitted` after a submit. A typical rule is `input.ng-invalid.ng-touched { border-color: red; }`, together with a text message.

**Q6. Why do you not see the browser's validation bubbles in an Angular form?**
Angular adds `novalidate` to every form it manages, so the browser skips its built-in validation and Angular's validator directives run instead. Add `ngNativeValidate` to the form to get the browser behaviour back.

### Mid-level (2–4 years)

**Q7. In `ngOnInit`, `this.form.controls['email']` is `undefined`. Why?**
Template-driven forms are asynchronous. The `ngModel` directives create and register their controls while the view is being created, after `ngOnInit` has run, and values are written into them a microtask later. Set initial values through the bound component fields, or switch to a reactive form if you need the controls in code.

**Q8. How do you write a custom validator for a template-driven form?**
Write the rule as a `ValidatorFn` (`(control) => ValidationErrors | null`), then wrap it in a directive that implements `Validator` and provides itself with `{ provide: NG_VALIDATORS, useExisting: MyDirective, multi: true }`. Use the directive as an attribute on the input. Keeping the rule in a function lets reactive forms reuse it without the directive.

**Q9. The API returns validation errors for fields that passed client validation. How do you show them in a template-driven form?**
Read the error list from the `HttpErrorResponse` body, turn it into a map of field name to messages, keep it in a signal, and render each field's messages next to that field. Clear the map on the next submit. For the Task API, the body's `errors` array holds `{ field, errors }` items with PascalCase field names. Messages that do not belong to one field go into a form-level alert.

**Q10. When would you choose a reactive form over a template-driven one?**
When fields are added at runtime, when rules compare several fields or call the server, when you want a typed value instead of `any`, when you need to test validation without the DOM, or when you want to treat value changes as an Observable. For a login form or a filter bar, template-driven is simpler and fine.

**Q11. What is the difference between `NgForm.reset()` and `NgForm.resetForm()`?**
Both reset the controls' values and their touched and dirty flags. `resetForm()` also sets `submitted` back to `false`, so error messages gated on `f.submitted` disappear. After a successful "create another" flow, use `resetForm()`, optionally with new initial values.

**Q12. What does `updateOn: 'blur'` change, and when is it useful?**
It delays updating the model and running validators until the control loses focus, instead of on every keystroke. Use it for expensive or async validation, or where intermediate values cause noise. It also delays the model value, so anything bound to the field updates later too.

### Senior (5+ years)

**Q13. Your team is starting a large admin app. Would you standardise on template-driven forms, reactive forms or Signal Forms?**
Template-driven forms are quick to write but weak at scale: the value is `any`, cross-field and async rules need directive boilerplate, and logic in the template is hard to unit test. Reactive forms are typed, testable and mature, at the price of more code. Signal Forms move the model into a signal with a typed schema, which fits a signal-based app well; they were experimental when introduced, so the choice depends on their status in your Angular version and on your libraries' support. Recommendation: one default for the whole codebase: reactive forms, or Signal Forms if they are stable in your version and the team accepts a newer API. Allow template-driven forms for trivial forms such as search and login only.

**Q14. The client and server validation rules drift apart: the client allows 300-character titles, the server rejects them. How do you keep them aligned?**
The server's FluentValidation rules are the source of truth; the client copy only exists for fast feedback. Options: put the limits in shared constants generated from the API's OpenAPI document ([OpenAPI-generated clients](../26-openapi-generated-clients/notes.md)); or keep the client rules minimal and rely on mapping server errors onto fields so that any drift still shows a clear message next to the right field. Add an end-to-end test for the limits that matter. Recommendation: copy only cheap, stable rules (required, maximum lengths), always render server errors per field, and treat a mismatch as a bug with a test.

**Q15. Users report that saving a form sometimes creates two tasks. The form is template-driven. How do you debug and prevent it?**
Look at the network tab first: two `POST api/Task` requests mean two submits. Common causes: both `(click)` on the button and `(ngSubmit)` on the form calling the save method; a double click while the first request is in flight; or a retry interceptor retrying a non-idempotent POST. Handle submit in one place (`ngSubmit`), ignore submits while a `submitting` signal is true (disabling the button during the request is fine as long as it is re-enabled on error), never retry POST automatically, and for critical operations add an idempotency key the server checks. Recommendation: one submit handler, an in-flight guard, and server-side idempotency for anything that creates data.

**Q16. A 60-field template-driven form feels slow when typing. What do you check?**
Each keystroke updates the model, re-runs that control's validators and marks the view for checking. Slowness usually comes from expensive work in the template that runs on every check (method calls that filter large lists, impure pipes), from validators that do heavy work per keystroke, or from a parent component re-rendering a large tree. Profile with Angular DevTools and the browser's Performance panel. Fixes: move derived values into `computed` signals, use `updateOn: 'blur'` for expensive validators, split the form into child components so less of the tree is checked, and consider a reactive form for that size. Recommendation: measure first, then remove per-keystroke work from the template before rewriting the form.

> **Note:** Related questions answered elsewhere: [Reactive forms](../18-reactive-forms/notes.md) (typed forms, async and cross-field validators, `ControlValueAccessor`), [Signal Forms](../19-signal-forms/notes.md) (the signal-based API), [HTML Forms](../../../Phase3-FrontEnd/01-html/07-forms/notes.md) (native form behaviour and error-message timing), [Accessibility](../29-accessibility/notes.md) (accessible error messages).

## References

- [Angular: Forms overview](https://angular.dev/guide/forms)
- [Angular: Building a template-driven form](https://angular.dev/guide/forms/template-driven-forms)
- [Angular: Validating form input](https://angular.dev/guide/forms/form-validation)
- [Angular API: `NgModel`](https://angular.dev/api/forms/NgModel)
- [Angular API: `NgForm`](https://angular.dev/api/forms/NgForm)
- [MDN: Client-side form validation](https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Forms/Form_validation)
- [FluentValidation documentation](https://docs.fluentvalidation.net/en/latest/)
- [HTML Forms](../../../Phase3-FrontEnd/01-html/07-forms/notes.md) and [Input types and validation](../../../Phase3-FrontEnd/01-html/08-input-types-and-validation/notes.md) (Phase 3)
