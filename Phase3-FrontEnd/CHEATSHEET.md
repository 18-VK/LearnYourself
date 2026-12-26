# Front-end Master Cheatsheet

Fast map for revision across HTML, CSS, JavaScript, browser APIs, projects, and interview rounds. Use the focused sheet for syntax and details; every numbered topic below links to its original `notes.md`.

**Focused sheets:** [HTML](Cheatsheets/HTML-cheatsheet.md) · [CSS](Cheatsheets/CSS-cheatsheet.md) · [JavaScript](Cheatsheets/JavaScript-cheatsheet.md) · [Browser platform](Cheatsheets/Browser-platform-cheatsheet.md) · [Projects](Cheatsheets/Projects-cheatsheet.md) · [Interview](Cheatsheets/Interview-cheatsheet.md)

## Fast Mental Models

| Area | Keep in mind |
|---|---|
| HTML | Mark up meaning and relationships; native elements provide behavior and accessibility. |
| CSS | Cascade resolves declarations; layout systems act on direct children; visual order must not contradict reading order. |
| JavaScript | One call stack runs to completion; the host schedules async work. Objects are shared by copied references. |
| DOM | The live tree is not the source text. Batch writes, avoid untrusted HTML sinks, and delegate repeated events. |
| Browser | Rendering, storage, security, networking, and performance are browser contracts, not framework features. |
| Interview | Clarify requirements, define state and contracts, deliver the happy path, then cover failure, accessibility, and scale. |

## HTML · 12 Topics

[HTML quick reference](Cheatsheets/HTML-cheatsheet.md) · [Separate dialog note](01-html/HTML%20dialog%20Notes.md)

01 [Document and boilerplate](01-html/01-document-and-boilerplate/notes.md) · 02 [Headings, links, bookmarks](01-html/02-headings-links-bookmarks/notes.md) · 03 [Text, quotations, entities, code](01-html/03-text-quotes-entities-code/notes.md) · 04 [Lists, tables, images](01-html/04-lists-tables-images/notes.md)

05 [Block/inline, IDs, classes](01-html/05-block-inline-id-class/notes.md) · 06 [Semantic HTML](01-html/06-semantic-html/notes.md) · 07 [Forms](01-html/07-forms/notes.md) · 08 [Input types and validation](01-html/08-input-types-and-validation/notes.md)

09 [Media, SVG, canvas, iframe](01-html/09-media-svg-canvas-iframe/notes.md) · 10 [SEO and Core Web Vitals](01-html/10-seo-and-core-web-vitals/notes.md) · 11 [Accessibility](01-html/11-accessibility/notes.md) · 12 [Interactive elements and Web Components](01-html/12-interactive-elements-and-web-components/notes.md)

Revision anchors: standards-mode boilerplate; unique IDs and useful link names; semantic landmarks; label/name/value on form controls; native validation plus server validation; image dimensions and meaningful alt; keyboard and focus behavior; LCP/INP/CLS.

## CSS · 21 Topics

[CSS quick reference](Cheatsheets/CSS-cheatsheet.md)

01 [Basics and linking](02-css/01-basics-and-linking/notes.md) · 02 [Selectors](02-css/02-selectors/notes.md) · 03 [Specificity and cascade](02-css/03-specificity-and-cascade/notes.md) · 04 [Box model](02-css/04-box-model/notes.md) · 05 [Units and sizing](02-css/05-units-and-sizing/notes.md)

06 [Display and visibility](02-css/06-display-and-visibility/notes.md) · 07 [Typography and color](02-css/07-typography-and-color/notes.md) · 08 [Backgrounds, shadows, outline](02-css/08-backgrounds-shadows-outline/notes.md) · 09 [Lists](02-css/09-lists/notes.md) · 10 [Overflow and scrolling](02-css/10-overflow-and-scrolling/notes.md)

11 [Position and z-index](02-css/11-position-and-z-index/notes.md) · 12 [Float, clear, BFC](02-css/12-float-clear-bfc/notes.md) · 13 [Flexbox](02-css/13-flexbox/notes.md) · 14 [Grid](02-css/14-grid/notes.md) · 15 [Media and container queries](02-css/15-media-and-container-queries/notes.md)

16 [Custom properties](02-css/16-custom-properties/notes.md) · 17 [Transforms](02-css/17-transforms/notes.md) · 18 [Transitions](02-css/18-transitions/notes.md) · 19 [Animations](02-css/19-animations/notes.md) · 20 [Object-fit and filters](02-css/20-object-fit-and-filters/notes.md) · 21 [CSS architecture](02-css/21-css-architecture/notes.md)

Revision anchors: cascade origin/layer/specificity/order; `border-box`; responsive constraints rather than fixed widths; Flexbox one axis, Grid two; sticky needs a threshold and the right scroll ancestor; stacking contexts contain z-index; animate `transform`/`opacity`; respect reduced motion.

