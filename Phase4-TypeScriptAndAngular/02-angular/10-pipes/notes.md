# Pipes

> Angular · Topic 10 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **pipe** transforms a value for display in a template: `{{ task.dueDate | date: 'mediumDate' }}`. Pipes exist for two reasons. Formatting logic (dates, money, labels) is written once in a small class instead of in every component, and Angular can skip re-running a **pure** pipe when its input has not changed, which makes pipes cheaper than calling a formatting method from the template. This note covers the built-in pipes, pipe syntax and its operator precedence, pure versus impure pipes and their performance cost, writing custom pipes, and registering locale data, compared with .NET format strings such as `ToString("C")`.

## Using pipes

```ts
import { Component, signal } from '@angular/core';
import { CurrencyPipe, DatePipe, UpperCasePipe } from '@angular/common';

@Component({
  selector: 'app-task-summary',
  imports: [DatePipe, CurrencyPipe, UpperCasePipe],
  template: `
    <p>Due: {{ dueDate() | date }}</p>                              <!-- Mar 5, 2026 -->
    <p>Due: {{ dueDate() | date: 'EEEE, MMM d' }}</p>               <!-- Thursday, Mar 5 -->
    <p>Budget: {{ budget() | currency: 'EUR' }}</p>                  <!-- €1,234.50 -->
    <p>{{ dueDate() | date: 'longDate' | uppercase }}</p>           <!-- MARCH 5, 2026 -->
  `,
})
export class TaskSummary {
  protected readonly dueDate = signal('2026-03-05T14:30:00Z');   // the Task API's DueDate (DateTimeOffset) arrives as an ISO string
  protected readonly budget = signal(1234.5);
}
```

- **Arguments** follow a colon, one colon per argument: `date: 'short' : 'UTC'`.
- **Chaining** applies pipes left to right.
- **Imports:** a pipe class must be in the component's `imports`. The built-in ones come from `@angular/common`.
- **`null` and `undefined`** pass through: the formatting pipes return `null`, which renders as an empty string, so `{{ task.dueDate | date }}` is safe while the data loads.
- The outputs in this note use the default `en-US` locale; the time zone used for dates is the browser's unless you pass one.

### Operator precedence

The pipe operator binds more loosely than arithmetic, comparison, `&&`, `||` and `??`, but more tightly than the conditional operator:

```html
{{ firstName + ' ' + lastName | uppercase }}            <!-- the whole string is uppercased -->

<!-- ❌ parsed as isAdmin ? 'Access granted' : ('Access denied' | uppercase) -->
{{ isAdmin ? 'Access granted' : 'Access denied' | uppercase }}

<!-- ✅ -->
{{ (isAdmin ? 'Access granted' : 'Access denied') | uppercase }}
```

When in doubt, add parentheses.

## Built-in pipes

| Pipe | Class | Example | Output (`en-US`) |
| --- | --- | --- | --- |
| `date` | `DatePipe` | `d \| date` | `Mar 5, 2026` (default format `mediumDate`) |
| | | `d \| date: 'shortDate'` | `3/5/26` |
| | | `d \| date: 'yyyy-MM-dd'` | `2026-03-05` |
| `currency` | `CurrencyPipe` | `1234.5 \| currency` | `$1,234.50` |
| | | `1234.5 \| currency: 'INR' : 'code'` | `INR1,234.50` |
| | | `1234.5 \| currency: 'USD' : 'symbol' : '1.0-0'` | `$1,235` |
| `number` | `DecimalPipe` | `1234.5678 \| number` | `1,234.568` |
| | | `3.14159 \| number: '1.2-2'` | `3.14` |
| `percent` | `PercentPipe` | `0.256 \| percent: '1.1-1'` | `25.6%` |
| `uppercase`, `lowercase`, `titlecase` | `UpperCasePipe`, ... | `'fix the LOGIN bug' \| titlecase` | `Fix The Login Bug` |
| `slice` | `SlicePipe` | `[1, 2, 3, 4] \| slice: 1 : 3` | `[2, 3]` |
| `json` | `JsonPipe` | `task \| json` | Indented JSON, for debugging |
| `keyvalue` | `KeyValuePipe` | `@for (e of obj \| keyvalue; track e.key)` | `{ key, value }` pairs, sorted by key |
| `async` | `AsyncPipe` | `tasks$ \| async` | The latest value of an Observable or Promise ([Topic 12](../12-rxjs-fundamentals/notes.md)) |
| `i18nPlural`, `i18nSelect` | | `count \| i18nPlural: map` | A string chosen by count or key |

