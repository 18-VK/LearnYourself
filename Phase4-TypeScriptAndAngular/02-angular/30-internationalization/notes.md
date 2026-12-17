# Internationalization (i18n)

> Angular · Topic 30 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

**Internationalization (i18n)** is preparing an app so it can work in many languages and regions: no hard-coded text, dates and numbers formatted by locale, layouts that survive longer words and right-to-left scripts. **Localization (l10n)** is then producing each language version. Angular offers two very different ways to do it. Its own `@angular/localize` replaces text at **build time** and produces one complete app per language. Runtime libraries such as **Transloco** and **ngx-translate** ship one app and look up translations from JSON files while it runs, so the user can switch language without a reload. This note covers both, the locale data that pipes use for dates, numbers and currency, right-to-left layouts, and how it all compares with `IStringLocalizer` and `.resx` files in ASP.NET Core.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| Locale ID | A BCP 47 language tag: language, optionally region | `en-US`, `fr`, `fr-CA`, `ar-EG` |
| Source locale | The language you write the templates in | `en-US` (Angular's default) |
| Message | A piece of translatable text, with an ID | "My tasks" |
| Locale data | Rules for formatting in a locale (CLDR): date patterns, decimal and group separators, currency symbols, plural rules, text direction | `1,234.5` in `en-US`, `1 234,5` in `fr` |
| Text direction | Left-to-right or right-to-left | Arabic, Hebrew and Persian are RTL |

## Build-time or runtime translation?

| | `@angular/localize` | Transloco / ngx-translate |
| --- | --- | --- |
| When text is replaced | At build time; the compiled app contains the translated text | At runtime, by a pipe, directive or service looking up a key |
| Output | One build per locale (`dist/.../browser/fr/`, `.../de/`) | One build for all languages |
| Switching language | Load another build (a different URL, full page reload) | Instantly, in place |
| Runtime cost | None: no lookups, no translation files downloaded | A JSON file per language (and per lazy scope), lookups during rendering |
| Source of truth | Text stays in the templates; IDs are generated or custom | Keys in templates, text in JSON files |
| Translator format | XLIFF 1.2 / 2.0, XMB, JSON, ARB, extracted by `ng extract-i18n` | JSON key/value files |
| Plurals and gender | ICU expressions built in | ICU through a plugin (Transloco's message-format plugin) or the library's own syntax |
| Maintained by | The Angular team | The library authors (third party) |
| Best fit | Public sites, SEO, many locales with a fixed language per URL, SSR | Apps where users change language in settings, or text changes without redeploying |

The C# parallel is loose: `.resx` files compiled into satellite assemblies are close to build-time translation, and `IStringLocalizer["Key"]` looked up per request is close to the runtime libraries.

## `@angular/localize`: translation at build time

### Mark the text

```bash
ng add @angular/localize
```

```html
<!-- task-list.html -->
<h1 i18n="Page heading|Heading of the task list page@@taskListHeading">My tasks</h1>

<input type="search" i18n-placeholder placeholder="Search tasks" i18n-aria-label aria-label="Search tasks" />

<ng-container i18n>Showing tasks for {{ projectName() }}</ng-container>
```

| Marker | Translates |
| --- | --- |
| `i18n` on an element | The element's text content, including interpolations and inner HTML elements |
| `i18n-<attribute>` | That attribute's value: `i18n-title`, `i18n-placeholder`, `i18n-aria-label` |
| `<ng-container i18n>` | Text without adding an extra element |
| `i18n="meaning\|description@@id"` | Adds context for translators and a stable custom ID (all three parts optional) |

Text in TypeScript uses the `$localize` tagged template, with the same metadata between colons:

```ts
protected savedMessage(title: string) {
  return $localize`:@@taskSaved:Task "${title}" saved`;
}
```

The **description** tells the translator where the text appears; the **meaning** separates two identical English strings that translate differently ("Order" as a noun and as a verb). The **custom ID** (`@@taskListHeading`) keeps the translation linked when the English wording is edited; without it, the ID is a hash of the text and meaning, so fixing a typo in English orphans every translation of that message.

### Plurals and alternatives: ICU expressions

Languages pluralise differently (Polish and Arabic have more than two forms), so never build plurals by concatenation. ICU expressions let each translation define its own forms:

```html
<p i18n>
  {count(), plural, =0 {No tasks due} =1 {One task due} other {{{ count() }} tasks due}}
</p>

<p i18n>
  {status(), select, Todo {Not started} InProgress {In progress} Done {Done} other {Unknown}}
</p>
```

`plural` picks a form by number (`=0`, `=1` and the CLDR categories `zero`, `one`, `two`, `few`, `many`, `other`); `select` picks by a string value. `other` is required in both.

### Extract, translate, build

```bash
ng extract-i18n --output-path src/locale          # writes src/locale/messages.xlf (XLIFF 1.2)
ng extract-i18n --format=json --output-path src/locale   # other formats: xlf2, xmb, json, arb
```

Copy `messages.xlf` to `messages.fr.xlf` and fill in each `<target>` (in practice, upload it to a translation tool). A trimmed unit looks like this:

```xml
<trans-unit id="taskListHeading" datatype="html">
  <source>My tasks</source>
  <target>Mes tâches</target>
  <note priority="1" from="description">Heading of the task list page</note>
  <note priority="1" from="meaning">Page heading</note>
</trans-unit>
```

Then register the locales in `angular.json`:

```json
"projects": {
  "task-client": {
    "i18n": {
      "sourceLocale": "en-US",
      "locales": {
        "fr": { "translation": "src/locale/messages.fr.xlf" },
        "de": { "translation": "src/locale/messages.de.xlf" }
      }
    },
    "architect": {
      "build": {
        "options": {
          "localize": true,
          "i18nMissingTranslation": "error"
        },
        "configurations": {
          "fr": { "localize": ["fr"] }
        }
      },
      "serve": {
        "configurations": {
          "fr": { "buildTarget": "task-client:build:development,fr" }
        }
      }
    }
  }
}
```

- `"localize": true` builds every locale; an array builds a subset.
- `ng build` writes one folder per locale inside the output path (for example `dist/task-client/browser/en-US/` and `.../fr/`). In each one the CLI sets `<html lang>`, sets `LOCALE_ID`, includes the locale data for pipes, and adds the locale to the base href.
- `i18nMissingTranslation` is `warning` by default; set it to `error` so a build with untranslated messages fails in CI.
- The dev server runs one locale at a time: `ng serve --configuration=fr`.

### Serving the locale builds

Each locale is a separate SPA, so the web server must send `/fr/...` to `fr/index.html` and choose a default for `/`. With the builds copied into the API's `wwwroot` ([Topic 41](../41-building-and-deploying-with-aspnet-core/notes.md) covers the full deployment):

```csharp
app.UseStaticFiles();
app.MapControllers();
app.MapFallbackToFile("/fr/{*path:nonfile}", "fr/index.html");
app.MapFallbackToFile("/de/{*path:nonfile}", "de/index.html");
app.MapFallbackToFile("{*path:nonfile}", "en-US/index.html");   // or redirect "/" by Accept-Language
```

Switching language is a link to the other locale's URL. Keep the current path when you build that link, and store the choice (a cookie the server reads) so the next visit lands in the right language.

## Runtime translation: Transloco and ngx-translate

### Transloco

```bash
ng add @jsverse/transloco
```

The schematic adds the provider and a loader. With the translation files in `public/i18n/` (served at `/i18n/`):

```ts
// app.config.ts
import { ApplicationConfig, Injectable, inject, isDevMode } from '@angular/core';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { Translation, TranslocoLoader, provideTransloco } from '@jsverse/transloco';

@Injectable({ providedIn: 'root' })
export class TranslocoHttpLoader implements TranslocoLoader {
  private readonly http = inject(HttpClient);
  getTranslation(lang: string) {
    return this.http.get<Translation>(`/i18n/${lang}.json`);
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(),
    provideTransloco({
      config: {
        availableLangs: ['en', 'fr', 'ar'],
        defaultLang: 'en',
        reRenderOnLangChange: true,       // needed if users can switch language at runtime
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
  ],
};
```

```json
{
  "tasks": {
    "heading": "My tasks",
    "dueCount": "{{count}} tasks due"
  }
}
```

```html
<!-- component imports: [TranslocoDirective, TranslocoPipe]; one subscription per template, t() is memoized -->
<ng-container *transloco="let t">
  <h1>{{ t('tasks.heading') }}</h1>
  <p>{{ t('tasks.dueCount', { count: dueCount() }) }}</p>
</ng-container>

<!-- or the pipe for a single key -->
<button type="button">{{ 'tasks.add' | transloco }}</button>
```

```ts
import { TranslocoService } from '@jsverse/transloco';

inject(TranslocoService).setActiveLang('fr');   // loads fr.json if needed and re-renders
```

Transloco can split translations into **scopes** that load with lazy routes, so a large app doesn't download every feature's text up front. Plain `{{count}}` interpolation doesn't pluralise; for that, add its message-format plugin, which understands ICU syntax.

### ngx-translate

ngx-translate is the older runtime library you will meet in many existing codebases. Recent versions configure it with providers:

```ts
import { provideHttpClient } from '@angular/common/http';
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(),
    provideTranslateService({
      loader: provideTranslateHttpLoader({ prefix: '/i18n/', suffix: '.json' }),
      fallbackLang: 'en',
      lang: 'en',
    }),
  ],
};
```

```html
<!-- component imports: [TranslatePipe] -->
<h1>{{ 'tasks.heading' | translate }}</h1>
```

`inject(TranslateService).use('fr')` switches language. Older code configures it with `TranslateModule.forRoot(...)` instead.

## Locale data: dates, numbers and currency

The `date`, `number`, `percent` and `currency` pipes format with the locale in the `LOCALE_ID` token (pipe basics are in [Pipes](../10-pipes/notes.md)). Angular ships locale data for `en-US` only; other locales must be loaded:

| Setup | How locale data gets there |
| --- | --- |
| `@angular/localize` builds | The CLI sets `LOCALE_ID` per build and includes the data automatically |
| One fixed non-English locale | `registerLocaleData(localeFr)` (from `@angular/common/locales/fr`) plus `{ provide: LOCALE_ID, useValue: 'fr' }`, or import `@angular/common/locales/global/fr` in `main.ts` |
| Runtime language switching | Register the data for every supported locale and pass the locale to the pipe |

```ts
// app.config.ts: a French-only app that prices in euros
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { DEFAULT_CURRENCY_CODE, LOCALE_ID } from '@angular/core';

registerLocaleData(localeFr);

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: LOCALE_ID, useValue: 'fr' },
    { provide: DEFAULT_CURRENCY_CODE, useValue: 'EUR' },   // the currency pipe's default is USD
  ],
};
```

```html
{{ task.dueDate | date: 'mediumDate' }}   <!-- en-US → Dec 17, 2026    fr → 17 déc. 2026 -->
{{ 1234.5 | number: '1.2-2' }}            <!-- en-US → 1,234.50        fr → 1 234,50 -->
{{ 1234.5 | currency }}                   <!-- en-US → $1,234.50       fr (EUR default) → 1 234,50 € -->
```

The spaces in the French output are non-breaking characters from the locale data, which is why tests that compare formatted strings with a typed space fail.

`LOCALE_ID` is read when the app starts, so with a runtime library, switching from English to French changes the text but **not** the formatting. Either pass the active language to the pipe (`date: 'mediumDate' : undefined : lang()`; every formatting pipe takes a locale argument), or wrap the formatting in your own pipe that reads the active language, or reload the app after a language change.

Time zones are a separate setting from locale. The Task API returns due dates as `DateTimeOffset` values serialised in ISO 8601 with an offset; the `date` pipe converts them to the **browser's** time zone unless you pass one (`date: 'medium' : 'UTC'`) or set a default with the `DATE_PIPE_DEFAULT_OPTIONS` token. A date-only value such as a due date sent as midnight UTC can therefore show as the previous day in the Americas; send date-only values as dates (C#'s `DateOnly` serialises as `"2026-12-17"`) or format them in UTC.

## Right-to-left layouts

Arabic, Hebrew, Persian and Urdu are written right to left, and the whole layout should mirror: navigation on the right, back arrows pointing right, text aligned right.

**Set `lang` and `dir` on `<html>`.** Localize builds set `lang`; set `dir` yourself when the app starts or when the language changes:

```ts
const rtlLanguages = new Set(['ar', 'he', 'fa', 'ur']);

export function applyDirection(document: Document, lang: string) {
  const base = lang.split('-')[0];
  document.documentElement.lang = lang;
  document.documentElement.dir = rtlLanguages.has(base) ? 'rtl' : 'ltr';
}
```

**Write CSS with logical properties**, which follow the direction automatically instead of being tied to left and right:

| Physical (avoid) | Logical (use) |
| --- | --- |
| `margin-left` / `margin-right` | `margin-inline-start` / `margin-inline-end` |
| `padding-left: 1rem; padding-right: 1rem` | `padding-inline: 1rem` |
| `left: 0` | `inset-inline-start: 0` |
| `text-align: left` | `text-align: start` |
| `border-left` | `border-inline-start` |

Flexbox and grid already follow `dir`, so a `display: flex` row reverses on its own. Icons whose meaning has a direction (back, next, a progress chevron) need flipping, for example `:dir(rtl) .icon-next { transform: scaleX(-1); }`; icons without one (a search glass, a checkmark) must not flip. Tailwind has logical utilities too (`ms-4`, `pe-2`) and an `rtl:` variant.

**Let components know the direction.** The CDK's `Directionality` service (`@angular/cdk/bidi`) reads the `dir` attribute and emits changes. Angular Material components, CDK overlays and key managers use it to mirror positions and swap the meaning of the Left and Right arrow keys. Use it in your own components when TypeScript needs to know the direction:

```ts
import { Directionality } from '@angular/cdk/bidi';

const dir = inject(Directionality);
const isRtl = () => dir.value === 'rtl';   // dir.change emits when it changes
```

## Common Mistakes

- **Concatenating translated fragments** (`'You have ' + n + ' tasks'`): word order and plural forms differ between languages. Use one message with an ICU expression.
- **No custom IDs on `@angular/localize` messages**, so every English wording change orphans the existing translations.
- **Leaving `i18nMissingTranslation` at `warning`**, so untranslated English text ships silently in other locales.
- **Expecting `ng serve` to show all locales**: the dev server runs one locale; use a configuration per locale.
- **Switching language at runtime and expecting pipes to follow**: `LOCALE_ID` is fixed at startup; pass the locale to the pipe.
- **Forgetting to register locale data** for a runtime-chosen locale, which fails when a pipe formats with it.
- **Translating text in the UI but not the `title`, `aria-label`, `placeholder` and `alt` attributes**, so screen-reader users still hear English.
- **Physical CSS (`margin-left`, `left`, `text-align: left`)** everywhere, so the RTL layout needs a second stylesheet.
- **Fixed widths on buttons and labels**, which break when German or Finnish text is 30–40% longer than English.
- **Treating date-only values as timestamps**, so due dates move by a day across time zones.

## Key Takeaways

- `@angular/localize` translates at build time: mark text with `i18n`, `i18n-<attr>` and `$localize`, extract with `ng extract-i18n`, and build one app per locale with `"localize": true`. Zero runtime cost; switching language means loading another build.
- Transloco and ngx-translate translate at runtime from JSON files: one build, instant language switching, some runtime cost.
- Give messages a description and a custom `@@id`, use ICU `plural` and `select` instead of concatenation, and fail the build on missing translations.
- Formatting pipes use `LOCALE_ID` and CLDR locale data; localize builds set both, runtime libraries need locale data registered and the locale passed explicitly.
- Time zone and locale are different settings; keep date-only values as dates.
- For RTL, set `dir` on `<html>`, use CSS logical properties, flip only directional icons, and let the CDK `Directionality` service drive components.

## Interview Questions

### Junior (0–1 year)

**Q1. What is the difference between internationalization and localization?**
Internationalization (i18n) is designing and building the app so it *can* support many languages and regions: no hard-coded text, locale-aware formatting, layouts that handle long words and right-to-left scripts. Localization (l10n) is producing a particular language version: translating the messages and providing the locale's formats. In Angular, i18n is marking text with `i18n` or translation keys; l10n is the translation files and per-locale builds or JSON files.

**Q2. How do you mark text for translation with `@angular/localize`?**
Add the `i18n` attribute to an element to translate its content, `i18n-<attribute>` (for example `i18n-placeholder`) to translate an attribute, and `<ng-container i18n>` for text without a wrapper element. In TypeScript, use the `$localize` tagged template. Each marker can carry `meaning|description@@customId` to give translators context and keep a stable ID.

**Q3. What does `ng extract-i18n` produce, and what does the translator change?**
It scans templates and `$localize` calls and writes a source file, `messages.xlf` (XLIFF 1.2) by default, or XLIFF 2.0, XMB, JSON or ARB with `--format`. Each message has an ID, the source text and the notes from the description and meaning. You copy it per language (`messages.fr.xlf`), and the translator fills in the `<target>` elements. The `angular.json` `i18n.locales` section points each locale at its translated file.

**Q4. What are the `lang` and `dir` attributes on `<html>` for, and who sets them in an Angular app?**
`lang` tells screen readers which pronunciation rules to use, and browsers which hyphenation, spelling and font rules to apply. `dir` sets the text direction (`ltr` or `rtl`) for the document, which also flips flexbox, grid and logical CSS properties. A localized `@angular/localize` build sets `lang` for each locale; `dir`, and both attributes when a runtime library switches language, are the app's job.

**Q5. What is an ICU plural expression, and why not just write `count + ' tasks'`?**
It is a message such as `{count, plural, =0 {No tasks} =1 {One task} other {{{count}} tasks}}` that holds every plural form in one translatable unit. Languages have different plural rules (some have forms for two, few and many) and different word orders, so a translator must be able to write the whole sentence for each form. Concatenation fixes the English structure into the code and cannot be translated correctly.

### Mid-level (2–4 years)

**Q6. Compare `@angular/localize` with a runtime library such as Transloco. How does switching language work in each?**
`@angular/localize` compiles the translations into the app, producing one build per locale with no lookup cost and no translation files to download; text stays in the templates and translators get standard XLIFF. Switching language means navigating to another build's URL, a full reload. Transloco loads JSON per language (and per lazy scope) and looks keys up while rendering, so one build serves every language and `setActiveLang()` switches instantly, at the cost of extra requests, keys instead of text in templates, and formatting that doesn't follow automatically. Choose build-time for public, SEO-relevant or performance-critical apps with a language per URL; choose runtime when users switch language inside the app or text must change without a deployment.

**Q7. Why give `@angular/localize` messages custom IDs?**
Without one, a message's ID is computed from its text and meaning. Edit the English text, even to fix a typo, and the ID changes, so every existing translation of that message is orphaned and the build falls back to the source text (or fails if missing translations are errors). A custom ID (`@@taskListHeading`) keeps the link stable while the wording evolves, and makes the translation file readable. The cost is keeping the IDs unique, which the extraction step checks.

**Q8. How do you deploy and serve several locale builds?**
`ng build` with `"localize": true` produces a folder per locale, each a complete SPA with its own `lang`, `LOCALE_ID` and base href that includes the locale. The server maps each prefix to that locale's `index.html` as the SPA fallback (`/fr/*` to `fr/index.html` with `MapFallbackToFile` in ASP.NET Core, or a `location /fr/` block with `try_files` in nginx) and chooses the default for `/`, from a saved cookie or the `Accept-Language` header, usually with a redirect so the URL shows the locale. Static assets shared by all locales can be cached by every build. A language switcher links to the same path under the other prefix.

**Q9. After switching language with ngx-translate, the text is French but dates and currency still look American. Why, and how do you fix it?**
The formatting pipes use `LOCALE_ID`, which is injected when the app starts and does not change when the runtime library switches language. The fix is to register locale data for every supported locale (`registerLocaleData`) and pass the active language to the pipes as their `locale` argument, typically through a small wrapper pipe or a signal holding the current language, so all formatting follows. Alternatives are formatting with `Intl` APIs directly using the active language, or reloading the app after a language change and providing `LOCALE_ID` from the saved choice.

**Q10. How do you add Arabic (right-to-left) support to an existing Angular app?**
Set `dir="rtl"` and `lang="ar"` on `<html>` when Arabic is active. Replace physical CSS (`margin-left`, `left`, `text-align: left`, `border-right`) with logical properties (`margin-inline-start`, `inset-inline-start`, `text-align: start`) so one stylesheet works in both directions; flexbox and grid follow `dir` already. Flip only icons that indicate direction. Angular Material and the CDK read `dir` through `Directionality`, so overlays, menus and arrow-key handling mirror automatically, and your own components can inject `Directionality` where TypeScript needs it. Test with real Arabic text, including mixed Arabic and Latin content such as task titles with product names.

**Q11. Users in the Americas see due dates one day earlier than they entered. What is going on?**
The date is being treated as a point in time. If the API stores a date-only value as midnight UTC (`2026-12-17T00:00:00Z`) and the `date` pipe formats it in the browser's time zone, users west of UTC see the evening of the 16th. Fix the model: date-only values should travel as dates (`"2026-12-17"`, which C#'s `DateOnly` produces) and be displayed without time-zone conversion, while real timestamps keep an offset and are converted to the user's zone. Where you can't change the API, format date-only fields with an explicit `'UTC'` time zone, or set a default through `DATE_PIPE_DEFAULT_OPTIONS`.

