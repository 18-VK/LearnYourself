// Topic 05 demo: unions, intersections and literal types.
// Run:        node script.ts
// Type-check: tsc --noEmit --strict --target es2022 --lib es2022,dom --module nodenext script.ts

export {}; // makes this file a module, so its names don't clash with browser globals

// 1. A union: the value is one of several types. Only what all members share is usable directly.
type TaskKey = string | number;
function formatKey(key: TaskKey): string {
  return typeof key === "number" ? `#${key}` : key.toUpperCase();
}
console.log("1. union:", formatKey(42), "|", formatKey("abc-1"));

// String literal union types, used from section 2 on (section 3 explains them). They match the Task API's
// TaskItemStatus and TaskPriority enums, which the API sends as strings.
const TASK_STATUSES = ["Todo", "InProgress", "Done"] as const;
type TaskStatus = (typeof TASK_STATUSES)[number]; // "Todo" | "InProgress" | "Done"
type TaskPriority = "Low" | "Medium" | "High";

// 2. An intersection: the value has all the members of several types at once.
interface TaskItem {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
}
type Audited = { createdAt: string; createdBy: string };
type AuditedTask = TaskItem & Audited;

const audited: AuditedTask = {
  id: "t-1",
  title: "Write notes",
  status: "Todo",
  priority: "High",
  createdAt: "2026-03-01",
  createdBy: "asha",
};
console.log("2. intersection:", Object.keys(audited).join(", "));

// 3. Literal unions reject anything else at compile time; data from outside needs a runtime check.
// @ts-expect-error -- Type '"Complete"' is not assignable to type '"Todo" | "InProgress" | "Done"'.
const typo: TaskStatus = "Complete";

function isTaskStatus(value: string): value is TaskStatus {
  return (TASK_STATUSES as readonly string[]).includes(value);
}
console.log("3. literal union: Done ->", isTaskStatus("Done"), "| Complete ->", isTaskStatus(typo));

// 4. A discriminated union: every member has a literal "status" property that tells them apart.
type TasksState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; tasks: TaskItem[] }
  | { status: "error"; message: string };

function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}

function render(state: TasksState): string {
  switch (state.status) {
    case "idle":
      return "Nothing loaded yet";
    case "loading":
      return "Loading...";
    case "success":
      return `${state.tasks.length} task(s)`; // state.tasks exists only in this branch
    case "error":
      return `Failed: ${state.message}`;
    default:
      return assertNever(state); // state is never here; adding a member without a case is a compile error
  }
}

const states: TasksState[] = [
  { status: "idle" },
  { status: "loading" },
  { status: "success", tasks: [audited] },
  { status: "error", message: "HTTP 500" },
];
console.log("4. discriminated union:", states.map(render).join(" | "));

// 5. The runtime half of exhaustiveness: JSON can contain a value the type does not list.
const fromApi = JSON.parse('{ "status": "cancelled" }') as TasksState;
try {
  render(fromApi);
} catch (err) {
  console.log("5. assertNever at runtime:", (err as Error).message);
}

// 6. A Record keyed by the union is an exhaustive lookup table.
const statusLabels: Record<TaskStatus, string> = {
  Todo: "To do",
  InProgress: "In progress",
  Done: "Done",
};
console.log("6. lookup table:", TASK_STATUSES.map((s) => statusLabels[s]).join(", "));

// 7. A result union: success or failure as data, like the Task API's Result<T>.
type SaveResult =
  | { ok: true; task: TaskItem }
  | { ok: false; statusCode: 400 | 404 | 409; error: string };

function describeSave(result: SaveResult): string {
  if (result.ok) return `saved ${result.task.id}`; // result.task exists only when ok is true
  return `HTTP ${result.statusCode}: ${result.error}`;
}
console.log(
  "7. result union:",
  describeSave({ ok: true, task: audited }),
  "|",
  describeSave({ ok: false, statusCode: 409, error: "Title already exists" }),
);
