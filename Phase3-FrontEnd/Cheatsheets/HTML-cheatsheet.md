# HTML Cheatsheet

Condensed markup, forms, semantics, media, accessibility, SEO, and interactive-element reference. Source links use exact case and are relative to this folder.

## Document Skeleton

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Page title</title>
  <meta name="description" content="Accurate page summary.">
  <link rel="stylesheet" href="style.css">
  <script src="app.js" defer></script>
</head>
<body>
  <a class="skip-link" href="#main">Skip to main content</a>
  <main id="main"><h1>Page topic</h1></main>
</body>
</html>
```

| Item | Use / consequence |
|---|---|
| `<!doctype html>` | Standards mode; place first. |
| `lang` | Pronunciation, translation, spellcheck, and language metadata. |
| `charset` | UTF-8, early in `<head>` (within first 1024 bytes). |
| `viewport` | Lets mobile layout use device width. |
| `defer` | Parallel download, runs after parse in document order. |
| `async` | Independent script; runs when downloaded, order not guaranteed. |
| `type="module"` | ESM scope; deferred by default. |

Void elements include `img`, `input`, `meta`, `link`, `br`, `hr`; `script` is not void. Use double-quoted attributes and exact case in paths.

## Semantic Markup

| Element | Meaning / rule |
|---|---|
| `header`, `footer` | Intro/outro of page or section; may repeat in articles/sections. |
| `nav` | Major navigation; label multiple nav landmarks. |
| `main` | One visible page-level main region. |
| `article` | Self-contained, reusable/syndicatable content. |
| `section` | Thematic group, normally with a heading. |
| `aside` | Related but secondary content. |
| `figure`, `figcaption` | Self-contained media and its caption. |
| `time datetime="…"` | Human-readable date plus machine-readable value. |
| `div`, `span` | Generic containers only when no semantic element fits. |

Use heading levels for outline, not visual size. Do not skip levels. The obsolete “HTML5 document outline” does not promote nested `h1`s. Native elements beat redundant ARIA roles.

### Text and links

| Need | Markup |
|---|---|
| Importance / stress | `<strong>` / `<em>`; not just bold/italic styling. |
| Alternate voice / attention | `<i>` / `<b>`; valid, but choose by meaning. |
| Long / short quote | `<blockquote cite="…">` / `<q>…</q>`. |
| Abbreviation / work title | `<abbr title="…">` / `<cite>`. |
| Code display | `<pre><code>…</code></pre>`; encode `<`/`&` as entities. |
| Bookmark | `<a href="#details">Details</a>` and unique `id="details"`. |
| Navigation | `<a href="…">`; action | `<button type="button">`. |
| New tab | `target="_blank" rel="noopener noreferrer"`; say it opens a new tab. |

`id` is unique and case-sensitive. A link without `href` is not a link. Fragment changes stay client-side, enter history, and are not sent to the server. Use `scroll-margin-top` for fixed headers; respect reduced motion for smooth scrolling.

## Lists, Tables, and Images

| Element / attribute | Revision point |
|---|---|
| `ul` / `ol` / `dl` | Unordered / ordered / term-description (`dt` + `dd`). Nest child lists inside `li`. |
| `ol start`, `reversed`, `type` | Meaningful numbering; CSS styles visual markers. |
| `table`, `caption`, `thead`, `tbody`, `tfoot` | Tabular data, not layout; use `th scope="col|row"`. |
| `colspan`, `rowspan` | Span columns / rows; count occupied cells in each row. |
| `img alt` | Describe informative image in context; use `alt=""` for decoration. |
| `width`, `height` | Reserve correct aspect ratio and avoid CLS; CSS can scale responsively. |
| `srcset`, `sizes`, `picture` | Let browser choose resolution or format. |
| `loading="lazy"` | Below-fold media only; not the LCP/hero image. |

`figure` + `figcaption` associates a caption. Choose `<img>` when the image conveys content, CSS background when it is decorative.

## Forms and Validation

```html
<form action="/search" method="get">
  <label for="query">Search</label>
  <input id="query" name="q" type="search" required>
  <button type="submit">Search</button>
