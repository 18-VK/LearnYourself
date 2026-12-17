// Topic 16: what the strict flags protect you from at runtime.
// Every line marked @ts-expect-error is a bug that one compiler option reports.
// Node strips the types and runs the bugs anyway, so the output shows what would happen in production.
// Type-check: tsc --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes script.ts

type TaskStatus = 'Todo' | 'InProgress' | 'Done';
type TaskItem = { id: number; title: string; status: TaskStatus };

const tasks: TaskItem[] = [
  { id: 1, title: 'Write notes', status: 'Done' },
  { id: 2, title: 'Review PR', status: 'Todo' },
];

// ---------------------------------------------------------------------------
// 1. strictNullChecks: find() can return undefined
// ---------------------------------------------------------------------------
console.log('1. strictNullChecks');
try {
  // @ts-expect-error -- Object is possibly 'undefined'.
  console.log(tasks.find((t) => t.id === 99).title);
} catch (error) {
  console.log('  crash:', (error as Error).message);
}
const found = tasks.find((t) => t.id === 99);
console.log('  safe:', found?.title ?? '(no task 99)');

// ---------------------------------------------------------------------------
// 2. noImplicitAny: untyped parameters accept anything
// ---------------------------------------------------------------------------
console.log('2. noImplicitAny');
// @ts-expect-error -- Parameter 'hours' implicitly has an 'any' type.
function addHours(hours, extra: number) {
  return hours + extra;
}
console.log('  addHours("8", 2):', addHours('8', 2));

// ---------------------------------------------------------------------------
// 3. noUncheckedIndexedAccess: an index or key lookup can miss
// ---------------------------------------------------------------------------
console.log('3. noUncheckedIndexedAccess');
const countByStatus: Record<string, number> = {};
for (const task of tasks) {
  // @ts-expect-error -- Object is possibly 'undefined'.
  countByStatus[task.status] += 1;
}
console.log('  without a check:', countByStatus);

const fixedCount: Record<string, number> = {};
for (const task of tasks) {
  fixedCount[task.status] = (fixedCount[task.status] ?? 0) + 1;
}
console.log('  with ?? 0:', fixedCount);

const third = tasks[2];
console.log('  tasks[2]:', third?.title ?? '(no third task)');

// ---------------------------------------------------------------------------
// 4. exactOptionalPropertyTypes: "missing" is not the same as "undefined"
// ---------------------------------------------------------------------------
console.log('4. exactOptionalPropertyTypes');
type PageOptions = { page?: number; pageSize?: number };
const defaults = { page: 1, pageSize: 20 };

function withDefaults(options: PageOptions) {
  return { ...defaults, ...options };
}

console.log('  {}:', withDefaults({}));
// @ts-expect-error -- Argument of type '{ pageSize: undefined; }' is not assignable to parameter of type 'PageOptions'
// with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to the types of the target's properties.
const broken = withDefaults({ pageSize: undefined });
console.log('  { pageSize: undefined }: pageSize =', broken.pageSize);

// ---------------------------------------------------------------------------
// 5. useUnknownInCatchVariables: anything can be thrown
// ---------------------------------------------------------------------------
console.log('5. useUnknownInCatchVariables');
try {
  throw 'quota exceeded'; // a string, not an Error
} catch (error) {
  // @ts-expect-error -- 'error' is of type 'unknown'.
  console.log('  error.message:', error.message);
  console.log('  narrowed:', error instanceof Error ? error.message : String(error));
}

// ---------------------------------------------------------------------------
// 6. strictPropertyInitialization: a field nobody assigned
// ---------------------------------------------------------------------------
console.log('6. strictPropertyInitialization');
class TaskForm {
  // @ts-expect-error -- Property 'title' has no initializer and is not definitely assigned in the constructor.
  title: string;
  status: TaskStatus = 'Todo';
}
const form = new TaskForm();
console.log('  title:', form.title, '| status:', form.status);