The number format string, called `digitsInfo`, is `{minIntegerDigits}.{minFractionDigits}-{maxFractionDigits}`: `'1.2-2'` means at least one integer digit and exactly two decimals, and `'3.1-1'` turns `5` into `005.0`. `currency` takes `currencyCode : display : digitsInfo : locale`, where `display` is `'symbol'` (default), `'symbol-narrow'`, `'code'`, or any string.

> **Note:** Recent locale data puts a narrow no-break space (U+202F), not a normal space, before `AM`/`PM`: `{{ d | date: 'shortTime' }}` renders `2:30 PM` with that character. Tests that compare formatted times with a string typed on a keyboard fail for this reason.

## Pure and impure pipes

By default a pipe is **pure**. Angular calls its `transform()` only when the input value or one of the arguments changes since the last check: primitives are compared by value, objects, arrays and dates by reference. Otherwise it reuses the previous result. This is what makes `{{ task.dueDate | date }}` in a 500-row table cheap: on each change detection pass Angular compares 500 strings and formats nothing.

Reference comparison has the usual consequence:

```ts
@Pipe({ name: 'openOnly' })
export class OpenOnlyPipe implements PipeTransform {
  transform(tasks: TaskItem[]): TaskItem[] {
    return tasks.filter((t) => t.status !== 'Done');
  }
}
```

```ts
// ❌ Mutates the array: same reference, so `tasks | openOnly` is not re-run and the list is stale
this.tasks.push(newTask);

// ✅ A new array: the pipe re-runs
this.tasks = [...this.tasks, newTask];
```

An **impure** pipe (`pure: false`) runs on **every** change detection pass of the view that uses it, for every place it is used:

```ts
@Pipe({ name: 'joinNamesImpure', pure: false })
export class JoinNamesImpurePipe implements PipeTransform {
  transform(names: string[]): string {
    return names.join();
  }
}
```

| | Pure (default) | Impure (`pure: false`) |
| --- | --- | --- |
| Runs | When an input or argument changes (by value or reference) | On every change detection pass |
| Sees in-place mutations | No | Yes |
| Cost in a list of N rows | Almost nothing when data is unchanged | N calls per pass, on every click, keystroke or timer |
| Built-in examples | `date`, `currency`, `number`, `percent`, `uppercase` | `async`, `json`, `keyvalue`, `slice` |

`async` must be impure because the value arrives from outside the template; `json`, `keyvalue` and `slice` are impure so they see mutations of the object they receive. Use impure pipes sparingly, never put an expensive one in a large `@for`, and prefer immutable data plus a pure pipe.

### Pipe, method call or `computed`?

```html
<!-- ❌ Runs on every change detection pass for every row -->
<td>{{ formatDue(task.dueDate) }}</td>

<!-- ✅ Pure pipe: re-runs only when task.dueDate changes -->
<td>{{ task.dueDate | dueLabel }}</td>
```

A `computed` signal is also memoized ([Topic 6](../06-signals/notes.md)). Use `computed` for data a component derives (filtered lists, totals), and pure pipes for formatting reused across many templates.

## Custom pipes

A pipe is a class with `@Pipe({ name })` and a `transform(value, ...args)` method; implementing `PipeTransform` gets the method signature checked. Pipes are standalone, so they are added to `imports` like components.

```ts
import { Pipe, PipeTransform } from '@angular/core';

export type TaskStatus = 'Todo' | 'InProgress' | 'Done';   // the Task API's TaskItemStatus

const STATUS_LABELS: Record<TaskStatus, string> = {
  Todo: 'To do',
  InProgress: 'In progress',
  Done: 'Done',
};

@Pipe({ name: 'statusLabel' })
export class StatusLabelPipe implements PipeTransform {
  transform(status: TaskStatus): string {
    return STATUS_LABELS[status];
  }
}

@Pipe({ name: 'truncate' })
export class TruncatePipe implements PipeTransform {
  transform(value: string | null | undefined, max = 40): string {
    if (!value) return '';
    return value.length <= max ? value : value.slice(0, max - 1) + '…';
  }
}
```

```html
{{ task.status | statusLabel }}                                       <!-- In progress -->
{{ 'Investigate intermittent login failures' | truncate: 20 }}        <!-- Investigate intermi… -->
```

Conventions from the Angular guide: the `name` is camelCase without hyphens, the class name is the PascalCase name plus `Pipe`, and the logic is best kept in a plain function that the pipe calls, so services can use the same function without injecting a pipe. For the built-in formats in TypeScript code, call the functions the pipes use, `formatDate`, `formatNumber`, `formatCurrency` and `formatPercent` from `@angular/common`, passing the locale from `inject(LOCALE_ID)`.

