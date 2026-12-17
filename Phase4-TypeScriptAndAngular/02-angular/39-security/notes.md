# Security in Angular

> Angular · Topic 39 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

Angular is secure by default against the most common front-end bug, cross-site scripting (XSS): every value you bind into a template is escaped or sanitized before it reaches the DOM. That default only holds while you stay inside templates. The moment code calls a `bypassSecurityTrust*` method, writes to `nativeElement.innerHTML`, or hands HTML to a third-party library, the protection is gone. The browser-level attacks and defences (same-origin policy, XSS types, strict CSP, CSRF, `SameSite` cookies) are covered in Phase 3's [Front-end security](../../../Phase3-FrontEnd/04-browser-platform/04-security-xss-csrf-csp/notes.md); this note covers what Angular adds on top: sanitization and security contexts, `DomSanitizer`, Content Security Policy (CSP) nonces and Trusted Types, `HttpClient`'s XSRF support against an ASP.NET Core API, and where tokens should live. Login flows, refresh tokens and route guards are in [Topic 23](../23-authentication-and-authorization/notes.md).

## What Angular does for you, and what it leaves to you

| Threat | Angular's default | Still your job | ASP.NET Core counterpart |
| --- | --- | --- | --- |
| XSS through templates | Interpolation escapes; `[innerHTML]`, `[href]` and similar bindings are sanitized | Never bypass sanitization for untrusted data | Razor's automatic HTML encoding |
| XSS through direct DOM access | None: `ElementRef`, `document` and `Renderer2.setProperty` write values as they are | Use templates; call `DomSanitizer.sanitize()` if you must touch the DOM | `Html.Raw()` is the same kind of escape hatch |
| Template injection | The AOT compiler builds templates at build time, so user data never becomes template code | Never build templates from user input or with the JIT compiler | Never build Razor views from user input |
| Injected scripts that slip through | Supports CSP nonces, hashes (`autoCsp`) and Trusted Types | Send the CSP header from the server | Security-header middleware |
| CSRF with cookie auth | `HttpClient` copies the `XSRF-TOKEN` cookie into an `X-XSRF-TOKEN` header | The server issues and validates the token | Antiforgery (`AddAntiforgery`) |
| Token theft | Nothing | Choose where tokens live (below and in Topic 23) | `HttpOnly` cookies, a BFF |

> **Note:** Everything in the browser is under the user's control. Angular's protections stop *other people's* code from running in your page; they do not stop a user from calling your API directly. The API must authorize every request, whatever the UI hides (see [Topic 16](../16-guards-and-resolvers/notes.md)).

## Built-in sanitization

Angular treats every bound value as untrusted. What it does with the value depends on **where** the value goes, which Angular calls the **security context**.

| Security context | Examples | What Angular does |
| --- | --- | --- |
| HTML | `[innerHTML]` | Parses the HTML and removes anything that can run script (`<script>`, `onerror`, `javascript:` URLs), keeping safe markup such as `<b>` and `<p>` |
| Style | `[style]` bindings | Treated as a separate context; bypass with `bypassSecurityTrustStyle` |
| URL | `[href]`, `<img [src]>` | Prefixes unsafe URLs with `unsafe:` so they cannot run |
| Resource URL | `<iframe [src]>`, `<script [src]>` | Cannot be sanitized, because the target *is* code: binding an untrusted value throws error NG0904 |

Interpolation (`{{ }}`) is a fourth, simpler case: the value is inserted as **text**, never parsed as HTML.

```ts
import { Component } from '@angular/core';

@Component({
  selector: 'app-comment',
  template: `
    <p>{{ body }}</p>
    <p [innerHTML]="body"></p>
    <a [href]="website">Website</a>
  `,
})
export class CommentCard {
  protected readonly body = 'Hi <b>there</b><img src="x" onerror="alert(1)"><script>alert(2)</script>';
  protected readonly website = 'javascript:alert(3)';
}
```

```text
{{ body }}          → shows the raw string as text, angle brackets and all
[innerHTML]="body"  → renders "Hi there" in bold and an <img> without onerror; the <script> is removed
[href]="website"    → href="unsafe:javascript:alert(3)", so clicking does nothing
```

