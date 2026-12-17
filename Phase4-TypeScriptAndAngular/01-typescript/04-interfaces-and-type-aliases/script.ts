// Topic 04 demo: object types with interfaces and type aliases.
// Run:        node script.ts
// Type-check: tsc --noEmit --strict --target es2022 --lib es2022,dom --module nodenext script.ts

export {}; // makes this file a module, so its names don't clash with browser globals

// 1. An object shape. Modelled on the JSON the Task API returns for a TaskResponse (camelCase names).
interface TaskResponse {
  id: string | null;
  projectId: string | null;
  title: string | null;
  description: string | null;
  status: string | null;
  priority: string | null;
  dueDate: string | null;
}

const task: TaskResponse = {
  id: "00000000-0000-0000-0000-000000000001",
  projectId: null,
  title: "Write notes",
  description: null,
  status: "InProgress",
  priority: "High",
  dueDate: "2026-03-01T00:00:00+00:00",
};

// An inline object type: fine for a one-off parameter.
function label(t: { title: string | null; status: string | null }): string {
  return `${t.title ?? "(untitled)"} [${t.status ?? "?"}]`;
}
console.log("1. shape:", label(task));

// 2. Optional properties (may be missing) vs nullable ones (present, but may be null).
interface TaskFilter {
  status?: string;
  priority?: string;
  page?: number;
  pageSize?: number;
}

function toQuery(filter: TaskFilter): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params.toString();
}
console.log("2. optional:", toQuery({ status: "Todo", page: 2 }));
console.log("   JSON keeps null, drops undefined:", JSON.stringify({ description: null, status: undefined }));

// 3. readonly is checked by the compiler only.
interface Point {
  readonly x: number;
  readonly y: number;
}
interface MutablePoint {
  x: number;
  y: number;
}
const origin: Point = { x: 0, y: 0 };
// @ts-expect-error -- Cannot assign to 'x' because it is a read-only property.
origin.x = 5;
console.log("3. readonly after a write:", origin);

const alias: MutablePoint = origin; // allowed: readonly is not compared on assignment
alias.y = 7;
console.log("   changed through a mutable alias:", origin);

const frozen: Point = Object.freeze({ x: 1, y: 2 });
try {
  (frozen as MutablePoint).x = 9;
} catch (err) {
  console.log("   Object.freeze at runtime:", (err as Error).message);
}

// 4. Index signatures: objects used as dictionaries.
interface CountByStatus {
  [status: string]: number;
}
const counts: CountByStatus = {};
for (const t of [task, { ...task, status: "Done" }, { ...task, status: "Done" }]) {
  const key = t.status ?? "Unknown";
  counts[key] = (counts[key] ?? 0) + 1;
}
const todo = counts["Todo"]; // typed number, but the key is missing
console.log("4. index signature:", counts, "| counts.Todo:", todo);

// 5. Extending: interface extends, or an intersection of type aliases.
interface Entity {
  id: string;
}
interface Project extends Entity {
  name: string;
}
type TaskComment = Entity & { text: string };

const project: Project = { id: "p-1", name: "Docs" };
const comment: TaskComment = { id: "c-1", text: "Looks good" };
console.log("5. extends:", project, "| intersection:", comment);

// 6. Declaration merging: two interface declarations with the same name become one.
interface AppSettings {
  apiUrl: string;
}
interface AppSettings {
  retryCount: number;
}
const settings: AppSettings = { apiUrl: "https://localhost:7060", retryCount: 3 };
console.log("6. merged interface:", settings);

// 7. Structural typing: anything with the right shape fits. No "implements" needed.
interface HasId {
  id: string | null;
}
function idOf(item: HasId): string {
  return item.id ?? "(none)";
}
class UserAccount {
  id: string;
  userName: string;
  constructor(id: string, userName: string) {
    this.id = id;
    this.userName = userName;
  }
}
console.log("7. structural:", idOf(task), "|", idOf(project), "|", idOf(new UserAccount("u-1", "asha")));

// 8. Excess property checks apply only to fresh object literals.
interface CreateTaskRequest {
  title: string;
  description?: string;
  projectId?: string;
  dueDate: string;
  priority?: string;
}

const checked: CreateTaskRequest = {
  title: "Deploy",
  dueDate: "2026-03-01",
  // @ts-expect-error -- Object literal may only specify known properties, but 'priorty' does not exist in type 'CreateTaskRequest'. Did you mean to write 'priority'?
  priorty: "High",
};

const draft = { title: "Deploy", dueDate: "2026-03-01", priorty: "High" };
const request: CreateTaskRequest = draft; // no error: draft is not a fresh literal
console.log("8. typo sent to the API:", JSON.stringify(request), "| priority:", request.priority);
console.log("   checked literal still has it at runtime:", JSON.stringify(checked));
