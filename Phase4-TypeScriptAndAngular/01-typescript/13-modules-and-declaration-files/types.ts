// types.ts: a module that exports only types. After type stripping it is an empty module.

export type TaskStatus = "Todo" | "InProgress" | "Done";

export interface TaskItem {
  id: string;
  title: string;
  status: TaskStatus;
}
