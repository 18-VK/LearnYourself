# Upgrading Angular

> Angular · Topic 42 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Angular ships a new major version on a fixed schedule and supports each one for a limited time, after which it gets no fixes, including security fixes. Staying current is therefore routine maintenance, not a project you start when something breaks, in the same way that a .NET team moves from one LTS release to the next. Angular makes this cheaper than most front-end frameworks: `ng update` changes the package versions and runs **migration schematics**, code transformations that rewrite your source for breaking changes, and optional schematics modernize old code (NgModules to standalone, `*ngIf` to `@if`, `@Input()` to `input()`). This note covers the release cadence and support policy, version compatibility, the `ng update` workflow, the migration schematics, third-party libraries that lag behind, and a plan for apps that are several majors behind.

## How Angular versions work

Angular follows semantic versioning, `major.minor.patch`:

| Part | What it may contain | Effort to take it |
| --- | --- | --- |
| Major (`21.0.0` → `22.0.0`) | New features and breaking changes, with migrations where possible | Some developer work; run `ng update` |
| Minor (`22.1.0`) | New features, fully backward compatible | None expected |
| Patch (`22.1.3`) | Low-risk bug fixes | None |

Since v7, the framework (`@angular/core`) and the CLI (`@angular/cli`) share the same major version, and the two must match.

### Release cadence and support

| | From v22 | Before v22 |
| --- | --- | --- |
| Major releases | One every 12 months | One every 6 months |
| Minor releases per major | 4–6 | 1–3 |
| Patches and pre-releases | Almost every week | Almost every week |
| Support per major | About 24 months: 12 active, then 12 LTS | 18 months: 6 active, then 12 LTS |

The two support phases:

- **Active:** regular updates and patches.
- **Long-term support (LTS):** only critical fixes and security patches. A fix is considered for LTS when it resolves a newly found security vulnerability or a regression caused by a third-party change, such as a new browser version.

The release page on angular.dev lists which versions are currently active or in LTS, with dates. Check it when planning, because the dates move.

### Angular compared with .NET

| | Angular | .NET |
| --- | --- | --- |
| New major | Every 12 months (every 6 before v22) | Every November |
| How long a major is supported | About 24 months | LTS: at least 3 years; STS: 24 months |
| What "LTS" means | The last 12 months of **every** major: critical and security fixes only | A **kind of release**: every other major is LTS |
| Patches | Almost weekly | Monthly; security fixes on Patch Tuesday |
| Skipping majors | `ng update` goes one major at a time | Retarget 8 → 10 directly |
| Upgrade tooling | `ng update` plus migration schematics | Change `TargetFramework`, update packages, .NET Upgrade Assistant |
| What changed | The Angular Update Guide (angular.dev/update-guide) | "Breaking changes in .NET N" pages |

The biggest difference is in the "What LTS means" row: there is no "LTS version" of Angular to sit on. Every major gets the same lifetime, so a team that upgrades once a year, one major at a time, is always on a supported version.

### Deprecations

A deprecated API still works, but is scheduled for removal. Angular's policy:

- Deprecations are announced in the changelog, marked with `@deprecated` in the code (editors show them with a strikethrough), and shown struck through in the API docs, each with a recommended replacement.
- A deprecated API stays for at least the next major release (at least 12 months).
- Removal happens only in a major release.

For example, the `NgIf` directive (`*ngIf`) is deprecated since v20 in favour of the `@if` block, with the intent to remove it in a future major. Finding deprecated calls *before* the major that removes them is the cheapest moment to fix them. Beyond the editor's strikethrough, the type-aware typescript-eslint rule `@typescript-eslint/no-deprecated` lists every use in the codebase.

## Compatibility: Node.js, TypeScript and browsers

Each Angular version supports specific Node.js and TypeScript ranges, published in the version compatibility table on angular.dev. Three recent rows:

| Angular | Node.js | TypeScript |
| --- | --- | --- |
| 22.x | `^22.22.3 \|\| ^24.15.0 \|\| ^26.0.0` | `>=6.0.0 <6.1.0` |
| 21.x | `^20.19.0 \|\| ^22.12.0 \|\| ^24.0.0` | `>=5.9.0 <6.0.0` |
| 20.2.x, 20.3.x | `^20.19.0 \|\| ^22.12.0 \|\| ^24.0.0` | `>=5.8.0 <6.0.0` |

What this means in practice:

