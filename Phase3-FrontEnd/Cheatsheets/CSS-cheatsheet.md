# CSS Cheatsheet

Condensed syntax and behavior reference for cascade, layout, responsive design, motion, and architecture.

## Syntax Quick Reference

| Pattern | Syntax |
|---|---|
| Rule | `selector { property: value; }` |
| Group selectors | `h1, h2 { … }` |
| Descendant / child | `.card p` / `.card > p` |
| Next / later sibling | `h2 + p` / `h2 ~ p` |
| Compound / nested | `.card.featured` = same node; `.card .featured` = descendant |
| Attribute | `[type="email"]`, `[href^="https"]` |
| Pseudo-class / element | `:focus-visible`, `:nth-child(2)`, `::before`, `::marker` |
| Feature query | `@supports (display: grid) { … }` |
| Media query | `@media (width <= 600px) { … }` |
| Container query | `.slot { container-type: inline-size; } @container (width > 40rem) { … }` |
| CSS comment | `/* comment */` |

Selectors: type `div`; class `.item`; ID `#main`; universal `*`. Combinators add no specificity. `:is()`/`:not()`/`:has()` use their most specific argument; `:where()` is zero specificity.

## Cascade and Specificity

| Specificity tier | Examples |
|---|---|
| Inline style | `style="color: red"` |
| ID counter | `#app` |
| Class counter | `.btn`, `[aria-expanded]`, `:hover` |
| Type counter | `button`, `::before` |
| Zero | `*`, combinators |

Compare `(IDs, classes/attributes/pseudo-classes, types/pseudo-elements)` lexicographically; columns do not carry. For matching declarations consider origin/importance, context, inline styles, layer order, specificity, `@scope` proximity, then source order. In normal declarations unlayered beats layered; important layer order reverses. Prefer `@layer` to escalating specificity; reserve `!important` for narrow overrides/utilities.

```css
@layer reset, base, components, utilities;
@layer base { h1 { margin: 0; } }
@layer components { .button { color: white; } }
```

## Box, Units, and Display

```css
*, *::before, *::after { box-sizing: border-box; }
.container { width: min(100% - 2rem, 72rem); margin-inline: auto; }
.panel { min-height: 100dvh; padding: 1rem 2rem; }
```

| Concept | Fast rule |
|---|---|
| Box | content → padding → border → margin; margin is never in `width`. |
| `content-box` / `border-box` | Width content only / content+padding+border. |
| Shorthand | 1 = all; 2 = vertical/horizontal; 3 = top/horizontal/bottom; 4 = top/right/bottom/left. |
| Vertical margins | May collapse in normal block flow; not flex/grid items. `display: flow-root` creates BFC. |
| `%` | Most horizontal sizing/padding percentages resolve against containing block width; percent height needs definite parent height. |
| `em` / `rem` | Parent font in `font-size`, own computed font elsewhere / root font size. |
| `vw`, `vh` | Viewport units; `100vw` can include scrollbar width; use `dvh`/`svh` for mobile viewport behavior. |
| `ch` | Width of the `0` glyph; useful readable measure (`max-width: 65ch`). |
| `min()`, `max()`, `clamp()` | Choose bound / fluid value: `font-size: clamp(1rem, 2vw, 2rem)`. |
| `block` / `inline` / `inline-block` | New line and dimensions / text flow, no width/height / flow with dimensions. |
| `display: none` | No layout, focus, or AT exposure. `visibility: hidden` reserves space. `opacity: 0` remains interactive. |

For text readable only by screen readers use a visually-hidden utility, not `display:none`. `aria-hidden` changes AT exposure, not visibility or interaction. `inert` disables a visible subtree.

## Typography, Color, Background

| Property / syntax | Remember |
|---|---|
| `font-family: "…", system-ui, sans-serif` | End in generic family; fallback order matters. |
| `@font-face` | Declare family, WOFF2 source, weight/style range and `font-display`. Preload only critical fonts, with `crossorigin`. |
| `line-height: 1.5` | Unitless line-height scales with inherited font size. |
| `text-overflow: ellipsis` | Needs constrained width, `overflow: hidden`, and `white-space: nowrap`. |
| `overflow-wrap: anywhere` | Break long tokens without clipping. |
| Colors | Hex, `rgb()`, `hsl()`, `oklch()`; check text contrast. |
| Multiple backgrounds | First layer is nearest; gradient + image layers separated by commas. |
| Gradient | `linear-gradient(90deg, #… 0 50%, #… 50%)`; gradients are images. |
| Shadow | `box-shadow: x y blur spread color`; does not affect layout and may be clipped. |
| Outline | Does not occupy layout; retain visible keyboard focus. |
| Lists | `list-style`, `::marker`, `counter-reset` / `counter-increment`; preserve list semantics. |

## Layout Quick Table

| Tool | Use for | Main properties |
|---|---|---|
| Normal flow | Reading order and document content | block/inline formatting |
| Flexbox | One-dimensional alignment/distribution | `display:flex`, `flex-direction`, `flex-wrap`, `justify-content`, `align-items`, `gap` |
| Grid | Two-dimensional tracks/areas | `grid-template-columns`, `grid-template-areas`, `gap`, `grid-column`, `grid-row` |
| Float | Text wrapping around an image/pull quote | `float`, `clear`; contain parent with `flow-root` |
| Position | Overlays, anchored badges, sticky elements | `static`, `relative`, `absolute`, `fixed`, `sticky`, `inset`, `z-index` |

