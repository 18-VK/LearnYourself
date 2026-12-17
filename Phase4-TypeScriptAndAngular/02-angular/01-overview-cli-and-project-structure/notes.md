# Angular Overview, CLI and Project Structure

> Angular · Topic 1 · Examples run in an Angular CLI app created in this note

**Angular** is a front-end framework from Google for building single-page applications (SPAs) in TypeScript. A **single-page application** loads one HTML page and then redraws parts of it in the browser as the user navigates, instead of asking the server for a new page each time. Angular exists to give large teams one consistent way to build such apps: it ships the component model, routing, forms, an HTTP client, dependency injection, testing utilities and a command-line tool (the **Angular CLI**) that creates, builds and upgrades projects. This note covers what Angular is and how it compares with React and Blazor, the CLI commands you use every day (`ng new`, `ng serve`, `ng build`, `ng generate`), the layout of a new project and `angular.json`, and how the app starts in the browser (`main.ts`, `bootstrapApplication`, `app.config.ts`), with the .NET equivalents (`dotnet new`, `Program.cs`) alongside.

## What Angular is: a framework, not a library

A **library** is code you call: you decide the structure of the app and pull in the library where you need it. A **framework** calls your code: it owns the structure, and you fill in the parts it asks for (components, services, routes). React is usually described as a library for rendering UI; Angular is a framework in the full sense.

| Concern | Angular ships it as | Package |
| --- | --- | --- |
| Components, templates, signals, dependency injection | Core | `@angular/core` |
| Pipes (`date`, `currency`), `HttpClient` | Common | `@angular/common`, `@angular/common/http` |
| Routing, lazy loading, guards | Router | `@angular/router` |
| Template-driven and reactive forms | Forms | `@angular/forms` |
| Running in the browser | Platform | `@angular/platform-browser` |
| Server-side rendering | SSR | `@angular/ssr` |
| Internationalization | Localize | `@angular/localize` |
| Unit-test helpers (`TestBed`) | Core testing | `@angular/core/testing` |
| Project creation, builds, code generation, upgrades | CLI | `@angular/cli`, `@angular/build` |

Because these pieces come from one team and are released together, they share one version number and one upgrade path (`ng update`, [Topic 42](../42-upgrading-angular/notes.md)). For a .NET developer this feels familiar: ASP.NET Core is also a framework that owns the pipeline and calls your controllers, with routing, DI, configuration and logging built in.

### Angular vs React vs Blazor

| | Angular | React | Blazor |
| --- | --- | --- | --- |
| What it is | Full framework | UI library | .NET UI framework |
| Language | TypeScript | JavaScript or TypeScript (JSX) | C# and Razor |
| Templates | HTML templates compiled at build time | JSX: markup inside JavaScript | Razor (`.razor`) files |
| Routing, forms, HTTP, DI | Built in | Chosen separately (React Router, TanStack Query, and so on) | Built in |
| Reactivity | Signals; RxJS for async streams | State hooks and re-rendering | Re-render after events, `StateHasChanged()` |
| Where code runs | Browser (plus optional server rendering) | Browser (plus frameworks such as Next.js for the server) | Server over a SignalR circuit, or WebAssembly in the browser, or both (render modes) |
| Typical fit | Large, long-lived business apps with many developers | Apps that want freedom of choice, large ecosystem | Teams that want to stay in C# end to end |

None of these is "best". Angular's trade is opinion for consistency: two Angular codebases look alike, which matters when many people maintain an app for years. React's trade is the reverse: more choice, and more decisions to make. Blazor lets a .NET team share C# models and validation with the API, at the cost of a smaller front-end ecosystem and, for WebAssembly, a larger first download.

## The Angular CLI

The **Angular CLI** is the `ng` command. It plays the role that the `dotnet` command plays for .NET: create a project, run it, build it, add files, update it.

```bash
npm install -g @angular/cli        # install the ng command globally (needs Node.js and npm)
ng version                         # show CLI, Angular and Node versions
ng new task-client                 # create a workspace and app (asks a few questions)
cd task-client
ng serve --open                    # dev server on http://localhost:4200, opens the browser
```

