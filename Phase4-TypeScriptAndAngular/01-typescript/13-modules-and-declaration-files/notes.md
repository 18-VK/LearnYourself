# Modules and Declaration Files

> TypeScript · Topic 13 · Demo: [main.ts](main.ts) · [math.ts](math.ts) · [types.ts](types.ts) · [legacy-format.js](legacy-format.js) · [legacy-format.d.ts](legacy-format.d.ts) · Run: `node main.ts` (Node 24 runs TypeScript directly)

TypeScript uses the same ES module syntax as JavaScript (`import`, `export`), and adds three things on top. **Type-only imports and exports** say which imports exist only for the compiler, so tools that strip types know what to delete. **Module resolution settings** tell the compiler how to find the file behind `"./math.ts"` or `"rxjs"` the same way your runtime or bundler will. **Declaration files** (`.d.ts`) describe the types of JavaScript code without containing any code, which is how TypeScript can type-check calls into plain JavaScript libraries. This note covers ES modules in TypeScript, `import type`, module resolution (`bundler` vs `nodenext`), `.d.ts` files, `@types/*` packages, `declare`, and global and module augmentation. It builds on [JavaScript Modules](../../../Phase3-FrontEnd/03-javascript/15-modules/notes.md), which explains ES modules, CommonJS and the `"exports"` field; this note covers only what TypeScript adds.

The demo is five files: `main.ts` imports a TypeScript module (`math.ts`), a types-only module (`types.ts`) and a plain JavaScript module (`legacy-format.js`) whose types come from a hand-written `legacy-format.d.ts`.

## ES Modules in TypeScript

The syntax is the JavaScript syntax. TypeScript adds exports that are types, which disappear from the compiled JavaScript:

```ts
// math.ts
export const PI_ROUNDED = 3.14;
export function add(a: number, b: number): number { return a + b; }
export function circleArea(radius: number): number { return Math.round(Math.PI * radius * radius * 100) / 100; }
export interface Point { x: number; y: number }   // a type export: erased at runtime
export default function distance(a: Point, b: Point): number { return Math.hypot(b.x - a.x, b.y - a.y); }
```

```ts
// main.ts
import distance, { add, circleArea, PI_ROUNDED, type Point } from "./math.ts";
import * as math from "./math.ts";

console.log("1. runtime exports of math.ts:", Object.keys(math).join(", "), "| PI_ROUNDED:", PI_ROUNDED);
// → 1. runtime exports of math.ts: PI_ROUNDED, add, circleArea, default | PI_ROUNDED: 3.14
```

The namespace object has no `Point`: interfaces and type aliases exist only for the compiler.

### Modules vs scripts

A file with a top-level `import` or `export` is a **module**: its declarations are private unless exported. A file with neither is a **script**: its top-level declarations are global and shared with every other script in the compilation. Two scripts that both declare `const shared` collide, and so does a script that declares `const name`, because `lib.dom.d.ts` already declares a global `name`:

```ts
// s1.ts and s2.ts, compiled together with --module esnext
const shared = 1;
// ❌ Error: Cannot redeclare block-scoped variable 'shared'.
```

Two fixes: add `export {};` to make a file a module (the demos in these notes do this), or set `"moduleDetection": "force"`, which treats every non-declaration file as a module. `tsc --init` writes that setting into new projects. With `--module nodenext`, TypeScript already treats these files as separate modules, as Node would.

### The import path is what runs

TypeScript does not rewrite import paths (with one opt-in exception, below). The string you write is the string Node or the bundler sees, so it must point at a file that exists **at runtime**:

