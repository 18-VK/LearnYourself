// legacy-format.d.ts: hand-written types for legacy-format.js.
// A declaration file holds only declarations: no function bodies, no values.
// TypeScript finds it because it sits next to legacy-format.js with the same base name.

/** Unit names used by formatBytes, smallest first. */
export declare const UNITS: readonly string[];

/** Formats a byte count, e.g. formatBytes(1536) returns "1.5 KB". */
export declare function formatBytes(bytes: number, decimals?: number): string;

/** Turns any text into a URL-safe slug, e.g. "Hello World!" becomes "hello-world". */
export default function slugify(text: string): string;