`ng new` asks which stylesheet format to use and whether to enable server-side rendering, plus a few other questions that depend on your CLI version. You can answer up front with flags such as `--style=scss`, `--ssr=false` and `--skip-tests`. It then installs packages with npm and creates a git repository.

| Command | Alias | What it does | .NET parallel |
| --- | --- | --- | --- |
| `ng new <name>` | `ng n` | Creates a workspace and an application | `dotnet new webapi -n <name>` |
| `ng serve` | `ng s` | Builds in memory, serves on port 4200, rebuilds and reloads on save | `dotnet watch run` |
| `ng build` | `ng b` | Builds to `dist/`, production configuration by default | `dotnet publish -c Release` |
| `ng generate <schematic> <name>` | `ng g` | Creates files from a template (component, service, guard...) | `dotnet new <item template>`, Visual Studio "Add > New Item" |
| `ng test` | `ng t` | Runs unit tests ([Topic 32](../32-unit-and-component-testing/notes.md)) | `dotnet test` |
| `ng add <package>` | | Installs a library and runs its setup code (for example `ng add @angular/material`) | `dotnet add package`, plus setup a NuGet package cannot do |
| `ng update` | | Updates Angular packages and runs code migrations ([Topic 42](../42-upgrading-angular/notes.md)) | Updating package versions plus the .NET Upgrade Assistant |
| `ng extract-i18n` | | Extracts text marked for translation ([Topic 30](../30-internationalization/notes.md)) | Resource files (`.resx`) |

> **Note:** Inside a project, prefer the project's own CLI: `npm run ng -- generate component x` or `npx ng generate component x`. The `ng` scripts in `package.json` use the CLI version the project was built with, which can differ from your global install. The generated `package.json` already maps `npm start` to `ng serve`, `npm run build` to `ng build` and `npm test` to `ng test`.

### `ng serve`

`ng serve` compiles the app, keeps the output in memory and serves it from a development server on `http://localhost:4200`. When you save a file it rebuilds only what changed and reloads the page (or, for styles and some template edits, updates it in place). Useful options: `--port 4300`, `--open` (`-o`), `--configuration production` to try the production build locally, and `--proxy-config` to forward `/api` calls to your ASP.NET Core API ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)).

The dev server is for development only. It is not a web server for production, in the same way that you would not expose `dotnet watch` to users.

### `ng build`

`ng build` writes deployable files to `dist/<project>/browser/`: an `index.html`, JavaScript bundles, a CSS file and the contents of `public/`. File names carry a content hash (`main-<hash>.js`) so browsers can cache them forever and still fetch a new file after a deployment.

| | Development configuration | Production configuration (`ng build` default) |
| --- | --- | --- |
| Minification and tree shaking | Off | On (unused code removed) |
| Source maps | On | Off |
| Output hashing | Off | On (`main-<hash>.js`) |
| Bundle size budgets | Not checked | Checked; can fail the build |
| Angular development-mode checks | On (extra checks such as `NG0100`) | Off |
| Use | `ng serve`, debugging | Deployment |

The output is static files. Any web server can host them, including the ASP.NET Core API itself ([Topic 41](../41-building-and-deploying-with-aspnet-core/notes.md)).

### Ahead-of-time compilation

Angular templates are not shipped to the browser as HTML strings. During `ng build` and `ng serve`, the **Angular compiler** turns each template into JavaScript instructions that create and update the DOM. This is **ahead-of-time (AOT) compilation**, the default for many versions now. It has three effects you notice every day:

- **Template errors fail the build.** A misspelt property or a wrong type in a template is a compile error, not a blank screen at run time (with `strictTemplates`, [Topic 34](../34-linting-formatting-strict-templates/notes.md)).
- **Smaller, faster apps.** The browser does not download a template compiler or parse templates at startup.
- **Safer templates.** Templates are compiled from your source files, so no template text arrives from outside at run time to be compiled.

The older alternative, **just-in-time (JIT)** compilation, compiled templates in the browser at startup. You will see it only in very old projects and in some test setups.

### `ng generate`

`ng generate` (`ng g`) runs a **schematic**: a template that creates files and, where needed, edits existing ones. Generating keeps names, folders and test files consistent across the team.