- **Node moves with Angular.** Angular 22 no longer runs on Node 20, so the upgrade also touches developer machines, the CI `node-version` and the Node base image in Dockerfiles ([Topic 41](../41-building-and-deploying-with-aspnet-core/notes.md)).
- **TypeScript moves with Angular**, and a TypeScript major brings its own breaking changes. Angular 22 requires TypeScript 6, which turns some deprecated compiler options into errors (example below).
- **Browser support** is defined per major as the "widely available" Baseline of a chosen date, which targets about 95% of web users. Apps that must support older browsers need to check it before upgrading.

A `tsconfig.json` that still sets `baseUrl`, common in older projects for path aliases, makes `ng build` fail under TypeScript 6:

```text
Application bundle generation failed.
X [ERROR] TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0. Specify compilerOption '"ignoreDeprecations": "6.0"' to silence this error.
  Visit https://aka.ms/ts6 for migration information. [plugin angular-compiler]
```

The fix is to remove `baseUrl` and start each `paths` entry with `./` ([TypeScript Topic 16](../../01-typescript/16-tsconfig-and-strict-mode/notes.md) covers the options). `"ignoreDeprecations": "6.0"` buys time, but only until TypeScript 7.

## The `ng update` workflow

### Before you start

1. **Work on a clean branch** with a green build and passing tests. `ng update` refuses to run with uncommitted changes unless you pass `--allow-dirty`.
2. **Read the Update Guide** at angular.dev/update-guide. You pick the version you are on, the version you are going to and how complex the app is, and it lists the manual steps for each major in between.
3. **Check the compatibility table** and update Node.js (and TypeScript if needed) first.
4. **Check your third-party libraries** for a release that supports the target version (below).

### Running it

`ng update` with no arguments only reports what can be updated. Run in a project that is already current, it says so:

```text
Using package manager: npm
Collecting installed dependencies...
Found 15 dependencies.
We analyzed your package.json and everything seems to be in order. Good work!
```

To move one major, name the framework and the CLI together:

```bash
ng update @angular/core@22 @angular/cli@22
```

Rehearsed on a small CLI app moving from 21 to 22 (abridged; the `Updating package.json` lines are repeated for every `@angular/*` package):

```text
The installed Angular CLI version is outdated.
Installing a temporary Angular CLI versioned 22 to perform the update.
Collecting installed dependencies...
Fetching dependency metadata from registry...
Updating package.json with dependency @angular/core to version 22.3.3...
Updating package.json with dependency typescript to version 6.0.3...
** Executing migrations of package '@angular/core' **

❯ Adds `ChangeDetectionStrategy.Eager` to all components.
UPDATE src/app/app.ts (365 bytes)
UPDATE src/app/tasks/task-list.ts (1001 bytes)
  Migration completed (2 files modified).

❯ Disables the 'nullishCoalescingNotNullable & optionalChainNotNullable extended diagnostics.
UPDATE tsconfig.app.json (616 bytes)
  Migration completed (1 file modified).

** Optional migrations of package '@angular/cli' **

This package has 3 optional migrations that can be executed.
❯ Migrate projects using legacy Karma unit-test builder to the new unit-test builder with Vitest.
  ng update @angular/cli --name migrate-karma-to-vitest

❯ Migrate application projects to the new build system.
  ng update @angular/cli --name use-application-builder
```

The output shows the whole mechanism. The CLI fetched a temporary CLI of the target major, updated every `@angular/*` package together with TypeScript (which this major requires), reinstalled, and ran the migrations for the versions crossed, each reporting which files it changed (most reported "No changes made" for this small app). The first migration is a typical automatic one: in v22, `OnPush` became the default change detection strategy for components, so the update added `changeDetection: ChangeDetectionStrategy.Eager` to every existing component to keep its old behaviour. Moving those components to `OnPush` is now a separate, deliberate step ([Topic 35](../35-change-detection-and-zoneless/notes.md)). Optional migrations are listed with the command that runs them, but not run.

Then update the other Angular-related packages that have their own migrations, one at a time and at the same major: `ng update @angular/material@22` for Angular Material and the CDK, and the equivalent command for libraries that support it, such as NgRx (`ng update @ngrx/store@<version>`). After that, build, run the tests, start the app, and commit before moving to the next major.

