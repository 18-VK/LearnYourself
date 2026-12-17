# Linting, Formatting and Strict Templates

> Angular · Topic 34 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Three tools check an Angular codebase before it runs, and each catches a different kind of problem. The **Angular compiler** type-checks TypeScript and templates: with strict template checking, a typo in a template or a possibly `undefined` value bound to a required input fails the build. **ESLint** with **angular-eslint** finds code that compiles but is likely wrong or against team conventions: a floating Promise, a `*ngIf` that should be `@if`, an image without `alt`. **Prettier** formats code, so reviews are about behaviour, not about spaces and quotes. This note covers each one, how they fit together in the editor, on commit and in CI, and how they map onto Roslyn analyzers, nullable reference types and `TreatWarningsAsErrors` in .NET.

## Who checks what

| Tool | Checks | Example it catches | .NET equivalent |
| --- | --- | --- | --- |
| TypeScript compiler (`strict` family) | Types in `.ts` files | Calling a method on a possibly `undefined` value | C# compiler with `<Nullable>enable</Nullable>` |
| Angular compiler (`strictTemplates`) | Types in templates and bindings | `{{ task.titel }}`, a `string \| undefined` bound to a `string` input | Razor views compiled at build time |
| Extended diagnostics | Template patterns that compile but are almost certainly bugs | `([ngModel])` instead of `[(ngModel)]`, a signal interpolated without `()` | Compiler warnings |
| ESLint + angular-eslint | Code quality and conventions | A floating Promise, a selector without the `app` prefix, missing `alt` | Roslyn analyzers (CAxxxx, IDExxxx) |
| Prettier | Formatting only | Quotes, line width, indentation | `dotnet format` whitespace and style |

The compiler runs in `ng build`, `ng serve` and `ng test`, so type errors in templates stop all of them. ESLint and Prettier run separately: in the editor, on commit and in CI.

## Strict template type checking

The compiler type-checks templates by turning each one into TypeScript code behind the scenes. How thoroughly depends on `strictTemplates` in the `angularCompilerOptions` of `tsconfig.json`:

- **Strict mode** (`strictTemplates` true) checks everything inside `@if`, `@for` and other embedded views, checks that every binding is assignable to its `input()`, honours `strictNullChecks` in bindings, and infers the types of pipes, template reference variables and `$event`.
- **Basic mode** (`strictTemplates: false`) checks only top-level expressions. It doesn't check embedded views or whether a value is assignable to an input, and many types end up as `any`.

Recent Angular versions use strict mode by default, and only write `"strictTemplates": false` for projects created with `ng new --strict=false`. Older CLI versions wrote `"strictTemplates": true` into new projects (`--strict` has been the default for a long time). Either way, check your `tsconfig.json`: an old project may still run in basic mode, or use the deprecated `fullTemplateTypeCheck` flag, which recent versions removed.

```ts
// task-list.ts
import { Component, input } from '@angular/core';
import { TaskCard } from './task-card';   // TaskCard has title = input.required<string>()

interface TaskResponse { id: string; title: string; description?: string; }

@Component({
  selector: 'app-task-list',
  imports: [TaskCard],
  template: `
    @for (task of tasks(); track task.id) {
      <app-task-card [title]="task.titel" />
      <!-- error: Property 'titel' does not exist on type 'TaskResponse'. Did you mean 'title'? -->

      <app-task-card [title]="task.description" />
      <!-- error: Type 'string | undefined' is not assignable to type 'string'. -->
    }
    <p>Selected: {{ selected().title }}</p>
    <!-- error: Object is possibly 'undefined'. -->
  `,
})
export class TaskList {
  readonly tasks = input.required<TaskResponse[]>();
  readonly selected = input<TaskResponse>();       // undefined until the parent sets it
}
```

In basic mode the first two lines compile, because they are inside `@for`, and the bugs show up at runtime as an empty title. The fixes are ordinary TypeScript thinking:

