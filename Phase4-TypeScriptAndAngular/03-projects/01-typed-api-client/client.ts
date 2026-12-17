// Typed fetch client for the Task Management API (Phase 2).
//
//   node client.ts          runs the scenario against canned responses (no server needed)
//   node client.ts --live   runs it against the real API (start the API first; see notes.md)
//
// Type-check: node learning-site/node_modules/typescript/bin/tsc --noEmit --strict --target es2022
//   --lib es2022,dom --module nodenext --allowImportingTsExtensions --erasableSyntaxOnly <this file>

import type {
  ApiError, ApiResult, AuthResponse, CreateProjectRequest, CreateTaskRequest, LoginRequest,
  ProjectResponse, RegisterRequest, TaskFilter, TaskListResponse, TaskResponse, TaskStatus, UpdateTaskRequest,
} from "./types.ts";
import { TASK_PRIORITIES, TASK_STATUSES } from "./types.ts";

// Node's globals, declared here so the file type-checks without @types/node (module-scoped, so no clash)
declare const process: { argv: string[]; env: Record<string, string | undefined>; exitCode?: number };

// =====================================================================================
// 1. Runtime decoders: check unknown JSON and return typed values (a tiny Zod)
// =====================================================================================

export type Decoder<T> = (value: unknown, path: string) => T;

export class DecodeError extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "DecodeError";
    this.path = path;
  }
}

const describe = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

export const string: Decoder<string> = (v, path) => {
  if (typeof v !== "string") throw new DecodeError(path, `expected string, got ${describe(v)}`);
  return v;
};

export const integer: Decoder<number> = (v, path) => {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new DecodeError(path, `expected integer, got ${describe(v)}`);
  return v;
};

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const guid: Decoder<string> = (v, path) => {
  const s = string(v, path);
  if (!GUID.test(s)) throw new DecodeError(path, `expected a GUID, got "${s}"`);
  return s;
};

export const isoDate: Decoder<string> = (v, path) => {
  const s = string(v, path);
  if (Number.isNaN(Date.parse(s))) throw new DecodeError(path, `expected an ISO 8601 date, got "${s}"`);
  return s;
};

export const nullable =
  <T>(decoder: Decoder<T>): Decoder<T | null> =>
  (v, path) =>
    v === null || v === undefined ? null : decoder(v, path);

export const oneOf =
  <const T extends readonly string[]>(values: T): Decoder<T[number]> =>
  (v, path) => {
    if (typeof v === "string" && (values as readonly string[]).includes(v)) return v as T[number];
    throw new DecodeError(path, `expected one of ${values.join(" | ")}, got ${JSON.stringify(v)}`);
  };

export const arrayOf =
  <T>(item: Decoder<T>): Decoder<T[]> =>
  (v, path) => {
    if (!Array.isArray(v)) throw new DecodeError(path, `expected array, got ${describe(v)}`);
    return v.map((x, i) => item(x, `${path}[${i}]`));
  };

// One decoder per property, and the mapped type makes the compiler demand every property of T
export const object =
  <T>(shape: { [K in keyof T]-?: Decoder<T[K]> }): Decoder<T> =>
  (v, path) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) {
      throw new DecodeError(path, `expected object, got ${describe(v)}`);
    }
    const source = v as Record<string, unknown>;
    const result: Partial<T> = {};
    for (const key in shape) {
      result[key] = shape[key](source[key], `${path}.${key}`);
    }
    return result as T;
  };

// A 204 No Content response has no body at all
export const noContent: Decoder<undefined> = (v, path) => {
  if (v !== undefined) throw new DecodeError(path, `expected an empty body, got ${describe(v)}`);
  return undefined;
};

// Decoders for the API's contracts. object<T> checks them against the interfaces in types.ts.
export const authResponse = object<AuthResponse>({ accessToken: string, refreshToken: string, expiredAtUtc: isoDate });

export const taskResponse = object<TaskResponse>({
  id: guid,
  projectId: nullable(guid),
  title: string,
  description: nullable(string),
  status: oneOf(TASK_STATUSES),
  priority: oneOf(TASK_PRIORITIES),
  dueDate: nullable(isoDate),
});