```bash
ng generate component tasks/task-list      # or: ng g c tasks/task-list
ng g service tasks/task-api
ng g guard auth/auth                       # asks which guard type (for example CanActivate)
ng g interceptor auth/auth
ng g pipe shared/relative-time
ng g interface tasks/task
ng g c tasks/task-card --dry-run           # show what would be created, write nothing
```

`ng g c tasks/task-list` creates a folder with four files:

```text
src/app/tasks/task-list/
  task-list.ts          the component class (TaskList)
  task-list.html        its template
  task-list.css         its styles
  task-list.spec.ts     a unit test
```

Since Angular 20 the CLI follows a style guide that drops the type suffix for components, directives and services: the file is `task-list.ts` and the class is `TaskList`, not `task-list.component.ts` and `TaskListComponent`. Other types keep the type in the name with a hyphen, such as `auth-guard.ts`. Older projects use the suffix style everywhere; both work, so follow what the project already does.

Common options: `--skip-tests`, `--inline-template` (`-t`) and `--inline-style` (`-s`) to keep template and styles in the `.ts` file, `--flat` to skip creating a folder, and `--change-detection OnPush`. `ng g --help` and `ng g component --help` list the rest.

## Project layout

A new application created by `ng new task-client` (with recent CLI defaults and no SSR) looks like this:

```text
task-client/
  angular.json            workspace and build configuration
  package.json            npm dependencies and scripts
  package-lock.json       exact installed versions (commit it)
  tsconfig.json           TypeScript settings shared by the workspace
  tsconfig.app.json       settings for the app build (which files to compile)
  tsconfig.spec.json      settings for the unit tests
  .editorconfig           editor formatting defaults
  .gitignore              ignores node_modules/, dist/, .angular/ and others
  README.md               how to run, build and test the project
  public/
    favicon.ico           copied as-is into the build output
  src/
    index.html            the one HTML page; contains <app-root>
    main.ts               entry point: starts the app
    styles.css            global styles
    app/
      app.ts              root component (class App, selector app-root)
      app.html            root component template
      app.css             root component styles
      app.spec.ts         root component test
      app.config.ts       application-wide providers
      app.routes.ts       route table
```

| File | Purpose | .NET parallel |
| --- | --- | --- |
| `package.json` | Dependencies and npm scripts | `.csproj` `PackageReference` items |
| `package-lock.json` | Exact resolved versions | `packages.lock.json` |
| `node_modules/` | Installed packages (never commit) | NuGet package cache |
| `angular.json` | How to build, serve and test each project | `.csproj` build settings plus `launchSettings.json` |
| `tsconfig*.json` | Compiler settings ([TypeScript Topic 16](../../01-typescript/16-tsconfig-and-strict-mode/notes.md)) | `<LangVersion>`, `<Nullable>` in `.csproj` |
| `src/main.ts` | Entry point | `Program.cs` top-level statements |
| `src/app/app.config.ts` | Registers app-wide providers | `builder.Services.Add...()` calls |
| `src/app/app.routes.ts` | URL-to-component table | `app.MapControllers()` plus attribute routes |
| `public/` | Static files served as-is | `wwwroot/` |
| `dist/` | Build output (never commit) | `bin/` and `publish/` output |

With `--ssr`, the CLI also adds `server.ts`, `main.server.ts`, `app.config.server.ts` and `app.routes.server.ts` ([Topic 37](../37-ssr-hydration-prerendering/notes.md)).

### `angular.json`

`angular.json` describes the **workspace**: one or more **projects** (applications or libraries) and, for each, the **targets** you can run (`build`, `serve`, `test`, `extract-i18n`). Each target names a **builder**, the package that does the work, plus its options and named **configurations**. A trimmed version:

```json
{
  "version": 1,
  "newProjectRoot": "projects",
  "projects": {
    "task-client": {
      "projectType": "application",
      "root": "",
      "sourceRoot": "src",
      "prefix": "app",
      "architect": {
        "build": {
          "builder": "@angular/build:application",
          "options": {
            "browser": "src/main.ts",
            "tsConfig": "tsconfig.app.json",
            "assets": [{ "glob": "**/*", "input": "public" }],
            "styles": ["src/styles.css"]
          },
          "configurations": {
            "production": {
              "budgets": [
                { "type": "initial", "maximumWarning": "500kB", "maximumError": "1MB" },
                { "type": "anyComponentStyle", "maximumWarning": "4kB", "maximumError": "8kB" }
              ],
              "outputHashing": "all"
            },
            "development": {
              "optimization": false,
              "extractLicenses": false,
              "sourceMap": true
            }
          },
          "defaultConfiguration": "production"
        },
        "serve": {
          "builder": "@angular/build:dev-server",
          "configurations": {
            "production": { "buildTarget": "task-client:build:production" },
            "development": { "buildTarget": "task-client:build:development" }
          },
          "defaultConfiguration": "development"
        }
      }
    }
  }
}
```

