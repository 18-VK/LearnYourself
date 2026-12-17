// Topic 03 demo: typing functions.
// Run:        node script.ts
// Type-check: tsc --noEmit --strict --target es2022 script.ts

export {}; // makes this file a module, so its names don't clash with browser globals

// 1. Parameter and return types.
function add(a: number, b: number): number {
  return a + b;
}
console.log("1. add:", add(2, 3));
// @ts-expect-error -- Expected 2 arguments, but got 1.
add(2);

// 2. Optional, default and rest parameters.
function greet(name: string, greeting?: string): string {
  return `${greeting ?? "Hello"}, ${name}`; // greeting: string | undefined
}

type Priority = "Low" | "Medium" | "High";
function createTask(title: string, priority: Priority = "Medium", createdAt = new Date(0)): string {
  return `${title} (${priority}, ${createdAt.toISOString().slice(0, 10)})`;
}

function sum(...values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

console.log("2. greet:", greet("Asha"), "|", greet("Asha", "Hi"));
console.log("   createTask:", createTask("Write notes"), "|", createTask("Deploy", "High"));
console.log("   sum:", sum(), sum(1, 2, 3), sum(...[10, 20]));

// 3. An options object instead of named arguments (TypeScript has none).
function search({ term, page = 1, pageSize = 10 }: { term: string; page?: number; pageSize?: number }): string {
  return `term=${term}&page=${page}&pageSize=${pageSize}`;
}
console.log("3. options object:", search({ term: "api", pageSize: 5 }));

// 4. Function types: the TypeScript version of Func<> and Action<>.
type BinaryOp = (a: number, b: number) => number; // like Func<double, double, double>
type Log = (message: string) => void; // like Action<string>

const multiply: BinaryOp = (x, y) => x * y; // x and y inferred from BinaryOp
const logLine: Log = (message) => console.log("4.", message);

function applyTwice(op: BinaryOp, start: number, value: number): number {
  return op(op(start, value), value);
}
logLine(`applyTwice(multiply, 2, 3) = ${applyTwice(multiply, 2, 3)}`);

// A call signature inside an object type: a function that also has properties.
type Formatter = {
  (value: number): string;
  currency: string;
};
const formatPrice = ((value: number) => `${value.toFixed(2)} ${formatPrice.currency}`) as Formatter;
formatPrice.currency = "EUR";
console.log("   call signature:", formatPrice(19.5));

// 5. Overloads: several signatures, one implementation.
function toDate(isoText: string): Date;
function toDate(year: number, month: number, day: number): Date;
function toDate(first: string | number, month?: number, day?: number): Date {
  if (typeof first === "string") return new Date(first);
  return new Date(Date.UTC(first, (month ?? 1) - 1, day ?? 1));
}
console.log("5. overloads:", toDate("2026-03-01T00:00:00Z").toISOString(), "|", toDate(2026, 3, 1).toISOString());
// @ts-expect-error -- No overload expects 2 arguments, but overloads do exist that expect either 1 or 3 arguments.
toDate(2026, 3);

// 6. Typing `this`: a fake first parameter that is erased.
interface Counter {
  count: number;
  increment(this: Counter): number;
}
const counter: Counter = {
  count: 0,
  increment() {
    this.count += 1; // this: Counter
    return this.count;
  },
};
counter.increment();
console.log("6. this:", counter.increment());
const detached = counter.increment;
try {
  // @ts-expect-error -- The 'this' context of type 'void' is not assignable to method's 'this' of type 'Counter'.
  detached();
} catch (err) {
  console.log("   detached call at runtime:", (err as Error).message);
}
console.log("   bound call:", detached.call(counter));

// 7. Callbacks that return void may still return a value; the caller ignores it.
const collected: number[] = [];
[1, 2, 3].forEach((n) => collected.push(n)); // push returns a number; forEach expects void
const onSaved: () => void = () => 42;
const result = onSaved(); // typed void: you can't use it as a number
console.log("7. void callbacks:", collected, "| onSaved() returned", result);

// 8. Fewer parameters are fine, which is why map(parseInt) compiles and misbehaves.
console.log("8. map(parseInt):", ["10", "10", "10"].map(parseInt));
console.log("   map(s => parseInt(s, 10)):", ["10", "10", "10"].map((s) => parseInt(s, 10)));
