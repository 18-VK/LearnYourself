# JavaScript Cheatsheet

Language/runtime, data structures, async behavior, DOM, and functional patterns. Snippets are syntax reminders; see each original note for edge cases and runnable output.

## Syntax Quick Reference

| Need | Syntax / rule |
|---|---|
| Immutable binding | `const value = …`; reassignment prohibited, nested object mutation still possible. |
| Reassignable binding | `let count = 0;`; block-scoped, TDZ before initialization. Avoid `var` in new code. |
| Strict equality | `a === b`, `a !== b`; use `Object.is` for `NaN`/signed-zero distinction. |
| Nullish fallback | `value ?? fallback`; unlike `||`, preserves `0`, `false`, `""`. |
| Optional access | `user?.address?.city`; nullish base returns `undefined`. |
| Function | `function f(a) { return a; }`, `const f = (a) => a;` |
| Default/rest | `function f(a = 1, ...rest) {}`; rest must be last. |
| Destructure | `const { id: key = 0 } = obj; const [first, ...tail] = values;` |
| Spread | `const next = [...items, item]; const copy = { ...record };` shallow copy. |
| Loop keys/values | `for (const key in obj)` / `for (const value of iterable)` |
| Promise chain | `promise.then(onValue).catch(onError).finally(cleanup);` |
| Async function | `async function load() { const value = await promise; return value; }` |
| ESM | `export const x = 1; import { x } from "./x.js";` |
| DOM event | `el.addEventListener("click", handler, { once: true, signal });` |
| Safe user text | `el.textContent = untrusted;` |
| Immutable update | `items.map(x => x.id === id ? { ...x, done: true } : x)` |

## Values, Coercion, Scope

| Topic | Quick rule |
|---|---|
| Primitives | `undefined`, `null`, boolean, number, bigint, string, symbol; immutable. |
| Objects | Arrays/functions/objects; mutable, compared by identity. `typeof null === "object"` is legacy behavior. |
| Falsy | `false`, `0`, `-0`, `0n`, `""`, `null`, `undefined`, `NaN`; empty arrays/objects are truthy. |
| `+` | Adds numbers or concatenates if primitive conversion yields a string. Other arithmetic coerces to number. |
| `==` | Coerces; `null == undefined`, but neither equals `0`. Prefer `===`. |
| `typeof` | `NaN` is `number`; arrays are `object`; functions are `function`; `typeof undeclared` is safe but TDZ binding throws. |
| `var` | Function-scoped, redeclarable, initialized to `undefined` during setup. |
| `let` / `const` | Block-scoped and in TDZ until declaration; `const` binding cannot be reassigned. |
| Hoisting | Function declarations callable before declaration; `let`/`const` bindings exist but are uninitialized. |

Use `Number.isNaN`/`Number.isFinite` for numeric checks. `Number("")` is `0`; validate empty strings before conversion. Floating point is binary; use integer minor units or an appropriate decimal library for money.

## Functions, `this`, and Objects

| Form / call | Behavior |
|---|---|
| Declaration | Hoisted with body. |
| Function expression | Created at assignment; variable's initialization still controls access. |
| Arrow | Lexical `this`, no own `arguments`, not constructible. Good callback; usually not object method. |
| Method call `obj.fn()` | `this` is receiver (`obj`). Detaching method loses implicit binding. |
| `fn.call(ctx, a, b)` | Invoke now; arguments individually. |
| `fn.apply(ctx, [a, b])` | Invoke now; arguments array-like. |
| `fn.bind(ctx, a)` | Return function with fixed `this` and preset arguments. `new` overrides bound `this`. |
| Constructor `new Fn()` | Create object linked to `Fn.prototype`, call constructor with it, return it unless explicit object returned. |
| Class | Prototype-based syntax; class body strict; class declaration has TDZ. |
| Closure | Function retains access to its lexical bindings after outer function returns. |
| Object access | `obj.key`; `obj[key]` for computed, invalid-identifier, or symbol keys. |
| Descriptor | `Object.defineProperty(obj, key, { value, writable, enumerable, configurable })`. |