| Problem | Fix |
| --- | --- |
| Value may be `undefined` | Narrow it: `@if (selected(); as task) { {{ task.title }} }`, or use `selected()?.title` |
| Optional value bound to a required input | Provide a fallback (`task.description ?? ''`) or make the input accept `undefined` |
| You know better than the compiler | Non-null assertion `{{ selected()!.title }}`, after checking that it really can't be `undefined` |
| A library's typings are wrong | `$any(value)` for that one expression, with a comment, or turn off one strictness flag (below) |

`$any()` is a template-only cast to `any` that switches off checking for one expression. Treat it like `!` and `as any` in TypeScript or `#pragma warning disable` in C#: a reviewed exception, not a habit.

### Strictness flags and other compiler options

`strictTemplates` is an umbrella. Each of the flags below follows its value but can be set separately, which helps when one check is impossible to satisfy (usually a third-party library):

| Option | What it controls |
| --- | --- |
| `strictInputTypes` | Whether a binding must be assignable to the input's type |
| `strictNullInputTypes` | Whether `strictNullChecks` applies to input bindings; turning it off helps with libraries built without `strictNullChecks` |
| `strictAttributeTypes` | Whether plain attributes (`disabled="true"`, a string) are checked against the input type |
| `strictSafeNavigationTypes` | Whether `user?.name` gets the correct type instead of `any` |
| `strictDomLocalRefTypes` | Whether `#ref` on a DOM element gets the element's type |
| `strictOutputEventTypes`, `strictDomEventTypes` | Whether `$event` is typed for outputs and DOM events |
| `strictContextGenerics`, `strictLiteralTypes` | Generic components and object or array literals in templates |

Independent of `strictTemplates`:

| Option | What it does |
| --- | --- |
| `strictInputAccessModifiers` | Honours `private`, `protected` and `readonly` when a template binds to an input |
| `strictInjectionParameters` | Reports an error, not a warning, when a constructor parameter's injection token can't be determined |
| `strictStandalone` | Reports an error if a component, directive or pipe is not standalone |
| `typeCheckHostBindings` | Type-checks `host: {...}` bindings and `@HostBinding`/`@HostListener` (on by default in recent versions) |
| `strictUnclaimedEventNames` | In recent versions: reports event bindings that match neither an output nor a known DOM event, usually a misspelled output (off by default) |

```json
{
  "compilerOptions": {
    "noImplicitOverride": true,
    "noPropertyAccessFromIndexSignature": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true
  },
  "angularCompilerOptions": {
    "strictInjectionParameters": true,
    "strictInputAccessModifiers": true,
    "strictTemplates": true,
    "extendedDiagnostics": {
      "defaultCategory": "error"
    }
  }
}
```

The `compilerOptions` above are TypeScript's extra checks that `ng new --strict` adds; `strict` itself is in older templates as `"strict": true`, and newer TypeScript versions turn it on by default ([tsconfig and strict mode](../../01-typescript/16-tsconfig-and-strict-mode/notes.md)).

### Extended diagnostics

Extended diagnostics are extra compiler checks for template code that is valid but almost certainly a mistake. They run only when `strictTemplates` is enabled, and are warnings by default:

| Code | Name | Catches |
| --- | --- | --- |
| NG8101 | `invalidBananaInBox` | `([ngModel])="x"` instead of `[(ngModel)]="x"` |
| NG8102 | `nullishCoalescingNotNullable` | `??` on a value that can't be `null` or `undefined` |
| NG8107 | `optionalChainNotNullable` | `?.` on a value that can't be `null` or `undefined` |
| NG8109 | `interpolatedSignalNotInvoked` | `{{ count }}` where `count` is a signal and should be `{{ count() }}` |
| NG8111 | `uninvokedFunctionInEventBinding` | `(click)="save"` instead of `(click)="save()"` |
| NG8113 | `unusedStandaloneImports` | A component in `imports` that the template never uses |
| NG8114 | `unparenthesizedNullishCoalescing` | Mixing `??` with `&&` or `\|\|` without parentheses |

