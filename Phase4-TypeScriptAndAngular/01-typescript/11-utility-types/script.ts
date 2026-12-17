// Topic 11: Utility types
// Run: node script.ts   (Node 24 strips the types and runs the JavaScript that is left)
// Check: tsc --noEmit --strict --target es2022 --lib es2022,dom --module nodenext script.ts

export {}; // makes this file a module, so its names do not clash with DOM globals

// ---------------------------------------------------------------------------
// The entity: one source of truth, shaped like the Task API's Tasks entity
// ---------------------------------------------------------------------------
type TaskStatus = "Todo" | "InProgress" | "Done";
type TaskPriority = "Low" | "Medium" | "High";

interface TaskItem {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string; // ISO date string, as it arrives in JSON
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 1. DTO variants derived from the entity
// ---------------------------------------------------------------------------
type ServerManaged = "id" | "createdAt" | "updatedAt";

type CreateTaskDto = Omit<TaskItem, ServerManaged | "status">; // POST: a new task always starts as Todo
type UpdateTaskDto = Omit<TaskItem, ServerManaged>; // PUT: replace every editable field
type PatchTaskDto = Partial<UpdateTaskDto>; // PATCH: send only what changed
type TaskSummary = Pick<TaskItem, "id" | "title" | "status">; // list rows
type TaskResponse = Readonly<TaskItem>; // what the client receives and must not mutate

const create: CreateTaskDto = {
  projectId: "p-1",
  title: "Write the utility types note",
  description: "Partial, Pick, Omit and friends",
  priority: "High",
  dueDate: "2026-12-31",
};

// @ts-expect-error Object literal may only specify known properties, and 'id' does not exist in type 'CreateTaskDto'.
const createWithId: CreateTaskDto = { ...create, id: "client-made-up-id" };
void createWithId;

let nextId = 1;
const store = new Map<string, TaskItem>();

function createTask(dto: CreateTaskDto): TaskResponse {
  const now = "2026-12-17T10:00:00Z";
  const task: TaskItem = { ...dto, id: String(nextId++), status: "Todo", createdAt: now, updatedAt: now };
  store.set(task.id, task);
  return task;
}

function patchTask(id: string, patch: PatchTaskDto): TaskResponse {
  const existing = store.get(id);
  if (!existing) throw new Error(`Task ${id} not found`);
  const updated: TaskItem = { ...existing, ...patch, updatedAt: "2026-12-17T11:00:00Z" };
  store.set(id, updated);
  return updated;
}

const created = createTask(create);
console.log("1. created:", created.id, created.status, created.title);
// → 1. created: 1 Todo Write the utility types note

const patched = patchTask(created.id, { status: "InProgress" });
console.log("1. patched:", patched.status, "| title kept:", patched.title);
// → 1. patched: InProgress | title kept: Write the utility types note

// @ts-expect-error Cannot assign to 'title' because it is a read-only property.
patched.title = "changed on the client";
console.log("1. Readonly is compile-time only:", patched.title);
// → 1. Readonly is compile-time only: changed on the client

// The trap: an explicit undefined in a Partial overwrites the stored value when spread.
const fromForm: PatchTaskDto = { title: "New title", description: undefined };
const afterTrap = patchTask(created.id, fromForm);
console.log("1. description after spreading undefined:", afterTrap.description);
// → 1. description after spreading undefined: undefined

const summary: TaskSummary = { id: afterTrap.id, title: afterTrap.title, status: afterTrap.status };
console.log("1. summary keys:", Object.keys(summary).join(", "));
// → 1. summary keys: id, title, status

// ---------------------------------------------------------------------------
// 2. Required: options with defaults
// ---------------------------------------------------------------------------
interface ClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  retries?: number;
}

const defaults: Required<ClientOptions> = { baseUrl: "https://localhost:7060", timeoutMs: 10_000, retries: 2 };

function resolveOptions(options: ClientOptions): Required<ClientOptions> {
  return { ...defaults, ...options };
}

console.log("2. resolved:", resolveOptions({ retries: 0 }));
// → 2. resolved: { baseUrl: 'https://localhost:7060', timeoutMs: 10000, retries: 0 }

// ---------------------------------------------------------------------------
// 3. Record: exhaustive lookups and dictionaries
// ---------------------------------------------------------------------------
const statusLabels: Record<TaskStatus, string> = {
  Todo: "To do",
  InProgress: "In progress",
  Done: "Done",
};

// @ts-expect-error Property 'Done' is missing in type '{ Todo: string; InProgress: string; }' but required in type 'Record<TaskStatus, string>'.
const incompleteLabels: Record<TaskStatus, string> = { Todo: "To do", InProgress: "In progress" };
void incompleteLabels;

console.log("3. label:", statusLabels[patched.status]);
// → 3. label: In progress

