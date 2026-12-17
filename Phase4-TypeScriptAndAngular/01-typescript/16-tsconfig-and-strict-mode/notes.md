# tsconfig and Strict Mode

> TypeScript · Topic 16 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly) · Check: `npx -p typescript tsc --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes script.ts`

`tsconfig.json` is to a TypeScript project what the `.csproj` is to a C# project: it says which files belong to the project, which JavaScript version and APIs to target, how imports are resolved, and how strict the type checker is. The last part matters most. TypeScript's checker can be lenient (accept `null` anywhere, let untyped parameters be `any`) or strict, and the same code can be "correct" under one setting and full of reported bugs under the other. The `strict` option turns on a family of checks at once, like `<Nullable>enable</Nullable>` plus a few more, and a couple of valuable checks (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) sit outside it. This note covers the `strict` family flag by flag, the two extra checks, `target`, `lib` and `module`, `paths`, project references and `skipLibCheck`, and what changed in TypeScript 6, which turned `strict` on by default and deprecated several older options. The demo runs the bugs each flag catches, so you can see what they do at runtime.

## The Demo

Node strips types without checking them, so `node script.ts` runs every bug in the file. Each bug is marked `// @ts-expect-error`, which tells `tsc` "an error is expected on the next line". Type-check it with the flags from the breadcrumb and `tsc` is silent. Leave out `--noUncheckedIndexedAccess` and `--exactOptionalPropertyTypes`, and `tsc` reports `Unused '@ts-expect-error' directive.` on exactly the two lines those flags protect, which is a quick way to see what a flag does:

```bash
npx -p typescript tsc --noEmit --strict script.ts
# script.ts(43,3): error TS2578: Unused '@ts-expect-error' directive.
# script.ts(69,1): error TS2578: Unused '@ts-expect-error' directive.
```

## tsconfig.json Basics

