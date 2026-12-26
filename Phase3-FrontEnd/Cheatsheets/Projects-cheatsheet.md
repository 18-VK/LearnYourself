# Projects Cheatsheet

Revision guide to the four complete builds and the section's demo-only exercises. Use each linked note and source for implementation details.

## Project Review Checklist

1. State the user flow and what is deliberately out of scope.
2. Sketch semantic HTML and source order before visual layout.
3. Choose layout primitives by axis: Flexbox for one-dimensional alignment, Grid for tracks, positioning for overlays.
4. Define a single state source; render from data and use delegated events for repeated items.
5. Add loading/empty/error states, responsive behavior, keyboard operation, visible focus, and reduced motion.
6. Test narrow and wide viewports, keyboard-only use, touch/drag if relevant, network failure, and long content.
7. Check image aspect ratio, dimensions, contrast, asset paths, and console/network errors.

## 01 · Netflix Clone (HTML/CSS)

Note: [Netflix clone](../05-projects/01-netflix-clone/notes.md) · Demo: [index.html](../05-projects/01-netflix-clone/index.html), [style.css](../05-projects/01-netflix-clone/style.css)

| Area | Pattern / review point |
|---|---|
| Hero | Background image + contrast scrim, centered content, controlled stacking. A layered gradient can replace a full overlay element. |
| Device mockups | Relative wrapper + positioned video/image; scale offsets responsively and contain stacking context locally. |
| Responsive sections | Flex row to column/reverse; keep DOM order meaningful for keyboard/AT. |
| Email CTA | Label, correct input type, form submit semantics, focus ring retained. |
| FAQ | Static clone has button bars without behavior; use [accessible FAQ](../05-projects/02-faq-accordion/notes.md) for functional disclosure. |
| Footer | Semantic nav/link groups; flexible columns. |
| Asset hygiene | Exact case-sensitive paths; use modern font-link discovery; `100vh` can mismatch mobile browser chrome. |

The clone is a layout exercise, not a production sign-up form. Its original notes intentionally record issues such as fixed video offsets, incomplete FAQ behavior, and keyboard-focus/stacking pitfalls.

## 02 · Accessible FAQ Accordion

Note: [Accessible FAQ accordion](../05-projects/02-faq-accordion/notes.md)

| Choice | Native `<details>` | Button + panel |
|---|---|---|
| JavaScript | None required | Required for state and behavior. |
| State | `open` attribute; optional exclusive `name` group | `aria-expanded` on button + `hidden`/panel state. |
| Strength | Baseline behavior, keyboard and AT support, resilient without JS | Heading navigation, explicit state, custom interaction model. |
| Watch | Summary content behaves like button; avoid nested controls; limited animation | Keep state and visibility synchronized; avoid excessive `region` landmarks. |

For custom behavior, button is inside a heading; `aria-controls` points to panel; delegated click uses `closest`; focus remains on trigger. Use `hidden` to remove collapsed content from tab order/AT. If animating, do not leave visually hidden content focusable; honor reduced motion.

## 03 · Responsive Navbar

Note: [Responsive navbar](../05-projects/03-responsive-navbar/notes.md)

- Semantic `<header>`, labelled `<nav>`, list of links; current destination uses `aria-current="page"`.
- Real `<button type="button">` with accessible name, `aria-expanded`, `aria-controls`.
- Mobile-first CSS hides/shows from the state attribute; desktop media query exposes links and hides toggle.
- Escape closes and returns focus; selecting a route can close; use the same `matchMedia` breakpoint as CSS.
- A CSS checkbox hack lacks proper button semantics/state and Escape/focus behavior. Use JavaScript/native popover where appropriate.
- Touch targets, visible focus, no-JS fallback for essential navigation, and small-screen wrapping matter more than hamburger animation.

## 04 · Infinite Horizontal Carousel

Note: [Horizontal carousel](../05-projects/04-horizontal-carousel/notes.md) · Demo: [index.html](../05-projects/04-horizontal-carousel/index.html), [style.css](../05-projects/04-horizontal-carousel/style.css), [script.js](../05-projects/04-horizontal-carousel/script.js)

| Concern | Pattern / caveat |
|---|---|
| Track | Grid auto-flow columns or flex row, `overflow-x: auto`, `scroll-snap-type`, item `scroll-snap-align`. |
| Responsive count | `grid-auto-columns` varies with viewport; account for gaps in the calculation. |
| Infinite illusion | Clone first/last visible cards; jump without smooth behavior when reaching cloned edges. |
| Measurements | `offsetWidth` includes border; `clientWidth` excludes border/scrollbar; `scrollWidth` includes offscreen content. |
| Dragging | Track pointer start position + starting `scrollLeft`; stop on pointer release outside track; avoid text/image drag. |
| Autoplay | Pause on hover/focus/visibility; respect reduced motion; provide manual controls and announce content where needed. |
| Accessibility | Focusable labelled region, real arrow buttons, keyboard scrolling, visible scroll affordance if scrollbar hidden. |

The demo measures dimensions once and drags with mouse events; production code should recalculate after resize and use Pointer Events for touch/pen. Avoid fixed assumptions where card width, gap, fractional `scrollLeft`, or RTL changes. Native scrolling remains useful without JavaScript. An `IntersectionObserver` sentinel is usually better than manual scroll polling for feeds.

## Exercises (Demo Pages)

| Exercise | Source |
|---|---|
| CSS styling practice | [index.html](../05-projects/exercises/01-css-styling-practice/index.html) |
| CSS profile card | [index.html](../05-projects/exercises/02-css-profile-card/index.html) |
| CSS layout practice | [index.html](../05-projects/exercises/03-css-layout-practice/index.html) |
| Instagram layout | [index.html](../05-projects/exercises/04-css-instagram-layout/index.html) |
| Flexbox navbar | [index.html](../05-projects/exercises/05-css-flexbox-navbar/index.html) |
| CSS animation | [index.html](../05-projects/exercises/06-css-animation/index.html) |
| DOM color assignment | [index.html](../05-projects/exercises/07-js-assign-color-dom/index.html) · [script.js](../05-projects/exercises/07-js-assign-color-dom/script.js) |
| Business-name generator | [script.js](../05-projects/exercises/08-js-business-name-generator/script.js) |

## Project Notes Index

| # | Original note |
|---|---|
| 01 | [Netflix clone](../05-projects/01-netflix-clone/notes.md) |
| 02 | [Accessible FAQ accordion](../05-projects/02-faq-accordion/notes.md) |
| 03 | [Responsive navbar](../05-projects/03-responsive-navbar/notes.md) |
| 04 | [Horizontal carousel](../05-projects/04-horizontal-carousel/notes.md) |