| Setting | Meaning |
| --- | --- |
| `prefix` | Prefix for generated selectors: `app-task-list` |
| `builder` | `@angular/build:application` compiles with esbuild; older projects use `@angular-devkit/build-angular:browser` (webpack) |
| `options.browser` | The entry file |
| `assets` | Files copied to the output unchanged |
| `styles` | Global style sheets bundled into `styles-<hash>.css` |
| `configurations` | Named sets of overrides, picked with `--configuration` (`-c`) |
| `budgets` | Size limits; exceeding `maximumError` fails the build |
| `defaultConfiguration` | `production` for `build`, `development` for `serve` |

`ng build -c development` builds with the development overrides; `ng serve -c production` serves a production build. This is the same idea as `dotnet build -c Release`, except that the configurations are defined in `angular.json` instead of being built in.

A workspace can hold several projects. `ng generate application admin` and `ng generate library ui-kit` create them under `projects/`. A library is built separately and imported by the apps, like a shared class library project referenced by two web projects.

## How the app boots

The browser knows nothing about Angular. Starting the app is a chain of ordinary steps:

1. The browser requests `index.html`. Its `<body>` contains an unknown element, `<app-root></app-root>`, and the build added `<script>` tags for the bundles.
2. The browser runs the main bundle, compiled from `src/main.ts`.
3. `main.ts` calls `bootstrapApplication(App, appConfig)`.
4. Angular creates the application's root **injector** (the DI container) from the providers in `appConfig`.
5. Angular finds the element that matches the root component's selector (`app-root`), creates the `App` component in it and renders its template.
6. The router reads the URL and renders the matching route's component into `<router-outlet>`. From then on, Angular updates the DOM when state changes.

```html
<!-- src/index.html -->
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>TaskClient</title>
  <base href="/">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/x-icon" href="favicon.ico">
</head>
<body>
  <app-root></app-root>
</body>
</html>
```

```ts
// src/main.ts
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
```

```ts
// src/app/app.config.ts
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),  // report uncaught errors to Angular's ErrorHandler
    provideRouter(routes),                 // the router and the route table
    provideHttpClient(),                   // added by you, when the app calls an API
  ],
};
```

```ts
// src/app/app.ts
import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
```

The `provide...()` functions each return the providers for one feature, the same way each `builder.Services.Add...()` extension method registers one feature in ASP.NET Core. What the CLI puts in `app.config.ts` changes between versions. For example, Angular 21 and later run without Zone.js by default, while projects created with earlier versions contain `provideZoneChangeDetection(...)`; [Topic 35](../35-change-detection-and-zoneless/notes.md) explains the difference.

### `main.ts` and `app.config.ts` vs `Program.cs`

```csharp
// Program.cs in an ASP.NET Core API
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();            // register features
builder.Services.AddAuthentication();

var app = builder.Build();                     // build the container
app.MapControllers();                          // route table
app.Run();                                     // start
```

| ASP.NET Core | Angular |
| --- | --- |
| `Program.cs` is the composition root | `main.ts` plus `app.config.ts` are the composition root |
| `builder.Services.AddX()` | `providers: [provideX()]` |
| `builder.Build()` creates the service provider | `bootstrapApplication` creates the root injector |
| `app.MapControllers()` / route attributes | `provideRouter(routes)` with `app.routes.ts` |
| `app.Run()` starts listening | Angular renders the root component into `<app-root>` |
| `appsettings.{Environment}.json` | Environment files or runtime config ([Topic 24](../24-dev-proxy-cors-and-configuration/notes.md)) |

The **composition root** is the one place where the app's object graph is wired together. Keeping registrations there, and not scattered across files, is as useful in Angular as it is in `Program.cs`.