Running `tsc` with no file names finds the nearest `tsconfig.json` and compiles the project it describes. `tsc -p path` picks another config, and `tsc -b` builds a project with its references (see [Project References](#project-references)).

```json
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "target": "es2022",
    "module": "nodenext",
    "rootDir": "src",
    "outDir": "dist",
    "strict": true,
    "noUncheckedIndexedAccess": true
  },
  "include": ["src"]
}
```

| tsconfig.json | C# / MSBuild equivalent |
| --- | --- |
| The file itself | The `.csproj` |
| `include`, `exclude`, `files` | The files under the project folder (SDK-style globbing), `<Compile Remove>` |
| `extends` | `Directory.Build.props`, an imported `.props` file |
| `strict` and its flags | `<Nullable>enable</Nullable>`, analyzer rules |
| `target` + `lib` | `<TargetFramework>`: which language features and APIs you may use |
| `outDir` | `bin/` (the output folder) |
| `references` | `<ProjectReference>` |
| `noEmitOnError` | `TreatWarningsAsErrors`, loosely: a failing check stops the output |

One difference surprises C# developers: **`tsc` emits JavaScript even when there are type errors**, unless you set `noEmitOnError`. A C# build with errors produces nothing. In practice the build tool (the Angular CLI, a CI step running `tsc --noEmit`) fails the build, but `tsc` on its own does not.

A second surprise: if you pass file names (`tsc script.ts`), `tsc` ignores `tsconfig.json`. TypeScript 6 turned that into an error, so you do not get different settings by accident:

```text
error TS5112: tsconfig.json is present but will not be loaded if files are specified on commandline. Use '--ignoreConfig' to skip this error.
```

## What Changed in TypeScript 6

TypeScript 6.0 changed several defaults to match how projects are set up today. A `tsconfig.json` with no options behaves differently on TypeScript 5 and 6:

| Option | Default in TypeScript 5.x | Default in TypeScript 6.0 |
| --- | --- | --- |
| `strict` | `false` | `true` |
| `target` | `es5` | The latest ECMAScript version (`es2025` in 6.0) |
| `module` | `commonjs` (because of the `es5` target) | `esnext` |
| `types` | Every package in `node_modules/@types` | `[]` (list the ones you need, e.g. `["node"]`) |
| `rootDir` | Inferred from the input files | The folder that contains `tsconfig.json` |
| `noUncheckedSideEffectImports` | `false` | `true` (a typo in `import "./polyfils"` is an error) |

`esModuleInterop`, `allowSyntheticDefaultImports` and `alwaysStrict` can no longer be turned off. Running `tsc --init` in TypeScript 6 writes a config that also enables `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `isolatedModules` and `skipLibCheck`.

> **Note:** Write the options you rely on into the file even when they are the default (`"strict": true`, an explicit `target`). The config then means the same thing on every compiler version, and readers do not need to know which version's defaults apply.

## The `strict` Family

`"strict": true` turns on every flag below. You can still turn one off (`"strict": true, "strictPropertyInitialization": false`), and new strict checks added in later versions join the family automatically, so upgrading TypeScript can surface new errors.

| Flag | What it reports | Error you will see |
| --- | --- | --- |
| `strictNullChecks` | Using a value that may be `null` or `undefined` | `Object is possibly 'undefined'.` |
| `noImplicitAny` | A parameter or variable whose type would silently be `any` | `Parameter 'hours' implicitly has an 'any' type.` |
| `strictPropertyInitialization` | A class field that the constructor never assigns | `Property 'title' has no initializer and is not definitely assigned in the constructor.` |
| `useUnknownInCatchVariables` | Using a `catch` variable as if it were an `Error` | `'error' is of type 'unknown'.` |
| `strictFunctionTypes` | Passing a callback that accepts fewer types than the caller will give it | `Type '(value: string) => void' is not assignable to type 'Handler'.` |
| `strictBindCallApply` | Wrong arguments to `fn.call`, `fn.apply`, `fn.bind` | `Argument of type 'number' is not assignable to parameter of type 'string'.` |
| `noImplicitThis` | `this` whose type is unknown (often inside a nested `function`) | `'this' implicitly has type 'any' because it does not have a type annotation.` |
| `strictBuiltinIteratorReturn` | Treating the `done` result of a built-in iterator as a value | `Type 'undefined' is not assignable to type 'number'.` |
| `alwaysStrict` | Emits `"use strict"` (JavaScript's strict mode, a different thing). Always on in TypeScript 6 | — |

### strictNullChecks

Without it, `null` and `undefined` are valid values of every type, exactly like reference types in C# before nullable reference types. With it, `string` means "a string", and a value that may be missing must say so (`string | undefined`) and be checked before use. Most crashes in front-end code are `Cannot read properties of undefined`, and this flag is what catches them:

```ts
const tasks: TaskItem[] = [/* ... */];

console.log(tasks.find((t) => t.id === 99).title);
// ❌ Error: Object is possibly 'undefined'.
// →   crash: Cannot read properties of undefined (reading 'title')

const found = tasks.find((t) => t.id === 99);
console.log('  safe:', found?.title ?? '(no task 99)');
// →   safe: (no task 99)
```

| C# with `<Nullable>enable</Nullable>` | TypeScript with `strictNullChecks` |
| --- | --- |
| A **warning** (`CS8602: Dereference of a possibly null reference.`) unless you add `TreatWarningsAsErrors` | An **error** |
| `string?` | `string \| null` or `string \| undefined` (two different "missing" values, see [Topic 18](../18-typescript-for-csharp-developers/notes.md)) |
| `title!` (null-forgiving) | `title!` (non-null assertion), same risk |
| `required` member or constructor assignment (`CS8618`) | Initializer, constructor assignment, or `title!: string` (definite assignment assertion) |

### noImplicitAny

Without it, an unannotated parameter is `any`, and `any` switches type checking off for everything it touches. The demo's `addHours('8', 2)` returns the string `"82"` instead of `10`, and nothing complains. With the flag, TypeScript requires an annotation wherever it cannot infer one. It does not forbid `any` you write yourself; a lint rule does that ([Linting and strict templates](../../02-angular/34-linting-formatting-strict-templates/notes.md)).

### strictPropertyInitialization and useUnknownInCatchVariables

A field declared as `title: string` but never assigned is `undefined` at runtime (`→   title: undefined | status: Todo`). The flag forces an initializer, a constructor assignment, or an explicit `title!: string` when something else (a framework, an `init()` method) assigns it.

JavaScript can `throw` any value, not only `Error` objects. With `useUnknownInCatchVariables`, the `catch` variable is `unknown`, so you must narrow it before reading `.message`. In the demo, a thrown string gives `→   error.message: undefined` without the check and `→   narrowed: quota exceeded` with `error instanceof Error ? error.message : String(error)`.

## Checks Outside `strict`

### noUncheckedIndexedAccess

Under `strict` alone, `array[i]` has the element type and `record[key]` has the value type, even though the element or key may not exist. That is a deliberate hole: checking every index access is noisy, so it is opt-in. With `noUncheckedIndexedAccess`, those reads include `| undefined`:

```ts
const countByStatus: Record<string, number> = {};
for (const task of tasks) {
  countByStatus[task.status] += 1;
  // ❌ Error: Object is possibly 'undefined'.
}
console.log(countByStatus);
// →   without a check: { Done: NaN, Todo: NaN }

const fixedCount: Record<string, number> = {};
for (const task of tasks) {
  fixedCount[task.status] = (fixedCount[task.status] ?? 0) + 1;
}
// →   with ?? 0: { Done: 1, Todo: 1 }
```

The cost is extra checks where you know the index is valid (`tasks[0]` right after checking `tasks.length`). `for...of` loops, `map` and destructuring with defaults are unaffected, so idiomatic code needs few changes. C# has the same hole: `list[5]` and `dict["x"]` compile and throw at runtime, and `TryGetValue` is the checked form.

### exactOptionalPropertyTypes

An optional property `pageSize?: number` can be in two states that JavaScript treats differently: **missing** (no key) and **present with the value `undefined`**. By default TypeScript lets you write either. The difference shows up with object spread, `Object.keys`, `in` and JSON:

```ts
type PageOptions = { page?: number; pageSize?: number };
const defaults = { page: 1, pageSize: 20 };

function withDefaults(options: PageOptions) {
  return { ...defaults, ...options };
}

withDefaults({});                    // →   { page: 1, pageSize: 20 }
withDefaults({ pageSize: undefined });
// ❌ Error: Argument of type '{ pageSize: undefined; }' is not assignable to parameter of type 'PageOptions'
//   with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to the types of the target's properties.
// →   { pageSize: undefined }: pageSize = undefined
```

The spread copied the `undefined` over the default. With the flag, `pageSize?: number` means "missing or a number", and a property that may hold `undefined` must say so: `pageSize?: number | undefined`. This matters for PATCH bodies, query-string builders and form values, where "not sent" and "sent as empty" mean different things to the API. It is the strictest flag to adopt, because many libraries' types were written without it.

### Other checks worth knowing

These are not part of `strict` either. The Angular CLI's `ng new` template turns on the first four:

| Flag | What it reports |
| --- | --- |
| `noImplicitOverride` | A method that overrides a base method without the `override` keyword (`This member must have an 'override' modifier because it overrides a member in the base class 'Base'.`), like C#'s `override` requirement |
| `noPropertyAccessFromIndexSignature` | `env.featureFlag` when `featureFlag` only comes from an index signature: write `env['featureFlag']` so the guess is visible |
| `noImplicitReturns` | A function where some code paths return a value and others fall off the end |
| `noFallthroughCasesInSwitch` | A non-empty `case` that falls into the next one (`Fallthrough case in switch.`), which C# forbids outright |
| `noUnusedLocals`, `noUnusedParameters` | Unused variables and parameters (often left to the linter instead) |

## target, lib and module

These three are separate decisions, which C# folds into `<TargetFramework>`:

| Option | Question it answers | Typical values |
| --- | --- | --- |
| `target` | Which JavaScript syntax may appear in the **output**? Newer syntax is rewritten for older targets | `es2022` (Angular CLI), `es2023`+ for current Node |
| `lib` | Which built-in **APIs** exist in the type checker? Defaults to the APIs of `target`. Add `dom` for browser code | `["es2022", "dom"]` |
| `types` | Which `@types` packages are loaded globally? `[]` by default in TypeScript 6 | `["node"]` for Node scripts |
| `module` | Which module format is written, and (with `moduleResolution`) how imports are found | `preserve` (Angular, bundlers), `nodenext` (Node) |

`lib` only describes; it adds no polyfills. If you add `es2025` to `lib` while your users' browsers lack `Set.prototype.union`, the code compiles and fails at runtime. The type error TypeScript gives when an API is outside `lib` names the fix:

```text
error TS2550: Property 'union' does not exist on type 'Set<number>'. Do you need to change your target library? Try changing the 'lib' compiler option to 'es2025' or later.
```

How `module` and `moduleResolution` find files (`bundler` vs `nodenext`, file extensions in imports) is covered in [Modules and declaration files](../13-modules-and-declaration-files/notes.md).

## paths

`paths` maps import aliases to folders, so deep relative imports (`../../../core/api`) become stable names:

```json
{
  "compilerOptions": {
    "module": "preserve",
    "paths": {
      "@core/*": ["./src/app/core/*"],
      "@shared/*": ["./src/app/shared/*"]
    }
  }
}
```

`paths` only tells the **type checker** where to look. `tsc` does not rewrite the import in the output: `import { isDone } from "@shared/task"` is emitted unchanged. Whatever runs or bundles the code must resolve the alias too. The Angular CLI reads `paths` from the tsconfig, so aliases work there. Plain Node does not, so a Node script with `paths` aliases compiles and then fails with `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@shared/task'`. For Node, use the `imports` field of `package.json` (`#shared/*`), which both Node and TypeScript understand.

In TypeScript 6, `paths` entries are resolved relative to the `tsconfig.json`, and the old companion option `baseUrl` is deprecated.

## Project References

A large codebase can be split into several TypeScript projects that depend on each other, like a solution with several `.csproj` files and `<ProjectReference>` entries. Here `shared/tsconfig.json` is a referenced project:

```json
{
  "compilerOptions": { "composite": true, "rootDir": "src", "outDir": "dist" },
  "include": ["src"]
}
```

and `app/tsconfig.json` references it:

```json
{
  "compilerOptions": { "rootDir": "src", "outDir": "dist" },
  "include": ["src"],
  "references": [{ "path": "../shared" }]
}
```

- A referenced project must set `composite: true`, which also turns on `declaration` (its `.d.ts` files are what the other project checks against). Otherwise: `error TS6306: Referenced project '.../shared' must have setting "composite": true.`
- `tsc -b` (build mode) builds the references first, in order, and skips projects that have not changed since the last build (it records state in `.tsbuildinfo` files), like an incremental `dotnet build`.
- Each project can have its own settings, so a new, strict package can live next to a lenient legacy one.

The Angular CLI uses the idea on a small scale: the root `tsconfig.json` has `"files": []` and references `tsconfig.app.json` and `tsconfig.spec.json`, which differ in their files and `types` (the spec config adds the test framework's types). Editors use the references to apply the right settings to each file.

## skipLibCheck

`skipLibCheck: true` skips type-checking **all** declaration files (`*.d.ts`), including those in `node_modules`. Almost every project enables it (the Angular CLI and `tsc --init` both do), because checking thousands of library declarations is slow and two libraries' types sometimes conflict in ways you cannot fix.

The risk is that a broken declaration is not reported. A library type that refers to a misspelled name becomes an error type that behaves like `any`:

```ts
// node_modules/badlib/index.d.ts (a broken declaration)
export declare function load(): Promis<string>;
// With skipLibCheck: false → ❌ Error: Cannot find name 'Promis'. Did you mean 'Promise'?
// With skipLibCheck: true  → no error, and load() is effectively 'any':
const n: number = load(); // compiles
```

Keep `skipLibCheck` on, but run a build without it occasionally (for example after upgrading dependencies) if you suspect a library's types. It also skips your own `.d.ts` files, so keep hand-written declarations small.

## Deprecated in TypeScript 6

TypeScript 6 deprecates options that only made sense for older runtimes and module systems. Using one is an error that names the escape hatch:

```text
error TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0. Specify compilerOption '"ignoreDeprecations": "6.0"' to silence this error.
```

| Deprecated | Use instead |
| --- | --- |
| `baseUrl` | `paths` entries relative to the tsconfig |
| `moduleResolution: node10` (or `node`), `classic` | `bundler` or `nodenext` |
| `target: es5`, `downlevelIteration` | `es2015` or later; another tool if you really need ES5 |
| `module: amd`, `umd`, `system`, `outFile` | ES modules plus a bundler |
| `esModuleInterop: false`, `allowSyntheticDefaultImports: false` | Remove them (always on) |

`"ignoreDeprecations": "6.0"` silences the errors during a migration, but TypeScript 7 (the native compiler) removes these options entirely, so treat it as temporary.

## A Typical Angular tsconfig

Recent Angular CLI versions generate roughly this root `tsconfig.json` (older versions also list `"strict": true`, which TypeScript 6 makes the default):

```json
{
  "compilerOptions": {
    "noImplicitOverride": true,
    "noPropertyAccessFromIndexSignature": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "experimentalDecorators": true,
    "importHelpers": true,
    "target": "ES2022",
    "module": "preserve"
  },
  "angularCompilerOptions": {
    "strictInjectionParameters": true,
    "strictInputAccessModifiers": true
  },
  "files": [],
  "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.spec.json" }]
}
```

`angularCompilerOptions` configures Angular's own compiler, including how strictly it checks templates ([Linting, formatting and strict templates](../../02-angular/34-linting-formatting-strict-templates/notes.md)). `experimentalDecorators` is explained in [Decorators](../15-decorators/notes.md). Adding `noUncheckedIndexedAccess` to a new Angular project is cheap; adding `exactOptionalPropertyTypes` is worth trying but may clash with library types.

## Common Mistakes

- **Assuming `tsc` refuses to emit on errors.** It emits by default. Fail the build in CI with `tsc --noEmit` (or the framework's build), or set `noEmitOnError`.
- **Turning `strict` off to make a migration compile.** You lose every check at once. Turn off the single flag that is noisy, or keep `strict` on and fix files gradually.
- **Silencing strict errors with `!` and `as`.** `tasks.find(...)!` compiles and crashes exactly like the unchecked version. Prefer a check, `??` or optional chaining.
- **Thinking `strict` covers indexes.** `array[i]` and `record[key]` are unchecked until you add `noUncheckedIndexedAccess`.
- **Adding to `lib` to "get" an API.** `lib` describes the runtime; it adds no polyfills.
- **Expecting `paths` to change the output.** The alias stays in the emitted import; the bundler or runtime must resolve it.
- **Passing file names to `tsc` and expecting the tsconfig settings.** File arguments ignore the config (an error in TypeScript 6 unless you add `--ignoreConfig`).
- **Copying an old tsconfig with `baseUrl`, `moduleResolution: node` or `target: es5`.** TypeScript 6 reports them as deprecated, and TypeScript 7 removes them.
- **Relying on defaults.** They changed in TypeScript 6. State `strict`, `target`, `module` and `types` explicitly.

## Key Takeaways

- `tsconfig.json` is the project file: files, output, target environment, module system and checker strictness.
- `strict` turns on a family of checks (`strictNullChecks`, `noImplicitAny`, `strictPropertyInitialization`, `useUnknownInCatchVariables`, and more). TypeScript 6 makes it the default; say it explicitly anyway.
- `strictNullChecks` is the C# nullable-reference-types feature, but as errors instead of warnings.
- `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` catch real bugs (missing keys, `undefined` overriding defaults) and are not part of `strict`.
- `target` is output syntax, `lib` is available APIs, `types` is global type packages, `module` is the import system. None of them adds polyfills.
- `paths` aliases need the bundler or runtime to agree; `tsc` does not rewrite them.
- Project references (`composite`, `references`, `tsc -b`) split a codebase like C# project references.
- `skipLibCheck` is standard and fast, but hides broken `.d.ts` files.
- TypeScript 6 changed defaults and deprecated `baseUrl`, `node10` resolution, `es5`, AMD/UMD/System and `outFile`; TypeScript 7 removes them.

## Interview Questions

### Junior (0–1 year)

**Q1. You run `tsc src/main.ts` and the settings in your `tsconfig.json` are not applied. Why?**

When file names are passed on the command line, `tsc` does not read `tsconfig.json`: it uses only the options given on the command line. Earlier versions did this silently, so the same file could be checked with different settings; TypeScript 6 reports error TS5112 instead, and `--ignoreConfig` confirms you meant it. To use the config, run `tsc` with no file names (it finds the nearest `tsconfig.json`) or `tsc -p path/to/tsconfig.json`.

**Q2. What does `"strict": true` do?**

It enables a family of checks at once: `strictNullChecks`, `noImplicitAny`, `strictPropertyInitialization`, `strictFunctionTypes`, `strictBindCallApply`, `noImplicitThis`, `useUnknownInCatchVariables`, `strictBuiltinIteratorReturn` and `alwaysStrict`. New strict checks added in later versions join automatically. Individual flags can still be turned off after it. TypeScript 6 makes `strict` the default.

**Q3. What does `strictNullChecks` do, and how does it compare to C# nullable reference types?**

It removes `null` and `undefined` from every type unless you include them explicitly (`string | undefined`), and then requires you to check before using such a value. It is the same idea as `<Nullable>enable</Nullable>`, with two differences: TypeScript reports errors, not warnings, and it tracks two missing values (`null` and `undefined`) instead of one.

**Q4. Does `noImplicitAny` ban `any`?**

No. It reports places where TypeScript would silently fall back to `any` because it cannot infer a type, typically unannotated parameters (`Parameter 'hours' implicitly has an 'any' type.`). An `any` you write explicitly is still allowed. To forbid explicit `any`, use a lint rule such as typescript-eslint's `no-explicit-any`.

**Q5. What is the difference between `target` and `lib`?**

`target` decides which JavaScript syntax appears in the output: newer syntax is rewritten for older targets. `lib` decides which built-in APIs the type checker believes exist, such as `Array.prototype.at` or the DOM. Neither adds polyfills: listing an API in `lib` only tells the checker it will be there.

### Mid-level (2–4 years)

**Q6. What does `noUncheckedIndexedAccess` do, and why is it not part of `strict`?**

It adds `| undefined` to the type of an index access (`arr[i]`, `record[key]`), because the element or key may not exist. It is not in `strict` because it creates many errors in code that indexes after a length check, and the TypeScript team considered that too noisy for everyone. It catches real bugs, such as counting into a `Record<string, number>` and getting `NaN` from `undefined + 1`. For new code it is worth enabling; `for...of`, `map` and `??` keep the noise low.

**Q7. What bug does `exactOptionalPropertyTypes` catch?**

It separates "property missing" from "property present with the value `undefined`". Without it, `{ pageSize: undefined }` is a valid `{ pageSize?: number }`, and spreading it over defaults (`{ ...defaults, ...options }`) replaces the default with `undefined`. It also matters for `Object.keys`, `in` checks and JSON bodies, where a present-but-undefined key can mean "clear this field". With the flag, a property that may hold `undefined` must be typed `pageSize?: number | undefined`.

**Q8. What does `skipLibCheck` skip, and is it safe to enable?**

It skips type-checking all `.d.ts` files, both in `node_modules` and your own. Your code is still checked against those declarations. It is the standard setting because it speeds up builds and avoids unfixable conflicts between libraries' types. The risk is that a broken declaration (a misspelled type name, for example) is silently treated like `any`. Enable it, and occasionally build without it after dependency upgrades.

**Q9. You added a `paths` alias `@core/*`. The Angular app works, but a Node script that imports `@core/config` fails at runtime. Why?**

`paths` only affects type checking and module resolution inside TypeScript. `tsc` does not rewrite import specifiers in the emitted JavaScript, so the output still says `@core/config`. The Angular CLI's bundler reads `paths` and resolves the alias; Node does not. For Node, use `package.json` `imports` (`#core/*`), which both Node and TypeScript understand, or a bundler for the script.

**Q10. What are project references, and when would you use them?**

They split a codebase into TypeScript projects that depend on each other, like `<ProjectReference>` in .NET. A referenced project sets `composite: true` and produces `.d.ts` files; the referencing project lists it in `references`; `tsc -b` builds them in order and skips unchanged ones. Use them in a monorepo or large app to speed up incremental builds and the editor, to make the dependencies between parts explicit (each project sees the others only through their declared references and `.d.ts` output), and to apply different settings to different parts.

**Q11. What changed in TypeScript 6's defaults, and how do you upgrade a TypeScript 5 project?**

`strict` became `true`, `target` became the latest ECMAScript version, `module` became `esnext`, `types` became `[]`, `rootDir` became the tsconfig's folder, and `noUncheckedSideEffectImports` became `true`. Options such as `baseUrl`, `moduleResolution: node10`, `target: es5` and `outFile` are deprecated. To upgrade: first write the current effective settings explicitly into the tsconfig (including `"strict": false` if it relied on the old default, and `"types": ["node", ...]`), then upgrade the compiler, then replace deprecated options. `"ignoreDeprecations": "6.0"` buys time but TypeScript 7 removes those options.

**Q12. Why is the variable in `catch (error)` typed `unknown`, and how do you handle it?**

JavaScript can throw any value: a string, an object, `undefined`. `useUnknownInCatchVariables` (part of `strict`) types the variable as `unknown` so you cannot read `.message` without checking. Narrow it with `error instanceof Error`, or write a small helper that turns any value into a message. For API errors, check for your error type (for example Angular's `HttpErrorResponse`) before reading its fields.

### Senior (5+ years)

**Q13. You join a project with `"strict": false` and 200,000 lines of code. Turning `strict` on gives 6,000 errors. How do you get to strict mode?**

Do not try to fix everything in one pull request, and do not silence the errors with `any`, `!` or `as`, which hides the bugs the migration is meant to find. Turn on the cheap flags first (`noImplicitThis`, `strictBindCallApply`, `alwaysStrict`), then `noImplicitAny`, then `strictNullChecks`, which is the most valuable and the most work. To stop new violations while old ones remain, either split new code into a separate project with strict settings (project references), or use a tool that checks only changed or listed files in strict mode, and track the remaining error count in CI so it only goes down. Fix by area, starting with shared code (models, API clients), because fixing their types removes errors downstream. Recommendation: enable flags one at a time, ratchet the error count in CI, and fix shared code first; reach full `strict` before adding `noUncheckedIndexedAccess`.

**Q14. In a monorepo, type-checking takes several minutes and the editor is slow. What do you look at?**

Measure first: `tsc --extendedDiagnostics` shows time spent and file counts, and `tsc --generateTrace` shows which files and types are slow. Common causes are a config that includes too much (`include` matching `dist` or the whole repo), no `skipLibCheck`, very complex types (deep conditional types, huge unions), and one giant project. Fixes: tighten `include`, enable `skipLibCheck`, split into project references with `composite` so `tsc -b` rebuilds only what changed, enable `incremental`, and let the bundler transpile with `isolatedModules` while type-checking runs separately. TypeScript 7's native compiler is a large speed-up when the project can move to it. Recommendation: measure with the diagnostics, fix `include` and `skipLibCheck` first, then move to project references aligned with the monorepo's package boundaries.

**Q15. A monorepo has several Angular apps and shared libraries, each with its own tsconfig, and their strictness has drifted apart. How do you structure the configuration?**

Drift happens when each project copies and edits its own options. Put the common options in one base file (`tsconfig.base.json` with `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride` and the shared `target`, `module` and `paths`), and make every project `extends` it, overriding only what genuinely differs (`types`, `lib`, file lists). Hold shared libraries to the strictest settings, because their types flow into every app: a lenient library leaks `any` and unchecked `null` into strict consumers. Use project references so each library is checked once with its own settings and apps consume its declarations. If an app must relax a flag during a migration, do it in that app's file with a comment and a tracked ticket. Recommendation: one strict base config, `extends` everywhere, the strictest settings for shared libraries, and relaxations only as documented, per-project exceptions.

> **Note:** Related questions answered elsewhere: [Why TypeScript, and setup](../01-why-typescript-and-setup/notes.md) (what `tsconfig.json` is for, why `tsc` emits JavaScript despite type errors, managing TypeScript versions), [Modules and declaration files](../13-modules-and-declaration-files/notes.md) (`moduleResolution`, `bundler` vs `nodenext`, `.d.ts` files), [Enums and their alternatives](../07-enums-and-alternatives/notes.md) (`erasableSyntaxOnly`), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (validating JSON at runtime), [Linting, formatting and strict templates](../../02-angular/34-linting-formatting-strict-templates/notes.md) (`strictTemplates`, ESLint rules against `any`), [TypeScript for C# developers](../18-typescript-for-csharp-developers/notes.md) (`null` vs `undefined`).

## References

- [TSConfig reference (typescriptlang.org)](https://www.typescriptlang.org/tsconfig/)
- [What is a tsconfig.json (TypeScript Handbook)](https://www.typescriptlang.org/docs/handbook/tsconfig-json.html)
- [Project References (TypeScript Handbook)](https://www.typescriptlang.org/docs/handbook/project-references.html)
- [TypeScript 6.0 release notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html)
- [tsc CLI options](https://www.typescriptlang.org/docs/handbook/compiler-options.html)
- [Angular compiler options (angular.dev)](https://angular.dev/reference/configs/angular-compiler-options)
- [Nullable reference types (Microsoft Learn)](https://learn.microsoft.com/dotnet/csharp/nullable-references)
- [Node.js: subpath imports (`package.json` `imports`)](https://nodejs.org/api/packages.html#subpath-imports)