// The shape of ASP.NET Core's ValidationProblemDetails.errors: field name -> messages
const errors: Record<string, string[]> = { Title: ["'Title' must not be empty."] };
console.log("3. errors for Title:", errors["Title"]);
// → 3. errors for Title: [ "'Title' must not be empty." ]

// ---------------------------------------------------------------------------
// 4. Exclude, Extract, NonNullable: they filter union members
// ---------------------------------------------------------------------------
type OpenStatus = Exclude<TaskStatus, "Done">; // "Todo" | "InProgress"

type TaskEvent =
  | { type: "created"; task: TaskItem }
  | { type: "statusChanged"; id: string; status: TaskStatus }
  | { type: "deleted"; id: string };

type DeletedEvent = Extract<TaskEvent, { type: "deleted" }>; // { type: "deleted"; id: string }

const open: OpenStatus[] = ["Todo", "InProgress"];
const deleted: DeletedEvent = { type: "deleted", id: "1" };
console.log("4. open statuses:", open.join(" | "), "| deleted event:", deleted);
// → 4. open statuses: Todo | InProgress | deleted event: { type: 'deleted', id: '1' }

type MaybeAssignee = string | null | undefined;
type Assignee = NonNullable<MaybeAssignee>; // string

const fromApi: MaybeAssignee[] = ["ann", null, "raj", undefined];
const assignees: Assignee[] = fromApi.filter((a) => a != null); // TS 5.5+ infers the type guard
console.log("4. assignees:", assignees);
// → 4. assignees: [ 'ann', 'raj' ]

// ---------------------------------------------------------------------------
// 5. ReturnType, Parameters, Awaited: types taken from functions
// ---------------------------------------------------------------------------
function createTaskStore() {
  const tasks: TaskItem[] = [];
  return {
    add(task: TaskItem): number {
      return tasks.push(task);
    },
    count: () => tasks.length,
  };
}

type TaskStore = ReturnType<typeof createTaskStore>; // { add(task: TaskItem): number; count: () => number }

// @ts-expect-error 'createTaskStore' refers to a value, but is being used as a type here. Did you mean 'typeof createTaskStore'?
type WrongStore = ReturnType<createTaskStore>;

function searchTasks(term: string, page = 1, pageSize = 10): string {
  return `GET api/Task?search=${term}&page=${page}&pageSize=${pageSize}`;
}

type SearchArgs = Parameters<typeof searchTasks>; // [term: string, page?: number, pageSize?: number]

// A wrapper that accepts exactly the wrapped function's arguments
function logged(...args: SearchArgs): string {
  const url = searchTasks(...args);
  console.log("5. calling", url);
  return url;
}

const storeInstance: TaskStore = createTaskStore();
storeInstance.add({ ...created });
logged("notes", 2);
// → 5. calling GET api/Task?search=notes&page=2&pageSize=10
console.log("5. store count:", storeInstance.count());
// → 5. store count: 1

async function loadTask(id: string): Promise<TaskSummary> {
  return { id, title: "Loaded", status: "Done" };
}

type Loaded = Awaited<ReturnType<typeof loadTask>>; // TaskSummary, not Promise<TaskSummary>

// ---------------------------------------------------------------------------
// 6. Writing them yourself (the mechanics are Topic 12)
// ---------------------------------------------------------------------------
type MyPartial<T> = { [K in keyof T]?: T[K] };
type MyReadonly<T> = { readonly [K in keyof T]: T[K] };
type MyPick<T, K extends keyof T> = { [P in K]: T[P] };
type MyExclude<T, U> = T extends U ? never : T;
type MyOmit<T, K extends keyof T> = MyPick<T, MyExclude<keyof T, K>>; // stricter than Omit: K must be a key
type MyRecord<K extends PropertyKey, V> = { [P in K]: V };
type MyReturnType<F> = F extends (...args: never[]) => infer R ? R : never;

const myPatch: MyPartial<UpdateTaskDto> = { priority: "Low" };
const myCreate: MyOmit<TaskItem, ServerManaged | "status"> = create;
const myLabels: MyRecord<TaskStatus, string> = statusLabels;
const myResponse: MyReadonly<MyPick<TaskItem, "id">> = { id: "9" };
const count: MyReturnType<TaskStore["count"]> = storeInstance.count();

// @ts-expect-error Type '"createdat"' does not satisfy the constraint 'keyof TaskItem'.
type MyTypo = MyOmit<TaskItem, "createdat">;

console.log("6. hand-written:", myPatch, myCreate.title, myLabels.Done, myResponse.id, count);
// → 6. hand-written: { priority: 'Low' } Write the utility types note Done 9 1

// Top-level await would make tsc (module nodenext, no package.json) report TS1309, so use then().
loadTask("7").then((loaded: Loaded) => {
  console.log("7. loaded:", loaded);
  // → 7. loaded: { id: '7', title: 'Loaded', status: 'Done' }
});