In development mode Angular logs what it changed, for example:

```text
WARNING: sanitizing HTML stripped some content, see https://...
WARNING: sanitizing unsafe URL value javascript:alert(3) (see https://...)
```

Treat these warnings as bugs to investigate, not noise to silence. Either the data really is hostile, or a developer is about to "fix" the warning with a bypass.

A static attribute is not a binding, so `<iframe src="https://www.youtube.com/embed/abc">` works. The resource URL check applies to `[src]="..."`. Angular also refuses bindings on attributes that define an iframe's security model (`sandbox`, `allow`, `referrerPolicy`, `csp` and others): they must be static, or the error is NG0910.

## `DomSanitizer` and the `bypassSecurityTrust*` methods

`DomSanitizer` (from `@angular/platform-browser`) is the service behind the sanitization above. It has one method that makes values safe and five that switch the protection off.

| Method | What it returns | Use it when |
| --- | --- | --- |
| `sanitize(context, value)` | A sanitized string (or `null`) | You must write to the DOM yourself and want the same cleaning a template would do |
| `bypassSecurityTrustHtml(value)` | `SafeHtml` | Never with user data. Only for HTML your own code produced from trusted parts |
| `bypassSecurityTrustStyle(value)` | `SafeStyle` | Rare |
| `bypassSecurityTrustScript(value)` | `SafeScript` | Almost never |
| `bypassSecurityTrustUrl(value)` | `SafeUrl` | A URL with a scheme the sanitizer rejects but you have validated (for example an app-specific scheme) |
| `bypassSecurityTrustResourceUrl(value)` | `SafeResourceUrl` | An iframe or script URL you built from an allowlist |

A "bypass" method does not check anything. It wraps the string in an object that tells Angular "a human reviewed this, skip sanitization". That is why every call is a **warning sign in code review**: the question is always "where did this string come from, and can a user influence any part of it?"

The legitimate case is an embed built from validated parts:

```ts
import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

@Component({
  selector: 'app-video',
  template: `
    @if (embedUrl(); as url) {
      <iframe [src]="url" title="Video" allow="fullscreen"></iframe>
    }
  `,
})
export class VideoEmbed {
  private readonly sanitizer = inject(DomSanitizer);
  readonly videoId = input.required<string>();

  // ✅ the user controls only an ID that must match a strict pattern; the host is fixed
  protected readonly embedUrl = computed<SafeResourceUrl | null>(() => {
    const id = this.videoId();
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(`https://www.youtube.com/embed/${id}`);
  });
}
```

```ts
// ❌ the classic mistake: a pipe that trusts whatever it is given
import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