### Senior (5+ years)

**Q12. You are choosing the i18n approach for a SaaS product: 12 languages, a content team that edits wording weekly, SSR for the marketing pages, and users who switch language in their profile. What do you choose?**
Separate the two kinds of app. The public marketing pages need SEO, fast first loads and a URL per language, which fits `@angular/localize` builds with SSR or prerendering, one folder per locale. The signed-in app needs in-place switching from the profile and wording updates without redeploying, which fits a runtime library such as Transloco, with translations loaded per lazy scope and served from a CDN or a translation-management system so the content team can publish independently. Whatever the split, keep one translation-management workflow (keys and context for translators, review, a "missing translation fails CI" rule) and one formatting layer driven by the active locale. Recommendation: build-time localization for public, SEO-critical pages, a runtime library for the authenticated app, both fed from the same translation platform.

**Q13. The Task API returns validation errors in English (FluentValidation messages). Who should translate them, the API or the Angular client?**
There are two workable designs. The server can localize: the client sends `Accept-Language`, ASP.NET Core's request localization sets the culture, and FluentValidation's localized messages are returned, so every client gets translated text, but the API owns UI wording and every client language must be supported server-side. Or the server returns stable **error codes** plus parameters (`{ field: "Title", code: "MaximumLength", max: 256 }`) and the client translates them with its own messages, which keeps wording with the UI, lets the client phrase errors in context, and makes the API contract language-neutral. Recommendation: return machine-readable codes and parameters alongside a default English message, translate on the client for known codes, and fall back to the server's message for unknown ones. That keeps the API usable by other clients and the UI fully localized.

