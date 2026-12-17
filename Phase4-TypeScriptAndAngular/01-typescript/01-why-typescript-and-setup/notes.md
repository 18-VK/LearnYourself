# Why TypeScript, and Setup

> TypeScript · Topic 1 · Demo: [script.ts](script.ts) · Run: `node script.ts` (Node 24 runs TypeScript directly)

TypeScript is JavaScript with static types added on top. You write type annotations (`id: number`), a compiler checks that the code uses values consistently, and then the types are removed and plain JavaScript runs. It exists because JavaScript finds most mistakes only at runtime, in front of the user, and that does not scale to large codebases and teams. Angular is written in TypeScript, so every Angular file you open uses it. This note covers what TypeScript is, type erasure (the most important difference from C#), why you need Node and npm, the `tsc` compiler and a first `tsconfig.json`, the ways to run a `.ts` file, and editor support.

## What TypeScript is

TypeScript is a **superset of JavaScript**: valid JavaScript is valid TypeScript syntax, and TypeScript adds a type layer. The TypeScript compiler (`tsc`) does two separate jobs:

1. **Type-check**: read the code and the annotations, and report errors such as passing a string where a number is expected.
2. **Emit**: remove the types and write `.js` files, optionally rewriting newer JavaScript syntax for older runtimes.

The two jobs are independent. A file with type errors still produces JavaScript by default, and tools such as Node and `tsx` do only the second job (they remove types without checking them).

| | C# with Roslyn | TypeScript with `tsc` |
| --- | --- | --- |
| Source | `.cs` | `.ts` |
| Output | IL in a `.dll`, plus metadata that describes every type | Plain `.js` with no type information |
| Types at runtime | Yes: `GetType()`, `typeof(T)`, `is`, reflection, attributes | No: annotations, interfaces and type aliases are erased |
| Code with type errors | Does not build | Still emits JavaScript unless you set `noEmitOnError` |
| Runtime | The .NET runtime (CLR) | Any JavaScript engine: browser, Node, Deno, Bun |
| Type system | Nominal: a type matches only if it is declared to | Structural: any value with the right shape matches ([Topic 4](../04-interfaces-and-type-aliases/notes.md)) |

## Why TypeScript exists

JavaScript is dynamically typed: a variable can hold any value, and a mistake shows up only when that line runs. The demo's `addHours` function shows a typical bug:

```ts
function addHours(start: number, hours: number): number {
  return start + hours;
}

addHours("9", 2);
// ❌ Error: Argument of type 'string' is not assignable to parameter of type 'number'.
// Without TypeScript this runs and returns "92": + concatenates when one side is a string.
```

In plain JavaScript nothing complains. The function returns the string `"92"`, and the bug surfaces later, somewhere else. TypeScript reports it in the editor, at the call site, before the code runs.

What you get in practice:

- **Errors found before runtime**: typos in property names, missing arguments, `undefined` where a value is required, wrong types in API calls.
- **Tooling**: IntelliSense, go to definition, find all references and safe rename work across the whole codebase, because the editor knows the types.
- **Refactoring with confidence**: rename a property in an interface and the compiler lists every place that must change, as it does in C#.
- **Documentation that cannot go stale**: a function signature tells you what it accepts and returns, and the compiler keeps it true.

The cost is a build step and some time spent writing types. For anything larger than a small script, and for any Angular app, that trade is worth it.

## Type erasure: types exist only at compile time

**Type erasure** means the compiler checks the types and then removes them. Nothing of an `interface`, a `type` alias or an annotation exists when the code runs. The demo shows it:

```ts
interface Task {
  id: number;
  title: string;
  done: boolean;
}

function describe(task: Task): string {
  return `#${task.id} ${task.title} [${task.done ? "x" : " "}]`;
}

const task: Task = { id: 1, title: "Install Node 24", done: true };
console.log("1. describe:", describe(task));
// → 1. describe: #1 Install Node 24 [x]

