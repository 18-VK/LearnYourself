// Topic 18: the places where C# intuition gives the wrong answer in TypeScript.
// Each section prints what actually happens. Lines marked @ts-expect-error are rejected by the compiler;
// everything else compiles, which is the point: these pitfalls are not caught for you.

// ---------------------------------------------------------------------------
// 1. Structural typing: same shape = same type
// ---------------------------------------------------------------------------
console.log('1. Structural typing');
type TaskIdPlain = string;
type ProjectIdPlain = string;
function getTaskPlain(id: TaskIdPlain): string {
  return `GET /api/Task/${id}`;
}
const someProjectId: ProjectIdPlain = 'project-7';
console.log('  wrong ID accepted:', getTaskPlain(someProjectId));

// A "brand" makes two string types incompatible, like distinct C# types would be.
type Brand<T, B extends string> = T & { readonly __brand: B };
type TaskId = Brand<string, 'TaskId'>;
type ProjectId = Brand<string, 'ProjectId'>;
const asTaskId = (value: string): TaskId => value as TaskId;
const asProjectId = (value: string): ProjectId => value as ProjectId;
function getTask(id: TaskId): string {
  return `GET /api/Task/${id}`;
}
// @ts-expect-error -- Argument of type 'ProjectId' is not assignable to parameter of type 'TaskId'.
getTask(asProjectId('project-7'));
console.log('  branded ID:', getTask(asTaskId('task-42')));

class Money {
  amount = 0;
  currency = 'EUR';
}
const lookalike: Money = { amount: 5, currency: 'EUR' }; // compiles: the shape matches
console.log('  object literal typed as Money; instanceof Money:', lookalike instanceof Money);

// ---------------------------------------------------------------------------
// 2. No runtime types: typeof, generics and dates in JSON
// ---------------------------------------------------------------------------
console.log('2. No runtime types');
interface TaskItem {
  title: string;
  dueDate: Date;
}
function typeNameOf<T>(value: T): string {
  return typeof value; // there is no typeof(T) at runtime, only the value's JavaScript type
}
const task: TaskItem = { title: 'Write notes', dueDate: new Date('2026-12-31T00:00:00Z') };
console.log('  typeNameOf(task):', typeNameOf(task));
const roundTrip = JSON.parse(JSON.stringify(task)) as TaskItem; // the cast is a promise, not a conversion
console.log('  after JSON, dueDate is a', typeof roundTrip.dueDate, '| instanceof Date:', roundTrip.dueDate instanceof Date);

// ---------------------------------------------------------------------------
// 3. null and undefined
// ---------------------------------------------------------------------------
console.log('3. null and undefined');
const draft = { title: 'Draft', description: undefined, dueDate: null };
console.log('  JSON.stringify:', JSON.stringify(draft));

function pageSizeOrDefault(size: number | null | undefined = 20): number | null | undefined {
  return size;
}
console.log('  default param with undefined:', pageSizeOrDefault(undefined), '| with null:', pageSizeOrDefault(null));

const completed = 0;
console.log('  completed || 10:', completed || 10, '| completed ?? 10:', completed ?? 10);

// ---------------------------------------------------------------------------
// 4. One number type
// ---------------------------------------------------------------------------
console.log('4. One number type');
console.log('  7 / 2:', 7 / 2, '| Math.trunc(7 / 2):', Math.trunc(7 / 2));
console.log('  0.1 + 0.2:', 0.1 + 0.2);
console.log('  MAX_SAFE_INTEGER + 2:', Number.MAX_SAFE_INTEGER + 2);

// ---------------------------------------------------------------------------
// 5. == and ===, and reference equality for objects
// ---------------------------------------------------------------------------
console.log('5. Equality');
const emptyText: unknown = '';
const zero: unknown = 0;
console.log("  '' == 0:", emptyText == zero, "| '' === 0:", emptyText === zero);
console.log('  null == undefined:', null == undefined, '| null === undefined:', null === undefined);
const a = { id: 1 };
const b = { id: 1 };
console.log('  {id:1} === {id:1}:', a === b, '(a C# record would compare by value)');

// ---------------------------------------------------------------------------
// 6. this depends on how a function is called
// ---------------------------------------------------------------------------
console.log('6. this');
class Counter {
  count = 0;
  increment(): number {
    return ++this.count;
  }
  incrementArrow = (): number => ++this.count; // an arrow function captures this
}
const counter = new Counter();
const detached = counter.increment; // like passing it as a callback; this compiles
try {
  detached();
} catch (error) {
  console.log('  detached method:', (error as Error).message);
}
const detachedArrow = counter.incrementArrow;
console.log('  detached arrow function:', detachedArrow());

// ---------------------------------------------------------------------------
// 7. Overloads are signatures over one implementation
// ---------------------------------------------------------------------------
console.log('7. Overloads');
function formatValue(value: number): string;
function formatValue(value: Date): string;
function formatValue(value: number | Date): string {
  // One function at runtime: the "overload resolution" is this check, written by you.
  return typeof value === 'number' ? value.toFixed(2) : value.toISOString().slice(0, 10);
}
console.log('  formatValue(3.14159):', formatValue(3.14159), '| formatValue(date):', formatValue(task.dueDate));
const either: number | Date = Math.random() > 2 ? 1 : new Date('2026-01-15T00:00:00Z');
// @ts-expect-error -- No overload matches this call.
formatValue(either);

// ---------------------------------------------------------------------------
// 8. private is compile-time only; #private is real
// ---------------------------------------------------------------------------
console.log('8. private vs #private');
class Account {
  private balance = 100;
  #pin = '1234';
  hasPin(): boolean {
    return this.#pin.length === 4;
  }
}
const account = new Account();
// @ts-expect-error -- Property 'balance' is private and only accessible within class 'Account'.
account.balance;
console.log('  JSON.stringify:', JSON.stringify(account), '| hasPin:', account.hasPin());
console.log("  account['balance']:", account['balance'], '(bracket access compiles)');

// ---------------------------------------------------------------------------
// 9. Collections
// ---------------------------------------------------------------------------
console.log('9. Collections');
console.log('  [10, 9, 1].sort():', [10, 9, 1].sort(), '| with a comparer:', [10, 9, 1].sort((x, y) => x - y));
const tags = ['api', 'ui'];
for (const key in tags) console.log('  for...in gives', typeof key, key);
for (const tag of tags) console.log('  for...of gives', tag);

class Animal {
  name = 'animal';
}
class Dog extends Animal {
  bark(): string {
    return 'woof';
  }
}
class Cat extends Animal {
  meow(): string {
    return 'meow';
  }
}
const dogs: Dog[] = [new Dog()];
const animals: Animal[] = dogs; // arrays are covariant, and this compiles
animals.push(new Cat());
try {
  for (const dog of dogs) dog.bark();
} catch (error) {
  console.log('  a Cat in Dog[]:', (error as Error).message);
}
