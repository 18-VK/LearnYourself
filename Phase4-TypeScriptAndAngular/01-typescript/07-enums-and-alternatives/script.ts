// Enums and their alternatives demo.
// Enums are not erasable syntax, so plain `node script.ts` fails with
// ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX. Run: node --experimental-transform-types script.ts
// The values follow the Phase 2 Task API: TaskPriority (Low, Medium, High) and
// TaskItemStatus (Todo, InProgress, Done), sent in JSON as strings such as "InProgress".
export {};

// 1. Numeric enum: members count up from 0, and there is a reverse mapping
enum Priority {
  Low,
  Medium,
  High,
}
console.log("1. numeric:", Priority.High, Priority[2], Object.keys(Priority));

// 2. String enum: every member needs a value, and there is no reverse mapping
enum TaskStatus {
  Todo = "Todo",
  InProgress = "InProgress",
  Done = "Done",
}
console.log("2. string:", TaskStatus.InProgress, Object.values(TaskStatus));

// 3. String enums are nominal: the same string from the API is not accepted
// @ts-expect-error Type '"Done"' is not assignable to type 'TaskStatus'.
const fromJson: TaskStatus = "Done";
const converted = "Done" as TaskStatus; // compiles, and checks nothing
console.log("3. nominal:", fromJson === TaskStatus.Done, converted);

// 4. Numeric enums accept any number value (only literal out-of-range numbers are rejected)
const level: number = 42;
const p: Priority = level; // compiles
// @ts-expect-error Type '7' is not assignable to type 'Priority'.
const q: Priority = 7;
console.log("4. any number:", p, Priority[p], q);

// 5. Bit flags: the one job numeric enums are still good at
enum Permission {
  None = 0,
  Read = 1 << 0,
  Write = 1 << 1,
  Delete = 1 << 2,
  ReadWrite = Read | Write,
}
const granted = Permission.ReadWrite;
console.log("5. flags:", granted, (granted & Permission.Write) !== 0, (granted & Permission.Delete) !== 0);

// 6. const enum: uses are replaced by the value when tsc compiles the file
const enum PageSize {
  Small = 10,
  Large = 50,
}
console.log("6. const enum:", PageSize.Large);

// 7. Alternative: a string literal union plus an `as const` array for runtime checks
const TASK_STATUSES = ["Todo", "InProgress", "Done"] as const;
type TaskStatusName = (typeof TASK_STATUSES)[number]; // "Todo" | "InProgress" | "Done"

function isTaskStatus(value: string): value is TaskStatusName {
  return (TASK_STATUSES as readonly string[]).includes(value);
}
const plain: TaskStatusName = "Done"; // a plain string literal is accepted
console.log("7. union:", plain, isTaskStatus("InProgress"), isTaskStatus("Blocked"));

// 8. Alternative: an `as const` object gives named members and a union type
const TaskPriority = {
  Low: "Low",
  Medium: "Medium",
  High: "High",
} as const;
type TaskPriority = (typeof TaskPriority)[keyof typeof TaskPriority]; // "Low" | "Medium" | "High"

function label(priority: TaskPriority): string {
  return priority === TaskPriority.High ? "urgent" : "normal";
}
console.log("8. as const object:", label(TaskPriority.High), label("Low"), Object.keys(TaskPriority));