export const taskList = object<TaskListResponse>({
  tasks: arrayOf(taskResponse),
  page: integer,
  pageSize: integer,
  totalCount: integer,
  totalPages: integer,
});

export const projectResponse = object<ProjectResponse>({
  id: guid,
  name: string,
  description: nullable(string),
  dueDate: nullable(isoDate),
});

// =====================================================================================
// 2. Error mapping: one function that knows every failure shape the API produces
// =====================================================================================

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isFieldGroup = (v: unknown): v is { field: string; errors: string[] } =>
  isRecord(v) && typeof v.field === "string" && isStringArray(v.errors);
const stringOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // not JSON: plain text such as the 429 message, or an empty body
  }
}

// "DueDate" (FluentValidation), "$.dueDate" (System.Text.Json) and "dueDate" all become "dueDate".
// "" stays "": an object-level rule such as RuleFor(t => t) belongs to the whole form.
export function toFieldKey(name: string): string {
  const last = name.replace(/^\$\./, "").split(".").pop() ?? "";
  return last.charAt(0).toLowerCase() + last.slice(1);
}

function groupFieldErrors(entries: [string, string[]][]): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [field, messages] of entries) (result[toFieldKey(field)] ??= []).push(...messages);
  return result;
}

export function toApiError(status: number, headers: Headers, text: string): ApiError {
  if (status === 429) {
    // The API sends a non-standard Retry-After-Sec header; Retry-After is the standard one
    const seconds = Number(headers.get("Retry-After-Sec") ?? headers.get("Retry-After"));
    return { kind: "rate-limited", status, retryAfterSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 5 };
  }
  const body = parseJson(text);
  if (status === 401 && !isRecord(body)) {
    return { kind: "unauthorized", status, challenge: headers.get("WWW-Authenticate") };
  }
  if (status === 403) return { kind: "forbidden", status };

  if (isRecord(body)) {
    const errors = body.errors;
    // ValidationFilter: { message, instance, traceId, errors: [{ field, errors: [...] }] }
    if (Array.isArray(errors) && errors.length > 0 && errors.every(isFieldGroup)) {
      return {
        kind: "validation",
        status,
        message: stringOrNull(body.message) ?? "Validation failed",
        fieldErrors: groupFieldErrors(errors.map((g): [string, string[]] => [g.field, g.errors])),
        traceId: stringOrNull(body.traceId),
      };
    }
    // ValidationProblemDetails from [ApiController]: { title, status, errors: { Field: [...] }, traceId }
    if (isRecord(errors) && Object.values(errors).every(isStringArray)) {
      return {
        kind: "validation",
        status,
        message: stringOrNull(body.title) ?? "Validation failed",
        fieldErrors: groupFieldErrors(Object.entries(errors) as [string, string[]][]),
        traceId: stringOrNull(body.traceId),
      };
    }
    // ProblemDetails from GlobalExceptionMiddleware: { title, status, detail, instance, traceId }
    if (typeof body.title === "string" && typeof body.status === "number") {
      return { kind: "problem", status, title: body.title, detail: stringOrNull(body.detail), traceId: stringOrNull(body.traceId) };
    }
    // A failed Result<T> in a controller: { error: "..." }
    if (typeof body.error === "string") return { kind: "message", status, messages: [body.error] };
    // AuthController: { errors: ["..."] }
    if (isStringArray(errors)) return { kind: "message", status, messages: errors };
  }
  return { kind: "http", status, body: text };
}