| Option | What it does |
| --- | --- |
| `--allow-dirty` | Runs even with modified or untracked files (default `false`) |
| `--create-commits` (`-C`) | Commits each update and migration separately, which makes review and bisecting easier |
| `--force` | Ignores peer dependency version mismatches |
| `--next` | Uses pre-release versions (betas and release candidates) |
| `--migrate-only` | Runs migrations without changing installed versions |
| `--from` / `--to` | With `--migrate-only` and a single package, re-runs the migrations between two versions, for example after a manual version bump skipped them |
| `--name` | Runs one named migration of a single package |
| `--verbose` | Prints details about what the command does |

> **Note:** `ng update` only accepts a target that is supported and within one major of the installed version. To go from 19 to 22, run it three times (19 → 20 → 21 → 22) and get each step building and passing tests before the next.

### What happens when a package is updated

1. The CLI reads the installed versions and resolves the target versions.
2. It checks every installed package's `peerDependencies` against the new versions and stops if one does not allow them (unless `--force`).
3. It updates `package.json`, installs, and refreshes the lock file.
4. It runs the migration schematics that each updated package registers for the versions crossed, and prints what each one changed.

Step 4 is what separates Angular from most npm packages. A migration is code that understands your project through the TypeScript compiler, so it can, for example, rename an API across hundreds of files, or add a provider that keeps the old default behaviour after a default changes.

## Migration schematics

There are two kinds, and confusing them is a common interview slip.

| | Automatic migrations | Optional migrations |
| --- | --- | --- |
| Purpose | Keep the app compiling and behaving the same after breaking changes | Modernize code to newer APIs |
| When they run | During `ng update`, for the versions crossed | When you run them, with `ng generate @angular/core:<name>` (some are offered during `ng update`) |
| Can you skip them | No | Yes; old APIs keep working until they are removed |

The optional migrations, as listed in the Angular reference:

| Migration | Command | Converts |
| --- | --- | --- |
| Standalone | `ng generate @angular/core:standalone` | NgModule-declared components, directives and pipes to standalone; then removes modules and switches bootstrapping |
| Control flow | `ng generate @angular/core:control-flow` | `*ngIf`, `*ngFor`, `*ngSwitch` to `@if`, `@for`, `@switch` |
| `inject()` | `ng generate @angular/core:inject` | Constructor parameter injection to `inject()` |
| Signal inputs | `ng generate @angular/core:signal-input-migration` | `@Input()` to `input()` |
| Outputs | `ng generate @angular/core:output-migration` | `@Output()` with `EventEmitter` to `output()` |
| Signal queries | `ng generate @angular/core:signal-queries-migration` | `@ViewChild` and friends to `viewChild()` and friends |
| Lazy routes | `ng generate @angular/core:route-lazy-loading` | Eager `component:` routes to `loadComponent` |
| Unused imports | `ng generate @angular/core:cleanup-unused-imports` | Removes unused entries from standalone `imports` arrays |
| `CommonModule` | `ng generate @angular/core:common-to-standalone` | `CommonModule` imports to the individual directives and pipes used |
| Self-closing tags | `ng generate @angular/core:self-closing-tag` | `<app-x></app-x>` to `<app-x />` |
| `NgClass` / `NgStyle` | `ng generate @angular/core:ngclass-to-class`, `...:ngstyle-to-style` | Directives to `[class.x]` / `[style.x]` bindings where possible |
| `RouterTestingModule` | `ng generate @angular/core:router-testing-module-migration` | Test setup to `RouterModule` with `provideLocationMocks()` |

Recent versions add more (for example, a migration from `@Injectable` to the newer `@Service` decorator, available from v22.1), so check the reference page for your version.

### Running them on a real codebase

A component written in the pre-signals style, as found in many existing apps:

```ts
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { TaskService, TaskItem } from './task-service';

@Component({
  selector: 'app-task-list',
  imports: [NgIf, NgFor],
  template: `
    <p *ngIf="loading; else list">Loading…</p>
    <ng-template #list>
      <ul>
        <li *ngFor="let task of tasks; trackBy: trackById">
          {{ task.title }}
          <button type="button" (click)="complete.emit(task.id)">Done</button>
        </li>
      </ul>
    </ng-template>
  `,
})
export class TaskList {
  @Input() tasks: TaskItem[] = [];
  @Input() loading = false;
  @Output() complete = new EventEmitter<string>();

  constructor(private readonly taskService: TaskService) {}

  trackById(index: number, task: TaskItem): string {
    return task.id;
  }

  get count(): number {
    return this.tasks.length + this.taskService.version;
  }
}
```