**Q14. A release shipped with untranslated strings in German and buttons whose labels overflow. How do you stop that happening again?**
Treat localization as part of the build. Fail the build on missing translations (`i18nMissingTranslation: "error"`, or a key-checking step for runtime libraries such as Transloco's validator and keys tools). Add **pseudo-localization**: a fake locale that wraps every string in markers and lengthens it by about 40% (`[!!! Mỳ ţåšķš !!!]`), so hard-coded text and fixed widths show up in development before any translator is involved. Run visual regression tests on key screens in the longest language and in one RTL language. Lint for untranslated template text (angular-eslint's `i18n` rule can require `i18n` attributes), and design components with flexible widths and wrapping. Recommendation: missing-translation and lint checks in CI, a pseudo-locale in everyday development, and screenshot tests in the longest and the RTL locale.

**Q15. A runtime-translated app with 40 feature areas is slow to start because it downloads one 1.5 MB translation file per language. How do you fix it?**
Measure first: check the network panel for the translation request and whether rendering waits for it. Split translations by feature: Transloco scopes (or separate loaders with ngx-translate) load each feature's file with its lazy route, so the initial download contains only the shell's text. Cache aggressively with content-hashed file names so a new deploy invalidates only changed files, and prefetch the next likely scope during idle time. Remove unused keys with an extraction tool, since dead keys accumulate. If start-up must not wait for any request, inline the default language's shell translations at build time. Recommendation: per-feature translation scopes loaded with lazy routes, hashed and cached at the CDN, with unused-key detection in CI; and if the app has no runtime switching requirement, consider build-time localization, which removes the download entirely.

> **Note:** Related questions answered elsewhere: [Pipes](../10-pipes/notes.md) (built-in pipes, pure vs impure, custom pipes), [Accessibility](../29-accessibility/notes.md) (`lang`, accessible names), [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (serving `dist/` from `wwwroot`).

## References

- [Angular: Internationalization overview](https://angular.dev/guide/i18n)
- [Angular: Prepare components for translation](https://angular.dev/guide/i18n/prepare)
- [Angular: Work with translation files](https://angular.dev/guide/i18n/translation-files)
- [Angular: Merge translations into the application](https://angular.dev/guide/i18n/merge)
- [Angular: Import global variants of the locale data](https://angular.dev/guide/i18n/import-global-variants)
- [Angular API: `registerLocaleData`](https://angular.dev/api/common/registerLocaleData)
- [Angular CDK: Bidirectionality](https://material.angular.dev/cdk/bidi/overview)
- [Transloco documentation](https://jsverse.gitbook.io/transloco)
- [ngx-translate documentation](https://ngx-translate.org/)
- [Microsoft Learn: Globalization and localization in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization)
- [MDN: CSS logical properties and values](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_logical_properties_and_values)
- [Unicode CLDR: Language plural rules](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html)