A pipe can use `inject()` like any other class, which is how the built-in pipes read `LOCALE_ID`.

## Locale data

`date`, `currency`, `number` and `percent` format according to the `LOCALE_ID` token. Angular ships with `en-US` only. Other locales need their data **registered** and `LOCALE_ID` **provided**:

```ts
// app.config.ts
import { ApplicationConfig, DEFAULT_CURRENCY_CODE, LOCALE_ID } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';

registerLocaleData(localeFr);

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: LOCALE_ID, useValue: 'fr' },
    { provide: DEFAULT_CURRENCY_CODE, useValue: 'EUR' },
  ],
};
```

| Template | `en-US` | `fr` | `en-IN` |
| --- | --- | --- | --- |
| `{{ d \| date }}` | `Mar 5, 2026` | `5 mars 2026` | |
| `{{ 1234.5678 \| number }}` | `1,234.568` | `1 234,568` | |
| `{{ 1234567.5 \| currency: 'INR' }}` | | | `₹12,34,567.50` |

Things to know:

- A side-effect import, `import '@angular/common/locales/global/fr';` in `main.ts`, registers the data too.
- Without the data, the pipe throws: `NG02100: InvalidPipeArgument: 'NG0701: Missing locale data for the locale "fr".' for pipe 'DatePipe'`.
- `currency` does **not** take the currency from the locale. It defaults to `USD` unless you provide `DEFAULT_CURRENCY_CODE` or pass a code.
- A single call can use another locale as its last argument: `{{ amount | currency: 'EUR' : 'symbol' : '1.2-2' : 'fr' }}` (that locale must be registered too).
- `DATE_PIPE_DEFAULT_OPTIONS` sets the default `dateFormat` and `timezone` for every `date` pipe: `{ provide: DATE_PIPE_DEFAULT_OPTIONS, useValue: { dateFormat: 'shortDate', timezone: '+0000' } }`.
- `LOCALE_ID` is fixed when the app starts. With `@angular/localize`, `ng build --localize` builds one bundle per locale and includes the data automatically; switching language at runtime is a different approach ([Topic 30](../30-internationalization/notes.md)).

## Pipes versus .NET format strings

| .NET | Angular |
| --- | --- |
| `dueDate.ToString("d")` (short date pattern) | `dueDate \| date: 'shortDate'` |
| `dueDate.ToString("D")` (long date pattern) | `dueDate \| date: 'fullDate'` |
| `dueDate.ToString("yyyy-MM-dd HH:mm")` | `dueDate \| date: 'yyyy-MM-dd HH:mm'` |
| `dddd` (day name), `tt` (AM/PM) | `EEEE`, `a` |
| `amount.ToString("C")` | `amount \| currency` |
| `amount.ToString("N2")` | `amount \| number: '1.2-2'` |
| `ratio.ToString("P1")` | `ratio \| percent: '1.1-1'` |
| `CultureInfo.CurrentCulture` | `LOCALE_ID` (fixed at startup) |
| `ToString("C", new CultureInfo("fr-FR"))` | `amount \| currency: 'EUR' : 'symbol' : undefined : 'fr'` |
| `IFormattable`, a custom formatter | A custom pipe |

Three differences catch .NET developers. A single letter such as `"d"` is a *standard* format in .NET (the short date pattern) but in Angular `d` is just the day of the month. `ToString("C")` takes the currency symbol from the culture, while the `currency` pipe uses `DEFAULT_CURRENCY_CODE` (`USD` unless configured). And .NET carries every culture's data in the runtime, while Angular apps must register each locale they use.

## Common Mistakes

- **Mutating an array or object passed to a pure pipe** and expecting the output to change. Replace it.
- **Making a pipe impure to "fix" mutation**, then using it in a long list. Fix the data flow instead.
- **Calling formatting methods from the template** (`{{ format(x) }}`), which run on every check, instead of a pure pipe or `computed`.
- **Forgetting the pipe in the component's `imports`**: `NG8004: No pipe found with name 'date'`.
- **Missing parentheses** around a conditional expression before a pipe.
- **Using a locale without registering its data**, which throws `NG0701` at runtime, not at build time.
- **Assuming `currency` follows the locale's currency.** Provide `DEFAULT_CURRENCY_CODE` or pass the code.
- **Time-dependent output in a pure pipe** (for example "due today" computed from `new Date()` inside `transform`). The result is cached until the input changes; pass the current time as an argument instead.
- **Comparing formatted times with plain strings in tests**, which fails on the narrow no-break space.