Four migrations, run one after another with `--path src/app/tasks`:

```bash
ng generate @angular/core:control-flow --path src/app/tasks
ng generate @angular/core:signal-input-migration --path src/app/tasks
ng generate @angular/core:output-migration --path src/app/tasks
ng generate @angular/core:inject --path src/app/tasks
```

```text
Successfully migrated to signal inputs
  -> Migrated 2/2 inputs.
Successfully migrated to outputs as functions
  -> Migrated 1 out of 1 detected outputs (100.00 %).
```

The result builds without further edits (the `Eager` line was added earlier, by the v22 update shown above):

```ts
import { Component, ChangeDetectionStrategy, input, output, inject } from '@angular/core';

import { TaskService, TaskItem } from './task-service';

@Component({
  selector: 'app-task-list',
  imports: [],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (loading()) {
      <p>Loading…</p>
    } @else {
      <ul>
        @for (task of tasks(); track trackById($index, task)) {
          <li>
            {{ task.title }}
            <button type="button" (click)="complete.emit(task.id)">Done</button>
          </li>
        }
      </ul>
    }
  `,
})
export class TaskList {
  private readonly taskService = inject(TaskService);

  readonly tasks = input<TaskItem[]>([]);
  readonly loading = input(false);
  readonly complete = output<string>();

  trackById(index: number, task: TaskItem): string {
    return task.id;
  }