Property reads walk the prototype chain; writes normally create/update own properties. Use `Object.getPrototypeOf`, `Object.hasOwn`, and `Object.create` over legacy `__proto__` access. `#private` fields provide actual class-private state; a frozen object is only shallowly frozen.

## Arrays, Strings, Collections

| Method | Mutates? | Result / use |
|---|---|---|
| `push` / `pop` | Yes | Add/remove end. |
| `shift` / `unshift` | Yes | Remove/add start; reindexing cost. |
| `splice` | Yes | Remove/insert in place; returns removed items. |
| `slice` | No | Shallow selected copy; end excluded. |
| `map` / `filter` | No | Transform / select into new array. |
| `reduce` | No | Accumulate; empty array requires initial value. |
| `sort` / `reverse` | Yes | Sort in place (default sort is string order); use comparator. |
| `toSorted`, `toReversed`, `toSpliced`, `with` | No | Change-by-copy alternatives. |
| `find`, `some`, `every`, `includes` | No | Search / predicate; `find` yields value or `undefined`. |
| `flat`, `flatMap` | No | Flatten levels / map then flatten one level. |
| `at(-1)` | No | Read from end. |

Arrays are zero-indexed objects. `delete arr[i]` leaves a hole; it does not shift or shrink. Spread/slice copies are shallow; use `structuredClone` where supported for supported deep-clone data.

| String operation | Example |
|---|---|
| Template | `` `Hello ${name}` `` |
| Search | `includes`, `startsWith`, `indexOf`, `match` |
| Slice | `slice(start, end)`; end excluded, negative offsets from end. |
| Transform | `trim`, `toLowerCase`, `replaceAll`, `normalize` |
| Split/join | `text.split(",").join(" · ")` |
| Locale | `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.Collator`, `Intl.Segmenter` |

Strings are immutable and `.length` counts UTF-16 code units, not grapheme clusters. Global/sticky RegExp state uses `lastIndex`; reset or avoid reusing stateful patterns. Bound regex input and avoid catastrophic backtracking.

| Collection | Best fit |
|---|---|
| `Map` | Dynamic key/value lookup; any key type, insertion order. |
| `Set` | Unique values and membership; average O(1). ES2025 algebra: `union`, `intersection`, `difference`. |
| `WeakMap` / `WeakSet` | Object-keyed metadata without retaining objects; not iterable and no `size`. |
| `Symbol` | Unique property key or language protocol hook; symbols are not private. |

## Async and Event Loop

Execution order (browser simplification): synchronous current task → drain all microtasks → render opportunity → next task. Promise reactions, `await` continuations, and `queueMicrotask` are microtasks; timers and events are tasks. `setTimeout(fn, 0)` is not immediate. Long tasks (>50ms) block input and paint.

| API | Result / handling |
|---|---|
| `Promise.all(iterable)` | All values in input order; rejects at first rejection. |
| `Promise.allSettled(iterable)` | Wait for every settlement; returns status records. |
| `Promise.race(iterable)` | First settlement wins; does not cancel losers. |
| `Promise.any(iterable)` | First fulfillment; all reject → `AggregateError`. |
| `async` | Always returns a promise; `throw` rejects. |
| `await` | Fulfillment value; rejection throws at that line. Pauses only the async function. |
| `fetch(url, { signal })` | Rejects network/abort errors; HTTP 404/500 still resolves, check `response.ok`. |

```js
async function getJson(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
```

Start independent promises before awaiting: `const [a, b] = await Promise.all([loadA(), loadB()]);`. Use `AbortController` for cancellation and distinguish `AbortError`. Catch only failures you can handle; `finally` is for cleanup, never return from it.

## DOM, Events, Data