### Legacy: `AppModule` and `platformBrowserDynamic`

Before standalone components became the default (Angular 17 changed the CLI default), apps booted through an **NgModule**, a class that listed components, imports and providers:

```ts
// Older projects: src/main.ts
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';
import { AppModule } from './app/app.module';

platformBrowserDynamic().bootstrapModule(AppModule)
  .catch((err) => console.error(err));
```

```ts
// Older projects: src/app/app.module.ts
import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { HttpClientModule } from '@angular/common/http';
import { AppComponent } from './app.component';

@NgModule({
  declarations: [AppComponent],
  imports: [BrowserModule, HttpClientModule],
  bootstrap: [AppComponent],
})
export class AppModule {}
```

You will meet this in existing code. New code uses `bootstrapApplication` and standalone components ([Topic 2](../02-components/notes.md)); the CLI has a migration that converts a module-based app ([Topic 42](../42-upgrading-angular/notes.md)).

## Common Mistakes

- **Using a global CLI that does not match the project.** A global `ng` from a newer major version can generate code the project cannot compile. Run `npx ng` or `npm run ng --` inside a project.
- **Committing `node_modules/`, `dist/` or `.angular/`.** They are generated (`.angular/` is the build cache). The CLI's `.gitignore` excludes them; keep it that way and commit `package-lock.json` instead.
- **Deploying the output of `ng serve`, or of a development build.** The dev server is not a production server, and a development build has no minification, no hashing and extra runtime checks.
- **Hand-creating component files.** Missing a file or a naming convention makes the project inconsistent. Use `ng generate`, with `--dry-run` when unsure.
- **Raising budgets to make a failing build pass.** The budget is telling you the initial download grew. Find out why first ([Topic 36](../36-performance-optimization/notes.md)).
- **Registering app-wide providers inside random components.** App-wide setup (`provideRouter`, `provideHttpClient`, interceptors) belongs in `app.config.ts`, the composition root.
- **Mixing naming styles.** Projects created before Angular 20 use `task-list.component.ts`; newer ones use `task-list.ts`. Pick the project's style and keep it.

## Key Takeaways

- Angular is a full framework: components, DI, routing, forms, HTTP, testing and a CLI ship together and are versioned together.
- The `ng` CLI is the `dotnet` command of Angular: `ng new`, `ng serve`, `ng build`, `ng generate`, `ng add`, `ng update`.
- Templates are compiled ahead of time, so template mistakes fail the build and the browser never compiles templates.
- `angular.json` defines projects, targets, builders and configurations; `ng build` defaults to production and `ng serve` to development.
- The app boots in a chain: `index.html` → main bundle → `bootstrapApplication(App, appConfig)` → root injector → root component in `<app-root>`.
- `main.ts` plus `app.config.ts` are the composition root, the equivalent of `Program.cs`; `provideX()` functions play the role of `AddX()` extension methods.
- `NgModule` and `platformBrowserDynamic` bootstrapping are legacy you will read, not write.

## Interview Questions

### Junior (0–1 year)

**Q1. What is Angular, and why is it called a framework rather than a library?**
Angular is a TypeScript framework for building single-page applications. It is a framework because it owns the structure of the app and calls your code: you write components, services and routes, and Angular creates them, injects their dependencies and renders them. It also ships most of what an app needs (router, forms, HTTP client, DI, testing tools, CLI) as one set of packages released together. A library such as React only renders UI; you choose and wire the rest yourself.

**Q2. What do `ng new`, `ng serve`, `ng build` and `ng generate` do?**
`ng new` creates a workspace with an application, installs packages and initialises git. `ng serve` builds the app in memory and serves it on `http://localhost:4200`, rebuilding and reloading the page on every save. `ng build` produces deployable static files in `dist/<project>/browser/`, using the production configuration by default. `ng generate` (`ng g`) creates files from schematics, such as a component with its template, styles and test.

**Q3. What is `angular.json` used for?**
It configures the workspace: which projects it contains (applications and libraries) and, for each project, the targets you can run (`build`, `serve`, `test`), the builder that runs each target, its options (entry file, assets, global styles) and named configurations such as `production` and `development`. It is roughly the build part of a `.csproj` plus `launchSettings.json`.

