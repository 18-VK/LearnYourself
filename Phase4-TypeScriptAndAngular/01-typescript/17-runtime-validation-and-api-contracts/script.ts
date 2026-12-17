// Topic 17: why types cannot check JSON, and how a schema does.
// Real projects use Zod or Valibot (see notes.md). This file builds a tiny schema library in the same style,
// so it runs with plain `node script.ts` and shows how a schema can be both a runtime check and a type.

// ---------------------------------------------------------------------------
// 1. A type annotation on JSON is a promise nobody checks
// ---------------------------------------------------------------------------
type TaskStatus = 'Todo' | 'InProgress' | 'Done';
interface TaskResponseByHand {
  id: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
}

// What the server actually sent: a renamed field, a null and a number where a string was expected.
const body = '{"id":"3f2b8c1e-5d4a-4b6e-9c7d-1a2b3c4d5e6f","name":"Write notes","status":2,"dueDate":null}';

console.log('1. A cast does not check anything');
const cast = JSON.parse(body) as TaskResponseByHand; // compiles: JSON.parse returns any
console.log('  typeof title:', typeof cast.title, '| typeof status:', typeof cast.status);
try {
  console.log(cast.title.toUpperCase());
} catch (error) {
  console.log('  crash far from the cause:', (error as Error).message);
}

// ---------------------------------------------------------------------------
// 2. A tiny schema library: every schema checks a value AND carries its type
// ---------------------------------------------------------------------------
type Issue = { path: string; message: string };
type Result<T> = { success: true; data: T } | { success: false; issues: Issue[] };

interface Schema<T> {
  safeParse(value: unknown, path?: string): Result<T>;
}

// Read the type out of a schema, like z.infer<typeof X> or v.InferOutput<typeof X>.
type Infer<S> = S extends Schema<infer T> ? T : never;

const ok = <T>(data: T): Result<T> => ({ success: true, data });
const fail = (path: string, message: string): Result<never> => ({ success: false, issues: [{ path, message }] });
const describe = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

const s = {
  string: (): Schema<string> => ({
    safeParse: (v, path = '$') => (typeof v === 'string' ? ok(v) : fail(path, `expected string, received ${describe(v)}`)),
  }),
  integer: (): Schema<number> => ({
    safeParse: (v, path = '$') => (Number.isInteger(v) ? ok(v as number) : fail(path, `expected integer, received ${describe(v)}`)),
  }),
  oneOf: <const T extends readonly string[]>(values: T): Schema<T[number]> => ({
    safeParse: (v, path = '$') =>
      values.includes(v as string) ? ok(v as T[number]) : fail(path, `expected one of ${values.join('|')}, received ${JSON.stringify(v)}`),
  }),
  nullable: <T>(inner: Schema<T>): Schema<T | null> => ({
    safeParse: (v, path = '$') => (v === null ? ok(null) : inner.safeParse(v, path)),
  }),
  // A transform: accept an ISO string from the wire, hand the app a Date.
  isoDateTime: (): Schema<Date> => ({
    safeParse: (v, path = '$') => {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v) || Number.isNaN(Date.parse(v))) {
        return fail(path, `expected ISO date-time string, received ${JSON.stringify(v)}`);
      }
      return ok(new Date(v));
    },
  }),
  array: <T>(item: Schema<T>): Schema<T[]> => ({
    safeParse: (v, path = '$') => {
      if (!Array.isArray(v)) return fail(path, `expected array, received ${describe(v)}`);
      const data: T[] = [];
      const issues: Issue[] = [];
      v.forEach((element, i) => {
        const r = item.safeParse(element, `${path}[${i}]`);
        if (r.success) data.push(r.data);
        else issues.push(...r.issues);
      });
      return issues.length ? { success: false, issues } : ok(data);
    },
  }),
  object: <Shape extends Record<string, Schema<unknown>>>(shape: Shape): Schema<{ [K in keyof Shape]: Infer<Shape[K]> }> => ({
    safeParse: (v, path = '$') => {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(path, `expected object, received ${describe(v)}`);
      const data: Record<string, unknown> = {}; // only known keys are copied: unknown keys are stripped
      const issues: Issue[] = [];
      for (const key of Object.keys(shape)) {
        const r = shape[key]!.safeParse((v as Record<string, unknown>)[key], `${path}.${key}`);
        if (r.success) data[key] = r.data;
        else issues.push(...r.issues);
      }
      return issues.length ? { success: false, issues } : ok(data as { [K in keyof Shape]: Infer<Shape[K]> });
    },
  }),
};

// The schema is written once. The type is derived from it, so they cannot drift apart.
const TaskResponse = s.object({
  id: s.string(),
  title: s.string(),
  description: s.nullable(s.string()),
  status: s.oneOf(['Todo', 'InProgress', 'Done']),
  dueDate: s.isoDateTime(),
});
type TaskResponse = Infer<typeof TaskResponse>;
// → { id: string; title: string; description: string | null; status: "Todo" | "InProgress" | "Done"; dueDate: Date }

console.log('2. The same JSON through a schema');
const checked = TaskResponse.safeParse(JSON.parse(body));
if (!checked.success) {
  for (const issue of checked.issues) console.log(`  ${issue.path}: ${issue.message}`);
}

// ---------------------------------------------------------------------------
// 3. Valid JSON comes out typed, transformed and without unknown keys
// ---------------------------------------------------------------------------
console.log('3. A valid response');
const goodBody = JSON.stringify({
  id: '3f2b8c1e-5d4a-4b6e-9c7d-1a2b3c4d5e6f',
  title: 'Write notes',
  description: null,
  status: 'Done',
  dueDate: '2026-12-31T00:00:00+00:00',
  internalNotes: 'not part of the contract',
});
const good = TaskResponse.safeParse(JSON.parse(goodBody));
if (good.success) {
  const task: TaskResponse = good.data;
  console.log('  dueDate is a Date:', task.dueDate instanceof Date, '| year:', task.dueDate.getUTCFullYear());
  console.log('  keys:', Object.keys(task).join(', '));
}

// ---------------------------------------------------------------------------
// 4. Validate once, at the boundary: a fetch wrapper that returns checked data or throws
// ---------------------------------------------------------------------------
class ContractError extends Error {
  readonly issues: Issue[];
  constructor(url: string, issues: Issue[]) {
    super(`Response from ${url} does not match the contract (${issues.length} issue(s))`);
    this.name = 'ContractError';
    this.issues = issues;
  }
}

async function readJson<T>(url: string, response: Response, schema: Schema<T>): Promise<T> {
  const json: unknown = await response.json(); // unknown, not any: nothing is trusted yet
  const result = schema.safeParse(json);
  if (!result.success) throw new ContractError(url, result.issues);
  return result.data;
}

const TaskListResponse = s.object({
  tasks: s.array(TaskResponse),
  page: s.integer(),
  totalCount: s.integer(),
});

async function checkList(): Promise<void> {
  console.log('4. Checking at the boundary');
  // new Response(...) stands in for fetch(), so the demo needs no server.
  const tasks = [JSON.parse(goodBody), { ...JSON.parse(goodBody), status: 'Archived' }];
  const listBody = JSON.stringify({ tasks, page: 1, totalCount: '2' });
  try {
    await readJson('/api/Task', new Response(listBody), TaskListResponse);
  } catch (error) {
    if (error instanceof ContractError) {
      console.log(`  ${error.message}`);
      for (const issue of error.issues) console.log(`    ${issue.path}: ${issue.message}`);
    }
  }
}

void checkList();