@Pipe({ name: 'safeHtml' })
export class SafeHtmlPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);
  transform(html: string) {
    return this.sanitizer.bypassSecurityTrustHtml(html); // disables XSS protection for every caller
  }
}
```

The pipe hides the bypass: templates say `[innerHTML]="comment.body | safeHtml"` and nobody reviewing the template sees that sanitization is off. If you need richer HTML than Angular's sanitizer keeps, sanitize it with a dedicated library such as DOMPurify *first*, then trust the result, in one reviewed service:

```ts
import { Injectable, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import DOMPurify from 'dompurify';

@Injectable({ providedIn: 'root' })
export class RichText {
  private readonly sanitizer = inject(DomSanitizer);

  // ✅ the only place in the app that trusts HTML, and it cleans it first
  toSafeHtml(dirty: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(DOMPurify.sanitize(dirty));
  }
}
```

### Calling `sanitize()` for direct DOM writes

Direct DOM APIs are not protected. When a third-party widget gives you a DOM node and you must write into it, sanitize first:

```ts
import { SecurityContext } from '@angular/core';

const clean = this.sanitizer.sanitize(SecurityContext.HTML, untrustedHtml);
widgetElement.innerHTML = clean ?? '';
```

For `SecurityContext.RESOURCE_URL`, `sanitize()` throws (error NG05201) unless the value was already marked trusted: there is no safe way to clean a script or frame URL.

## Where XSS still happens in Angular apps

| Hole | Example | Fix |
| --- | --- | --- |
| A bypass on user data | `bypassSecurityTrustHtml(comment.body)` | Let `[innerHTML]` sanitize, or sanitize with DOMPurify first |
| Direct DOM writes | `this.el.nativeElement.innerHTML = value`, `renderer.setProperty(el, 'innerHTML', value)` | Bind in the template, or call `sanitize()` |
| Third-party libraries | A chart tooltip or Markdown renderer that uses `innerHTML` internally | Check how the library renders user text; sanitize its input or output |
| Server-built templates | An ASP.NET Core page that writes user text into the HTML that Angular later compiles | Keep Angular templates in the app; let the server send JSON |
| The JIT compiler | Compiling templates at runtime from strings | Use AOT (the CLI default); JIT bypasses Angular's protections |
| Navigation with user URLs | `window.location.href = returnUrl` | Use the router with an app-relative path, and validate redirect targets ([Phase 3](../../../Phase3-FrontEnd/04-browser-platform/04-security-xss-csrf-csp/notes.md#open-redirects)) |

Template injection deserves a word, because it is the Angular-specific one. If user text such as `{{ constructor.constructor('alert(1)')() }}` ends up *inside a template* (not a bound value), the template compiler treats it as an expression. With AOT, templates are compiled at build time from your source files, so user data can never become template code. It becomes possible again only if you compile templates at runtime, or if a server renders user content into the HTML that hosts the app.

## Content Security Policy with Angular

A CSP header tells the browser which scripts and styles may run. Phase 3 explains [strict CSP](../../../Phase3-FrontEnd/04-browser-platform/04-security-xss-csrf-csp/notes.md#content-security-policy) and how to roll it out. Angular adds one requirement: it inserts component styles into the page at runtime as `<style>` elements, so the policy must allow those styles. The clean way is a **nonce**, a random value generated per response that the server puts in both the header and the page. Angular's minimal recommended policy:

```text
default-src 'self'; style-src 'self' 'nonce-randomNonceGoesHere'; script-src 'self' 'nonce-randomNonceGoesHere';
```

There are three ways to give Angular the nonce.

| Option | How | Fits |
| --- | --- | --- |
| `ngCspNonce` attribute | `<app-root ngCspNonce="...">` in `index.html`; the server fills it per response | A server (ASP.NET Core, nginx with templating) that renders `index.html` per request |
| `CSP_NONCE` token | `{ provide: CSP_NONCE, useValue: ... }` in `app.config.ts` | The nonce is known at runtime by script and `index.html` can be cached; not with critical CSS inlining |
| `autoCsp` | `"security": { "autoCsp": true }` in the build options of `angular.json` | Static hosting with no per-response nonce: the CLI hashes inline scripts and writes a `<meta>` policy |

### Option 1: a nonce from ASP.NET Core

When ASP.NET Core hosts the app ([Topic 41](../41-building-and-deploying-with-aspnet-core/notes.md)), serve `index.html` through an endpoint that generates the nonce. In `src/index.html`:

```html
<body>
  <app-root ngCspNonce="__CSP_NONCE__"></app-root>
</body>
```

In `Program.cs`, instead of `MapFallbackToFile("index.html")`:

```csharp
using System.Security.Cryptography;

app.MapFallback(async (HttpContext context, IWebHostEnvironment env) =>
{
    var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));
    var html = await File.ReadAllTextAsync(Path.Combine(env.WebRootPath, "index.html"));

    context.Response.Headers["Content-Security-Policy"] =
        $"default-src 'self'; script-src 'self' 'nonce-{nonce}'; style-src 'self' 'nonce-{nonce}'; " +
        "object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
    context.Response.Headers["Cache-Control"] = "no-store"; // a cached page would reuse the nonce

    return Results.Content(html.Replace("__CSP_NONCE__", nonce), "text/html");
}).AllowAnonymous(); // needed in the Task API, whose fallback authorization policy requires a user
```

`Replace` changes every occurrence, which matters because the CLI reuses the `ngCspNonce` value for the critical CSS it inlines into `index.html`. A nonce must be unguessable and new for every response; if a CDN caches this HTML, every visitor gets the same nonce and it protects nothing.

### Option 2: the `CSP_NONCE` token

```ts
import { ApplicationConfig, CSP_NONCE } from '@angular/core';