// The switch must handle every kind: add a kind to ApiError and this stops compiling
export function describeError(error: ApiError): string {
  switch (error.kind) {
    case "validation":
      return `validation ${error.status}: ${Object.entries(error.fieldErrors)
        .map(([field, messages]) => `${field || "(form)"}: ${messages.join("; ")}`)
        .join(" | ")}`;
    case "problem":
      return `problem ${error.status}: ${error.title}${error.detail ? ` (${error.detail})` : ""}`;
    case "message":
      return `message ${error.status}: ${error.messages.join("; ")}`;
    case "unauthorized":
      return `unauthorized ${error.status}${error.challenge ? `: ${error.challenge}` : ""}`;
    case "forbidden":
      return `forbidden ${error.status}`;
    case "rate-limited":
      return `rate-limited ${error.status}: retry after ${error.retryAfterSeconds} s`;
    case "invalid-response":
      return `invalid-response ${error.status} at ${error.reason}`;
    case "network":
      return `network: ${error.message}`;
    case "http":
      return `http ${error.status}: ${error.body.slice(0, 80)}`;
    default: {
      const unreachable: never = error;
      return unreachable;
    }
  }
}

// =====================================================================================
// 3. The client: one generic request helper, then one small method per endpoint
// =====================================================================================

export type Transport = (url: string, init: RequestInit) => Promise<Response>;
type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";
type Query = Record<string, string | number | undefined>;

interface RequestOptions<T> {
  decode: Decoder<T>;
  body?: unknown;
  query?: Query;
  auth?: boolean; // default true: send the access token
  skipRefresh?: boolean; // used by refresh() itself
}

export interface ClientOptions {
  baseUrl: string;
  clientId: string; // sent as X-ClientId, the key the API's rate limiter partitions on
  transport?: Transport; // defaults to fetch; the canned demo swaps in a fake server
  timeoutMs?: number;
  retriesOn429?: number; // a 429 never reached the controller, so retrying is safe for any method
  onRateLimited?: (seconds: number) => void;
}