| You write | Works when |
| --- | --- |
| `"./math"` | A bundler (Vite, the Angular CLI's esbuild) resolves it; Node's ES module loader does not |
| `"./math.js"` | `tsc` compiles `math.ts` to `math.js` and Node runs the output; TypeScript maps `.js` back to `math.ts` while type-checking |
| `"./math.ts"` | Node runs the `.ts` source directly (type stripping), or a bundler; needs `allowImportingTsExtensions` |

The demo uses `.ts` extensions because `node main.ts` loads the source files themselves. With `"./math.js"`, `tsc` would be happy but Node would fail with `ERR_MODULE_NOT_FOUND`, because no `math.js` exists.

## `import type` and `export type`

### Why type-only imports exist

Node's type stripping, esbuild, swc and Babel all compile **one file at a time**. When they see `import { TaskItem } from "./types.ts"`, they cannot know whether `TaskItem` is a type (delete the import) or a value (keep it), because that is decided in another file. So they keep it, and the runtime then looks for an export that does not exist:

```ts
// ❌ bad.ts: tsc (without verbatimModuleSyntax) accepts this
import { User } from "./types.ts";   // User is an interface
const u: User = { id: 1, name: "Ann" };
```

```text
$ node bad.ts
SyntaxError: The requested module './types.ts' does not provide an export named 'User'
```

`import type` removes the ambiguity: the whole statement is deleted when types are stripped.

```ts
// ✅ main.ts
import type { TaskItem, TaskStatus } from "./types.ts";               // removed entirely
import distance, { add, circleArea, PI_ROUNDED, type Point } from "./math.ts";   // only Point is removed
```

| Form | What remains in the JavaScript |
| --- | --- |
| `import type { A } from "./x"` | Nothing |
| `import { type A } from "./x"` | `import {} from "./x"`: the module still loads, for its side effects |
| `import { type A, b } from "./x"` | `import { b } from "./x"` |
| `export type { A } from "./x"` | Nothing (a type-only re-export) |

A type-only import cannot be used as a value:

```ts
import type { Box } from "./b.ts";   // Box is a class
const x = new Box();
// ❌ Error: 'Box' cannot be used as a value because it was imported using 'import type'.
```

### `verbatimModuleSyntax` enforces it

`verbatimModuleSyntax: true` (TypeScript 5.0) makes the rule simple: imports without `type` are kept exactly as written, imports with `type` are removed, so you must mark every type-only import:

```ts
import { User } from "./types.ts";
// ❌ Error: 'User' is a type and must be imported using a type-only import when 'verbatimModuleSyntax' is enabled.
```

It replaces the older `importsNotUsedAsValues` and `preserveValueImports` options, and it reports the same per-file problems as `isolatedModules`, such as re-exporting a type without `export type`. `tsc --init` turns it on. The Angular CLI's generated config uses `isolatedModules` for the same reason: its esbuild-based build compiles files one at a time.

## Module Resolution

Two options decide how imports work:

- **`module`**: which module system the code is written for and emitted as (`nodenext`, `esnext`, `preserve`, `commonjs`, ...), and with `nodenext`, whether each file is ESM or CommonJS.
- **`moduleResolution`**: how a specifier such as `"./math.ts"` or `"rxjs"` is turned into a file. It usually follows from `module`.

| Setting | Models | Relative imports | Use for |
| --- | --- | --- | --- |
| `nodenext` (`node16`, `node18`, `node20` pin a specific Node version's rules) | Node's real rules | Need an extension; `package.json` `"exports"` and `"type"` apply | Code that Node runs: servers, CLIs, scripts, and libraries (their output works for both Node and bundlers) |
| `bundler` (with `module: esnext` or `preserve`) | Vite, esbuild, webpack | Extension and `/index` optional; `"exports"` apply | Front-end apps built by a bundler, including Angular |
| `node10` (formerly `node`) | Node before ES module support | Extension optional | Nothing new; deprecated in TypeScript 6 |
| `classic` | TypeScript 1.x | | Nothing; deprecated |

`module: preserve` (TypeScript 5.4) keeps imports exactly as written for a bundler and implies `moduleResolution: bundler`. Recent Angular CLI versions generate `"module": "preserve"`.

TypeScript 6 rejects the old setting outright:

```text
error TS5107: Option 'moduleResolution=node10' is deprecated and will stop functioning in TypeScript 7.0. Specify compilerOption '"ignoreDeprecations": "6.0"' to silence this error.
```

### `nodenext` follows Node exactly

Under `nodenext`, an extensionless relative import in an ES module is an error, because Node would fail on it:

```ts
import { add } from "./math";
// ❌ Error: Relative import paths need explicit file extensions in ECMAScript imports when '--moduleResolution' is 'node16' or 'nodenext'. Did you mean './math.js'?
```

It also decides each file's format the way Node does: `.mts` is ESM, `.cts` is CommonJS, and a `.ts` file is ESM only when the nearest `package.json` has `"type": "module"`. The demo folder has no `package.json`, so `tsc --module nodenext` treats `main.ts` as CommonJS while Node, which detects `import` syntax, runs it as ESM. The demo type-checks either way, but two things break in that situation: top-level `await` (`The current file is a CommonJS module and cannot use 'await' at the top level.`), and `verbatimModuleSyntax`, which reports `ECMAScript imports and exports cannot be written in a CommonJS file under 'verbatimModuleSyntax'.` A real Node project adds `"type": "module"` to `package.json`, and both problems disappear.

### Settings for running `.ts` files directly

| Option | Purpose |
| --- | --- |
| `allowImportingTsExtensions` | Allow `import "./math.ts"`. Only with `noEmit` or `emitDeclarationOnly` (or the next option), because the emitted `.js` would point at a `.ts` file |
| `rewriteRelativeImportExtensions` (TypeScript 5.7) | Allow `.ts` imports **and** rewrite them to `.js` in the output, so the same source runs under Node directly and after `tsc` |
| `erasableSyntaxOnly` (TypeScript 5.8) | Reject syntax that type stripping cannot erase (enums, parameter properties, namespaces with values); see [Topic 7](../07-enums-and-alternatives/notes.md) |

To type-check the demo the way Node runs it:

```bash
tsc --noEmit --strict --target es2022 --lib es2022,dom --module nodenext --allowImportingTsExtensions main.ts
```

When resolution surprises you, ask the compiler: `tsc --traceResolution` prints every lookup it makes, and `tsc --explainFiles` prints why each file is part of the program.

## Declaration Files (`.d.ts`)

A declaration file contains only types: function signatures without bodies, interfaces, classes without method bodies, `declare`d variables. It produces no JavaScript. Declaration files have three sources.

**1. Generated by `tsc`.** With `"declaration": true`, every compiled `.ts` file gets a `.d.ts` next to its `.js`. This is what `math.ts` produces with `--declaration --emitDeclarationOnly`:

```ts
export declare const PI_ROUNDED = 3.14;
export declare function add(a: number, b: number): number;
export declare function circleArea(radius: number): number;
export interface Point {
    x: number;
    y: number;
}
export default function distance(a: Point, b: Point): number;
```

Libraries publish this `.js` plus `.d.ts` pair and point to the types from `package.json` (the `"types"` field, or a `"types"` condition inside `"exports"`). Most modern packages, including Angular and RxJS, ship their own types this way.

**2. Written by hand** for JavaScript that has none. When `main.ts` imports `"./legacy-format.js"`, TypeScript looks for `legacy-format.ts` and then `legacy-format.d.ts` next to it (`.d.mts` for an `.mjs` file):

```ts
// legacy-format.d.ts
export declare const UNITS: readonly string[];
export declare function formatBytes(bytes: number, decimals?: number): string;
export default function slugify(text: string): string;
```

```ts
// main.ts
import slugify, { formatBytes, UNITS } from "./legacy-format.js";

console.log("3. formatBytes:", formatBytes(1536), "|", formatBytes(5_242_880, 2), "| units:", UNITS.length);
// → 3. formatBytes: 1.5 KB | 5.00 MB | units: 4

function neverCalled(): string {
  // @ts-expect-error Argument of type 'string' is not assignable to parameter of type 'number'.
  return formatBytes("1536");
}
```

The compiler trusts a `.d.ts` completely and never compares it with the `.js`. If the declaration says `formatBytes` returns a `string` and the code returns `undefined`, nothing warns you.

**3. Shipped with TypeScript**, for the runtime environment. The `lib` option selects them: `lib.es2022.d.ts` declares `Promise`, `Array.prototype.at` and the rest of the language; `lib.dom.d.ts` declares `document`, `fetch` and `console`. Without `dom` (or `@types/node`), even `console` is unknown:

```text
error TS2584: Cannot find name 'console'. Do you need to change your target library? Try changing the 'lib' compiler option to include 'dom'.
```

| C# / .NET | TypeScript |
| --- | --- |
| Reference assembly: metadata, no method bodies | `.d.ts`: types, no code |
| Generated by the compiler (`ProduceReferenceAssembly`) | Generated by `tsc` (`declaration: true`) |
| Inside the NuGet package (`ref/` folder) | Inside the npm package (`"types"` in `package.json`) |
| The runtime checks that the implementation assembly matches | Nothing checks that the `.js` matches its `.d.ts` |

## `@types/*` Packages

For a package written in JavaScript that ships no types, the community maintains declarations in the **DefinitelyTyped** repository, published to npm as `@types/<package>`. There are three cases:

| The package... | What you do |
| --- | --- |
| Ships its own `.d.ts` (Angular, RxJS, Zod, most modern packages) | Nothing |
| Has types on DefinitelyTyped (`@types/node`, `@types/lodash`, `@types/express`) | `npm install -D @types/<name>`, matching the library's major version |
| Has neither | Write a `.d.ts` with `declare module "<name>"` (next section) |

When types are missing, strict mode reports:

```text
error TS7016: Could not find a declaration file for module 'fakemod'. '.../node_modules/fakemod/index.js' implicitly has an 'any' type.
  Try `npm i --save-dev @types/fakemod` if it exists or add a new declaration (.d.ts) file containing `declare module 'fakemod';`
```

### TypeScript 6: global `@types` are no longer automatic

There are two ways an `@types` package is used. **Imported** packages (`import express from "express"`) always find `@types/express`. **Global** ones, which declare globals rather than exports (`@types/node` declares `process` and `Buffer`, test-runner types declare `describe` and `it`), used to be loaded automatically from every `node_modules/@types` folder. In TypeScript 6 the `types` option defaults to `[]`, so they are not, and you list the ones you want:

```json
{
  "compilerOptions": {
    "types": ["node"]
  }
}
```

`"types": ["*"]` restores the old behaviour. A project upgraded to TypeScript 6 that suddenly reports `Cannot find name 'process'` or `Cannot find name 'describe'` needs this change.

## `declare`: Types for Things That Exist Elsewhere

`declare` tells the compiler "this exists at runtime; here is its type". It emits nothing. Use it for values that something other than your TypeScript code provides:

```ts
declare const __APP_VERSION__: string;   // replaced by the bundler's define option at build time
declare function gtag(command: "event", name: string, params?: Record<string, unknown>): void;   // from a <script> tag
```

The demo uses it for Node's `process`, whose real types (`@types/node`) are not installed:

```ts
declare const process: { readonly versions: { readonly node: string } };
console.log("4. Node major version:", process.versions.node.split(".")[0]);
// → 4. Node major version: 24
```

`declare module "<name>"` describes a whole package, and two short forms are common:

```ts
// types/vendor.d.ts
declare module "tiny-color" {
  export function lighten(hex: string, amount: number): string;
}

declare module "legacy-charts";   // shorthand: every import from it is `any`

declare module "*.svg" {          // wildcard: lets `import logoUrl from "./logo.svg"` type-check
  const url: string;
  export default url;
}
```

A `declare` is a promise you make to the compiler. If it is wrong, the compiler believes you and the code crashes at runtime, so keep hand-written declarations small and close to what you actually use.

## Global Augmentation and Module Augmentation

Sometimes you need to **add** to a type you do not own: a property your code puts on `window`, or a field a plugin adds to a library's interface. Both use declaration merging ([Topic 4](../04-interfaces-and-type-aliases/notes.md)): interfaces with the same name in the same scope merge into one.

### Global augmentation: `declare global`

```ts
// analytics.ts (a module: it has an export)
declare global {
  interface Window {
    dataLayer: unknown[];
  }
}

window.dataLayer = [];
export {};
```

The demo adds a global variable:

```ts
declare global {
  var appVersion: string;   // must be `var`: only var declarations become properties of globalThis
}
globalThis.appVersion = "1.4.0";
console.log("4. globalThis.appVersion:", appVersion);
// → 4. globalThis.appVersion: 1.4.0
```

With `let` instead of `var`, `globalThis.appVersion = ...` fails with `Property 'appVersion' does not exist on type 'typeof globalThis'.`, matching JavaScript, where top-level `let` does not create a `globalThis` property. `declare global` is only allowed in a module; in a script file the error is `Augmentations for the global scope can only be directly nested in external modules or ambient module declarations.` That is why such `.d.ts` files often end with `export {};`.

### Module augmentation: `declare module "..."` around existing declarations

Inside a module, `declare module "<specifier>" { ... }` reopens another module and merges new members into its interfaces. The demo adds `tags` to the `TaskItem` interface from `types.ts`:

```ts
declare module "./types.ts" {
  interface TaskItem {
    tags?: string[];
  }
}

const task: TaskItem = { id: "1", title: "Write the modules note", status, tags: ["typescript"] };
console.log("2. task:", task.title, "|", task.status, "| tags:", task.tags);
// → 2. task: Write the modules note | InProgress | tags: [ 'typescript' ]
```

Libraries use the same mechanism for extension points: a web framework's `Request` interface that your authentication middleware extends with a `user` property, or a configuration interface that each plugin extends with its own options. Augmentation can merge into existing interfaces and add overloads, but it can only add types; the runtime value must really be there.

| C# | TypeScript |
| --- | --- |
| `partial class` (only within one assembly) | Declaration merging, across modules and packages |
| Extension methods add callable behaviour | Augmentation adds types only; your code must add the value |
| No way to add members to another assembly's type | `declare global` / `declare module` |

## Common Mistakes

- **Importing a type without `type`.** `tsc` may accept it, but Node's type stripping and other per-file compilers keep the import and the runtime fails. Turn on `verbatimModuleSyntax`.
- **Writing `"./math.js"` and running the `.ts` sources with Node.** No `.js` file exists. Use `.ts` extensions with `allowImportingTsExtensions` (or `rewriteRelativeImportExtensions` if you also emit).
- **Using `bundler` resolution for code Node runs.** Extensionless imports type-check and then fail at runtime with `ERR_MODULE_NOT_FOUND`.
- **Leaving `"type": "module"` out of `package.json` with `nodenext`.** Every `.ts` file is treated as CommonJS: no top-level `await`, and `verbatimModuleSyntax` errors on every import.
- **Using `let` or `const` in `declare global` for a value you assign to `globalThis`.** Only `var` creates a `globalThis` property.
- **Writing `declare global` in a file with no import or export.** Add `export {};`.
- **Treating a hand-written `.d.ts` as checked.** Nothing compares it with the JavaScript. Keep it minimal, and prefer converting the file to TypeScript.
- **Installing `@types/x` for a package that ships its own types.** The two can conflict; check the package's `package.json` for `"types"` first.
- **Upgrading to TypeScript 6 and losing `process` or `describe`.** List global type packages in `"types"`.

## Key Takeaways

- TypeScript uses ES module syntax; types can be exported and imported, and they vanish from the JavaScript.
- `import type` (and `verbatimModuleSyntax` to enforce it) is required for tools that compile one file at a time, including Node's type stripping.
- TypeScript does not rewrite import paths: write the path that exists at runtime.
- `nodenext` models Node (extensions required, format from `package.json` `"type"`); `bundler` models Vite, esbuild and the Angular CLI. `node10` is deprecated in TypeScript 6.
- A `.d.ts` file is types without code: generated with `declaration: true`, written by hand for JavaScript, or installed as `@types/*`.
- TypeScript 6 no longer loads global `@types` packages automatically; list them in `"types"`.
- `declare` describes values that exist at runtime; `declare global` and `declare module` add to types you do not own, through declaration merging.

## Interview Questions

### Junior (0–1 year)

**Q1. When is a TypeScript file a module, and when is it a script? Why does it matter?**
A file with a top-level `import` or `export` is a module; its declarations are private unless exported. A file with neither is a script, and its top-level declarations are global, shared with every other script in the compilation. That causes surprising "Cannot redeclare block-scoped variable" errors, including clashes with DOM globals such as `name`. Add `export {};` or set `"moduleDetection": "force"` so every file is a module.

**Q2. What is a `.d.ts` file, and when do you need one?**
A declaration file contains only type information: signatures, interfaces, declared variables, no executable code. You meet three kinds: generated by `tsc` with `declaration: true` when publishing a library, shipped with TypeScript for the runtime (`lib.dom.d.ts`), and written by hand or installed from `@types/*` for JavaScript code that has no types. You write one when you use a JavaScript module or global that nobody has typed.

**Q3. What are `@types/*` packages?**
They are type declarations for JavaScript packages that do not ship their own, maintained in the DefinitelyTyped repository and published to npm under the `@types` scope, for example `@types/node` or `@types/express`. Install them as dev dependencies, with a major version that matches the library. Packages that include their own `.d.ts` files, such as Angular and RxJS, need no `@types` package.

**Q4. What does `import type` do?**
It imports only types, and the whole statement is removed from the JavaScript. Tools that compile one file at a time (Node's type stripping, esbuild, swc) cannot tell whether an import is a type or a value, so without `import type` they keep it, and the runtime fails because the module has no such export. The inline form `import { type A, b }` removes only `A`.

**Q5. What does the `declare` keyword do?**
It tells the compiler that something exists at runtime and what its type is, without emitting any code. Typical uses: a global injected by the bundler (`declare const __APP_VERSION__: string`), a function from a third-party `<script>` tag, or a whole untyped package (`declare module "legacy-charts"`). If the declaration is wrong, the compiler still believes it and the error appears at runtime.

### Mid-level (2–4 years)

**Q6. `tsc` reports no errors, but `node main.ts` fails with "The requested module './types.ts' does not provide an export named 'User'". Why, and how do you prevent it?**
`User` is an interface, imported with a plain `import { User }`. `tsc` sees the whole program and elides type-only imports, but Node's type stripping works per file and cannot know `User` is a type, so it keeps the import and the ES module loader looks for a runtime export named `User`. Fix it with `import type { User }`, and turn on `verbatimModuleSyntax` so the compiler reports every unmarked type import as an error (`'User' is a type and must be imported using a type-only import...`).

**Q7. When do you use `moduleResolution: "bundler"`, and when `"nodenext"`?**
Choose the one that matches what will actually load the code. An Angular or Vite app is bundled, so `bundler` (or `module: preserve`, which implies it) lets you write extensionless imports and still respects `package.json` `"exports"`. Code that Node runs (an API, a CLI, build scripts) needs `nodenext`, which enforces Node's rules: explicit extensions and ESM or CommonJS per file from `package.json` `"type"`. Libraries also use `nodenext`, because output that satisfies Node's stricter rules also works in bundlers.

**Q8. Why do TypeScript imports often end in `.js` when the file on disk is `.ts`?**
TypeScript does not rewrite import paths, and in a project compiled by `tsc` the code that runs is the emitted `math.js`. So the source must name the output file, and TypeScript maps `"./math.js"` back to `math.ts` for type-checking. Running the `.ts` sources directly (Node's type stripping, Deno, Bun) is the opposite case: there is no `.js` file, so you write `"./math.ts"` with `allowImportingTsExtensions`, or use `rewriteRelativeImportExtensions` (TypeScript 5.7) to write `.ts` and have `tsc` emit `.js`.

**Q9. An import fails with TS7016, "Could not find a declaration file for module". What are your options?**
First check whether the package has types on DefinitelyTyped and install `@types/<name>`. If not, write a declaration file: `declare module "<name>" { ... }` with the few functions you use, typed as precisely as you can, or the shorthand `declare module "<name>";` as a temporary escape hatch that makes everything `any`. Longer term, prefer a typed alternative package. Do not turn off `noImplicitAny` to silence it.

**Q10. How do you add a property to `window`, or to a library's `Request` type?**
For globals, put `declare global { interface Window { dataLayer: unknown[] } }` in a module file (one with an `import` or `export`); the interface merges with the built-in `Window`. For a library type, use module augmentation: `declare module "<library-module>" { interface Request { user?: AuthUser } }` inside a module, using the module that actually declares the interface. Both only add types; your code or the library must really set the value at runtime.

**Q11. After upgrading to TypeScript 6, the build reports `Cannot find name 'process'` and `Cannot find name 'describe'`. Nothing else changed. Why?**
TypeScript 6 changed the default of the `types` option to `[]`. Before, every package in `node_modules/@types` was loaded automatically, which is how globals from `@types/node` and test-runner type packages appeared everywhere. Now global type packages must be listed, for example `"types": ["node"]` in the app's tsconfig and the test runner's types in the test tsconfig. Imported packages are unaffected. `"types": ["*"]` restores the old behaviour, but listing them is better: test globals stop leaking into application code.

### Senior (5+ years)

**Q12. You publish an internal TypeScript library consumed by Angular apps (bundler resolution) and Node services (`nodenext`). How do you make sure its types work for every consumer?**
Compile with `module` and `moduleResolution` set to `nodenext`, so the emitted code and declaration files follow Node's strict rules, which bundlers also accept; emit `declaration` and `declarationMap` (so "go to definition" opens the source); describe every entry point in `package.json` `"exports"` with a `"types"` condition next to the JavaScript it describes; and avoid global augmentations in a library unless they are its purpose. Test from the consumer's side, not the library's: compile a small fixture project per resolution mode in CI, and run a package-type checker such as "Are the Types Wrong?" on the packed tarball. Recommendation: one ESM build checked under `nodenext`, explicit `"exports"` with types, and consumer fixture tests in CI.

**Q13. A hand-written `.d.ts` for an internal JavaScript module said a function returned `Task[]`; it actually returned `Task[] | null` after a change, and production crashed. How do you stop this class of bug?**
A `.d.ts` is never checked against the code it describes, so it drifts silently whenever the JavaScript changes. Options, in order of preference: convert the module to TypeScript, so types and code are one file; if that is not possible yet, add JSDoc types to the JavaScript and type-check it with `allowJs` and `checkJs`, or generate the `.d.ts` from the JSDoc with `declaration`; keep any remaining hand-written declarations narrow and owned by the module's team, with tests that call the real module through its declared types; and at system boundaries, validate data at runtime ([Topic 17](../17-runtime-validation-and-api-contracts/notes.md)). Recommendation: treat hand-written declarations as temporary, track them, and migrate the riskiest modules to TypeScript first.

**Q14. Global augmentations are spreading across a large Angular codebase (`window.config`, `window.currentUser`, extra properties on `Array.prototype`). What is the problem and what do you recommend?**
Every augmentation changes the type of a shared global for the whole program, so it is visible from code that never set it up, hides load-order dependencies (the property exists in the types before the code that assigns it has run), makes tests depend on global state, and can collide with a library or a future platform API using the same name. Prototype extensions are worse: they change behaviour for every library. In Angular the alternative is dependency injection: provide configuration and the current user through an `InjectionToken` or a service ([Angular DI](../../02-angular/11-dependency-injection-and-services/notes.md)), and use utility functions instead of prototype methods. Recommendation: allow global augmentation only for globals a third-party script really creates (such as an analytics queue), keep each one in a single typed module, and lint against new ones.

**Q15. Code type-checks in the editor but fails in CI, or the build resolves a different version of a type than the editor shows. How do you debug module resolution problems?**
Confirm what each tool actually uses: `tsc --showConfig` prints the effective configuration after `extends`; check that the editor uses the workspace TypeScript version and the same tsconfig (an Angular workspace has several: app, spec, server). Then ask the compiler: `tsc --explainFiles` lists every file in the program and why it was included (which import pulled in which `@types` package or duplicate dependency), and `tsc --traceResolution` shows each lookup step for a specifier. Common causes are two copies of a package in `node_modules`, a `paths` mapping that only one tool reads, `types` differences between tsconfigs, and case differences that Windows ignores but Linux CI does not. Recommendation: run the exact CI type-check command locally, keep one shared base tsconfig, and dedupe dependencies before changing any resolution settings.

> **Note:** Related questions answered elsewhere: [JavaScript Modules](../../../Phase3-FrontEnd/03-javascript/15-modules/notes.md) (named vs default exports, CommonJS vs ESM, dynamic `import()`, barrels, the `"exports"` field), [Why TypeScript, and setup](../01-why-typescript-and-setup/notes.md) (running `.ts` files with Node and `tsx`), [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md) (`paths`, project references, `skipLibCheck`, `target` and `lib`).

## References

- [TypeScript Handbook: Modules](https://www.typescriptlang.org/docs/handbook/2/modules.html)
- [TypeScript: Modules reference (theory, module and moduleResolution)](https://www.typescriptlang.org/docs/handbook/modules/introduction.html)
- [TypeScript: Choosing compiler options for modules](https://www.typescriptlang.org/docs/handbook/modules/guides/choosing-compiler-options.html)
- [TypeScript: Declaration files introduction](https://www.typescriptlang.org/docs/handbook/declaration-files/introduction.html)
- [TypeScript Handbook: Declaration Merging (global and module augmentation)](https://www.typescriptlang.org/docs/handbook/declaration-merging.html)
- [TypeScript TSConfig reference: types](https://www.typescriptlang.org/tsconfig/#types)
- [TypeScript TSConfig reference: verbatimModuleSyntax](https://www.typescriptlang.org/tsconfig/#verbatimModuleSyntax)
- [Node.js: Modules: TypeScript](https://nodejs.org/api/typescript.html)
- [DefinitelyTyped repository](https://github.com/DefinitelyTyped/DefinitelyTyped)