</form>
```

| Control / attribute | Key behavior |
|---|---|
| `name` | Successful control's submitted key; `id` is for labels/DOM, not submission. |
| GET | Read/search; values in URL/history, bookmarkable. Never secrets. |
| POST | Mutations, sensitive data, uploads; use HTTPS (POST is not encryption). |
| `enctype="multipart/form-data"` | Required for file uploads. Validate file server-side. |
| `label for` | Must equal control `id`; wrapping label is also valid. |
| `fieldset` + `legend` | Names a radio/checkbox group. |
| `disabled` | Not focusable, validated, or submitted. |
| `readonly` | Focusable/selectable and submitted; text-like inputs only. |
| `required`, `pattern`, `min`, `max`, `step` | Native constraint checks; repeat validation on server. |
| `autocomplete` | Use semantic tokens (`email`, `new-password`, `one-time-code`). |
| `inputmode` | Mobile keyboard hint only, not validation. |

Use `type="tel"` or text + `inputmode="numeric"` for identifiers/phone numbers, not `number`. Radio options share `name`; unchecked checkboxes and controls without `name` are omitted. Buttons in forms default to submit: set `type` explicitly.

## Media and Embedded Content

| Feature | Use / caution |
|---|---|
| `video` / `audio` | `controls`; captions via `<track kind="captions">`; autoplay usually requires `muted`, plus `playsinline` on iPhone. Handle rejected `play()` promises. |
| SVG | Retained vector shapes; inline SVG can be styled/interactive; `<img src="…svg">` is a separate image. |
| Canvas | Bitmap/immediate mode; redraw after resize, scale backing dimensions by `devicePixelRatio`; supply text/fallback and HTML controls. |
| iframe | Give `title`; lazy-load below fold; use embed URL, `allow`, and least-privilege `sandbox`. Cross-origin DOM access is blocked. |
| Frame policy | `frame-ancestors` / `X-Frame-Options` prevent clickjacking; the embedded site controls whether it can be framed. |

## Accessibility Quick Checks

- Native button/link/input gives keyboard behavior, role, and state; ARIA does not add behavior.
- Every control has an accessible name; visible label is preferred. Use `aria-labelledby` for visible naming, `aria-describedby` for hints/errors.
- On invalid submit, set `aria-invalid`, expose field errors, focus an error summary with links to fields, and announce success/status changes.
- Tab order follows DOM; avoid positive `tabindex` and visual reorder that misleads keyboard users.
- Dialog: `showModal()`, labelled heading, safe initial focus, Escape/close, restore focus.
- Dynamic updates: use suitable live regions; move focus only when context changes.
- Keep visible focus, text contrast, reflow at zoom, and reduced-motion alternatives.

## SEO and Core Web Vitals

| Signal | Measures | Good |
|---|---|---|
| LCP | Largest visible content paint | ≤ 2.5 s |
| INP | Interaction to next paint, throughout visit | ≤ 200 ms |
| CLS | Unexpected layout movement | ≤ 0.1 |

Use a unique title, useful description, one page `h1`, semantic headings, descriptive links/alt, canonical URL, and crawlable real links. `noindex` must be crawlable; `robots.txt` disallow alone does not guarantee de-indexing. Set media dimensions, prioritise the hero image, and measure field data at p75; INP replaced FID.

## Native Interactive Elements

| Element/API | Choose when |
|---|---|
| `<details><summary>` | Disclosure / FAQ, native keyboard and expanded state. `name` makes a single-open group. |
| `<dialog>.showModal()` | Blocking task/confirmation; top layer, backdrop, inert background, focus management. |
| `<dialog>.show()` | Non-modal dialog that leaves page interactive. |
| `[popover]` | Non-modal menus, hints, toasts with light-dismiss behavior. |
| `inert` | Visible subtree must not be interactive or exposed to AT. |
| Web Components | Custom element + Shadow DOM + slots when framework-neutral encapsulation is useful. |

`<form method="dialog">` closes dialog and sets `returnValue`; it does not submit to a server. Reset `returnValue` before reuse. Do not open by adding `open` when modal behavior is needed. See the standalone [HTML dialog Notes](../01-html/HTML%20dialog%20Notes.md) and [interactive elements note](../01-html/12-interactive-elements-and-web-components/notes.md).

## Topic Index

| # | Original note |
|---|---|
| 01 | [Document and boilerplate](../01-html/01-document-and-boilerplate/notes.md) |
| 02 | [Headings, links, bookmarks](../01-html/02-headings-links-bookmarks/notes.md) |
| 03 | [Text, quotations, entities, code](../01-html/03-text-quotes-entities-code/notes.md) |
| 04 | [Lists, tables, images](../01-html/04-lists-tables-images/notes.md) |
| 05 | [Block/inline, IDs, classes](../01-html/05-block-inline-id-class/notes.md) |
| 06 | [Semantic HTML](../01-html/06-semantic-html/notes.md) |
| 07 | [Forms](../01-html/07-forms/notes.md) |
| 08 | [Input types and validation](../01-html/08-input-types-and-validation/notes.md) |
| 09 | [Media, SVG, canvas, iframe](../01-html/09-media-svg-canvas-iframe/notes.md) |
| 10 | [SEO and Core Web Vitals](../01-html/10-seo-and-core-web-vitals/notes.md) |
| 11 | [Accessibility](../01-html/11-accessibility/notes.md) |
| 12 | [Interactive elements and Web Components](../01-html/12-interactive-elements-and-web-components/notes.md) |