declare global {
  var myRandomNonceValue: string; // set by an inline script the server writes
}

export const appConfig: ApplicationConfig = {
  providers: [{ provide: CSP_NONCE, useValue: globalThis.myRandomNonceValue }],
};
```

### Option 3: `autoCsp` for static hosting

```json
"options": {
  "security": {
    "autoCsp": true
  }
}
```

The CLI then writes a `<meta>` policy that starts with `script-src 'strict-dynamic' 'sha256-...' https: 'unsafe-inline'; object-src 'none'; base-uri 'self';`. It covers **scripts only**, so you still send a `style-src` from the server, and it cannot be combined with server-side rendering. Without any nonce, Angular's styles need `style-src 'self' 'unsafe-inline'`. That trade-off is common and much less dangerous than `'unsafe-inline'` for scripts, because injected CSS cannot run JavaScript.

### Trusted Types

Trusted Types make the browser reject plain strings at dangerous sinks such as `innerHTML` (Phase 3 explains [the mechanism](../../../Phase3-FrontEnd/04-browser-platform/04-security-xss-csrf-csp/notes.md#trusted-types)). Angular supports them and creates its own named policies:

| Policy name | Needed when |
| --- | --- |
| `angular` | Always, for Angular to work with Trusted Types enforced |
| `angular#bundler` | The CLI loads lazy chunks |
| `angular#unsafe-bypass` | The app calls any `bypassSecurityTrust*` method |
| `angular#unsafe-jit` | The app uses the JIT compiler |
| `angular#unsafe-upgrade` | A hybrid AngularJS app uses `@angular/upgrade` |

```text
Content-Security-Policy: trusted-types angular angular#bundler; require-trusted-types-for 'script';
```

The list doubles as an audit tool: if the app works without `angular#unsafe-bypass` in the header, nothing in it bypasses sanitization. If it breaks, the browser's console shows you exactly where.

### Other security headers from ASP.NET Core

The API's JSON responses do not need a CSP, but the host that serves `index.html` should send the usual headers. A small middleware in the .NET style:

```csharp
app.Use(async (context, next) =>
{
    var headers = context.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    await next();
});
```

The full header list and what each one stops is in Phase 3's [security headers table](../../../Phase3-FrontEnd/04-browser-platform/04-security-xss-csrf-csp/notes.md#security-headers-at-a-glance). With nginx in front, the same headers go in `add_header` lines (Topic 41).

## `HttpClient`'s XSRF support

CSRF only matters when the browser attaches credentials automatically, which means **cookie authentication**. Angular implements the client half of the standard "cookie-to-header" defence:

1. The server sets a cookie named `XSRF-TOKEN` that JavaScript can read.
2. On every **mutating** request (`POST`, `PUT`, `PATCH`, `DELETE`) to a **relative or same-origin URL**, `HttpClient` copies the cookie's value into an `X-XSRF-TOKEN` header. `GET` and `HEAD` requests do not get it.
3. The server checks that the header matches what it issued. A foreign site cannot read your cookie, so it cannot produce the header.

The defaults already match ASP.NET Core's antiforgery when it is configured with `o.HeaderName = "X-XSRF-TOKEN"` and an endpoint that writes the `XSRF-TOKEN` cookie. The whole server side, with the two-token model and troubleshooting table, is in [CSRF protection for cookie-based SPAs](../../../Phase2-ASP.NetAndBackend/ASP.Net%20Core/CSRF%20Protection%20for%20Cookie-Based%20SPA%20in%20ASP.NET%20Core.md). On the Angular side, the only extra work is calling the token endpoint at startup and after login.

```ts
import { ApplicationConfig } from '@angular/core';
import { provideHttpClient, withXsrfConfiguration, withNoXsrfProtection } from '@angular/common/http';

// Defaults (XSRF-TOKEN / X-XSRF-TOKEN) need no configuration at all.

// Custom names, e.g. two apps on one domain that must not share a cookie:
export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(
      withXsrfConfiguration({ cookieName: 'TASKS-XSRF-TOKEN', headerName: 'X-TASKS-XSRF-TOKEN' }),
    ),
  ],
};

// Switching it off (only if the server uses another CSRF defence):
// provideHttpClient(withNoXsrfProtection())
```