## Key Takeaways

- A pipe formats a value in a template; arguments follow colons, pipes chain left to right, and the pipe operator binds tighter than `?:` but looser than `??`.
- Pure pipes (the default) re-run only when an input changes by value or reference, which makes them cheap in large lists; impure pipes run on every change detection pass.
- The built-in impure pipes are `async`, `json`, `keyvalue` and `slice`.
- Custom pipes are small standalone classes with `transform()`; keep the logic in a plain function and use `formatDate` and friends in TypeScript code.
- `date`, `number`, `currency` and `percent` use `LOCALE_ID`; register locale data for anything except `en-US`, and set `DEFAULT_CURRENCY_CODE`.
- Angular's format strings resemble .NET's custom formats, but single-letter .NET standard formats and culture-driven currency do not carry over.

## Interview Questions

### Junior (0–1 year)

**Q1. What is a pipe, and how do you pass arguments and chain pipes?**
A pipe transforms a value for display in a template, for example `{{ total | currency }}`. Arguments follow colons (`{{ d | date: 'short' : 'UTC' }}`), and several pipes run left to right (`{{ d | date: 'longDate' | uppercase }}`). The pipe class must be in the component's `imports`.

**Q2. Name some built-in pipes and what they do.**
`date` formats dates, `currency`, `number` (`DecimalPipe`) and `percent` format numbers by locale, `uppercase`, `lowercase` and `titlecase` change case, `slice` takes part of an array or string, `json` prints an object for debugging, `keyvalue` turns an object or `Map` into key/value pairs, and `async` unwraps an Observable or Promise.

**Q3. What does `'1.2-2'` mean in `{{ value | number: '1.2-2' }}`?**
It is `digitsInfo`: at least 1 integer digit, at least 2 and at most 2 fraction digits. So `3.14159` becomes `3.14` and `5` becomes `5.00`. The same string is the third argument of `currency` and the first of `percent`.

**Q4. How do you create a custom pipe?**
Write a class decorated with `@Pipe({ name: 'myPipe' })` that implements `PipeTransform`, with a `transform(value, ...args)` method returning the display value. Import the class into the components that use it and write `{{ value | myPipe: arg }}`. Keep the logic in a plain function so it can be tested and reused outside templates.

**Q5. Why is a pure pipe better than calling a method in the template?**
A method in an interpolation runs on every change detection pass, for every row it appears in. A pure pipe runs only when its input or arguments change, and otherwise Angular reuses the last result. For formatting in lists, that is the difference between doing the work once and doing it after every click.

### Mid-level (2–4 years)

**Q6. What is the difference between pure and impure pipes, and when would you write an impure one?**
A pure pipe is re-run only when its input or arguments change, compared by value for primitives and by reference for objects and arrays. An impure pipe (`pure: false`) runs on every change detection pass. Write an impure pipe only when the output depends on something the inputs cannot express, as with `async`, whose value arrives from a subscription. For mutable data, change the data flow to immutable updates instead.

**Q7. Your pure `filter` pipe does not update when you add an item to the list. Why, and how do you fix it?**
The code pushed into the existing array, so the reference did not change and Angular reused the cached result. Replace the array (`list = [...list, item]` or `signal.update(...)`) so the pipe sees a new reference. Making the pipe impure would also "work", but would re-filter the list on every change detection pass.

**Q8. Why are `json`, `keyvalue` and `slice` impure?**
They receive objects or arrays and must reflect changes made inside them. `json` is a debugging aid that should show the object's current state, and `keyvalue` and `slice` would show stale entries if they only re-ran on a new reference. The cost is that they run on every check, so avoid `keyvalue` over large objects inside big lists.

**Q9. How do you make an Angular app format dates and numbers for French users?**
Register the locale data (`registerLocaleData(localeFr)` with `import localeFr from '@angular/common/locales/fr'`, or the side-effect import from `@angular/common/locales/global/fr`) and provide `{ provide: LOCALE_ID, useValue: 'fr' }`. Provide `DEFAULT_CURRENCY_CODE` too, because `currency` defaults to `USD`. With `@angular/localize`, `ng build --localize` includes the data and sets `LOCALE_ID` per locale build.

**Q10. How do you format a number or date in TypeScript code without injecting a pipe?**
Use the functions the pipes are built on, from `@angular/common`: `formatDate(value, format, locale)`, `formatNumber`, `formatCurrency` and `formatPercent`, with the locale from `inject(LOCALE_ID)`. Injecting pipe classes into services works but is discouraged; for your own pipes, put the logic in an exported function and call it directly.