console.log("2. source at runtime:", describe.toString().split("\n")[0]);
// → 2. source at runtime: function describe(task      )         {
```

Line 2 prints the function as Node actually runs it: `: Task` and `: string` were replaced by spaces. Node replaces types with whitespace (rather than deleting them) so that line and column numbers in stack traces still match your source.

Because the interface is gone, code cannot refer to it at runtime:

```ts
console.log(Task);
// ❌ Error: 'Task' only refers to a type, but is being used as a value here.
// If you run it anyway: ReferenceError, "Task is not defined" (demo line 3)

console.log(typeof task, Object.keys(task).join(","));
// → object id,title,done   (just a plain JavaScript object, demo line 4)
```

What erasure means for a C# developer:

| You might expect (from C#) | What happens in TypeScript |
| --- | --- |
| `if (x is ITask)` checks the type at runtime | There is no `ITask` at runtime. You check the *value* instead (`typeof`, `in`, a property), see [Type narrowing](../06-type-narrowing/notes.md) |
| `typeof(T)` inside a generic method | Generic type arguments are erased too ([Generics](../09-generics/notes.md)) |
| Model binding rejects bad JSON | Nothing checks JSON against your interface. `response.json()` is trusted as-is ([Runtime validation](../17-runtime-validation-and-api-contracts/notes.md)) |
| A build with errors does not run | Node and `tsx` run the code anyway; only `tsc` reports the errors |

The demo's last two lines make the point. Both have type errors (marked `// @ts-expect-error`, which tells `tsc` the error is intended), and Node runs them anyway:

```ts
const end = addHours("9", 2);
console.log("5. addHours('9', 2):", end, "| typeof:", typeof end);
// → 5. addHours('9', 2): 92 | typeof: string

console.log("6. typo:", task.titel);
// ❌ Error: Property 'titel' does not exist on type 'Task'. Did you mean 'title'?
// → 6. typo: undefined
```

### Erasable and non-erasable syntax

Most TypeScript is **erasable**: delete the annotations and valid JavaScript remains. A few older features generate JavaScript code of their own, so they cannot simply be deleted:

| Feature | Why it is not erasable | Where it is covered |
| --- | --- | --- |
| `enum` | Compiles to an object that exists at runtime | [Enums and alternatives](../07-enums-and-alternatives/notes.md) |
| Parameter properties (`constructor(public name: string)`) | Generates `this.name = name` | [Classes](../08-classes/notes.md) |
| `namespace` containing values | Generates an object | [Modules and declaration files](../13-modules-and-declaration-files/notes.md) |
| `import x = require(...)` (import aliases) | Generates a `require` call | Topic 13 |
| Decorators | Not stripped by Node; need a compiler that transforms them | [Decorators](../15-decorators/notes.md) |

This matters because of how you run TypeScript today (next sections): Node only strips types, so it refuses non-erasable syntax.

## Installing Node and npm

