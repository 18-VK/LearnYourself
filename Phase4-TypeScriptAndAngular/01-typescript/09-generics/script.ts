// Generics demo. Run with Node 24: node script.ts
// Shapes follow the Phase 2 Task API: paged task lists and the C# Result<T> type.
export {};

interface TaskResponse {
  id: string;
  title: string;
  priority: "Low" | "Medium" | "High";
}

const tasks: TaskResponse[] = [
  { id: "t1", title: "Write notes", priority: "Medium" },
  { id: "t2", title: "Fix login", priority: "High" },
  { id: "t3", title: "Tidy CSS", priority: "Low" },
];

// 1. A generic function: T is inferred from the argument
function first<T>(items: T[]): T | undefined {
  return items[0];
}
const firstTask = first(tasks); // T = TaskResponse
const firstNumber = first<number>([10, 20]); // T given explicitly
console.log("1. generic function:", firstTask?.title, firstNumber);

// 2. Generic interfaces: one shape, many payloads
interface PagedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}
interface ApiResult<T, E = string> { // E has a default type argument
  isSuccess: boolean;
  value?: T;
  error?: E;
  statusCode: number;
}
const page: PagedResult<TaskResponse> = { items: tasks, page: 1, pageSize: 10, totalCount: 3 };
const notFound: ApiResult<TaskResponse> = { isSuccess: false, error: "Task not found", statusCode: 404 };
console.log("2. generic interfaces:", page.items.length, notFound.statusCode, notFound.error);

// 3. A constraint: T must have a length property
function longest<T extends { length: number }>(a: T, b: T): T {
  return a.length >= b.length ? a : b;
}
// @ts-expect-error Argument of type 'number' is not assignable to parameter of type '{ length: number; }'.
longest(10, 20);
console.log("3. constraint:", longest("abc", "de"), longest([1, 2], [3, 4, 5]));

// 4. keyof constraints: the key must exist on T, and the result type follows the key
function getProperty<T, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key];
}
function sortBy<T>(items: readonly T[], key: keyof T): T[] {
  return [...items].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
}
const title = getProperty(tasks[1]!, "title"); // string
// @ts-expect-error Argument of type '"owner"' is not assignable to parameter of type 'keyof TaskResponse'.
getProperty(tasks[1]!, "owner");
console.log("4. keyof:", title, sortBy(tasks, "title").map((t) => t.id));

// 5. A generic class with a constraint
class InMemoryRepository<T extends { id: string }> {
  #items = new Map<string, T>();
  add(item: T): void {
    this.#items.set(item.id, item);
  }
  get(id: string): T | undefined {
    return this.#items.get(id);
  }
  get count(): number {
    return this.#items.size;
  }
}
const repo = new InMemoryRepository<TaskResponse>();
tasks.forEach((t) => repo.add(t));
console.log("5. generic class:", repo.count, repo.get("t2")?.priority);

// 6. Inference picks a union unless you block it with NoInfer (TypeScript 5.4+)
function pickLoose<T extends string>(options: T[], initial: T): T {
  return options.includes(initial) ? initial : options[0]!;
}
function pickStrict<T extends string>(options: T[], initial: NoInfer<T>): T {
  return initial;
}
const loose = pickLoose(["Low", "Medium", "High"], "Urgent"); // compiles: T became "Low" | ... | "Urgent"
// @ts-expect-error Argument of type '"Urgent"' is not assignable to parameter of type '"Low" | "Medium" | "High"'.
pickStrict(["Low", "Medium", "High"], "Urgent");
console.log("6. inference:", loose);

// 7. Types are erased: no new T(), no typeof(T). Pass the runtime piece in.
function create<T>(ctor: new () => T): T {
  return new ctor();
}
class TaskDraft {
  title = "New task";
  priority: TaskResponse["priority"] = "Medium";
}
const draft = create(TaskDraft); // T = TaskDraft
console.log("7. constructor parameter:", draft.title, draft instanceof TaskDraft);

// 8. A type argument on a parse function is only a claim
function parseUnchecked<T>(json: string): T {
  return JSON.parse(json); // JSON.parse returns any, so this compiles
}
function parseChecked<T>(json: string, validate: (raw: unknown) => raw is T): T {
  const raw: unknown = JSON.parse(json);
  if (!validate(raw)) throw new Error("Unexpected response shape");
  return raw;
}
const isTask = (raw: unknown): raw is TaskResponse =>
  typeof raw === "object" && raw !== null && "id" in raw && typeof raw.id === "string" && "title" in raw;

const lie = parseUnchecked<TaskResponse>('{"id": 5}');
console.log("8. unchecked:", typeof lie.id, "(the type says string)");
try {
  parseChecked('{"id": 5}', isTask);
} catch (err) {
  console.log("   checked:", err instanceof Error ? err.message : err);
}