## JavaScript · 26 Topics

[JavaScript quick reference](Cheatsheets/JavaScript-cheatsheet.md)

01 [How JavaScript runs](03-javascript/01-how-js-runs/notes.md) · 02 [Types, variables, hoisting](03-javascript/02-types-variables-hoisting/notes.md) · 03 [Operators and control flow](03-javascript/03-operators-and-control-flow/notes.md) · 04 [Loops](03-javascript/04-loops/notes.md) · 05 [Functions](03-javascript/05-functions/notes.md) · 06 [Pass by value and copying](03-javascript/06-pass-by-value-and-copying/notes.md)

07 [Strings, regex, Intl](03-javascript/07-strings-and-regex/notes.md) · 08 [Arrays](03-javascript/08-arrays/notes.md) · 09 [Objects and enums](03-javascript/09-objects-and-enums/notes.md) · 10 [this, call, apply, bind](03-javascript/10-this-call-apply-bind/notes.md) · 11 [Prototypes and classes](03-javascript/11-prototypes-and-classes/notes.md) · 12 [Closures, destructuring, spread](03-javascript/12-closures-destructuring-spread/notes.md)

13 [Symbols, iterators, generators](03-javascript/13-symbols-iterators-generators/notes.md) · 14 [Map, Set, WeakMap, memory](03-javascript/14-map-set-weakmap-memory/notes.md) · 15 [Modules](03-javascript/15-modules/notes.md) · 16 [Error handling](03-javascript/16-error-handling/notes.md) · 17 [Callbacks and promises](03-javascript/17-callbacks-and-promises/notes.md) · 18 [async/await and fetch](03-javascript/18-async-await-and-fetch/notes.md)

19 [Event loop](03-javascript/19-event-loop/notes.md) · 20 [DOM and BOM](03-javascript/20-dom-and-bom/notes.md) · 21 [DOM tree navigation](03-javascript/21-dom-tree-navigation/notes.md) · 22 [DOM selection](03-javascript/22-dom-selecting/notes.md) · 23 [DOM manipulation](03-javascript/23-dom-manipulation/notes.md) · 24 [Events and delegation](03-javascript/24-events-and-delegation/notes.md) · 25 [JSON and XML](03-javascript/25-json-and-xml/notes.md) · 26 [Functional patterns](03-javascript/26-functional-patterns/notes.md)

Revision anchors: `const` protects the binding, not the object; equality is strict by default; `for...of` values versus `for...in` keys; mutation versus copying; call-site `this`; promise handlers are microtasks; safe DOM text uses `textContent`; `querySelectorAll` is static, legacy collections may be live.

## Browser Platform · 6 Topics

[Browser platform quick reference](Cheatsheets/Browser-platform-cheatsheet.md) · [Web application security](Web%20Application%20Security%20Notes.md)

01 [Rendering pipeline](04-browser-platform/01-rendering-pipeline/notes.md) · 02 [Storage and cookies](04-browser-platform/02-storage-and-cookies/notes.md) · 03 [Networking, CORS, caching](04-browser-platform/03-networking-cors-caching/notes.md) · 04 [XSS, CSRF, CSP](04-browser-platform/04-security-xss-csrf-csp/notes.md) · 05 [Web performance](04-browser-platform/05-web-performance/notes.md) · 06 [Observers, History, workers](04-browser-platform/06-observers-history-workers/notes.md)

Revision anchors: style → layout → paint → composite; `no-cache` means revalidate, `no-store` means do not store; CORS controls script reads, not authorization; use observers instead of polling; workers cannot touch the DOM.

## Projects · 4 Notes

[Projects quick reference](Cheatsheets/Projects-cheatsheet.md)

01 [Netflix clone](05-projects/01-netflix-clone/notes.md) · 02 [Accessible FAQ accordion](05-projects/02-faq-accordion/notes.md) · 03 [Responsive navbar](05-projects/03-responsive-navbar/notes.md) · 04 [Horizontal carousel](05-projects/04-horizontal-carousel/notes.md)

## Interview Prep · 4 Notes

[Interview quick reference](Cheatsheets/Interview-cheatsheet.md)

01 [Front-end system design](06-interview/01-frontend-system-design/notes.md) · 02 [Machine coding](06-interview/02-machine-coding/notes.md) · 03 [Polyfills](06-interview/03-polyfills/notes.md) · 04 [Output prediction](06-interview/04-output-prediction/notes.md)

## Revision Loop

1. Start from a behavior or question; retrieve the owning topic note instead of memorizing a detached rule.
2. Explain the browser/runtime model, show a small example, and name the failure mode or trade-off.
3. Run the matching demo: open HTML in a browser; run JavaScript notes marked for Node with Node from the Phase 3 folder.
4. Rehearse keyboard, loading/empty/error, security, performance, and reduced-motion states for every interactive feature.