Configure them under `angularCompilerOptions.extendedDiagnostics`: `checks` sets a category per check (`"warning"`, `"error"` or `"suppress"`), and `defaultCategory` applies to every check not listed. `"defaultCategory": "error"` is the template equivalent of `TreatWarningsAsErrors`; new checks added in a future Angular version then fail the build until you fix or suppress them, which is usually what you want.

## ESLint with angular-eslint

The Angular CLI doesn't include a linter. `ng lint` in a project without a lint target offers to add one, which runs `ng add angular-eslint`:

```bash
ng add angular-eslint                                        # or: ng lint, and accept the prompt
ng add angular-eslint --tseslint-preset=strictTypeChecked    # stricter typescript-eslint preset with typed linting
ng lint                                                      # lint every project
ng lint --fix                                                # apply automatic fixes
ng lint --max-warnings=0                                     # fail on warnings too (CI)
```

It installs ESLint, typescript-eslint and angular-eslint, adds a `lint` target to `angular.json`, and writes a flat config file (`eslint.config.js`). Recent versions generate this shape:

```js
// eslint.config.js
// @ts-check
const eslint = require("@eslint/js");
const { defineConfig } = require("eslint/config");
const tseslint = require("typescript-eslint");
const angular = require("angular-eslint");

module.exports = defineConfig([
  {
    files: ["**/*.ts"],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,   // also lint inline `template:` strings with the HTML rules
    rules: {
      "@angular-eslint/directive-selector": ["error", { type: "attribute", prefix: "app", style: "camelCase" }],
      "@angular-eslint/component-selector": ["error", { type: "element", prefix: "app", style: "kebab-case" }],
    },
  },
  {
    files: ["**/*.html"],
    extends: [
      angular.configs.templateRecommended,
      angular.configs.templateAccessibility,
    ],
    rules: {},
  },
]);
```

Projects set up with older versions have the same blocks wrapped in `tseslint.config(...)` with spread arrays (`...tseslint.configs.recommended`); both forms work. The old `.eslintrc.json` format is gone from current ESLint, so very old projects need migrating to the flat config.

| Config | Examples of rules it turns on |
| --- | --- |
| `angular.configs.tsRecommended` | `prefer-standalone`, `prefer-inject`, `no-input-rename`, `no-output-native` (no output named like a DOM event, such as `click`), `contextual-lifecycle`, `use-lifecycle-interface` |
| `angular.configs.templateRecommended` | `banana-in-box`, `eqeqeq` (`===` in templates), `no-negated-async`, `prefer-control-flow` (`@if` instead of `*ngIf`) |
| `angular.configs.templateAccessibility` | `alt-text`, `label-has-associated-control`, `click-events-have-key-events`, `interactive-supports-focus`, `valid-aria`, `role-has-required-aria`, `no-autofocus`, `table-scope` |

Other angular-eslint rules are opt-in, for example `@angular-eslint/template/button-has-type`, `prefer-ngsrc` (use `NgOptimizedImage`), `no-call-expression` (no function calls in templates), `@angular-eslint/prefer-output-readonly` and `no-uncalled-signals`. Check the rule list of the version you have installed before adding them.

### Typed linting

The default presets lint each file on its own syntax. **Typed linting** gives rules access to TypeScript's type information, which enables the most valuable rules for async-heavy Angular code:

```js
// eslint.config.js, the TypeScript block
{
  files: ["**/*.ts"],
  languageOptions: { parserOptions: { projectService: true } },
  extends: [
    eslint.configs.recommended,
    tseslint.configs.recommendedTypeChecked,   // or strictTypeChecked
    tseslint.configs.stylisticTypeChecked,
    angular.configs.tsRecommended,
  ],
  processor: angular.processInlineTemplates,
}
```

Typed presets include `@typescript-eslint/no-floating-promises` (a Promise that is neither awaited nor handled, such as `this.router.navigate(...)` whose failure nobody sees), `no-misused-promises` and the `no-unsafe-*` family, which tracks `any` leaking out of untyped JSON. The cost is speed: ESLint now builds a TypeScript program, so linting a large workspace takes noticeably longer. Most teams find the trade worth it, and use `ng lint --cache` locally.