Three consequences trip people up:

- **Cross-origin calls never get the header.** From `http://localhost:4200` to `https://localhost:7060` (the Task API's https profile) is cross-origin, so POSTs fail antiforgery validation with 400 while GETs work. Serve both from one origin: the dev-server proxy in [Topic 24](../24-dev-proxy-cors-and-configuration/notes.md), and same-origin hosting in production ([Topic 41](../41-building-and-deploying-with-aspnet-core/notes.md)).
- **Bearer-token APIs don't need it.** The Phase 2 Task API reads a JWT from the `Authorization` header, which no browser attaches on its own, so it has no CSRF exposure and no antiforgery. Angular's XSRF support stays harmless there: with no `XSRF-TOKEN` cookie, no header is sent.
- **Angular does only half the job.** Without server-side validation, the header is decoration.

| Concern | ASP.NET Core (server) | Angular (client) |
| --- | --- | --- |
| Issue the token | `IAntiforgery.GetAndStoreTokens` in an endpoint that writes `XSRF-TOKEN` | Call that endpoint at startup and after login |
| Send the token | n/a | Automatic `X-XSRF-TOKEN` header on same-origin mutating requests |
| Validate | `AutoValidateAntiforgeryTokenAttribute` or `[ValidateAntiForgeryToken]` | n/a |
| Cookie hardening | `SameSite`, `Secure`, `__Host-` prefix | n/a |

## Token storage

Where the app keeps tokens decides what an XSS bug can steal. The comparison of cookies, memory and Web Storage is in Phase 3's [Where to keep auth tokens](../../../Phase3-FrontEnd/04-browser-platform/02-storage-and-cookies/notes.md#where-to-keep-auth-tokens); in Angular terms:

| Choice | In Angular | What an XSS bug can do |
| --- | --- | --- |
| Tokens never reach the browser (BFF with an `HttpOnly` cookie) | `HttpClient` sends the cookie (`withCredentials` if cross-origin); XSRF support above applies | Call the API while the page is open; cannot take a token away |
| Access token in memory, refresh token in an `HttpOnly` cookie | A `providedIn: 'root'` service holds the token in a signal; an interceptor ([Topic 22](../22-http-interceptors/notes.md)) adds the header | Same, plus read the short-lived access token if it can reach your code |
| Tokens in `localStorage` | One line in an auth service | Read and send both tokens anywhere; they stay valid until they expire |

The Phase 2 Task API returns both tokens in the JSON body of `api/auth/login` and expects the refresh token in the body of `api/auth/refresh`, so its browser client has to hold both tokens in JavaScript: in memory (the user signs in again after a reload) or in Web Storage (convenient, and exposed to any XSS). Moving the refresh token into an `HttpOnly` cookie, or adding a BFF, is a server change. How the flows work (login, silent refresh on 401, rotation, logout) belongs to [Topic 23](../23-authentication-and-authorization/notes.md).

## Keeping the framework and dependencies patched

Most real breaches come from known bugs in old code. Angular publishes security fixes for supported versions only ([Topic 42](../42-upgrading-angular/notes.md) has the support windows), so an app stuck on an unsupported major has no patch path. Run `npm audit` (or Dependabot or Renovate) in CI, do not edit files inside `node_modules/@angular` (local patches fall behind and miss fixes), and review new dependencies like new code. If the app uses server-side rendering, the security guide also covers protection against header-based server-side request forgery with an `allowedHosts` list; SSR is [Topic 37](../37-ssr-hydration-prerendering/notes.md).

## Common Mistakes

- **Silencing the sanitization warning with a bypass.** The warning means Angular removed something dangerous. Find out why the data contains it.
- **A generic `safeHtml` or `safeUrl` pipe.** It turns one reviewed bypass into an invisible bypass for every template that uses it.
- **Passing user input to `bypassSecurityTrustResourceUrl`.** Build the URL from a fixed host and a validated ID instead.
- **Writing to `nativeElement.innerHTML` or `Renderer2.setProperty(..., 'innerHTML', ...)`.** Neither is sanitized. Bind in the template.
- **Expecting XSRF headers on cross-origin calls.** `HttpClient` sends `X-XSRF-TOKEN` only to relative or same-origin URLs.
- **Shipping a CSP with a fixed nonce** baked into `index.html` or cached by a CDN. A nonce that never changes is not secret.
- **Adding `'unsafe-inline'` to `script-src` to make Angular work.** Angular needs a nonce or `'unsafe-inline'` for *styles*, not scripts.
- **Keeping refresh tokens in `localStorage`.** One XSS bug gives the attacker a long-lived credential.
- **Treating route guards as security.** They improve the UX; the API's `[Authorize]` does the real check.

## Key Takeaways

- Angular escapes interpolation and sanitizes bindings by security context: HTML and URLs are cleaned, resource URLs are rejected unless explicitly trusted.
- `bypassSecurityTrust*` disables protection; each call needs a reason, a trusted source and a reviewer. Search for them in every security review.
- Direct DOM access, third-party rendering and runtime template compilation are outside Angular's protection.
- For CSP, give Angular a per-response nonce (`ngCspNonce` or `CSP_NONCE`), or use `autoCsp` hashes on static hosting; Trusted Types policy names show whether the app bypasses sanitization.
- `HttpClient` sends `X-XSRF-TOKEN` from the `XSRF-TOKEN` cookie on same-origin mutating requests; ASP.NET Core antiforgery must issue and validate it, and it only matters with cookie auth.
- Prefer tokens that JavaScript cannot read (BFF) or at least keep access tokens in memory; never put long-lived tokens in `localStorage`.

## Interview Questions

### Junior (0–1 year)

**Q1. How does Angular protect an app from XSS by default?**
It treats every bound value as untrusted. Interpolation inserts values as text, so HTML in them is shown, not parsed. Property bindings are sanitized according to their security context: HTML bound to `[innerHTML]` is cleaned of scripts and event handlers, URLs bound to `[href]` that use dangerous schemes are prefixed with `unsafe:`, and untrusted values bound to resource URLs such as `<iframe [src]>` are rejected with an error. Templates are compiled ahead of time, so user data can never become template code.

**Q2. What happens when you bind a user's comment to `[innerHTML]`?**
Angular parses it and keeps safe markup such as `<b>`, `<i>` and `<p>`, but removes `<script>` elements, event-handler attributes like `onerror`, and `javascript:` URLs. In development mode it logs a warning that sanitization stripped some content. The result is safe to display; you do not need a bypass for ordinary formatted text.

**Q3. What is `DomSanitizer`, and what do its `bypassSecurityTrust*` methods do?**
`DomSanitizer` is the service that implements Angular's sanitization. Its `sanitize(context, value)` method cleans a value for a given security context, which you use before writing to the DOM directly. The bypass methods (`bypassSecurityTrustHtml`, `Style`, `Script`, `Url`, `ResourceUrl`) do not check anything: they mark a value as trusted so Angular skips sanitization. They are only safe for values your own code built from trusted parts.

**Q4. Why does `<iframe [src]="url">` throw an error when `url` is a plain string?**
`src` on an iframe is a resource URL context: the URL loads a whole document or script, so there is no way to "clean" it. Angular therefore rejects untrusted strings there (error NG0904) instead of guessing. Either use a static `src` attribute, or build the URL from a fixed host and a validated ID and wrap it with `bypassSecurityTrustResourceUrl`.

**Q5. What does `HttpClient` do about CSRF out of the box?**
On mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) to relative or same-origin URLs, it reads a cookie named `XSRF-TOKEN` and sends its value in an `X-XSRF-TOKEN` header. The server must set that cookie and validate the header; Angular implements only the client half. The names can be changed with `withXsrfConfiguration`, and the feature switched off with `withNoXsrfProtection`.