**Q11. How does pipe precedence interact with `?:` and `??`?**
A pipe binds more loosely than `??`, arithmetic and logical operators, so `a ?? b | uppercase` uppercases the result of `a ?? b`. It binds more tightly than the conditional operator, so `cond ? x : y | uppercase` only uppercases `y`. Parenthesize the conditional: `(cond ? x : y) | uppercase`.

### Senior (5+ years)

**Q12. A table of 2,000 rows becomes sluggish when users type in a search box. Profiling shows a custom pipe running millions of times. How do you diagnose and fix it?**
Millions of calls mean the pipe is re-evaluated on every change detection pass for every row: it is impure, or the arguments are new objects on each pass (an object literal or a method call as argument), which defeats the reference check. Check the `@Pipe` metadata for `pure: false`, look for arguments like `| format: { style: x }`, and confirm with Angular DevTools' profiler. Fix by making the pipe pure, passing primitive or memoized arguments (a `computed` holding the options object), moving list-level work (filtering, sorting) out of pipes into a `computed`, and debouncing the search input. Recommendation: pure pipes with primitive arguments for per-row formatting, and list transformations in signals, never in an impure pipe inside `@for`.

**Q13. An app must support English, French and German users, and some users switch language without reloading. How do you design formatting, and what are the trade-offs?**
`LOCALE_ID` is fixed when the app boots, so the built-in pipes cannot change locale on the fly. Option one: `@angular/localize` builds one bundle per locale, with the locale data and `LOCALE_ID` set at build time; it is fast and simple, but switching language means loading another build (a reload). Option two: a runtime translation library plus a locale signal, with all needed locale data registered up front and the locale passed explicitly to pipes or `formatDate`-style functions, or wrapped in custom pipes that read the locale signal; this allows live switching but adds bundle size and makes those pipes depend on state they cannot see unless the locale is an argument. Recommendation: per-locale builds when a reload on language change is acceptable, which keeps pure pipes pure; runtime switching only when the product requires it, with the locale passed as a pipe argument so pure pipes still re-run when it changes ([Topic 30](../30-internationalization/notes.md)).

**Q14. Formatted values differ between the server-rendered HTML and the browser, causing hydration mismatches and failing snapshot tests. What causes this, and how do you make formatting deterministic?**
The usual causes are time zones (the server renders dates in its own zone, the browser in the user's), locale data or `LOCALE_ID` differing between environments, and changes in the CLDR data between Angular versions, such as the narrow no-break space before `AM`/`PM`. Make the inputs explicit: store and transfer dates as ISO strings in UTC, set `DATE_PIPE_DEFAULT_OPTIONS` (or pass the time zone) so server and browser use the same zone for server-rendered output, provide the same `LOCALE_ID` everywhere, and pin the locale in tests. In tests, assert on the meaning (a parsed date, or `formatDate` output with fixed arguments) rather than on hand-typed strings. Recommendation: explicit time zone and locale configuration in one provider function used by both server and browser builds, and tests that build expected strings with the same formatting functions.

> **Note:** Related questions answered elsewhere: [RxJS fundamentals](../12-rxjs-fundamentals/notes.md) (the `async` pipe and subscriptions), [Internationalization](../30-internationalization/notes.md) (`@angular/localize`, runtime translation, right-to-left), [Unit and component testing](../32-unit-and-component-testing/notes.md) (testing pipes), [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) (how often templates are checked).

## References

- [Angular: Pipes overview](https://angular.dev/guide/templates/pipes)
- [Angular: Format data based on locale](https://angular.dev/guide/i18n/format-data-locale)
- [Angular: Refer to locales by ID](https://angular.dev/guide/i18n/locale-id)
- [Angular: Import global variants of the locale data](https://angular.dev/guide/i18n/import-global-variants)
- [Angular API: DatePipe](https://angular.dev/api/common/DatePipe)
- [Angular API: CurrencyPipe](https://angular.dev/api/common/CurrencyPipe)
- [Angular API: DecimalPipe](https://angular.dev/api/common/DecimalPipe)
- [Angular API: registerLocaleData](https://angular.dev/api/common/registerLocaleData)
- [Microsoft Learn: Standard numeric format strings](https://learn.microsoft.com/en-us/dotnet/standard/base-types/standard-numeric-format-strings)
- [Microsoft Learn: Custom date and time format strings](https://learn.microsoft.com/en-us/dotnet/standard/base-types/custom-date-and-time-format-strings)