  get count(): number {
    return this.tasks().length + this.taskService.version;
  }
}
```

The migrations changed the template (the `else` template became an `@else` branch, `trackBy` became a `track` expression), every read of an input in TypeScript (`this.tasks.length` became `this.tasks().length`), and the constructor. They are faithful rather than idiomatic: a person would write `track task.id` and delete `trackById`, remove the empty `imports` array and the blank line, and consider `input.required()`. That clean-up is normal review work after a migration.

Practical rules:

- **Start from a build with no errors.** The migrations analyze the project with the compiler; compilation errors stop them, and files that no `tsconfig` includes are skipped.
- **One migration per commit,** and build and test between them. Review the diff like a colleague's pull request.
- **Use `--path` to go feature by feature** in a large app. The signal migrations also accept `--analysis-dir` to speed up analysis, at the risk of missing references outside it.
- **Read what was skipped.** By default the signal migrations skip anything they cannot convert safely; `--insert-todos` leaves a `TODO` comment explaining why (for example, code that writes to an input), and `--best-effort-mode` converts more at the risk of breaking the build.
- **Run the standalone migration in its three steps, in order:** convert declarations, remove unnecessary NgModules, then switch to standalone bootstrapping. Check tests afterwards: they are not compiled ahead of time, so the `imports` it adds to test modules can be incomplete.
- **Know the behaviour changes.** The control flow migration lists one: when a property used in a `@for` block's `track` expression changes but the object reference stays the same, `@for` updates the existing view, where `*ngFor` with `trackBy` would have re-created the element.

A larger structural change gets its own migration: projects created before the esbuild-based `application` builder still use the webpack `browser` builder until migrated with `ng update @angular/cli --name use-application-builder` (also offered during `ng update`). It changes the output folder to `dist/<project>/browser`, so deployment scripts must change with it ([Topic 41](../41-building-and-deploying-with-aspnet-core/notes.md)).

## Third-party libraries that lag behind

Libraries declare which Angular versions they support in `peerDependencies`. When a new Angular major ships, many libraries need a release before their range includes it, and some never get one.

```bash
npm view some-datepicker peerDependencies   # what Angular versions does the latest release accept?
npm outdated                                # what is behind in this project?
npm ls @angular/core                        # is more than one copy installed?
```

When a library blocks the upgrade, `ng update` stops and names the package whose peer range does not include the target version. Options, from best to worst:

| Option | When | Risk |
| --- | --- | --- |
| Update the library first | A release for the target version exists | Low; read its changelog |
| Wait | The maintainer has a release planned soon | You fall behind on Angular |
| `ng update --force` (or `npm install --legacy-peer-deps`) and test | The library probably works, only its declared range is old | Medium: nothing checks compatibility, and the next install needs the same flag |
| Patch or fork it | Small fix, abandoned library | You own the maintenance |
| Replace it | The library is abandoned or always late | Migration effort, once |

Two design habits make this cheaper:

- **Wrap third-party components in your own.** If the app uses `<app-date-picker>` everywhere and only that component imports the library, replacing the library touches one folder ([Topic 40](../40-architecture-for-large-apps/notes.md)).
- **Prefer libraries that release in step with Angular.** Angular Material and the CDK share Angular's version number, and many popular libraries (NgRx, PrimeNG and others) publish one major per Angular major.

Some blockers are hard stops rather than ranges. Angular removed its compatibility compiler for libraries built in the old View Engine format (`ngcc`) in v16, so a library that was never republished for the Ivy format blocks every upgrade beyond v15 until it is replaced.

## A plan for an app several majors behind

Enterprise apps are often three or more majors behind. The safe plan is incremental:

1. **Get to the latest minor and patch of the current major** and fix its deprecation warnings.
2. **Make the safety net:** a green CI build, unit tests that run, and a few end-to-end tests over the main flows ([Topic 33](../33-end-to-end-testing/notes.md)). Without them, every step is a manual retest.
3. **Inventory dependencies:** for each library, find the first release that supports each target major, and decide which to update, replace or wrap.
4. **Step one major at a time:** update Node.js if needed, `ng update @angular/core@N @angular/cli@N`, then Material and other Angular libraries, then the rest; build, test, deploy to a test environment, commit. Use `--create-commits` so each migration is reviewable.
5. **Keep modernization separate from upgrading.** Optional migrations (standalone, control flow, signal inputs, the `application` builder) go in their own pull requests, after the version step that makes them available, so a regression can be traced to one change.
6. **Treat big runtime changes as projects of their own.** Zoneless change detection is the default for new apps from v21; an older app keeps Zone.js by providing `provideZoneChangeDetection()` and loading `zone.js`, and moving to zoneless is a separate piece of work ([Topic 35](../35-change-detection-and-zoneless/notes.md)). The same goes for moving unit tests from Karma to Vitest, which new CLI projects use by default; `ng update` lists an optional `ng update @angular/cli --name migrate-karma-to-vitest` for it ([Topic 32](../32-unit-and-component-testing/notes.md)).

Afterwards, stay current: let Renovate or Dependabot propose minor and patch updates continuously, and schedule each major upgrade while the major you are on is still in its active phase, so you are never one step away from running unsupported code.

## Common Mistakes

- **Jumping several majors in one `ng update`.** It only accepts one major at a time, and editing `package.json` by hand skips the migrations that keep the code compiling.
- **Upgrading Angular but not Node.js or TypeScript**, then debugging confusing install or compile errors. Check the compatibility table first.
- **Updating `@angular/core` without `@angular/cli`** (or the reverse). Their majors must match; update them in one command.
- **Using `--force` as the default answer to peer dependency errors.** It hides real incompatibilities until runtime.
- **Mixing the version upgrade with modernization** in one huge pull request. When something breaks, nobody can tell which change caused it.
- **Ignoring deprecation warnings** until the major that removes the API, when the fix is urgent instead of routine.
- **Forgetting the surroundings:** CI `node-version`, Dockerfile base images, scripts that copy `dist/<project>` and editor tooling.
- **Assuming "LTS" means a long-supported Angular version to stay on.** Every major gets the same lifetime; LTS is its last, fixes-only year.

## Key Takeaways

- A new Angular major arrives every 12 months (every 6 months before v22); each major gets about 24 months of support, the last 12 as LTS with critical and security fixes only.
- Deprecated APIs survive at least one more major and are removed only in majors; fix them early.
- Check the Node.js and TypeScript ranges for the target version; Angular 22 needs TypeScript 6, which errors on deprecated options such as `baseUrl`.
- `ng update @angular/core@N @angular/cli@N` updates one major at a time, checks peer dependencies and runs automatic migrations; then update Material, NgRx and other libraries.
- Optional migrations (`ng generate @angular/core:...`) modernize code: standalone, control flow, `inject()`, signal inputs, outputs and queries, lazy routes. Run them one at a time, in separate commits.
- Lagging libraries are the usual blocker: update them first, replace abandoned ones, wrap them behind your own components, and use `--force` only with tests to back it.

## Interview Questions

### Junior (0–1 year)

**Q1. What do the major, minor and patch parts of an Angular version mean?**
A major version (`21` → `22`) can contain breaking changes and may need developer work, usually helped by `ng update` migrations. A minor version adds features and is fully backward compatible. A patch fixes bugs with low risk. The CLI and the framework share the same major version and must match.

**Q2. How often does Angular release a major version, and how long is each supported?**
From v22, one major every 12 months, with four to six minors in between and patches almost weekly; before v22 it was one major every six months. Each major is supported for about 24 months: 12 months of active support with regular fixes, then 12 months of long-term support with only critical and security fixes.

**Q3. What does `ng update` do?**
With no arguments, it lists the packages that have updates. With package names, such as `ng update @angular/core@22 @angular/cli@22`, it checks peer dependencies, updates `package.json` and the lock file, installs the new versions and runs the migration schematics those packages provide, which rewrite your code for the breaking changes between the versions.

**Q4. Can you upgrade from Angular 18 straight to 22?**
Not with `ng update`. It only updates to a supported version within one major of the installed one, so you go 18 → 19 → 20 → 21 → 22 and let each step's migrations run. Editing the versions in `package.json` directly skips the migrations and usually leaves code that does not compile or behaves differently.

**Q5. What is a migration schematic?**
A program shipped with an Angular package that transforms your source code using the TypeScript compiler's understanding of the project. Automatic ones run during `ng update` to handle breaking changes. Optional ones, run with `ng generate @angular/core:<name>`, modernize code, for example converting `*ngIf` to `@if` or `@Input()` to `input()`.

### Mid-level (2–4 years)

**Q6. What is the difference between the migrations `ng update` runs and the ones you run with `ng generate @angular/core:...`?**
The first kind is required: it keeps the app compiling and behaving the same across a breaking change, such as a renamed API or a changed default, and runs automatically for the versions you cross. The second kind is optional modernization: standalone components, built-in control flow, `inject()`, signal inputs, outputs and queries, lazy routes. The old APIs keep working until they are removed, so you choose when to run them, usually one per pull request.

**Q7. `ng update` fails because a library's peer dependencies do not allow the new Angular version. What do you do?**
Check whether the library has a newer release that supports the target (`npm view <package> peerDependencies`) and update it first. If not, check its issue tracker for plans. If the library most likely works and only its declared range is old, `ng update --force` lets the update go ahead, but then the tests decide whether it really works, and later installs need the same override. For an abandoned library, patch or fork it short term and plan its replacement. Wrapping third-party components behind your own makes that replacement local.

**Q8. How do you find deprecated API usage before an upgrade?**
Deprecated APIs carry an `@deprecated` JSDoc tag, so editors strike them through, and the type-aware lint rule `@typescript-eslint/no-deprecated` reports every use in CI. The changelog and the Update Guide list deprecations and removals per version, each with a recommended replacement. Because a deprecated API survives at least one more major, fixing them during normal work is cheaper than fixing them in the upgrade that removes them.

**Q9. What else, besides `package.json`, has to change when Angular moves to a new major?**
Node.js on developer machines, in CI and in Docker base images, if the new version drops the old Node range; TypeScript and its `tsconfig.json` options; Angular Material, NgRx and other libraries at matching majors; test runner and builder configuration if they changed; deployment scripts if the output folder changed (the `application` builder writes to `dist/<project>/browser`); and the browser support assumptions, because each major defines its own Baseline.

**Q10. How do you run the standalone migration on a large NgModule-based app?**
Start from a clean branch and an error-free build. Run `ng generate @angular/core:standalone` three times, choosing in order: convert all components, directives and pipes to standalone; remove unnecessary NgModules; bootstrap the app with standalone APIs. Build and run the app between steps, fix what the schematic leaves as TODO comments, check the tests (they are not compiled ahead of time, so added imports may be incomplete), and commit each step. In a very large app, use `--path` to migrate one area at a time.

**Q11. How does Angular's LTS differ from .NET's?**
In .NET, LTS is a kind of release: every other major is LTS and supported for at least three years, the others (STS) for 24 months, so teams often move from LTS to LTS and may skip a version. In Angular, LTS is a phase every major goes through: about 12 active months, then 12 months of critical and security fixes only. There is no long-lived Angular version to stay on, and `ng update` goes one major at a time, so the sustainable rhythm is a yearly upgrade.

**Q12. What does the signal input migration change, and what can stop it?**
It converts `@Input()` properties to `input()` signals and updates every read from `this.name` to `this.name()`, in templates and in TypeScript, using the compiler to find the references. It skips inputs it cannot convert safely. The common blocker is code that writes to an input, since a signal input is read-only from inside the component. With `--insert-todos` it leaves a comment that explains each skipped input, and `--best-effort-mode` converts more at the risk of build errors you then fix by hand.

### Senior (5+ years)

**Q13. You inherit an Angular 15 app with 400 components, NgModules everywhere and a few abandoned libraries. How do you plan the upgrade?**
First build the safety net: green CI, working unit tests and end-to-end tests over the critical flows. Inventory dependencies and find, for each, the first release that supports each target major; schedule replacements for abandoned ones, wrapped behind your own components so each replacement is local. Then step one major at a time with `ng update` for the CLI, core and Material, each step built, tested, deployed to a test environment and committed, with Node.js and TypeScript moved when the compatibility table requires it. Keep modernization out of the version steps: the standalone, control flow and signal migrations, and the switch to the `application` builder, go in separate pull requests per feature area once their version is reached. Recommendation: version steps first to get back into the support window quickly, modernization second, in small reviewed slices, then a yearly upgrade rhythm so the backlog never builds up again.

**Q14. How do you keep several Angular apps (or micro-frontends) in a large organization on supported versions?**
Make upgrades routine and shared. A platform team, or rotating owners, runs each major upgrade first on a reference app and a shared component library, documents the steps, and publishes the shared libraries at the new major. Renovate or Dependabot keeps minors and patches flowing in every repository. A monorepo (Nx or a CLI workspace) turns an upgrade into one coordinated change; separate repositories need a deadline tied to the support calendar. Micro-frontends that share Angular as a singleton must move together or carefully version their shared dependencies. Recommendation: one shared upgrade playbook, a target of upgrading within a few months of each major's release, and support end dates on the team's roadmap like any other deadline.

**Q15. After an upgrade, the app builds and the unit tests pass, but users report that some lists show stale data after editing an item. How do you investigate?**
Look for behaviour changes rather than compile errors. Read the release notes and the migration output for the versions crossed, especially anything about change detection, `@for` tracking and template semantics. If the control flow migration ran, check lists whose `track` key stays the same while other properties change: `@for` reuses the view and updates bindings, while `*ngFor` with `trackBy` could re-create it, so code that relied on re-creation (state inside the row component, an `ngOnInit` that reads an input once) stops refreshing. Reproduce with an end-to-end test, then fix the component to react to input changes (signal inputs or `computed`) or choose a `track` key that changes when the row should be rebuilt. Recommendation: treat each major's listed behaviour changes as a test checklist, and add end-to-end coverage for edit-then-view flows before the next upgrade.

**Q16. A critical library has no release for the next Angular major, and your current major leaves active support next month. What are your options and what do you recommend?**
Options: stay on the current major, which is still in LTS for about a year and receives security fixes; upgrade with `--force` if the library works in a spike branch with good test coverage; fork the library and publish an internal build with an updated peer range and any fixes; or replace it, if alternatives exist. Measure first: run the upgrade on a branch with `--force` and the full test suite to learn whether the problem is only the declared range. Recommendation: LTS gives you time, so do not rush; if the library works, ship with the override documented and tracked; if it does not, start the replacement now behind a wrapper component, and plan to finish before LTS ends.

> **Note:** Related questions answered elsewhere: [Change detection and zoneless Angular](../35-change-detection-and-zoneless/notes.md) (moving an app from Zone.js to zoneless), [Unit and component testing](../32-unit-and-component-testing/notes.md) (Karma and Vitest), [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (build output and CI), [Architecture for large apps](../40-architecture-for-large-apps/notes.md) (monorepos and micro-frontends), [Built-in control flow](../04-control-flow/notes.md) (`@if` and `@for` compared with `*ngIf` and `*ngFor`), [Component inputs and outputs](../05-inputs-and-outputs/notes.md) (`input()` compared with `@Input()`).

## References

- [Angular: Versioning and releases](https://angular.dev/reference/releases)
- [Angular: Version compatibility](https://angular.dev/reference/versions)
- [Angular: Update Guide](https://angular.dev/update-guide)
- [Angular CLI: ng update](https://angular.dev/cli/update)
- [Angular: Migrations](https://angular.dev/reference/migrations)
- [Angular: Migrating to the new build system](https://angular.dev/tools/cli/build-system-migration)
- [Microsoft Learn: .NET releases, patches, and support](https://learn.microsoft.com/en-us/dotnet/core/releases-and-support)
- [npm Docs: package.json `peerDependencies`](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#peerdependencies)
- [typescript-eslint: no-deprecated](https://typescript-eslint.io/rules/no-deprecated/)