### Mid-level (2–4 years)

**Q6. In code review you find `[innerHTML]="post.body | safeHtml"`, where the pipe calls `bypassSecurityTrustHtml`. What is the problem and the fix?**
The pipe switches off sanitization for whatever it receives, and `post.body` is user content, so this is a stored XSS hole. It is also invisible in templates: reviewers see a pipe, not a bypass. Remove the pipe and let `[innerHTML]` sanitize. If the content needs markup Angular's sanitizer removes, run it through a dedicated sanitizer such as DOMPurify in one reviewed service and trust only that output. Enforcing Trusted Types without `angular#unsafe-bypass` would have caught it.

**Q7. "We use Angular, so we're safe from XSS." Where can XSS still appear?**
Through bypass calls on data a user can influence; through direct DOM writes (`nativeElement.innerHTML`, `Renderer2.setProperty`, `document` APIs), which Angular does not sanitize; through third-party libraries that render user text with `innerHTML` internally; through runtime template compilation (JIT) or a server that writes user content into the page that hosts Angular, which allows template injection; and through navigation code such as `window.location.href = returnUrl`. A strict CSP and Trusted Types limit the damage when one of these slips through.

**Q8. Why does an Angular app need a CSP nonce, and how do you supply it?**
Angular adds component styles at runtime as `<style>` elements, which a strict `style-src` blocks. A nonce lets those styles through without allowing injected ones. Supply it with the `ngCspNonce` attribute on the root element when the server renders `index.html` per request (ASP.NET Core can replace a placeholder and set the header in the same endpoint), or with the `CSP_NONCE` injection token when the value is available to script at runtime. Without a per-response nonce, use `autoCsp` for scripts and accept `'unsafe-inline'` for styles.

