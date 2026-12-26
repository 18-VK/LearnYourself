# Interview Cheatsheet

Revision framework for front-end system design, machine coding, polyfills, and output prediction.

## System Design: RADIO

| Step | Ask / decide |
|---|---|
| Requirements | Users, devices, data scale, SEO, real-time, offline, accessibility, must-haves/out-of-scope. |
| Architecture | Component tree, boundaries, rendering choice, data flow and API. |
| Data model | Separate server cache, UI, URL, form, persisted and auth state; normalize shared entities. |
| Interface | HTTP/event contracts, pagination, errors, idempotency, component props/events. |
| Optimizations | Performance, accessibility, security, i18n, offline, observability, rollout. |

Design for one user's device: slow CPU, flaky network, battery, limited memory, DOM size, and assistive technology. Make one decision with a reason rather than listing alternatives.

| Design issue | Strong default |
|---|---|
| Server state | Query/cache layer keyed by endpoint + params; dedupe, invalidate/update after mutation, cancel stale requests. |
| URL state | Put shareable filters/search/page in path/query. |
| Pagination | Cursor for moving feeds/chat; offset for jump-to-page admin tables. |
| Optimistic change | Snapshot → optimistic UI → reconcile → rollback and announce on failure. Avoid irreversible/high-rejection operations. |
| Rendering | SSR/SSG for SEO/public LCP, CSR for authenticated app, choose per route; budget hydration/INP. |
| Live updates | Polling for simple/slow freshness; SSE server→client; WebSocket two-way; plan reconnect/dedupe/resume. |
| Offline | Service worker asset strategy, IndexedDB data/outbox, idempotency, visible offline/pending state. |
| Long lists | Virtualize, paginate, or `content-visibility`; measure before optimizing. |
| Security | XSS-safe rendering, HttpOnly cookie trade-offs/CSRF, CSP, URL allowlists, authorization server-side. |
| Observability | RUM web vitals, route/device/release segmentation, error reporting, source maps, CI budgets. |

## Machine Coding

Sequence: clarify → sketch state/events → working happy path → loading/empty/error → keyboard/a11y → race/security cases → brief polish → walkthrough. Keep a running artifact early, narrate assumptions, and list consciously deferred work.

Reusable vanilla pattern: one state object, pure derived view, `render()`, action functions, and delegated listeners. DOM is output, not source of truth. Use `replaceChildren`/text nodes for user content. Full rerender is fine for small lists; preserve focus/input or patch nodes when needed.

| Exercise | Must cover |
|---|---|
| Autocomplete | Debounce, abort old request, ignore stale result, keyboard arrows/Enter/Escape, combobox/listbox semantics, live status, safe highlighting. |
| Star rating | Keyboard-operable controls, selected value and accessible label, pointer hover not sole state. |
| Tabs | Tablist/tab/tabpanel relationship, roving tabindex, arrow/Home/End behavior, selected panel. |
| Modal | Native `<dialog>` if fit; focus in/restore, Escape, labelled title, errors and async save behavior. |
| Infinite scroll | Cursor dedupe, loading/error/has-more, abort/cancel, visible “Load more”, observer cleanup. |
| Nested comments | Stable IDs, tree model, recursion bounds, safe text, reply/edit/delete state. |
| Todo | Add/toggle/filter/edit/remove, derived counts, persistence parse guard, immutable updates. |

For out-of-order async responses use `AbortController` **and** a request identity/query check. Abort is an optimization; identity is correctness. Never use `innerHTML` with untrusted content.

## Polyfills and Implement-It-Yourself

| Term | Meaning |
|---|---|
| Polyfill | Adds missing standard API to global/prototype; feature-detect and do not overwrite native. |
| Ponyfill | Same kind of helper without global mutation; import/use explicitly. |
| Transpiler | Rewrites syntax; cannot add runtime APIs. |

Implementation checklist: specify contract and mutation; handle `this`, missing/extra args, sparse arrays, ordering, sync/async scheduling, errors/rejections, cleanup, and re-entrancy. Test ordinary and edge cases. Syntax cannot be polyfilled because parsing fails first; APIs cannot be fixed by transpilation alone.

| Asked API | Core edge case |
|---|---|
| `call`/`apply`/`bind` | Strict/sloppy `this`, preset args, `new` with bound function, cleanup temporary property. |
| `map`/`filter`/`reduce` | Callback `(value,index,array)`, sparse holes, length snapshot, empty reduce without initial value. |
| Promise combinators | Iterable input, preserve input order, empty input semantics, adopt plain values, do not imply cancellation. |
| EventEmitter | Listener order/removal, reentrancy, once wrapper identity, error policy, cleanup. |
| Debounce/throttle | Preserve `this`/args, leading/trailing semantics, `cancel`/`flush`, timer cleanup. |
| Concurrency pool | Bounded active tasks, result order, rejection policy, stop/continue semantics. |

Patch built-ins only for standards-compatible platform polyfills; application helpers should be ponyfills. Define methods non-enumerably with `Object.defineProperty` if polyfilling prototypes.

## Output Prediction Method

1. Establish script mode (classic sloppy vs strict/module); this changes `this` and errors.
2. Resolve scope/hoisting/TDZ and function declarations before execution.
3. Execute synchronous statements in order. Promise executor is synchronous.
4. Convert operands explicitly; objects may coerce via `valueOf`/`toString`/symbols; `+` may concatenate.
5. Track object identity and mutations separately from reassignment; spread copies shallowly.
6. Drain all queued microtasks, including newly queued microtasks, before the next task; render can happen between tasks.
7. Note callback argument signatures: array methods pass value, index, array (e.g. `map(parseInt)` pitfall).
8. State exact values and exceptions. Prefer a trace table over guessing.

| Trap | Correct model |
|---|---|
| `typeof null` | `"object"`; legacy. |
| `NaN === NaN` | false; use `Number.isNaN`. |
| `[] == ![]` | `true` via truthiness then coercion; do not use loose equality in app code. |
| `sort()` | String order unless comparator supplied; mutates. |
| `for...in` array | Keys, possibly inherited/extra props; not values. |
| Detached method | Implicit `this` lost; strict code may throw. |
| Promise/timer ordering | Sync → microtasks → task; `setTimeout(0)` is later. |
| Empty `reduce` | Throws without initial accumulator; with `undefined` initial value it does not. |

## Practice Notes and Runners

| # | Original note / demo |
|---|---|
| 01 | [Front-end system design](../06-interview/01-frontend-system-design/notes.md) |
| 02 | [Machine coding](../06-interview/02-machine-coding/notes.md) · [autocomplete](../06-interview/02-machine-coding/autocomplete.html) · [star rating](../06-interview/02-machine-coding/star-rating.html) · [tabs](../06-interview/02-machine-coding/tabs.html) · [modal](../06-interview/02-machine-coding/modal.html) · [infinite scroll](../06-interview/02-machine-coding/infinite-scroll.html) · [nested comments](../06-interview/02-machine-coding/nested-comments.html) · [todo](../06-interview/02-machine-coding/todo.html) |
| 03 | [Polyfills](../06-interview/03-polyfills/notes.md) · [polyfills.js](../06-interview/03-polyfills/polyfills.js) |
| 04 | [Output prediction](../06-interview/04-output-prediction/notes.md) · [puzzles.js](../06-interview/04-output-prediction/puzzles.js) |

Run source examples from `Phase3-FrontEnd`: `node "03-javascript/19-event-loop/script.js"`, `node "06-interview/03-polyfills/polyfills.js"`, `node "06-interview/04-output-prediction/puzzles.js"`. Browser demos open in a browser; use a local server for module/worker cases.