The TypeScript compiler, the Angular CLI, test runners and linters are all JavaScript programs. **Node.js** runs JavaScript outside a browser, and **npm** (installed with Node) downloads those tools into your project. The production server for an Angular app does not need either; see [Why Node.js and npm are needed](../../../Redis_NginxAndDocker/05-angular-dotnet-roadmap.md#why-nodejs-and-npm-are-needed-even-with-an-aspnet-core-backend) in the roadmap for the full picture.

Install a Node LTS release from nodejs.org, or with a version manager such as `nvm-windows` or `fnm` if you need several versions side by side. These notes assume Node 24, which can run `.ts` files directly.

```bash
node --version          # v24.x
npm --version

mkdir ts-playground && cd ts-playground
npm init -y                          # creates package.json
npm install --save-dev typescript    # adds TypeScript to devDependencies and node_modules/
npx tsc --version                    # runs the project's own copy of tsc
```

| npm | .NET equivalent |
| --- | --- |
| `package.json` | The `.csproj` (`<PackageReference>` items) |
| `package-lock.json` | `packages.lock.json` |
| `npm install --save-dev typescript` | `dotnet add package` for a build-time tool |
| `node_modules/` | The NuGet packages folder, but per project |
| `npx tsc` | Running a tool restored for this project (`dotnet tool run`) |

Install TypeScript **per project** (`--save-dev`), not globally. The version is then pinned in `package.json` and the lockfile, so every developer and the CI build use the same compiler, the way a `PackageReference` pins a NuGet version.

## The compiler: `tsc`

Given a file name, `tsc` checks it and writes a `.js` file next to it:

```ts
// hello.ts
function greet(name: string): string {
  return `Hello, ${name}`;
}
console.log(greet("TypeScript"));
```

```bash
npx tsc hello.ts     # writes hello.js
node hello.js        # Hello, TypeScript
```

```js
// hello.js (emitted)
"use strict";
function greet(name) {
    return `Hello, ${name}`;
}
console.log(greet("TypeScript"));
```

Errors use the format `file(line,column): error TSnnnn: message`:

```text
src/hello.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.
```

The `TSnnnn` code is stable and searchable, like a `CS0029` in C#.

Common ways to call it:

| Command | What it does |
| --- | --- |
| `tsc` | Compiles the project described by `tsconfig.json` in the current folder |
| `tsc -p path/to/tsconfig.json` | Compiles a specific project |
| `tsc --noEmit` | Type-checks only; writes nothing. The usual CI check when another tool produces the JavaScript |
| `tsc --watch` | Recompiles on every save |
| `tsc --noEmitOnError` | Writes no output if there are errors (by default it emits anyway) |
| `tsc --init` | Creates a starter `tsconfig.json` |

> **Note:** TypeScript 6 changed several defaults: `strict` is now on by default, and some old options are deprecated ahead of TypeScript 7, a native port of the compiler. It also refuses `tsc file.ts` when a `tsconfig.json` is present: `error TS5112: tsconfig.json is present but will not be loaded if files are specified on commandline. Use '--ignoreConfig' to skip this error.` Run plain `tsc` to use the config.

## A first `tsconfig.json`

`tsconfig.json` marks the root of a TypeScript project and holds its compiler options, the way a `.csproj` holds `<Nullable>`, `<LangVersion>` and the output path. `tsc --init` writes a long, commented file. A minimal one for a small Node project that compiles `src/` into `dist/`:

```json
{
  "compilerOptions": {
    "target": "es2022",
    "module": "nodenext",
    "strict": true,
    "rootDir": "src",
    "outDir": "dist",
    "sourceMap": true
  },
  "include": ["src"]
}
```

| Option | Meaning | C# parallel |
| --- | --- | --- |
| `target` | Which JavaScript version to emit; newer syntax is rewritten for older targets | Target framework, loosely |
| `module` | Which module system to emit and how imports are resolved (`nodenext` for Node, `esnext`/`preserve` with a bundler) | — |
| `strict` | Turns on the whole family of strict checks, including null checks | `<Nullable>enable</Nullable>` and more |
| `rootDir` / `outDir` | Where sources are and where `.js` goes | `bin/`, `obj/` |
| `sourceMap` | Writes `.js.map` files so debuggers show the `.ts` source | `.pdb` files |
| `include` | Which files belong to the project | The `.csproj` file globs |

If you only run `.ts` files with Node and use `tsc` purely as a checker, the Node documentation recommends a config like this one:

```json
{
  "compilerOptions": {
    "target": "esnext",
    "module": "nodenext",
    "strict": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true
  }
}
```

With it, `tsc` reports exactly the things Node would fail on: an `enum` or parameter property (`error TS1294: This syntax is not allowed when 'erasableSyntaxOnly' is enabled.`), a type imported without `import type` (`error TS1484`), and an import without a file extension (`error TS2835`).

Every option, the `strict` family, `lib`, `paths` and project references are in [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md). For now: always keep `strict` on.

## Running `.ts` files

| Way | Type-checks? | Non-erasable syntax (`enum`, ...) | Reads `tsconfig.json`? | Typical use |
| --- | --- | --- | --- | --- |
| `node script.ts` | No | Error | No | Scripts, demos, small tools |
| `npx tsx script.ts` | No | Yes | Yes | Dev loops, scripts in older codebases |
| `tsc`, then `node dist/script.js` | Yes | Yes | Yes | Building a Node app for production |
| Angular CLI (`ng serve`, `ng build`) | Yes | Yes | Yes | Angular apps; you rarely call `tsc` yourself |

Whatever runs the code, run `tsc --noEmit` separately (in the editor, a pre-commit hook or CI), because only `tsc` checks types.

### Node's built-in type stripping

Node can run a `.ts` file directly. This **type stripping** is on by default since Node 23.6 and 22.18, and is marked stable in Node 24.12 and later. Node replaces the type syntax with spaces and runs what is left:

```bash
node script.ts
```

The limits, all from Node's TypeScript documentation and confirmed with Node 24:

- **No type checking.** A file full of type errors runs (demo lines 5 and 6).
- **`tsconfig.json` is ignored.** No `paths` aliases, no downlevelling to an older `target`.
- **Erasable syntax only.** An `enum` or a parameter property stops the file before it starts:

```text
SyntaxError [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]: TypeScript enum is not supported in strip-only mode
```

- **File extensions are required** in relative imports: `import { add } from "./math.ts"`, not `"./math"`.
- **Type-only imports need `import type`.** Node does not know which names are types, so `import { User } from "./types.ts"` (where `User` is an interface) fails at runtime with `SyntaxError: The requested module './types.ts' does not provide an export named 'User'`. Write `import type { User } from "./types.ts"` or `import { type User, version } from "./types.ts"`.
- **Not for packages**: Node refuses to strip `.ts` files under `node_modules`, and `.tsx` is not supported.
- **Module format** is decided as for `.js` files (the nearest `package.json` `"type"` field, otherwise detected from `import`/`export` syntax). `.mts` is always an ES module, `.cts` always CommonJS.

`node --experimental-transform-types script.ts` also transforms enums and parameter properties, but it prints an experimental warning and the Node docs record its removal in Node 26. Don't build a workflow on it; use `tsx` or `tsc` instead.

### `tsx`

[`tsx`](https://tsx.is/) is an npm package that compiles each file with esbuild in memory and runs it. Like Node, it does **not** type-check, but it transforms the syntax Node refuses (enums, parameter properties) and reads `tsconfig.json`:

```bash
npm install --save-dev tsx
npx tsx script.ts          # run once
npx tsx watch script.ts    # rerun on every save
```

Older projects use `ts-node` for the same job. Deno and Bun also run TypeScript directly.

### Compiling with `tsc`

For a Node service you deploy, compile with `tsc` (using the first config above) and run the JavaScript: `node dist/script.js`. The build fails on type errors (with `noEmitOnError` or a separate `tsc --noEmit` step), and production runs plain JavaScript with no TypeScript tooling installed.

## Editor support

VS Code ships with the TypeScript language service (the same compiler, running in the background). It powers red squiggles as you type, IntelliSense, go to definition, find all references, rename, quick fixes and "organize imports". Visual Studio and Rider use the same language service. Points that matter in a team:

- **Version.** VS Code uses its bundled TypeScript unless you pick the project's copy with the command **TypeScript: Select TypeScript Version**. Use the workspace version so the editor and CI agree.
- **Scope.** The editor checks the files you have open. Only `tsc --noEmit` over the whole project proves that nothing else broke.
- **JavaScript files too.** Add `// @ts-check` at the top of a `.js` file and the editor checks it, using JSDoc comments as types. This is a gentle first step when adopting TypeScript in an existing JavaScript codebase:

```js
// legacy.js
// @ts-check

/**
 * @param {number} price
 * @param {number} qty
 * @returns {number}
 */
function total(price, qty) {
  return price * qty;
}

total("10", 2);
// ❌ Error: Argument of type 'string' is not assignable to parameter of type 'number'.
```

## Common Mistakes

- **Expecting types to exist at runtime.** `instanceof` an interface, `typeof` a type alias or a generic `T` cannot work; there is nothing left to check. Check values instead.
- **Treating "it runs" as "it type-checks".** `node script.ts` and `tsx` strip types without checking them. Add `tsc --noEmit` to CI.
- **Shipping JavaScript that was emitted from code with errors.** `tsc` emits by default even when it reports errors. Use `noEmitOnError` or fail the build on the exit code.
- **Installing TypeScript globally** and relying on whatever version each machine has. Install it per project and run it with `npx tsc`.
- **Running `tsc file.ts` in a folder that has a `tsconfig.json`.** TypeScript 6 stops with `TS5112`; older versions silently ignored the config. Run `tsc` or `tsc -p`.
- **Using `enum` or parameter properties in code that Node runs directly.** Node stops with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. Turn on `erasableSyntaxOnly` so `tsc` warns first.
- **Writing `import { SomeInterface } from "./x.ts"` for Node.** Use `import type` so the import disappears with the types.
- **Silencing errors with `any` or `// @ts-ignore`.** That turns TypeScript back into JavaScript for that line. Use `@ts-expect-error` with a comment only when the error is intended, as the demo does.

## Key Takeaways

- TypeScript is JavaScript plus static types; `tsc` type-checks and emits plain JavaScript as two separate jobs.
- Types are **erased**: interfaces, type aliases, annotations and generic arguments do not exist at runtime. This is the biggest difference from C#.
- Node and npm are development tools here: Node runs the compiler and the CLI, npm installs them per project.
- `tsconfig.json` is the project file. Keep `strict` on (TypeScript 6 makes it the default).
- `node script.ts` strips types without checking them and refuses non-erasable syntax; `tsx` transforms more but also doesn't check; `tsc` is the only one that type-checks.
- The editor runs the same compiler, but only `tsc --noEmit` over the whole project is a real check.

## Interview Questions

### Junior (0–1 year)

**Q1. What is TypeScript, and how does it relate to JavaScript?**

TypeScript is a superset of JavaScript that adds static types. You write `.ts` files with type annotations; the compiler checks them and outputs plain JavaScript, which is what browsers and Node run. Any JavaScript value or library can be used from TypeScript, and the runtime behaviour of the emitted code is the behaviour of the JavaScript you wrote: the types change what the compiler accepts, not what the code does.

**Q2. What is type erasure? Can you write `if (x instanceof MyInterface)`?**

Type erasure means the compiler removes all type information when it produces JavaScript: interfaces, type aliases, annotations and generic arguments are gone at runtime. So `x instanceof MyInterface` is a compile error (`'MyInterface' only refers to a type, but is being used as a value here.`) because there is nothing to compare against. `instanceof` works only with classes, which do exist at runtime. To check an object against an interface you inspect its values, for example `"title" in x` or a user-defined type guard.

**Q3. Our backend is ASP.NET Core. Why do we need Node and npm for the front end?**

The tools that turn TypeScript and Angular source into browser JavaScript (the TypeScript compiler, the Angular CLI, esbuild, test runners, linters) are JavaScript programs. Node runs them and npm downloads them into the project, like the .NET SDK and NuGet. They are needed on developer machines and on the CI agent. The built app is static files that ASP.NET Core or nginx can serve, so production needs no Node unless the app uses server-side rendering.

**Q4. What does `tsc` do, and what does `tsc --noEmit` do?**

`tsc` type-checks the project and writes `.js` files (plus source maps and declaration files if configured). `tsc --noEmit` performs only the type check and writes nothing. It is the standard CI step when something else produces the JavaScript, for example the Angular CLI, esbuild, `tsx` or Node's type stripping.

**Q5. What is `tsconfig.json` for?**

It marks the root of a TypeScript project and holds the compiler options: which files to include, the JavaScript version to emit (`target`), the module system (`module`), strictness (`strict`), and output folders. Running `tsc` with no file arguments uses the `tsconfig.json` in the current folder. It is the TypeScript equivalent of the build settings in a `.csproj`.

**Q6. What are the ways to run a `.ts` file?**

With Node 24, `node script.ts` runs it directly by stripping the types. `npx tsx script.ts` runs it through esbuild, which also handles enums and reads `tsconfig.json`. Or compile with `tsc` and run the `.js` output with `node`. None of the first two type-check, so a separate `tsc --noEmit` is still needed. In Angular you don't run files yourself: `ng serve` and `ng build` compile the app.

### Mid-level (2–4 years)

**Q7. If a file has type errors, does `tsc` still produce JavaScript? How do you stop a broken build from shipping?**

Yes. By default `tsc` reports the errors, exits with a non-zero code and still writes the `.js` files, because type checking and emitting are independent. Set `noEmitOnError: true` to write nothing when there are errors, and make CI fail on `tsc`'s exit code (or run `tsc --noEmit` as its own step). Developers should not rely on the emitted output existing as proof that the code compiled.

**Q8. What does Node do when it runs a `.ts` file, and what does it not do?**

It parses the file, replaces type annotations with whitespace (so line and column numbers stay correct without source maps) and runs the result. It does not type-check, does not read `tsconfig.json` (so no `paths` aliases and no downlevelling), refuses `.ts` files under `node_modules` and `.tsx` files, requires file extensions in relative imports, and needs `import type` for type-only imports, because without it the import stays in the JavaScript and fails at runtime with "does not provide an export named ...". The module format is decided as for `.js`: `package.json` `"type"`, syntax detection, or the `.mts`/`.cts` extension.

**Q9. Which TypeScript features can't Node run, and why?**

Features that generate runtime code rather than only describing types: `enum`, parameter properties, namespaces that contain values, `import x = require()` aliases, and decorators. Removing them would change the program, so a type stripper cannot handle them; Node throws `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. The compiler option `erasableSyntaxOnly` makes `tsc` report them (`TS1294`), so code that Node will run stays inside the erasable subset. The usual replacements are literal unions or `as const` objects instead of enums ([Topic 7](../07-enums-and-alternatives/notes.md)) and explicit field assignments instead of parameter properties.

**Q10. When would you choose `node`, `tsx` or `tsc` to run TypeScript?**

`node script.ts` for scripts and tools written in erasable TypeScript: no dependency and fast startup. `tsx` when the code uses non-erasable syntax or `tsconfig` `paths`, or when you want a watch mode, typically in development. `tsc` followed by `node dist/...` for anything deployed, so the build fails on type errors and production runs plain JavaScript. In every case, type checking is a separate `tsc --noEmit` step. Angular apps use the Angular CLI and none of these.

**Q11. How does compiling TypeScript with `tsc` compare with compiling C# with Roslyn?**

Both check types at compile time and give errors with stable codes (`TS2322`, `CS0029`). The difference is the output. Roslyn produces IL plus metadata, so types survive to runtime: reflection, `typeof(T)`, `is` checks, attributes and model binding all rely on them, and code with errors does not build. `tsc` produces JavaScript with every type removed, emits even when there are errors (by default), and relies on the JavaScript runtime, which knows only JavaScript values. TypeScript is also structural, not nominal. Practical consequence: anything that must be checked at runtime, such as API responses, needs explicit code.

**Q12. The editor shows no errors, but the CI type check fails. What could be wrong?**

The usual causes: the editor uses its bundled TypeScript version while CI uses the project's (fix with **TypeScript: Select TypeScript Version** → workspace version); the editor only checks open files while CI checks the whole project; the editor picked up a different `tsconfig.json` from the one CI passes to `tsc -p`; or `node_modules` differs (run `npm ci` locally to install exactly what the lockfile says). Reproduce with the exact CI command, such as `npx tsc --noEmit -p tsconfig.json`.

**Q13. How can you get type checking in a JavaScript file without converting it to TypeScript?**

Add `// @ts-check` at the top of the `.js` file (or set `allowJs` and `checkJs` in `tsconfig.json`). The compiler then checks the file, inferring types from the code and reading JSDoc comments such as `@param {number} price` and `@returns {number}` as annotations. It is a low-risk way to start a migration or to type-check build scripts that must stay JavaScript.

### Senior (5+ years)

**Q14. You are asked to move a large JavaScript front end to TypeScript. How do you plan it?**

Do it incrementally; a big-bang rewrite stalls feature work and mixes refactoring with conversion. Steps: add `tsconfig.json` with `allowJs` so `.js` and `.ts` can coexist and the build already runs through the TypeScript toolchain; add `tsc --noEmit` to CI on day one; turn on `checkJs` or `// @ts-check` per file to find bugs before renaming anything; convert leaf modules first (utilities, API clients, models), then move up the dependency graph; type the API boundary early, because that is where most bugs enter. Keep `strict` on for new files; if the legacy code produces thousands of errors, use a separate stricter config for converted folders rather than turning `strict` off everywhere. Track the count of `any` and `@ts-expect-error` as a metric. Trade-off: progress is slower at first, but every merged step is shippable. Recommendation: `allowJs` plus CI type checking first, then convert bottom-up with `strict` on for converted code, and never let the `any` count grow.

**Q15. How do you manage TypeScript versions across many repositories, given that major versions change defaults and remove options?**

Treat the compiler like any other build dependency: pin it per repository in `package.json` and the lockfile, never globally; make editors use the workspace version; and upgrade deliberately, in its own pull request. TypeScript 6 is a good example of why: it made `strict` the default, set `types` to `[]` by default and deprecated options such as `baseUrl`, `moduleResolution: node10` and `target: es5`, which TypeScript 7 (the native port) removes. The upgrade path is to set the changed defaults explicitly in `tsconfig.json`, fix deprecations instead of hiding them with `ignoreDeprecations`, and try the next version early in CI as a non-blocking job. For Angular, the TypeScript version is constrained by the Angular version, so upgrade the two together. Recommendation: pin per repo, write every important option explicitly in `tsconfig.json` instead of relying on defaults, and clear deprecation warnings as soon as they appear.

**Q16. Type checking in CI takes several minutes and developers complain the watch loop is slow. How do you investigate and what do you change?**

First measure: `tsc --extendedDiagnostics` prints file counts, lines and time per phase, `--explainFiles` shows why each file was included (often an `include` glob that pulls in `dist/` or test fixtures), and `--generateTrace` writes a trace you can inspect for expensive types. Typical fixes: narrow `include`, set `types` explicitly so unused `@types` packages are not loaded, skip checking third-party declaration files, simplify very deep generic or recursive types, and split a monorepo with project references so unchanged parts are not rechecked ([Topic 16](../16-tsconfig-and-strict-mode/notes.md)). The structural fix is to separate the two jobs: let a fast transpiler (esbuild, `tsx`, Node's type stripping, or the Angular CLI's build) produce JavaScript for the dev loop, and run the full `tsc --noEmit` in the editor and in CI. Recommendation: measure with `--extendedDiagnostics` before changing anything, keep transpiling out of the type-check path, and evaluate the native TypeScript 7 compiler once your options are free of deprecations.

> **Note:** Related questions answered elsewhere: [tsconfig and strict mode](../16-tsconfig-and-strict-mode/notes.md) (each `strict` flag, `target`, `lib`, `module`, project references), [Runtime validation and API contracts](../17-runtime-validation-and-api-contracts/notes.md) (why types cannot validate API JSON), [Enums and their alternatives](../07-enums-and-alternatives/notes.md) (`erasableSyntaxOnly`, enum replacements), [Modules and declaration files](../13-modules-and-declaration-files/notes.md) (`import type`, module resolution), [TypeScript for C# developers](../18-typescript-for-csharp-developers/notes.md) (all the C# differences in one place).

## References

- [TypeScript Handbook: TypeScript for the New Programmer](https://www.typescriptlang.org/docs/handbook/typescript-from-scratch.html)
- [TypeScript Handbook: The Basics](https://www.typescriptlang.org/docs/handbook/2/basic-types.html)
- [TypeScript: What is a tsconfig.json](https://www.typescriptlang.org/docs/handbook/tsconfig-json.html)
- [TypeScript: TSConfig reference](https://www.typescriptlang.org/tsconfig/)
- [TypeScript: tsc CLI options](https://www.typescriptlang.org/docs/handbook/compiler-options.html)
- [TypeScript: Type checking JavaScript files](https://www.typescriptlang.org/docs/handbook/type-checking-javascript-files.html)
- [TypeScript 6.0 release notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html)
- [Node.js: Modules: TypeScript](https://nodejs.org/api/typescript.html)
- [Node.js: Download](https://nodejs.org/en/download)
- [npm Docs: package.json](https://docs.npmjs.com/cli/configuring-npm/package-json)
- [tsx documentation](https://tsx.is/)
- [VS Code: TypeScript](https://code.visualstudio.com/docs/languages/typescript)
