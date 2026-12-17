// Type narrowing demo. Run with Node 24: node script.ts
// Shapes follow the Phase 2 Task API: GET api/tasks/{id} returns a task,
// and a failed validation returns { message, instance, traceId, errors }.

interface TaskResponse {
  id: string;
  title: string;
  status: "Todo" | "InProgress" | "Done";
  dueDate: string | null;
}

interface ValidationFailure {
  message: string;
  traceId: string;
  errors: { field: string; errors: string[] }[];
}

// 1. typeof: narrows primitives
function formatId(id: string | number): string {
  if (typeof id === "number") {
    return id.toString().padStart(5, "0"); // id: number
  }
  return id.toUpperCase(); // id: string
}
console.log("1. typeof:", formatId(42), formatId("t-7"));

// 2. Truthiness: 0 is falsy, so !count treats 0 like undefined
function itemsLabelBad(count: number | undefined): string {
  if (!count) return "no count";
  return `${count} items`;
}
function itemsLabelGood(count: number | undefined): string {
  if (count === undefined) return "no count";
  return `${count} items`; // count: number, and 0 is kept
}
console.log("2. truthiness:", itemsLabelBad(0), "|", itemsLabelGood(0));

// 3. Equality: == null rules out both null and undefined
function dueLabel(dueDate: string | null | undefined): string {
  if (dueDate == null) return "no due date";
  return `due ${dueDate.slice(0, 10)}`; // dueDate: string
}
console.log("3. equality:", dueLabel(null), "|", dueLabel("2026-12-31T00:00:00Z"));

// 4. in: tells object shapes apart
function summarize(body: TaskResponse | ValidationFailure): string {
  if ("errors" in body) {
    return `invalid: ${body.errors.map((e) => e.field).join(", ")}`; // ValidationFailure
  }
  return `task ${body.title} (${body.status})`; // TaskResponse
}
const ok: TaskResponse = { id: "t1", title: "Write notes", status: "Todo", dueDate: null };
const bad: ValidationFailure = {
  message: "Validation Failed",
  traceId: "0HN-demo",
  errors: [{ field: "Title", errors: ["Title is required."] }],
};
console.log("4. in:", summarize(ok), "|", summarize(bad));

// 5. instanceof: works for classes (they exist at runtime), not interfaces
function parseDue(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}
console.log("5. instanceof:", parseDue("2026-12-31").getUTCFullYear());

// 6. Control flow: an assignment narrows a let to the assigned type
let id: string | number = "t-1";
const idType1 = typeof id; // id: string here
id = 7;
const idType2 = typeof id; // id: number here
console.log("6. assignment:", idType1, "->", idType2);

// 7. A user-defined type guard: the check you write is trusted by the compiler
function isTaskResponse(value: unknown): value is TaskResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value && typeof value.id === "string" &&
    "title" in value && typeof value.title === "string" &&
    "status" in value &&
    (value.status === "Todo" || value.status === "InProgress" || value.status === "Done")
  );
}
const fromApi: unknown = JSON.parse('{"id":"t9","title":"Deploy","status":"Done","dueDate":null}');
if (isTaskResponse(fromApi)) {
  console.log("7. type guard:", fromApi.title.toUpperCase()); // fromApi: TaskResponse
}

// 8. filter: an arrow with !== undefined infers a type predicate (TypeScript 5.5+)
const maybeIds = ["t1", undefined, "t3"];
const ids = maybeIds.filter((x) => x !== undefined); // string[]
const viaBoolean = maybeIds.filter(Boolean); // still (string | undefined)[]
console.log("8. filter:", ids.join(","), viaBoolean.length);

// 9. An assertion function: throws or narrows the rest of the scope
function assertDefined<T>(value: T, name: string): asserts value is NonNullable<T> {
  if (value === undefined || value === null) {
    throw new Error(`${name} is required`);
  }
}
function requireDueDate(task: TaskResponse): string {
  assertDefined(task.dueDate, "dueDate");
  return task.dueDate.slice(0, 4); // dueDate: string after the assertion
}
try {
  requireDueDate(ok);
} catch (err) {
  // instanceof also narrows the unknown catch variable
  console.log("9. assertion:", err instanceof Error ? err.message : String(err));
}

// 10. A lying type guard compiles, then fails at runtime
function isTaskLoose(value: unknown): value is TaskResponse {
  return typeof value === "object" && value !== null && "id" in value; // checks only id
}
const partial: unknown = { id: 5 };
if (isTaskLoose(partial)) {
  console.log("10. lying guard: title is", typeof partial.title); // the type says string
}