### Flexbox

```css
.row { display: flex; flex-flow: row wrap; gap: 1rem; justify-content: space-between; align-items: center; }
.item { flex: 1 1 16rem; }
```

`justify-content` aligns the main axis; `align-items` the cross axis. `align-content` distributes multiple wrapped lines. `flex: 1` distributes from zero basis; `flex: none` is rigid. `order` changes visuals only, not DOM/keyboard order. There is no `justify-self` in Flexbox; use auto margin.

### Grid

```css
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 1rem; }
.hero { grid-column: 1 / -1; }
```

`fr` divides leftover space after fixed tracks/gaps. `auto-fit` collapses empty tracks; `auto-fill` keeps them. Grid placement uses **lines**, not track indexes (`1 / 3` covers two tracks). Named areas must form rectangles; `.` leaves a cell empty.

## Responsive Design and Custom Properties

```css
:root { --space: 1rem; --surface: white; --text: #202124; }
.card { padding: var(--space); color: var(--text); background: var(--surface); }
@media (prefers-color-scheme: dark) { :root { --surface: #202124; --text: #f5f5f5; } }
@container (width > 36rem) { .card { display: grid; grid-template-columns: 1fr 2fr; } }
```

Custom properties cascade and inherit at runtime. `var(--x, fallback)` uses fallback only if undefined, not if the value is invalid for the consuming property. `@property` registers type/inheritance/initial value and makes a variable animatable. Media queries inspect viewport/user preference; container queries inspect a named/nearest ancestor. Choose breakpoints where content fails, usually mobile-first.

## Overflow, Position, and Stacking

| Value / issue | Behavior |
|---|---|
| `overflow: auto` | Scrollbars only when needed; non-visible overflow creates scroll container/BFC. |
| `overflow: clip` | Clips without creating scroll container. |
| One-line truncation | `white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` |
| `sticky` not sticking | Set threshold; inspect nearest overflow ancestor and parent height. |
| Absolute child | Nearest positioned/containing-block ancestor; removed from normal flow. |
| Fixed child | Viewport unless ancestor transform/filter/contain/etc establishes containing block. |
| z-index failure | Compare stacking contexts, not global numbers; transform/opacity/position can create one. |
| Float parent collapse | `display: flow-root`; avoid overflow clipping as a clearfix side effect. |

Native dialog/popover top layer sits above document stacking contexts and escapes ancestor clipping.

## Transforms, Transitions, Animations, Images

```css
.card { transition: transform 180ms ease, opacity 180ms ease; }
.card:hover { transform: translateY(-2px); }
@keyframes pulse { to { transform: scale(1.05); } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { scroll-behavior: auto !important; animation-duration: .01ms !important; transition-duration: .01ms !important; } }
img.cover { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; object-position: center; }
```

- Transforms do not change layout; percentages in `translate()` are relative to the element. A new `transform` replaces the old list.
- Transition requires a value change and nonzero duration. Shorthand: property, duration, timing, delay; first time is duration.
- `@keyframes` + `animation` can run/repeat without a state transition. `fill-mode` controls before/after styles.
- Favor `transform`/`opacity` for smooth compositing. Avoid blanket `will-change` and respect reduced motion.
- `object-fit: cover` fills/crops; `contain` preserves all content and may letterbox; use background images for decoration.

## Architecture

Keep selectors shallow and specificity low. BEM is a naming convention; CSS Modules provide build-time local names; utility-first scales values; CSS-in-JS can be runtime or zero-runtime. Tokens + cascade layers + component scope are common combinations. Avoid global element chains, unbounded one-off values, and styles whose correctness depends on bundle load order.

## Topic Index

| # | Original note |
|---|---|
| 01 | [Basics and linking](../02-css/01-basics-and-linking/notes.md) |
| 02 | [Selectors](../02-css/02-selectors/notes.md) |
| 03 | [Specificity and cascade](../02-css/03-specificity-and-cascade/notes.md) |
| 04 | [Box model](../02-css/04-box-model/notes.md) |
| 05 | [Units and sizing](../02-css/05-units-and-sizing/notes.md) |
| 06 | [Display and visibility](../02-css/06-display-and-visibility/notes.md) |
| 07 | [Typography and color](../02-css/07-typography-and-color/notes.md) |
| 08 | [Backgrounds, shadows, outline](../02-css/08-backgrounds-shadows-outline/notes.md) |
| 09 | [Lists](../02-css/09-lists/notes.md) |
| 10 | [Overflow and scrolling](../02-css/10-overflow-and-scrolling/notes.md) |
| 11 | [Position and z-index](../02-css/11-position-and-z-index/notes.md) |
| 12 | [Float, clear, BFC](../02-css/12-float-clear-bfc/notes.md) |
| 13 | [Flexbox](../02-css/13-flexbox/notes.md) |
| 14 | [Grid](../02-css/14-grid/notes.md) |
| 15 | [Media and container queries](../02-css/15-media-and-container-queries/notes.md) |
| 16 | [Custom properties](../02-css/16-custom-properties/notes.md) |
| 17 | [Transforms](../02-css/17-transforms/notes.md) |
| 18 | [Transitions](../02-css/18-transitions/notes.md) |
| 19 | [Animations](../02-css/19-animations/notes.md) |
| 20 | [Object-fit and filters](../02-css/20-object-fit-and-filters/notes.md) |
| 21 | [CSS architecture](../02-css/21-css-architecture/notes.md) |