const REFRESH_MARGIN_MS = 60_000; // refresh when the access token has less than a minute left
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class TaskApiClient {
  readonly #options: Required<ClientOptions>;
  #session: AuthResponse | null = null;
  #refreshing: Promise<boolean> | null = null;

  constructor(options: ClientOptions) {
    this.#options = {
      transport: (url, init) => fetch(url, init),
      timeoutMs: 10_000,
      retriesOn429: 1,
      onRateLimited: () => {},
      ...options,
    };
  }

  get isSignedIn(): boolean {
    return this.#session !== null;
  }

  get accessTokenExpiresAt(): Date | null {
    return this.#session ? new Date(this.#session.expiredAtUtc) : null;
  }

  async request<T>(method: HttpMethod, path: string, options: RequestOptions<T>): Promise<ApiResult<T>> {
    const auth = options.auth ?? true;
    if (auth && !options.skipRefresh) await this.#refreshIfExpiring();

    const url = new URL(path, this.#options.baseUrl);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const headers = new Headers({ Accept: "application/json", "X-ClientId": this.#options.clientId });
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (auth && this.#session) headers.set("Authorization", `Bearer ${this.#session.accessToken}`);

    const body = options.body === undefined ? null : JSON.stringify(options.body);

    let response: Response;
    let text: string;
    for (let attempt = 0; ; attempt++) {
      try {
        response = await this.#options.transport(url.href, {
          method,
          headers,
          body,
          signal: AbortSignal.timeout(this.#options.timeoutMs),
        });
        text = await response.text();
      } catch (err) {
        return { ok: false, error: { kind: "network", message: err instanceof Error ? err.message : String(err) } };
      }
      if (response.status !== 429 || attempt >= this.#options.retriesOn429) break;
      const limited = toApiError(response.status, response.headers, text);
      const seconds = limited.kind === "rate-limited" ? limited.retryAfterSeconds : 5;
      this.#options.onRateLimited(seconds);
      await delay(seconds * 1000);
    }

    if (!response.ok) return { ok: false, error: toApiError(response.status, response.headers, text) };

    try {
      const json: unknown = text === "" ? undefined : JSON.parse(text);
      return { ok: true, status: response.status, value: options.decode(json, "$") };
    } catch (err) {
      return {
        ok: false,
        error: {
          kind: "invalid-response",
          status: response.status,
          path: err instanceof DecodeError ? err.path : "$",
          reason: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  // The API's refresh endpoint is [Authorize] and checks that the refresh token belongs to the
  // caller, so the client refreshes while the access token is still valid, not after a 401.
  async #refreshIfExpiring(): Promise<void> {
    const session = this.#session;
    if (!session || Date.parse(session.expiredAtUtc) - Date.now() > REFRESH_MARGIN_MS) return;
    this.#refreshing ??= this.refresh()
      .then((result) => result.ok)
      .finally(() => (this.#refreshing = null)); // concurrent callers share one refresh
    await this.#refreshing;
  }

  async #signIn(result: ApiResult<AuthResponse>): Promise<ApiResult<AuthResponse>> {
    if (result.ok) this.#session = result.value;
    return result;
  }

  // ----- api/auth -----

  async login(request: LoginRequest): Promise<ApiResult<AuthResponse>> {
    return this.#signIn(await this.request("POST", "/api/auth/login", { body: request, decode: authResponse, auth: false }));
  }

  async register(request: RegisterRequest): Promise<ApiResult<AuthResponse>> {
    return this.#signIn(await this.request("POST", "/api/auth/register", { body: request, decode: authResponse, auth: false }));
  }

  async refresh(): Promise<ApiResult<AuthResponse>> {
    if (!this.#session) return { ok: false, error: { kind: "unauthorized", status: 401, challenge: null } };
    const result = await this.request("POST", "/api/auth/refresh", {
      body: { refreshToken: this.#session.refreshToken },
      decode: authResponse,
      skipRefresh: true,
    });
    if (result.ok) this.#session = result.value; // rotation: always keep the newest pair
    else this.#session = null;
    return result;
  }

  async logout(): Promise<ApiResult<undefined>> {
    if (!this.#session) return { ok: true, status: 204, value: undefined };
    const result = await this.request("POST", "/api/auth/revoke", {
      body: { refreshToken: this.#session.refreshToken },
      decode: noContent,
    });
    this.#session = null; // forget the tokens even if the server call failed
    return result;
  }

  // ----- api/Project -----

  createProject(request: CreateProjectRequest): Promise<ApiResult<ProjectResponse>> {
    return this.request("POST", "/api/project", { body: request, decode: projectResponse });
  }

  projectTasks(projectId: string): Promise<ApiResult<TaskListResponse>> {
    return this.request("GET", `/api/project/${encodeURIComponent(projectId)}/tasks`, { decode: taskList });
  }

  // ----- api/Task -----

  listTasks(filter: TaskFilter = {}): Promise<ApiResult<TaskListResponse>> {
    return this.request("GET", "/api/task", { query: { ...filter }, decode: taskList });
  }

  getTask(id: string): Promise<ApiResult<TaskResponse>> {
    return this.request("GET", `/api/task/${encodeURIComponent(id)}`, { decode: taskResponse });
  }

  createTask(request: CreateTaskRequest): Promise<ApiResult<TaskResponse>> {
    return this.request("POST", "/api/task", { body: request, decode: taskResponse });
  }

  updateTask(id: string, changes: UpdateTaskRequest): Promise<ApiResult<TaskResponse>> {
    return this.request("PATCH", `/api/task/${encodeURIComponent(id)}/update`, { body: changes, decode: taskResponse });
  }

  setStatus(id: string, status: TaskStatus): Promise<ApiResult<TaskResponse>> {
    return this.request("PATCH", `/api/task/${encodeURIComponent(id)}/status`, { body: { status }, decode: taskResponse });
  }

  deleteTask(id: string): Promise<ApiResult<undefined>> {
    return this.request("DELETE", `/api/task/${encodeURIComponent(id)}`, { decode: noContent });
  }

  // Walks every page, like an IAsyncEnumerable<TaskResponse> in C#
  async *allTasks(filter: Omit<TaskFilter, "page"> = {}): AsyncGenerator<TaskResponse, void, undefined> {
    for (let page = 1; ; page++) {
      const result = await this.listTasks({ ...filter, page });
      if (!result.ok) throw new Error(describeError(result.error));
      yield* result.value.tasks;
      if (page >= result.value.totalPages) return;
    }
  }
}

// =====================================================================================
// 4. A fake API that answers with the real API's shapes, so the demo runs without a server
// =====================================================================================

export function createFakeApi(): Transport {
  let traceCounter = 0;
  let tokenCounter = 0;
  let idCounter = 0;
  let accessToken = "";
  let refreshToken = "";
  const projects = new Map<string, ProjectResponse>();
  const tasks: TaskResponse[] = [];
  const buckets = new Map<string, { tokens: number; refilledAt: number }>();

  const nextId = () => `00000000-0000-4000-8000-${String(++idCounter).padStart(12, "0")}`;
  const traceId = () => `0HNFAKE:${String(++traceCounter).padStart(8, "0")}`;
  const json = (status: number, body: unknown, contentType = "application/json; charset=utf-8") =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": contentType } });
  const empty = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers });
  // The real ValidationFilter puts Request.Path (a PathString) in "instance", which System.Text.Json
  // writes as an object, not a string. The client ignores "instance", so this quirk costs it nothing.
  const filterError = (path: string, field: string, message: string) =>
    json(400, {
      message: "Validation Failed",
      instance: { value: path, hasValue: true },
      traceId: traceId(),
      errors: [{ field, errors: [message] }],
    });
  const issueTokens = (): AuthResponse => {
    tokenCounter++;
    accessToken = `fake-access-${tokenCounter}`;
    refreshToken = `fake-refresh-${tokenCounter}`;
    return { accessToken, refreshToken, expiredAtUtc: new Date(Date.now() + 15 * 60_000).toISOString() };
  };
  // Token bucket per X-ClientId: 10 tokens, 10 more every 5 seconds (like the API's GlobalLimiter)
  const takeToken = (clientId: string): boolean => {
    const now = Date.now();
    const bucket = buckets.get(clientId) ?? { tokens: 10, refilledAt: now };
    if (now - bucket.refilledAt >= 5_000) Object.assign(bucket, { tokens: 10, refilledAt: now });
    buckets.set(clientId, bucket);
    if (bucket.tokens === 0) return false;
    bucket.tokens--;
    return true;
  };

  return async (href, init) => {
    const url = new URL(href);
    const method = init.method ?? "GET";
    const path = url.pathname.toLowerCase();
    const headers = new Headers(init.headers);
    const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    const field = (name: string): unknown => (isRecord(body) ? body[name] : undefined);

    if (!takeToken(headers.get("X-ClientId") || "anonymous")) {
      return new Response("Too many requests. Please try again later.", { status: 429, headers: { "Retry-After-Sec": "5" } });
    }

    if (method === "POST" && path === "/api/auth/login") {
      const email = field("email");
      if (typeof email !== "string" || email === "") {
        return json(
          400,
          {
            type: "https://tools.ietf.org/html/rfc9110#section-15.5.1",
            title: "One or more validation errors occurred.",
            status: 400,
            errors: { Email: ["The Email field is required."] },
            traceId: traceId(),
          },
          "application/problem+json; charset=utf-8",
        );
      }
      if (!email.includes("@")) return filterError(url.pathname, "Email", "Invalid email format.");
      if (field("password") !== "Passw0rd!") return json(401, { errors: ["Invalid email or password."] });
      return json(200, issueTokens());
    }

    // Everything else needs a valid bearer token, as the API's fallback policy requires
    const authorization = headers.get("Authorization");
    if (authorization !== `Bearer ${accessToken}` || accessToken === "") {
      return empty(401, { "WWW-Authenticate": authorization ? 'Bearer error="invalid_token"' : "Bearer" });
    }

    if (method === "POST" && path === "/api/auth/refresh") {
      return field("refreshToken") === refreshToken
        ? json(200, issueTokens())
        : json(401, { errors: ["Invalid refresh token."] });
    }
    if (method === "POST" && path === "/api/auth/revoke") {
      accessToken = "";
      return empty(204);
    }

    if (method === "POST" && path === "/api/project") {
      const project: ProjectResponse = {
        id: nextId(),
        name: String(field("name")),
        description: typeof field("description") === "string" ? String(field("description")) : null,
        dueDate: `${String(field("dueDate"))}T00:00:00+00:00`,
      };
      projects.set(project.id, project);
      return json(201, project);
    }

    const projectTasks = /^\/api\/project\/([^/]+)\/tasks$/.exec(path);
    if (method === "GET" && projectTasks) {
      const id = projectTasks[1] ?? "";
      if (!projects.has(id)) {
        return json(404, { title: "Bad request, Value not found", status: 404, detail: "Project not found", instance: url.pathname, traceId: traceId() });
      }
      const list = tasks.filter((t) => t.projectId === id);
      return json(200, { tasks: list, page: 0, pageSize: 0, totalCount: list.length, totalPages: 0 });
    }

    if (method === "POST" && path === "/api/task") {
      const dueDate = field("dueDate");
      if (typeof dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        return json(
          400,
          {
            type: "https://tools.ietf.org/html/rfc9110#section-15.5.1",
            title: "One or more validation errors occurred.",
            status: 400,
            errors: {
              obj: ["The obj field is required."],
              "$.dueDate": ["The JSON value could not be converted to System.DateOnly. Path: $.dueDate"],
            },
            traceId: traceId(),
          },
          "application/problem+json; charset=utf-8",
        );
      }
      const title = field("title");
      if (typeof title !== "string" || title.trim() === "") {
        return filterError(url.pathname, "Title", "Title should be provided and cannot be empty");
      }
      if (tasks.some((t) => t.title === title)) return json(409, { error: "A task with this name already exists" });
      const priority = field("priority");
      const task: TaskResponse = {
        id: nextId(),
        projectId: String(field("projectId")),
        title,
        description: String(field("description") ?? ""),
        status: "InProgress", // the API's mapping profile starts every new task InProgress
        priority: priority === "Low" || priority === "High" ? priority : "Medium",
        dueDate: `${dueDate}T00:00:00+00:00`,
      };
      tasks.unshift(task); // newest first, like the API
      return json(201, task);
    }

    if (method === "GET" && path === "/api/task") {
      const status = url.searchParams.get("status");
      const page = Number(url.searchParams.get("page") ?? 1);
      const pageSize = Number(url.searchParams.get("pageSize") ?? 10);
      const matching = tasks.filter((t) => status === null || t.status.toLowerCase() === status.toLowerCase());
      return json(200, {
        tasks: matching.slice((page - 1) * pageSize, page * pageSize),
        page,
        pageSize,
        totalCount: matching.length,
        totalPages: Math.ceil(matching.length / pageSize),
      });
    }

    const taskRoute = /^\/api\/task\/([^/]+)(?:\/(status|update))?$/.exec(path);
    if (taskRoute) {
      const [, id = "", action] = taskRoute;
      if (method === "GET" && id.endsWith("999")) {
        // Simulates a newer server that added a status this client has never heard of
        return json(200, { id, projectId: null, title: "From the future", description: null, status: "Archived", priority: "Low", dueDate: null });
      }
      const task = tasks.find((t) => t.id === id);
      if (!task) return json(404, { error: `Task with id ${id} not found` });
      if (method === "GET") return json(200, task);
      if (method === "DELETE") {
        tasks.splice(tasks.indexOf(task), 1);
        return empty(204);
      }
      if (method === "PATCH" && action === "status") {
        const status = field("status");
        if (!(TASK_STATUSES as readonly unknown[]).includes(status)) {
          return filterError(url.pathname, "Status", "Invalid status. Allowed values are: Todo, InProgress, Done");
        }
        task.status = status as TaskStatus;
        return json(200, task);
      }
    }
    return json(404, { error: `No canned response for ${method} ${url.pathname}` });
  };
}

// =====================================================================================
// 5. The scenario: the same calls in both modes
// =====================================================================================

function show<T>(label: string, result: ApiResult<T>, onSuccess: (value: T) => string): void {
  console.log(`${label.padEnd(38)} ${result.ok ? `ok ${result.status}: ${onSuccess(result.value)}` : `failed, ${describeError(result.error)}`}`);
}

function isoDay(daysFromToday: number): string {
  return new Date(Date.now() + daysFromToday * 86_400_000).toISOString().slice(0, 10);
}

async function runScenario(client: TaskApiClient, credentials: LoginRequest, live: boolean): Promise<void> {
  if (!live) {
    show("login, malformed email", await client.login({ ...credentials, email: "not-an-email" }), () => "");
    show("login, wrong password", await client.login({ ...credentials, password: "wrong" }), () => "");
  }
  let login = await client.login(credentials);
  if (live && !login.ok && login.error.kind === "message") {
    // First run against a fresh database: create the user (registration assigns the User role)
    login = await client.register({ ...credentials, firstName: "Demo", lastName: "Learner" });
  }
  const minutesLeft = () => Math.round(((client.accessTokenExpiresAt?.getTime() ?? 0) - Date.now()) / 60_000);
  show("login", login, () => `access token valid for ${minutesLeft()} min`);
  if (!login.ok) return;

  const suffix = live ? ` ${Date.now()}` : ""; // the API rejects duplicate names with 409
  const project = await client.createProject({ name: `Phase 4 notes${suffix}`, dueDate: isoDay(30) });
  show("create project", project, (p) => `"${p.name}"`);
  if (!project.ok) return;

  const draft: CreateTaskRequest = {
    title: `Write the client${suffix}`,
    description: "Typed fetch helper",
    projectId: project.value.id,
    dueDate: isoDay(7),
    priority: "High",
  };
  show("create task, empty title", await client.createTask({ ...draft, title: "" }), () => "");
  show("create task, bad date", await client.createTask({ ...draft, dueDate: "31/12/2026" }), () => "");
  const created = await client.createTask(draft);
  show("create task", created, (t) => `${t.title} [${t.status}, ${t.priority}]`);
  show("create task again", await client.createTask(draft), () => "");
  show("create second task", await client.createTask({ ...draft, title: `Test the client${suffix}`, priority: undefined }), (t) => `${t.title} [${t.priority}]`);
  if (!created.ok) return;

  show("list tasks", await client.listTasks({ pageSize: 10 }), (l) => `${l.tasks.length} of ${l.totalCount}, page ${l.page}/${l.totalPages}`);
  const titles: string[] = [];
  for await (const task of client.allTasks({ pageSize: 1 })) titles.push(task.title);
  console.log(`${"all pages (pageSize 1)".padEnd(38)} ${titles.length} tasks`);

  show("set status Done", await client.setStatus(created.value.id, "Done"), (t) => t.status);
  show("tasks of a missing project", await client.projectTasks("00000000-0000-4000-8000-0000000000fe"), () => "");
  if (!live) {
    show("contract drift", await client.getTask("00000000-0000-4000-8000-000000000999"), (t) => t.status);
  }
  show("refresh", await client.refresh(), (a) => (a.accessToken.length > 0 ? "new token pair stored" : ""));
  show("delete task", await client.deleteTask(created.value.id), () => "No Content");
  show("logout", await client.logout(), () => "refresh token revoked");
  show("list tasks after logout", await client.listTasks(), () => "");
}

async function main(): Promise<void> {
  const live = process.argv.includes("--live");
  const credentials: LoginRequest = live
    ? { email: process.env.TASK_API_EMAIL ?? "", password: process.env.TASK_API_PASSWORD ?? "" }
    : { email: "learner@example.com", password: "Passw0rd!" };
  if (live && (!credentials.email || !credentials.password)) {
    console.log("Set TASK_API_EMAIL and TASK_API_PASSWORD first (see notes.md).");
    process.exitCode = 1;
    return;
  }
  const options: ClientOptions = {
    baseUrl: process.env.TASK_API_URL ?? "http://localhost:5287",
    clientId: "typed-client-demo",
    onRateLimited: (seconds) => console.log(`${"  (429 from the rate limiter)".padEnd(38)} waiting ${seconds} s, then retrying`),
    ...(live ? {} : { transport: createFakeApi() }),
  };
  console.log(live ? `Live mode: ${options.baseUrl}` : "Canned mode: a fake API answers with the real API's shapes");
  await runScenario(new TaskApiClient(options), credentials, live);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
