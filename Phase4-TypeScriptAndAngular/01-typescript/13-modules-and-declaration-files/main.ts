// Topic 13: Modules and declaration files
// Run:   node main.ts   (Node 24 strips the types; the imports below end in .ts because Node loads these exact files)
// Check: tsc --noEmit --strict --target es2022 --lib es2022,dom --module nodenext --allowImportingTsExtensions main.ts

// 1. Value imports: default, named, and a type imported inline with the `type` modifier
import distance, { add, circleArea, PI_ROUNDED, type Point } from "./math.ts";
// A namespace import: every runtime export of math.ts as one object
import * as math from "./math.ts";
// 2. A type-only import: removed completely when the types are stripped
import type { TaskItem, TaskStatus } from "./types.ts";
// 3. A plain JavaScript module; its types come from legacy-format.d.ts
import slugify, { formatBytes, UNITS } from "./legacy-format.js";

// ---------------------------------------------------------------------------
// 1. Importing values and types from a TypeScript module
// ---------------------------------------------------------------------------
const origin: Point = { x: 0, y: 0 };
console.log("1. add:", add(2, 3), "| area:", circleArea(2), "| distance:", distance(origin, { x: 3, y: 4 }));
// → 1. add: 5 | area: 12.57 | distance: 5
console.log("1. runtime exports of math.ts:", Object.keys(math).join(", "), "| PI_ROUNDED:", PI_ROUNDED);
// → 1. runtime exports of math.ts: PI_ROUNDED, add, circleArea, default | PI_ROUNDED: 3.14

// ---------------------------------------------------------------------------
// 2. Type-only imports, and module augmentation
// ---------------------------------------------------------------------------
// Module augmentation: add a property to an interface declared in another module.
// It merges with the original declaration (declaration merging), like a library plugin would.
declare module "./types.ts" {
  interface TaskItem {
    tags?: string[];
  }
}

const status: TaskStatus = "InProgress";
const task: TaskItem = { id: "1", title: "Write the modules note", status, tags: ["typescript"] };
console.log("2. task:", task.title, "|", task.status, "| tags:", task.tags);
// → 2. task: Write the modules note | InProgress | tags: [ 'typescript' ]

// ---------------------------------------------------------------------------
// 3. A JavaScript module typed by a hand-written .d.ts
// ---------------------------------------------------------------------------
console.log("3. formatBytes:", formatBytes(1536), "|", formatBytes(5_242_880, 2), "| units:", UNITS.length);
// → 3. formatBytes: 1.5 KB | 5.00 MB | units: 4
console.log("3. slugify:", slugify("  Modules & Declaration Files! "));
// → 3. slugify: modules-declaration-files

// The .d.ts makes wrong calls compile errors, even though the .js file has no types.
// (Wrapped in a function that is never called, so the bad call never runs.)
function neverCalled(): string {
  // @ts-expect-error Argument of type 'string' is not assignable to parameter of type 'number'.
  return formatBytes("1536");
}
void neverCalled;

// ---------------------------------------------------------------------------
// 4. declare: tell the compiler about values that exist at runtime
// ---------------------------------------------------------------------------
// Node provides `process`, but its types (@types/node) are not loaded here,
// so declare the small part this file uses. `declare` emits no JavaScript.
declare const process: { readonly versions: { readonly node: string } };
console.log("4. Node major version:", process.versions.node.split(".")[0]);
// → 4. Node major version: 24

// Global augmentation: add a property to the global scope from inside a module.
declare global {
  var appVersion: string; // must be `var`: only var declarations become properties of globalThis
}
globalThis.appVersion = "1.4.0";
console.log("4. globalThis.appVersion:", appVersion);
// → 4. globalThis.appVersion: 1.4.0
