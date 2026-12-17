// Topic 02 demo: basic types, any/unknown/never/void, inference, literal types and as const.
// Run:        node script.ts
// Type-check: tsc --noEmit --strict --target es2022 script.ts

export {}; // makes this file a module, so its names don't clash with browser globals

// 1. number is the only numeric type: a 64-bit floating-point value (like C# double).
console.log("1. 0.1 + 0.2 =", 0.1 + 0.2);
console.log("   7 / 2 =", 7 / 2, "| Math.trunc(7 / 2) =", Math.trunc(7 / 2));
console.log("   MAX_SAFE_INTEGER =", Number.MAX_SAFE_INTEGER);
console.log("   2 ** 53 + 1 =", 2 ** 53 + 1, "(the + 1 is lost)");

// 2. bigint: whole numbers of any size. Literals end in n; it never mixes with number.
const big: bigint = 2n ** 53n + 1n;
console.log("2. bigint:", big, "| as string:", big.toString());
const count: number = 3;
try {
  // @ts-expect-error -- Operator '+' cannot be applied to types 'bigint' and 'number'.
  console.log(big + count);
} catch (err) {
  console.log("   big + count at runtime:", (err as Error).message);
}
console.log("   big + BigInt(count) =", big + BigInt(count));

// 3. typeof at runtime: the primitive types TypeScript describes.
const samples: unknown[] = ["text", 42, true, 10n, Symbol("id"), undefined, null, [1, 2], { a: 1 }];
console.log("3. typeof:", samples.map((value) => typeof value).join(", "));

// 4. Arrays and tuples. A tuple is an array with a fixed length and a type per position.
const tags: string[] = ["api", "urgent"];
const scores: Array<number> = [90, 75];
const entry: [name: string, age: number] = ["Asha", 31];
const [entryName, entryAge] = entry;
console.log("4. arrays:", tags, scores, "| tuple:", entryName, entryAge, "| length:", entry.length);

// 5. any switches type checking off; mistakes only show up at runtime.
const anything: any = "hello";
try {
  anything.toFixed(2); // compiles: any allows every operation
} catch (err) {
  console.log("5. any:", (err as Error).message);
}

// 6. unknown is the safe version: you must check the value before using it.
function describe(value: unknown): string {
  if (typeof value === "string") return `string of length ${value.length}`;
  if (typeof value === "number") return `number ${value.toFixed(1)}`;
  if (Array.isArray(value)) return `array of ${value.length}`;
  return "something else";
}
const parsed: unknown = JSON.parse('{"id": 7}');
console.log("6. unknown:", describe("hi"), "|", describe(3), "|", describe([1, 2, 3]), "|", describe(parsed));

// 7. void: a function that returns nothing. never: a function that cannot return.
function log(message: string): void {
  console.log("7. void:", message);
}
function fail(message: string): never {
  throw new Error(message);
}
const logged = log("returns undefined");
console.log("   value of a void call:", logged);
try {
  fail("never returns");
} catch (err) {
  console.log("   never:", (err as Error).message);
}

// 8. Inference: let widens to the general type, const keeps the literal.
let method = "GET"; // inferred: string
const fixedMethod = "GET"; // inferred: "GET"
method = "POST"; // fine: any string
console.log("8. inferred:", method, fixedMethod);

// 9. Literal types and as const.
function send(httpMethod: "GET" | "POST", url: string): string {
  return `${httpMethod} ${url}`;
}
const loose = { method: "GET", url: "/api/tasks" }; // method: string
// @ts-expect-error -- Argument of type 'string' is not assignable to parameter of type '"GET" | "POST"'.
send(loose.method, loose.url);
const exact = { method: "GET", url: "/api/tasks" } as const; // method: "GET", readonly
console.log("9. as const:", send(exact.method, exact.url));

const statuses = ["Todo", "InProgress", "Done"] as const; // readonly ["Todo", "InProgress", "Done"]
type TaskStatus = (typeof statuses)[number]; // "Todo" | "InProgress" | "Done"
const current: TaskStatus = "InProgress";
console.log("   statuses:", statuses.join(" | "), "| current:", current);