**Q9. A cookie-authenticated app gets 400 responses on every POST in development, but GETs work. What is likely wrong?**
Antiforgery validation is failing because the `X-XSRF-TOKEN` header is missing. The usual cause in Angular is that the app on `localhost:4200` calls the API on another port by absolute URL: that is cross-origin, and `HttpClient` only adds the header to relative and same-origin URLs. Other causes are a missing call to the token endpoint, a header name that differs from `AddAntiforgery`'s `HeaderName`, or a token issued before login. Fix it with the dev-server proxy so the app calls `/api/...` on its own origin, then check the names on both sides.

**Q10. When would you choose `autoCsp` over `ngCspNonce`?**
`ngCspNonce` needs something that renders `index.html` per request, so each response gets a fresh nonce; it suits an app served by ASP.NET Core or an SSR server. `autoCsp` suits static hosting (a CDN, a storage bucket, plain nginx) where every user gets the same HTML: the CLI hashes the inline scripts at build time and writes a `<meta>` policy with `'strict-dynamic'`. It only covers scripts, cannot be used with SSR, and a `<meta>` policy cannot set `frame-ancestors` or reporting, so those still come from response headers.

**Q11. How do Trusted Types interact with Angular?**
With Trusted Types enforced, the browser only accepts typed values at DOM sinks, created by named policies. Angular creates its own policies (`angular`, `angular#bundler` for lazy chunks, `angular#unsafe-bypass` for bypass calls, `angular#unsafe-jit`, `angular#unsafe-upgrade`), and you list the ones you allow in the CSP. Leaving out `angular#unsafe-bypass` makes the browser block every bypass, which is a cheap way to prove an app has none. Browsers without support ignore the directive, and Angular's sanitizer still protects them.

**Q12. Why is compiling templates at runtime, or generating them on the server, a security risk?**
Because template syntax is code. If user text such as `{{ ... }}` becomes part of a template rather than a bound value, the compiler evaluates it, which is template injection. The AOT compiler, the CLI default, compiles templates from source files at build time, so user data can only ever be a value. The JIT compiler, or a server that writes user content into the HTML hosting the app, reopens that hole. Keep the server sending JSON and the templates in the app.

### Senior (5+ years)

**Q13. You are asked to add a strict CSP to an Angular SPA that ASP.NET Core hosts, without breaking production. How do you plan it?**
First inventory what the app loads: CLI bundles, lazy chunks, inline critical CSS, fonts, analytics, and any `eval`-based library. Serve `index.html` through an endpoint that generates a per-request nonce, writes it into `ngCspNonce`, and sends the policy with `script-src 'self' 'nonce-…'`, a nonced `style-src`, `object-src 'none'`, `base-uri 'self'` and `frame-ancestors`. Mark the response `no-store` so no cache reuses the nonce. Ship it as `Content-Security-Policy-Report-Only` with a reporting endpoint, fix the violations (third-party tags, inline handlers), then enforce, keeping reports on. Add Trusted Types as a second phase, again report-only first, which also surfaces every bypass call. Recommendation: nonce from the server endpoint, report-only for a few weeks, then enforce; resist adding `'unsafe-inline'` for scripts as a "temporary" fix.