**Q4. Which files does a new Angular app have, and what is each for?**
`src/index.html` is the single HTML page and contains `<app-root>`. `src/main.ts` is the entry point and calls `bootstrapApplication`. `src/app/app.config.ts` lists the app-wide providers, `src/app/app.routes.ts` the routes, and `src/app/app.ts` with its `.html` and `.css` is the root component. `src/styles.css` holds global styles and `public/` holds static files copied as-is. At the root, `package.json` lists dependencies, `angular.json` configures builds and the `tsconfig` files configure TypeScript.

**Q5. Why should you run `npx ng` or `npm run ng` inside a project instead of the global `ng`?**
The global CLI may be a different version from the one in the project's `devDependencies`. A newer global CLI can generate code or run builders that the project's Angular version does not support. The local CLI always matches the project, so everyone on the team and the CI server get the same results.

### Mid-level (2–4 years)

**Q6. Walk through what happens between the browser requesting the page and the root component appearing.**
The server returns `index.html`, which contains `<app-root>` and script tags for the hashed bundles. The browser downloads and runs the main bundle, compiled from `main.ts`. `bootstrapApplication(App, appConfig)` creates the platform and the application's root environment injector from `appConfig.providers`, runs any app initializers, then creates the `App` component in the element that matches its selector and renders its compiled template. The router reads the URL and renders the matching route's component in `<router-outlet>`. Because templates were compiled ahead of time, no template parsing happens in the browser.

**Q7. How do development and production builds differ?**
They are two configurations in `angular.json`. Development turns off optimization, keeps source maps and skips output hashing, which makes debugging easier and rebuilds faster. Production minifies, removes unused code, hashes file names for caching, extracts licences, checks bundle budgets and turns off Angular's development-mode checks (such as the `NG0100` expression-changed check). `ng build` uses production by default and `ng serve` uses development; `-c` picks another.

**Q8. What is ahead-of-time compilation, and why does Angular compile templates at build time?**
The Angular compiler turns each component's template into JavaScript instructions during the build. Template errors (unknown properties, wrong types, missing imports) then fail the build instead of failing in the user's browser. The app does not ship the template compiler or parse templates at startup, so it is smaller and starts faster. And because templates come only from compiled source, no template text is evaluated at run time. Just-in-time compilation, which did this work in the browser, is legacy.

**Q9. How does `bootstrapApplication` with `app.config.ts` differ from bootstrapping an `AppModule`?**
The older style passed an `NgModule` to `platformBrowserDynamic().bootstrapModule()`. The module declared components, imported other modules and listed providers, so the dependency graph lived in module metadata. The standalone style passes the root component directly and keeps app-wide providers in a plain `ApplicationConfig` object built from `provideX()` functions. Each component imports what its own template uses. The result is less indirection, a clearer composition root and better tree shaking. Both styles still run, and the CLI has a migration from one to the other.

**Q10. When would a multi-project workspace make sense, and what is a library project?**
A workspace can hold several applications and libraries under `projects/`, all sharing one `node_modules` and one Angular version. It makes sense when, for example, a customer app and an admin app share UI components and API models. A library project (`ng generate library ui-kit`) is built on its own and imported by the apps, like a class library referenced by two ASP.NET Core projects. The trade-off is that every project must upgrade Angular together.

**Q11. What does `ng add` do that `npm install` does not?**
`npm install` only downloads the package. `ng add` downloads it and then runs the package's setup schematic, which can edit `angular.json`, add providers to `app.config.ts`, add global styles or create files. For example, `ng add @angular/material` installs Material and the CDK, sets up a theme and adds the needed configuration. If a package has no schematic, `ng add` behaves like an install.

### Senior (5+ years)

**Q12. A .NET team is starting an internal admin application. How do you choose between Angular, React and Blazor?**
Blazor lets the team stay in C# and share DTOs and validation with the API; the costs are a smaller component ecosystem, a larger first download for WebAssembly, or a permanent server connection per user for Blazor Server. React has the largest ecosystem and hiring pool, but the team must pick and maintain its own router, data-fetching, forms and state libraries and agree on structure. Angular brings those decisions pre-made, and its DI, services and strong typing map well onto how .NET developers already think, at the cost of a steeper initial learning curve. Consider also who will maintain the app in five years and what the company already uses. Recommendation: for a long-lived business app built by a .NET team that will grow, choose Angular for its consistency and built-in tooling; choose Blazor when the team will stay small and C#-only; choose React when the organisation already standardised on it.

