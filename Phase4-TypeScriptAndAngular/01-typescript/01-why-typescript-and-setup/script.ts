// Topic 01 demo: TypeScript is JavaScript plus types, and the types are erased.
// Run:        node script.ts   (Node 24 strips the types, it does not check them)
// Type-check: tsc --noEmit --strict script.ts

export {}; // makes this file a module, so its names don't clash with browser globals

// 1. Types describe the shape of data. The compiler checks them; nothing is left at runtime.
interface Task {
  id: number;
  title: string;
  done: boolean;
}

function describe(task: Task): string {
  return `#${task.id} ${task.title} [${task.done ? "x" : " "}]`;
}

const task: Task = { id: 1, title: "Install Node 24", done: true };
console.log("1. describe:", describe(task));

// 2. What Node actually runs: the annotations were replaced by spaces.
console.log("2. source at runtime:", describe.toString().split("\n")[0]);

// 3. The interface does not exist at runtime, so code cannot ask for it.
try {
  // @ts-expect-error -- 'Task' only refers to a type, but is being used as a value here.
  console.log(Task);
} catch (err) {
  console.log("3. runtime:", (err as Error).message);
}

// 4. At runtime the object is a plain JavaScript object.
console.log("4. typeof task:", typeof task, "| keys:", Object.keys(task).join(","));

// 5. A type error does not stop Node: it strips the types and runs the JavaScript.
function addHours(start: number, hours: number): number {
  return start + hours;
}

// @ts-expect-error -- Argument of type 'string' is not assignable to parameter of type 'number'.
const end = addHours("9", 2);
console.log("5. addHours('9', 2):", end, "| typeof:", typeof end);

// 6. The same check catches a typo in a property name before the code runs.
// @ts-expect-error -- Property 'titel' does not exist on type 'Task'. Did you mean 'title'?
console.log("6. typo:", task.titel);