## Prettier

Prettier rewrites files into one consistent format, so nobody argues about style and diffs contain only real changes. New CLI projects come with a Prettier configuration (older versions put it under a `"prettier"` key in `package.json`, newer ones in `.prettierrc`):

```json
{
  "printWidth": 100,
  "singleQuote": true,
  "overrides": [
    {
      "files": "*.html",
      "options": { "parser": "angular" }
    }
  ]
}
```

The `angular` parser understands template syntax, including `@if`/`@for` blocks and bindings, which a plain HTML parser would mangle. Make sure the `prettier` package is a dev dependency, then:

```bash
npx prettier . --write     # format everything (add a .prettierignore for generated files)
npx prettier . --check     # CI: fail if any file is not formatted
```

**ESLint and Prettier together.** ESLint's own formatting rules are deprecated and not part of any preset the Angular config uses, and typescript-eslint's `stylistic` preset is about code style (such as preferring `interface` or `T[]`), not whitespace. So the generated setup has nothing that fights Prettier. If you add a shared config that does contain formatting rules, add `eslint-config-prettier` last to turn them off. Prettier's documentation advises against running Prettier as an ESLint rule (`eslint-plugin-prettier`): it is slower and fills the lint output with formatting noise.

## Making the checks stick: editor, commit and CI

| Stage | What runs | Why |
| --- | --- | --- |
| Editor | Angular Language Service (template errors as you type), ESLint and Prettier extensions, format on save | Fastest feedback |
| Pre-commit | `lint-staged` runs `eslint --fix` and `prettier --write` on staged files only | Keeps unformatted or obviously broken code out of history, in seconds |
| CI on every pull request | `ng lint --max-warnings=0`, `npx prettier . --check`, `ng build` (template type-checking), tests | The gate that can't be skipped; hooks can be bypassed with `--no-verify` |

```json
{
  "lint-staged": {
    "*.{ts,html}": ["eslint --fix", "prettier --write"],
    "*.{scss,css,json,md}": "prettier --write"
  }
}
```

`npx husky init` creates the Git hook folder and a `pre-commit` file; put `npx lint-staged` in it. Keep the hook fast: type-checking the whole app on every commit makes people skip hooks, so leave the full build to CI.

For individual exceptions, ESLint accepts a comment with a reason: `// eslint-disable-next-line @typescript-eslint/no-explicit-any -- library typings are wrong`. For turning on a rule in a codebase that already has hundreds of violations, ESLint's **bulk suppressions** record the existing ones in `eslint-suppressions.json` (`npx eslint --suppress-all`), so new code must comply while the old violations are fixed over time; the angular-eslint builder can apply that file when `ng lint` runs.

## Compared with .NET

| .NET | Angular |
| --- | --- |
| Roslyn analyzers, severities in `.editorconfig` | ESLint rules and their `"error"`/`"warn"`/`"off"` levels in `eslint.config.js` |
| `<Nullable>enable</Nullable>` | `strict` (`strictNullChecks`) in TypeScript, `strictTemplates` in templates |
| Compiled Razor views | Type-checked Angular templates |
| `TreatWarningsAsErrors` | `ng lint --max-warnings=0`, `extendedDiagnostics.defaultCategory: "error"` |
| `#pragma warning disable` / `[SuppressMessage]` | `// eslint-disable-next-line rule -- reason`, `$any()`, a strictness flag set to `false` |
| `dotnet format` | Prettier (and `ng lint --fix` for fixable rules) |

## Common Mistakes

- **Turning `strictTemplates` off** to make a build pass, which disables checking inside every `@if` and `@for` in the app, instead of fixing the few real errors or relaxing one flag.
- **Sprinkling `$any()` and `!`** to silence template errors; each one hides a possible runtime `undefined`.
- **Leaving extended diagnostics as warnings** that nobody reads, so `{{ count }}` instead of `{{ count() }}` ships.
- **Running Prettier through ESLint** (`eslint-plugin-prettier`) or keeping formatting rules in ESLint, so the two tools fight and lint output is full of whitespace complaints.
- **Linting only on developers' machines.** Hooks are skippable; CI must run `ng lint`, `prettier --check` and `ng build`.
- **Disabling rules with bare `eslint-disable` comments** at the top of files, without a rule name or reason.
- **Copying an old `.eslintrc.json` setup** into a new project; current ESLint uses only the flat config.
- **Formatting the whole repository in a feature pull request**, burying the real change; reformat once in a separate commit and add it to `.git-blame-ignore-revs`.