**Q13. After a change, the app shows a blank page at startup and nothing renders. How do you debug a bootstrap failure?**
Follow the boot chain in order. Open the browser console first: `bootstrapApplication(...).catch(...)` in `main.ts` logs any error thrown while creating the root injector or the root component, such as a provider that is missing or throws in its factory. If there is an error about the root selector not matching an element, `index.html` and the root component's `selector` disagree. If there is no error at all, look for something that blocks startup without failing: an app initializer (`provideAppInitializer`) that awaits a request that never completes, or a route guard on the first route that never emits. Check the Network tab for bundles returning 404 or HTML instead of JavaScript, which points at hosting rather than code. Then bisect: comment out providers in `app.config.ts` until the app renders. Recommendation: keep `main.ts` logging bootstrap errors, give every initializer a timeout and an error path, and add an end-to-end smoke test that loads the home page in CI so a broken boot never reaches users.

**Q14. How do you keep `app.config.ts` manageable as the application grows?**
Group related providers behind feature functions that return `EnvironmentProviders`, for example `provideAuth()` that registers the HTTP interceptor, the token storage and the initializer together, using `makeEnvironmentProviders`. That mirrors ASP.NET Core extension methods such as `AddAuthInfrastructure(config)`. Put providers that only one lazy-loaded feature needs on that feature's route instead of the root ([Topic 11](../11-dependency-injection-and-services/notes.md)). When a server or test configuration differs, merge configurations with `mergeApplicationConfig` instead of copying the list. Recommendation: keep `app.config.ts` short and readable as a table of contents, one `provideX()` call per cross-cutting feature, with the details inside the feature folder.

**Q15. A developer proposes replacing the CLI build with a hand-written Vite or webpack configuration for more control. What are the trade-offs?**
A custom build gives full control over plugins and output. But Angular needs its compiler in the pipeline, and the CLI's builders handle AOT, style encapsulation, i18n, SSR, budgets and the dev server together. `ng update` migrations, new compiler features and official documentation all assume the CLI builders, so a custom build has to be maintained by the team at every upgrade, and that cost grows. Most real needs (proxying, environment files, extra assets, global styles, custom esbuild plugins in some cases) fit inside `angular.json` or a community builder. Recommendation: stay on the official builders, solve specific needs with their options first, and accept a custom builder only for a requirement they cannot meet, with an owner for its upgrades.

> **Note:** Related questions answered elsewhere: [Components](../02-components/notes.md) (standalone components and `imports`), [Dependency injection and services](../11-dependency-injection-and-services/notes.md) (providers and injector scope), [Dev proxy, CORS and configuration](../24-dev-proxy-cors-and-configuration/notes.md) (environment files, proxying `/api`), [Performance optimization](../36-performance-optimization/notes.md) (bundle budgets and analysis), [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (hosting the `dist/` output, budgets in CI), [Upgrading Angular](../42-upgrading-angular/notes.md) (`ng update`, migrations).

## References

- [Angular: What is Angular?](https://angular.dev/overview)
- [Angular: CLI overview](https://angular.dev/tools/cli)
- [Angular: Setting up the local environment and workspace](https://angular.dev/tools/cli/setup-local)
- [Angular: Building Angular apps](https://angular.dev/tools/cli/build)
- [Angular: Ahead-of-time compilation](https://angular.dev/tools/cli/aot-compiler)
- [Angular: Workspace and project file structure](https://angular.dev/reference/configs/file-structure)
- [Angular: Workspace configuration (angular.json)](https://angular.dev/reference/configs/workspace-config)
- [Angular: Style guide](https://angular.dev/style-guide)
- [Angular API: bootstrapApplication](https://angular.dev/api/platform-browser/bootstrapApplication)
- [Microsoft Learn: dotnet new](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-new)
- [Microsoft Learn: ASP.NET Core Blazor](https://learn.microsoft.com/en-us/aspnet/core/blazor/)
- [React documentation](https://react.dev/)
