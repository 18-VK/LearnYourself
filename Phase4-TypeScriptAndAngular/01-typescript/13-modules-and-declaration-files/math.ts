// math.ts: a TypeScript module with value exports, a type export and a default export.

export const PI_ROUNDED = 3.14;

export function add(a: number, b: number): number {
  return a + b;
}

export function circleArea(radius: number): number {
  return Math.round(Math.PI * radius * radius * 100) / 100;
}

// A type export: it exists only for the compiler and is erased from the JavaScript.
export interface Point {
  x: number;
  y: number;
}

export default function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