| Need | API / caution |
|---|---|
| Select one/all | `querySelector` / `querySelectorAll`; first or static NodeList. |
| Legacy lookup | `getElementsByClassName`/`TagName` return live HTMLCollection. |
| Tree elements only | `children`, `firstElementChild`, `nextElementSibling`; `childNodes` includes whitespace/comments. |
| Text vs HTML | `textContent` safe text; `innerHTML` parses and is an XSS sink; `innerText` may force layout. |
| Build / replace | `createElement`, `textContent`, `replaceChildren`, `append`, `remove`. |
| Attributes | `getAttribute`/`setAttribute`; DOM property may be current state (`input.value`) while attr can be initial value. |
| Data attributes | `el.dataset.userId` maps `data-user-id`; values are strings. |
| Event target | `target` origin; `currentTarget` listener host. `preventDefault` cancels default; `stopPropagation` halts propagation. |
| Delegation | One ancestor listener + `event.target.closest(selector)` handles descendants/current/future children. |
| Listener cleanup | Keep handler reference or pass shared `AbortSignal`; `once`/`passive` options as appropriate. |
| Form submit | Listen to `submit`, call `preventDefault`, use `FormData`; do not trust client validation. |

`for...in` traverses enumerable keys (including inherited); `for...of` consumes an iterable's values. Plain objects are not iterable; use `Object.entries`. ESM imports are static/live bindings, CommonJS `require` is runtime loading/copy-like exports; dynamic `import()` enables code splitting.

## Functional Patterns

- Pure function: same inputs → same output, no observable side effects; easier to test and memoize.
- Immutability: copy changed path only (structural sharing); do not mutate React state inputs.
- Higher-order function: takes/returns functions. Currying makes `f(a)(b)`; partial application fixes some args.
- `pipe(f, g)(x)` runs left-to-right; `compose(f, g)(x)` right-to-left.
- Debounce waits for pause; throttle limits frequency during a stream. Preserve `this`/arguments where wrapping methods; support cancel/cleanup.
- `Intl` performs locale formatting/sorting; do not hand-format dates, money, or user-visible numbers.

## Topic Index

| # | Original note |
|---|---|
| 01 | [How JavaScript runs](../03-javascript/01-how-js-runs/notes.md) |
| 02 | [Types, variables, hoisting](../03-javascript/02-types-variables-hoisting/notes.md) |
| 03 | [Operators and control flow](../03-javascript/03-operators-and-control-flow/notes.md) |
| 04 | [Loops](../03-javascript/04-loops/notes.md) |
| 05 | [Functions](../03-javascript/05-functions/notes.md) |
| 06 | [Pass by value and copying](../03-javascript/06-pass-by-value-and-copying/notes.md) |
| 07 | [Strings, regex, Intl](../03-javascript/07-strings-and-regex/notes.md) |
| 08 | [Arrays](../03-javascript/08-arrays/notes.md) |
| 09 | [Objects and enums](../03-javascript/09-objects-and-enums/notes.md) |
| 10 | [this, call, apply, bind](../03-javascript/10-this-call-apply-bind/notes.md) |
| 11 | [Prototypes and classes](../03-javascript/11-prototypes-and-classes/notes.md) |
| 12 | [Closures, destructuring, spread](../03-javascript/12-closures-destructuring-spread/notes.md) |
| 13 | [Symbols, iterators, generators](../03-javascript/13-symbols-iterators-generators/notes.md) |
| 14 | [Map, Set, WeakMap, memory](../03-javascript/14-map-set-weakmap-memory/notes.md) |
| 15 | [Modules](../03-javascript/15-modules/notes.md) |
| 16 | [Error handling](../03-javascript/16-error-handling/notes.md) |
| 17 | [Callbacks and promises](../03-javascript/17-callbacks-and-promises/notes.md) |
| 18 | [async/await and fetch](../03-javascript/18-async-await-and-fetch/notes.md) |
| 19 | [Event loop](../03-javascript/19-event-loop/notes.md) |
| 20 | [DOM and BOM](../03-javascript/20-dom-and-bom/notes.md) |
| 21 | [DOM tree navigation](../03-javascript/21-dom-tree-navigation/notes.md) |
| 22 | [DOM selection](../03-javascript/22-dom-selecting/notes.md) |
| 23 | [DOM manipulation](../03-javascript/23-dom-manipulation/notes.md) |
| 24 | [Events and delegation](../03-javascript/24-events-and-delegation/notes.md) |
| 25 | [JSON and XML](../03-javascript/25-json-and-xml/notes.md) |
| 26 | [Functional patterns](../03-javascript/26-functional-patterns/notes.md) |