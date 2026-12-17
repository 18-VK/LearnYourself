// Topic 14: Async code and resource management
// Run:   node script.ts   (Node 24 runs `using` and `await using` natively; no network needed)
// Check: tsc --noEmit --strict --target es2022 --lib es2022,esnext.disposable,dom --module nodenext script.ts
//        (esnext.disposable declares Disposable, Symbol.dispose, DisposableStack and SuppressedError)

export {}; // makes this file a module, so its names do not clash with DOM globals

type TaskStatus = "Todo" | "InProgress" | "Done";

interface TaskItem {
  id: string;
  title: string;
  status: TaskStatus;
}

// A delay that can be cancelled, like Task.Delay(ms, cancellationToken)
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

// ---------------------------------------------------------------------------
// 1. Typing async functions and combining promises
// ---------------------------------------------------------------------------
async function getTask(id: string): Promise<TaskItem> {
  await delay(10);
  if (id === "missing") throw new Error(`Task ${id} not found`);
  return { id, title: "Write the async note", status: "InProgress" };
}

async function countTasks(): Promise<number> {
  await delay(5);
  return 3;
}

// @ts-expect-error The return type of an async function or method must be the global Promise<T> type. Did you mean to write 'Promise<string>'?
async function wrongReturnType(): string {
  return "never called";
}
void wrongReturnType;

async function section1(): Promise<void> {
  // Promise.all keeps each position's type: [TaskItem, number]
  const [task, count] = await Promise.all([getTask("1"), countTasks()]);
  console.log("1. all:", task.title, "|", count, "tasks");
  // → 1. all: Write the async note | 3 tasks

  const results = await Promise.allSettled([getTask("1"), getTask("missing")]);
  for (const result of results) {
    // PromiseSettledResult<TaskItem> is a discriminated union on `status`
    if (result.status === "fulfilled") console.log("1. fulfilled:", result.value.id);
    else console.log("1. rejected:", result.reason instanceof Error ? result.reason.message : result.reason);
  }
  // → 1. fulfilled: 1
  // → 1. rejected: Task missing not found
}

// ---------------------------------------------------------------------------
// 2. Awaited<T>: the type `await` produces
// ---------------------------------------------------------------------------
type Loaded = Awaited<ReturnType<typeof getTask>>; // TaskItem
type Nested = Awaited<Promise<Promise<number>>>; // number: await flattens nested promises
type Plain = Awaited<string>; // string: awaiting a non-promise gives the value back

// Without Awaited the return type would be Promise<T>, which is wrong when T is itself a promise.
async function settle<T>(value: T): Promise<Awaited<T>> {
  return await value;
}

async function section2(): Promise<void> {
  const loaded: Loaded = await getTask("2");
  const nested: Nested = await settle(Promise.resolve(Promise.resolve(42)));
  const plain: Plain = await settle("already a value");
  console.log("2. awaited:", loaded.id, nested, plain);
  // → 2. awaited: 2 42 already a value
}

// ---------------------------------------------------------------------------
// 3. Typing fetch responses: json() returns Promise<any>, so start from unknown
// ---------------------------------------------------------------------------
// The shape of ASP.NET Core's ProblemDetails, as JSON
interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  traceId?: string;
  errors?: Record<string, string[]>;
}