**Q14. You are reviewing the security of an Angular app with an ASP.NET Core API. Where do you look first?**
Start where Angular's protections stop: search for `bypassSecurityTrust`, `nativeElement`, `innerHTML`, `Renderer2.setProperty`, `document.` and `eval`, and check each call's data source. Then check token handling (where tokens live, whether refresh tokens are readable by JavaScript), the CSP and other headers actually sent in production, and the CSRF story: cookie auth needs antiforgery on the server and same-origin requests from the client. Check that the API authorizes every endpoint itself rather than trusting guards, and run `npm audit` plus a check that Angular is on a supported version. Recommendation: treat bypasses and token storage as the top two findings to fix, and add a lint rule or Trusted Types so new bypasses need review.

**Q15. Product wants users to post rich-text comments with embedded videos. How do you build it safely?**
Store the content as structured data or HTML, but never trust it on output. Render text formatting through `[innerHTML]` and let Angular sanitize it; if the editor needs markup Angular strips, sanitize with DOMPurify in a single service with an explicit allowlist and trust only that output. Do not allow raw `<iframe>` in comments. Instead store a video provider and ID, validate the ID against a strict pattern, and build the embed URL from a fixed host before calling `bypassSecurityTrustResourceUrl`, with a static `sandbox` attribute on the iframe. Add a CSP `frame-src` that lists only that provider. The server should validate and limit input too, but output sanitization is the real control. Recommendation: one reviewed rendering service, a fixed-host embed component, and a strict CSP so that a mistake in either does not become script execution.

**Q16. After enabling a CSP in production, the Angular app loads but appears unstyled, and some lazy routes fail. How do you debug it?**
Open the console: CSP violations are reported there with the directive and the blocked resource. Unstyled components usually mean `style-src` blocks Angular's runtime `<style>` elements, so the nonce is missing or does not match: check that the `ngCspNonce` placeholder in the served HTML was replaced, that the same value is in the header, and that no cache served an old page. Failing lazy routes point to `script-src`: chunks are loaded by script, so check that `'self'` (or `'strict-dynamic'` with a nonced loader) covers them, and with Trusted Types that `angular#bundler` is allowed. Compare the header in the browser's network tab with what you think you send, because a proxy or CDN may add or rewrite it. Recommendation: roll back to report-only, fix from the reports, and add an end-to-end test that loads a lazy route with the production headers.

> **Note:** Related questions answered elsewhere: [Authentication and authorization](../23-authentication-and-authorization/notes.md) (where an Angular app should keep its tokens, JWT vs cookie auth, refresh on 401), [Route guards and resolvers](../16-guards-and-resolvers/notes.md) (why guards are not security), [Dev proxy, CORS and configuration](../24-dev-proxy-cors-and-configuration/notes.md) (CORS setup in ASP.NET Core), [Front-end security](../../../Phase3-FrontEnd/04-browser-platform/04-security-xss-csrf-csp/notes.md#interview-questions) (XSS types, CORS vs CSRF, rolling out a strict CSP on a large app).

## References

- [Angular: Security](https://angular.dev/best-practices/security)
- [Angular API: DomSanitizer](https://angular.dev/api/platform-browser/DomSanitizer)
- [Angular API: CSP_NONCE](https://angular.dev/api/core/CSP_NONCE)
- [Angular API: withXsrfConfiguration](https://angular.dev/api/common/http/withXsrfConfiguration)
- [Angular errors: NG0904](https://angular.dev/errors/NG0904) and [NG0910](https://angular.dev/errors/NG0910)
- [Microsoft Learn: Prevent Cross-Site Request Forgery (XSRF/CSRF) attacks in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery)
- [MDN: Content Security Policy (CSP)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP)
- [MDN: Trusted Types API](https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API)
- [OWASP: Cross Site Scripting Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
- [DOMPurify on GitHub](https://github.com/cure53/DOMPurify)
