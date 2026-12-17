// Wire contracts of the Task Management API (Phase 2), written by hand from its C# DTOs.
// Every name is camelCase because ASP.NET Core serializes with System.Text.Json's web defaults.
// Types only describe the JSON; client.ts checks at runtime that the JSON really has this shape.

// ---------- Enums: the API sends their names as strings ----------

// C#: enum TaskItemStatus { Todo, InProgress, Done } (Src/Domain/Enums/Enums.cs)
export const TASK_STATUSES = ["Todo", "InProgress", "Done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number]; // "Todo" | "InProgress" | "Done"

// C#: enum TaskPriority { Low, Medium, High }
export const TASK_PRIORITIES = ["Low", "Medium", "High"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

// ---------- Responses ----------

// C#: record AuthResponse(string AccessToken, string RefreshToken, DateTimeOffset ExpiredAtUtc)
export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  expiredAtUtc: string; // ISO 8601 with offset, e.g. "2026-12-17T10:15:00.123+00:00"
}

// C#: class TaskResponse (every property is nullable there; the decoder decides what we accept)
export interface TaskResponse {
  id: string;
  projectId: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
}

// C#: class TaskListResponse, returned by GET api/Task (filtered, paged, newest first)
export interface TaskListResponse {
  tasks: TaskResponse[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

// C#: class ProjectResponse
export interface ProjectResponse {
  id: string;
  name: string;
  description: string | null;
  dueDate: string | null;
}

// ---------- Requests ----------

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest extends LoginRequest {
  firstName: string;
  lastName: string;
}

export interface CreateProjectRequest {
  name: string;
  description?: string;
  dueDate: string; // DateOnly on the server: "yyyy-MM-dd"
}

export interface CreateTaskRequest {
  title: string;
  description: string;
  projectId: string;
  dueDate: string; // DateOnly: "yyyy-MM-dd"
  priority?: TaskPriority; // the server defaults to "Medium"
}

// PATCH api/Task/{id}/Update: send only what changes
export interface UpdateTaskRequest {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string; // DateTimeOffset on the server
}

// Query string of GET api/Task
export interface TaskFilter {
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string;
  page?: number; // server default 1
  pageSize?: number; // server default 10
}

// ---------- Errors: every failure shape the API can produce ----------

export type ApiError =
  // 400 from ValidationFilter (FluentValidation) or from [ApiController] model binding
  | { kind: "validation"; status: number; message: string; fieldErrors: Record<string, string[]>; traceId: string | null }
  // ProblemDetails written by GlobalExceptionMiddleware
  | { kind: "problem"; status: number; title: string; detail: string | null; traceId: string | null }
  // { error: "..." } from a failed Result<T>, or { errors: ["..."] } from AuthController
  | { kind: "message"; status: number; messages: string[] }
  // 401 with an empty body: missing, invalid or expired access token
  | { kind: "unauthorized"; status: number; challenge: string | null }
  | { kind: "forbidden"; status: number }
  // 429 from the token-bucket rate limiter
  | { kind: "rate-limited"; status: number; retryAfterSeconds: number }
  // 2xx, but the JSON did not match the contract
  | { kind: "invalid-response"; status: number; path: string; reason: string }
  // the request never got a response (server down, DNS, timeout)
  | { kind: "network"; message: string }
  // anything else
  | { kind: "http"; status: number; body: string };

// Mirrors the API's own Result<T>: expected failures are data, not exceptions
export type ApiResult<T> = { ok: true; status: number; value: T } | { ok: false; error: ApiError };