type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; problem: ProblemDetails | undefined };

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isTaskItem(value: unknown): value is TaskItem {
  return (
    isObject(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    (value.status === "Todo" || value.status === "InProgress" || value.status === "Done")
  );
}

async function getJson<T>(url: string, isT: (value: unknown) => value is T, fetcher: Fetcher = fetch): Promise<ApiResult<T>> {
  const response = await fetcher(url);
  const body: unknown = await response.json(); // json() is typed `any`: put it into `unknown` straight away
  if (!response.ok) {
    return { ok: false, status: response.status, problem: isObject(body) ? (body as ProblemDetails) : undefined };
  }
  if (!isT(body)) throw new Error(`Unexpected response shape from ${url}`);
  return { ok: true, data: body };
}

// A stub "server" that answers 404 with ProblemDetails, so the demo needs no network
const notFoundFetcher: Fetcher = async (url) =>
  new Response(JSON.stringify({ title: "Not Found", status: 404, detail: `No task at ${url}`, traceId: "0HN-demo" }), {
    status: 404,
    headers: { "content-type": "application/problem+json" },
  });

async function section3(): Promise<void> {
  // A data: URL is a real fetch() that needs no server
  const ok = await getJson('data:application/json,{"id":"42","title":"Write notes","status":"Todo"}', isTaskItem);
  if (ok.ok) console.log("3. ok:", ok.data.id, ok.data.title);
  // → 3. ok: 42 Write notes

  const missing = await getJson("/api/Task/7", isTaskItem, notFoundFetcher);
  if (!missing.ok) console.log("3. failed:", missing.status, missing.problem?.title, "|", missing.problem?.detail);
  // → 3. failed: 404 Not Found | No task at /api/Task/7

  try {
    await getJson('data:application/json,{"id":42}', isTaskItem);
  } catch (err) {
    console.log("3. validation:", describeError(err));
    // → 3. validation: Error: Unexpected response shape from data:application/json,{"id":42}
  }
}

// ---------------------------------------------------------------------------
// 4. `unknown` in catch: anything can be thrown
// ---------------------------------------------------------------------------
function describeError(err: unknown): string {
  if (err instanceof DOMException && err.name === "TimeoutError") return `timeout (${err.message})`;
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return `non-Error value thrown: ${JSON.stringify(err)}`;
}

async function section4(): Promise<void> {
  try {
    throw "a plain string"; // legal JavaScript, and some libraries do it
  } catch (err) {
    // @ts-expect-error 'err' is of type 'unknown'.
    const message: string = err.message; // undefined at runtime: strings have no message
    void message;
    console.log("4.", describeError(err));
    // → 4. non-Error value thrown: "a plain string"
  }

  try {
    await delay(1_000, AbortSignal.timeout(20)); // cancelled after 20 ms, like a CancellationToken
  } catch (err) {
    console.log("4.", describeError(err));
    // → 4. timeout (The operation was aborted due to timeout)
  }

  try {
    await getTask("missing");
  } catch (err) {
    const wrapped = new Error("Loading the task page failed", { cause: err }); // keep the original
    console.log("4. wrapped:", wrapped.message, "| cause:", describeError(wrapped.cause));
    // → 4. wrapped: Loading the task page failed | cause: Error: Task missing not found
  }
}

// ---------------------------------------------------------------------------
// 5. using: dispose when the block ends, like C# `using var`
// ---------------------------------------------------------------------------
function openScope(name: string): Disposable {
  console.log(`5. open ${name}`);
  return {
    [Symbol.dispose]() {
      console.log(`5. close ${name}`);
    },
  };
}

function neverCalled(): void {
  // @ts-expect-error The initializer of a 'using' declaration must be either an object with a '[Symbol.dispose]()' method, or be 'null' or 'undefined'.
  using notDisposable = { close() {} };
}
void neverCalled;

function section5(): void {
  {
    using outer = openScope("outer");
    using inner = openScope("inner");
    console.log("5. work with", typeof outer, typeof inner);
  } // disposed here, in reverse order
  // → 5. open outer
  // → 5. open inner
  // → 5. work with object object
  // → 5. close inner
  // → 5. close outer

  try {
    using failing = {
      [Symbol.dispose]() {
        throw new Error("dispose failed");
      },
    };
    void failing;
    throw new Error("body failed");
  } catch (err) {
    // Both errors survive: SuppressedError.error is the disposal error, .suppressed the original one
    if (err instanceof SuppressedError) {
      console.log("5.", err.name, "| error:", describeError(err.error), "| suppressed:", describeError(err.suppressed));
    }
    // → 5. SuppressedError | error: Error: dispose failed | suppressed: Error: body failed
  }
}

// ---------------------------------------------------------------------------
// 6. await using and DisposableStack
// ---------------------------------------------------------------------------
interface Connection extends AsyncDisposable {
  query(sql: string): Promise<number>;
}

async function openConnection(name: string): Promise<Connection> {
  await delay(5);
  console.log(`6. connect ${name}`);
  return {
    async query(sql: string): Promise<number> {
      await delay(5);
      return sql.includes("COUNT") ? 2 : 0;
    },
    async [Symbol.asyncDispose]() {
      await delay(5);
      console.log(`6. disconnect ${name}`);
    },
  };
}

async function countOpenTasks(): Promise<number> {
  await using db = await openConnection("tasks-db");
  return db.query("SELECT COUNT(*) FROM Tasks WHERE Status <> 'Done'");
} // the disconnect is awaited before the returned promise resolves

async function section6(): Promise<void> {
  console.log("6. open tasks:", await countOpenTasks());
  // → 6. connect tasks-db
  // → 6. disconnect tasks-db
  // → 6. open tasks: 2

  {
    using cleanup = new DisposableStack(); // collects cleanups that are not objects
    cleanup.defer(() => console.log("6. unsubscribe from task events"));
    cleanup.use(openScope("toolbar"));
    console.log("6. page active");
  }
  // → 5. open toolbar
  // → 6. page active
  // → 5. close toolbar
  // → 6. unsubscribe from task events
}

// Top-level await would make tsc (module nodenext, no package.json) report TS1309, so use main().
async function main(): Promise<void> {
  await section1();
  await section2();
  await section3();
  await section4();
  section5();
  await section6();
}

main().catch((err: unknown) => console.error("fatal:", describeError(err)));
