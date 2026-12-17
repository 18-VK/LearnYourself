// Type operators demo. Run with Node 24: node script.ts
// keyof, typeof and indexed access types are erased, so the demo prints the runtime
// values that the derived types describe. Role names are the Task API's seeded roles.
export {};

interface TaskResponse {
  id: string;
  title: string;
  status: "Todo" | "InProgress" | "Done";
  dueDate: string | null;
  tags: string[];
}

const tasks: TaskResponse[] = [
  { id: "t1", title: "Write notes", status: "Todo", dueDate: null, tags: ["docs"] },
  { id: "t2", title: "Fix login", status: "Done", dueDate: "2026-12-31", tags: ["auth", "bug"] },
];

// 1. keyof: the union of property names
type TaskKey = keyof TaskResponse; // "id" | "title" | "status" | "dueDate" | "tags"
function pluck<K extends TaskKey>(items: TaskResponse[], key: K): TaskResponse[K][] {
  return items.map((item) => item[key]);
}
// @ts-expect-error Argument of type '"owner"' is not assignable to parameter of type 'keyof TaskResponse'.
pluck(tasks, "owner");
console.log("1. keyof:", pluck(tasks, "title"), pluck(tasks, "dueDate"));

// 2. typeof in a type position: the type of a value
const appConfig = {
  apiUrl: "https://localhost:7060",
  retries: 3,
  features: { darkMode: true },
};
type AppConfig = typeof appConfig; // { apiUrl: string; retries: number; features: { darkMode: boolean } }
const testConfig: AppConfig = { apiUrl: "http://localhost:5287", retries: 0, features: { darkMode: false } };
console.log("2. typeof:", typeof appConfig, "(the JavaScript operator)", testConfig.apiUrl);

// 3. keyof typeof: the keys of an object value
type ConfigKey = keyof typeof appConfig; // "apiUrl" | "retries" | "features"
function readSetting<K extends ConfigKey>(key: K): AppConfig[K] {
  return appConfig[key];
}
console.log("3. keyof typeof:", readSetting("retries"), readSetting("features"));

// 4. Indexed access types: look up a property's type by name
type Status = TaskResponse["status"]; // "Todo" | "InProgress" | "Done"
type Tag = TaskResponse["tags"][number]; // string
const ROLES = ["Admin", "User", "Moderator"] as const;
type Role = (typeof ROLES)[number]; // "Admin" | "User" | "Moderator"
// @ts-expect-error Type '"Guest"' is not assignable to type '"Admin" | "User" | "Moderator"'.
const guest: Role = "Guest";
const next: Status = "InProgress";
const firstTag: Tag = tasks[1]!.tags[0]!;
console.log("4. indexed access:", next, firstTag, ROLES.includes("Moderator"));

// 5. satisfies vs a type annotation vs as
interface RouteInfo {
  path: string;
  title: string;
  roles?: Role[];
}

// Annotation: the variable's type IS Record<string, RouteInfo>. The keys are forgotten.
const annotated: Record<string, RouteInfo> = {
  tasks: { path: "/tasks", title: "Tasks" },
};
console.log("5a. annotation: annotated.taks is", annotated.taks); // compiles, undefined at runtime

// satisfies: checked against the type, but the variable keeps its own, more precise type.
const routes = {
  tasks: { path: "/tasks", title: "Tasks" },
  admin: { path: "/admin", title: "Admin", roles: ["Admin"] },
} satisfies Record<string, RouteInfo>;
// Error: Property 'taks' does not exist on type '{ tasks: { path: string; title: string; };
//   admin: { path: string; title: string; roles: "Admin"[]; }; }'. Did you mean 'tasks'?
// @ts-expect-error the error quoted above
routes.taks;
console.log("5b. satisfies:", Object.keys(routes), routes.admin.roles.length);

// as: an assertion. No excess-property check, and a missing property is not reported.
const asserted = { path: "/projects" } as RouteInfo;
console.log("5c. as: title is", asserted.title); // the type says string

// 6. as const satisfies: literal, readonly values that are still checked
const API_ROUTES = {
  login: "api/auth/login",
  refresh: "api/auth/refresh",
  tasks: "api/tasks",
} as const satisfies Record<string, `api/${string}`>;
type ApiRoute = (typeof API_ROUTES)[keyof typeof API_ROUTES];
const route: ApiRoute = API_ROUTES.refresh;
console.log("6. as const satisfies:", route);