## Key Takeaways

- The compiler, ESLint and Prettier check different things: types (including templates), likely bugs and conventions, and formatting.
- `strictTemplates` makes the compiler check embedded views, input assignability and null safety in templates; it is the default in new projects, and fixing its errors means narrowing with `@if (x(); as v)`, `?.` or fallbacks, not `$any()`.
- Extended diagnostics catch valid-but-wrong template code such as uninvoked signals; set `defaultCategory` to `"error"`.
- `ng add angular-eslint` sets up ESLint with a flat config: TypeScript rules, template rules (also for inline templates) and accessibility rules; typed linting adds `no-floating-promises` and friends at a speed cost.
- Prettier with the `angular` parser formats templates; keep formatting out of ESLint.
- Enforce everything in CI (`ng lint --max-warnings=0`, `prettier --check`, `ng build`), with `lint-staged` on commit for fast feedback.

## Interview Questions

### Junior (0–1 year)

**Q1. What is the difference between a linter, a formatter and the compiler in an Angular project?**
The compiler (TypeScript plus Angular's template compiler) checks that code and templates are type-correct; errors stop `ng build` and `ng serve`. A linter (ESLint with angular-eslint) finds code that compiles but is probably wrong or breaks team conventions, such as a floating Promise, `*ngIf` where `@if` is preferred, or an image without `alt`. A formatter (Prettier) only changes layout: quotes, indentation, line breaks. In .NET terms: the C# compiler, Roslyn analyzers and `dotnet format`.

**Q2. How do you add linting to an Angular CLI project?**
Run `ng add angular-eslint`, or run `ng lint` and accept the prompt, which does the same. It installs ESLint, typescript-eslint and angular-eslint, adds a `lint` target to `angular.json` and creates `eslint.config.js` with TypeScript rules, template rules and accessibility rules. Then `ng lint` checks the project and `ng lint --fix` applies automatic fixes.

**Q3. What does `strictTemplates` do? Give an example of an error it catches.**
It turns on strict type checking of templates: expressions inside `@if`, `@for` and other embedded views are checked, every binding must be assignable to its input, and `strictNullChecks` applies in templates. For example, `[title]="task.description"` fails with "Type 'string \| undefined' is not assignable to type 'string'." if `title` is a required `string` input and `description` is optional. Without strict mode that binding inside a `@for` isn't checked, and the bug appears at runtime. Recent Angular versions use strict mode by default.

**Q4. What is `$any()` in a template, and when is it acceptable?**
It is a template-only cast to `any` that turns off type checking for one expression, for example `{{ $any(row).legacyField }}`. It is acceptable for a narrow, documented case such as incorrect third-party typings that you can't fix. Used to silence errors in your own code, it hides exactly the bugs strict templates exist to catch; narrowing with `@if (value(); as v)` or fixing the types is better.

**Q5. Why do teams use Prettier?**
It formats every file the same way automatically, so code reviews are about behaviour rather than spaces, quotes and line breaks, and diffs only show real changes. New Angular CLI projects already include a Prettier configuration (print width 100, single quotes, the `angular` parser for HTML templates). Teams run it on save in the editor, on staged files before each commit, and with `prettier --check` in CI.

### Mid-level (2–4 years)

**Q6. Walk through the flat ESLint config that angular-eslint generates.**
It has two blocks. The `**/*.ts` block extends ESLint's recommended rules, typescript-eslint's `recommended` and `stylistic` presets and `angular.configs.tsRecommended`, sets the component and directive selector rules (an `app` prefix, kebab-case elements, camelCase attributes), and uses `processor: angular.processInlineTemplates` to extract inline `template:` strings so they are linted like HTML files. The `**/*.html` block extends `templateRecommended` and `templateAccessibility`. Recent versions wrap the array in ESLint's `defineConfig([...])`; older ones use `tseslint.config(...)` with spread arrays.

**Q7. What is typed linting, and is it worth turning on?**
With `parserOptions.projectService: true` and a type-checked preset (`recommendedTypeChecked` or `strictTypeChecked`), lint rules can use TypeScript's type information. That enables rules such as `no-floating-promises` (an un-awaited `router.navigate()` or `firstValueFrom()` whose rejection disappears), `no-misused-promises` and the `no-unsafe-*` rules that stop `any` from spreading. The cost is slower linting, because ESLint builds the TypeScript program. For most Angular apps it is worth it; use `ng lint --cache` locally and run the full lint in CI.

**Q8. What are Angular's extended diagnostics, and how do you configure them?**
They are extra compiler checks, active when `strictTemplates` is on, for template code that compiles but is almost certainly wrong: `([ngModel])` instead of `[(ngModel)]` (NG8101), a signal interpolated without being called (NG8109), `(click)="save"` without parentheses (NG8111), unused standalone imports (NG8113), `?.` or `??` on non-nullable values. They are warnings by default. In `angularCompilerOptions.extendedDiagnostics`, `checks` sets `"warning"`, `"error"` or `"suppress"` per check and `defaultCategory` sets the rest; `"defaultCategory": "error"` makes them fail the build.

**Q9. How do you make sure lint and formatting rules are actually followed?**
Layer them. In the editor: the Angular Language Service, ESLint and Prettier extensions, format on save. On commit: husky plus `lint-staged` running `eslint --fix` and `prettier --write` on staged files only, so the hook stays fast. In CI on every pull request: `ng lint --max-warnings=0`, `npx prettier . --check` and `ng build` (which type-checks templates), as required checks. Hooks can be skipped with `--no-verify`, so CI is the real gate.

**Q10. A template shows "Object is possibly 'undefined'." on `{{ selected().title }}`. How do you fix it?**
The compiler is right: `selected` is an optional input, so it can be `undefined`. Options, from best: narrow it with `@if (selected(); as task) { {{ task.title }} }`, which also lets you render something sensible when nothing is selected; use optional chaining `selected()?.title` if an empty output is fine; make the input required (`input.required<TaskResponse>()`) if a parent must always provide it. A non-null assertion `selected()!.title` is acceptable only when you can prove it's never `undefined` there, and `$any()` or turning off `strictTemplates` just hides the problem.

**Q11. ESLint and Prettier disagree about formatting in your project. What is wrong, and how do you fix it?**
Some ESLint config in the chain still contains formatting rules (indentation, quotes, semicolons), often from an old shared config or ESLint Stylistic, or Prettier runs as an ESLint rule through `eslint-plugin-prettier`. Let each tool do one job: Prettier owns formatting, ESLint owns code quality. Remove the formatting rules or add `eslint-config-prettier` as the last config entry to switch them off, and run Prettier directly (`prettier --write`, `prettier --check`) rather than through ESLint. The config that angular-eslint generates today has no formatting rules, so a fresh project doesn't have this problem.

### Senior (5+ years)

**Q12. You inherit a large Angular app with `strictTemplates: false`, TypeScript `strict` off, and thousands of lint warnings. How do you raise the bar without stopping feature work?**
Make the bar ratchet instead of jump. Turn on `strictTemplates` first, since it finds real runtime bugs, and fix errors per feature area; where a library makes that impossible, relax a single flag such as `strictNullInputTypes` rather than the whole mode. For TypeScript `strict`, enable the individual flags one at a time (`noImplicitAny`, then `strictNullChecks`), or use a separate stricter tsconfig for migrated folders checked in CI. For lint, enable the target rules as errors and record existing violations with ESLint bulk suppressions, so new code must comply and the suppressions file shrinks as code is touched. Track the counts on a dashboard. Recommendation: strict templates and new-code-must-comply rules immediately, a time-boxed plan for `strictNullChecks`, and the suppressions file reviewed every sprint until it is empty.

**Q13. Which lint rules would you add beyond the defaults for a large team, and how do you decide?**
Add rules that prevent bugs or encode architecture decisions the team already made, not personal taste. Candidates: typed linting with `no-floating-promises` and `no-misused-promises`; `prefer-on-push-component-change-detection` or a signals-first rule if that is the team's model; `no-call-expression` in templates if performance has been a problem; and module-boundary rules (for example Nx's `enforce-module-boundaries`, or `no-restricted-imports`) so features don't import each other's internals ([Architecture for large apps](../40-architecture-for-large-apps/notes.md)). Every rule must be an error (warnings are ignored), auto-fixable where possible, and owned by someone who can explain why it exists. Recommendation: start from the generated config plus typed linting, add rules only through a short proposal that names the bug or decision behind them, and remove rules nobody can justify.

**Q14. How would you set up consistent quality gates for a repository with an Angular client and an ASP.NET Core API?**
Mirror the same three layers on both sides. Compiler: TypeScript `strict` and `strictTemplates` with extended diagnostics as errors on the client; `<Nullable>enable</Nullable>` and `TreatWarningsAsErrors` on the API. Analyzers: angular-eslint with typed linting on the client; .NET analyzers with severities in `.editorconfig` on the API. Formatting: Prettier on the client; `dotnet format --verify-no-changes` on the API. One `.editorconfig` at the root sets shared basics such as line endings and indentation. CI runs each side's checks only when its files change, and both are required status checks. Recommendation: the same "warnings are errors, formatting is automatic, exceptions carry a reason" policy on both stacks, enforced in CI, so moving between client and API code feels the same.

**Q15. A developer argues that strict templates and typed linting slow the team down. How do you respond?**
Ask for evidence on both sides. Strict checks cost time when code is written and when CI runs; they save time by catching `undefined` errors, misspelled properties, forgotten `()` on signals and unhandled Promises before they reach testers or users, where each one costs far more. If the friction is real, fix the friction rather than the checks: better types for API responses ([OpenAPI-generated clients](../26-openapi-generated-clients/notes.md)) remove most `?.` and `!` noise, `ng lint --cache` and editor integration make feedback instant, and noisy rules that catch nothing can be removed. Review the escaped bugs from the last few months and check which checks would have caught them. Recommendation: keep strict templates and typed linting, measure lint time and escaped bugs, and adjust individual rules based on that data, not on opinion.

> **Note:** Related questions answered elsewhere: [tsconfig and strict mode](../../01-typescript/16-tsconfig-and-strict-mode/notes.md) (the TypeScript `strict` family), [Accessibility](../29-accessibility/notes.md) (the template accessibility rules in context), [Error handling and debugging](../31-error-handling-and-debugging/notes.md) (runtime `NG0xxx` errors), [Upgrading Angular](../42-upgrading-angular/notes.md) (migrations such as `*ngIf` to `@if`).

## References

- [Angular: Template type checking](https://angular.dev/tools/cli/template-typecheck)
- [Angular: Angular compiler options](https://angular.dev/reference/configs/angular-compiler-options)
- [Angular: Extended diagnostics](https://angular.dev/extended-diagnostics)
- [Angular CLI: `ng lint`](https://angular.dev/cli/lint)
- [angular-eslint on GitHub](https://github.com/angular-eslint/angular-eslint)
- [ESLint: Configuration files](https://eslint.org/docs/latest/use/configure/configuration-files)
- [ESLint: Bulk suppressions](https://eslint.org/docs/latest/use/suppressions)
- [typescript-eslint: Shared configs](https://typescript-eslint.io/users/configs/)
- [typescript-eslint: Linting with type information](https://typescript-eslint.io/getting-started/typed-linting)
- [Prettier: Integrating with linters](https://prettier.io/docs/integrating-with-linters)
- [lint-staged](https://github.com/lint-staged/lint-staged)
- [Microsoft Learn: Code analysis in .NET](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/overview)
