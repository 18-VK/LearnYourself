// Topic 15: standard (TC39) decorators.
// Node cannot run decorators yet, so this file is compiled with tsc first.
// See "Running the demo" in notes.md for the commands.

// Decorator metadata (section 6) needs Symbol.metadata, which Node does not define yet.
// The compiled code only creates metadata objects when the symbol exists, so add it first.
(Symbol as { metadata?: symbol }).metadata ??= Symbol('Symbol.metadata');

// ---------------------------------------------------------------------------
// 1. A method decorator is a function that receives the method and returns a replacement
// ---------------------------------------------------------------------------
function logged<This, Args extends unknown[], R>(
  method: (this: This, ...args: Args) => R,
  context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => R>,
) {
  const name = String(context.name);
  return function (this: This, ...args: Args): R {
    console.log(`  enter ${name}(${args.join(', ')})`);
    const result = method.call(this, ...args);
    console.log(`  exit ${name} with ${String(result)}`);
    return result;
  };
}

class PriceCalculator {
  @logged
  total(price: number, quantity: number): number {
    return price * quantity;
  }
}

console.log('1. Method decorator');
console.log('  result:', new PriceCalculator().total(250, 3));

// ---------------------------------------------------------------------------
// 2. Decorators run once, when the class is defined, in a fixed order
// ---------------------------------------------------------------------------
console.log('2. Evaluation order');

function trace(label: string) {
  console.log(`  evaluate @trace('${label}')`); // the factory call: top to bottom
  return function (_method: unknown, context: ClassMethodDecoratorContext): void {
    console.log(`  apply @trace('${label}') to ${String(context.name)}`); // the decorator: bottom to top
  };
}

class OrderDemo {
  @trace('first')
  @trace('second')
  run(): void {}
}

console.log('  class defined, no instance created yet');
new OrderDemo();
new OrderDemo();
console.log('  two instances created, nothing more was printed');

// ---------------------------------------------------------------------------
// 3. A field decorator cannot see the value; it returns an initializer instead
// ---------------------------------------------------------------------------
function trimmed<This>(_value: undefined, _context: ClassFieldDecoratorContext<This, string>) {
  return (initial: string): string => initial.trim();
}

class TaskDraft {
  @trimmed title = '   Write the decorators note   ';
}

console.log('3. Field decorator');
console.log(`  title: "${new TaskDraft().title}"`);

// ---------------------------------------------------------------------------
// 4. An accessor decorator wraps the get/set pair that `accessor` generates
// ---------------------------------------------------------------------------
function range(min: number, max: number) {
  return function <This>(
    target: ClassAccessorDecoratorTarget<This, number>,
    context: ClassAccessorDecoratorContext<This, number>,
  ): ClassAccessorDecoratorResult<This, number> {
    const check = (value: number): number => {
      if (value < min || value > max) {
        throw new RangeError(`${String(context.name)} must be between ${min} and ${max}, got ${value}`);
      }
      return value;
    };
    return {
      init: (initial) => check(initial),
      set(value) {
        target.set.call(this, check(value));
      },
    };
  };
}

class TaskProgress {
  @range(0, 100) accessor percent = 0;
}

console.log('4. Accessor decorator');
const progress = new TaskProgress();
progress.percent = 40;
console.log('  percent:', progress.percent);
try {
  progress.percent = 140;
} catch (error) {
  console.log('  caught:', (error as Error).message);
}

// ---------------------------------------------------------------------------
// 5. addInitializer runs code for every new instance: binding `this`
// ---------------------------------------------------------------------------
function bound<This extends object, Args extends unknown[], R>(
  method: (this: This, ...args: Args) => R,
  context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => R>,
): void {
  context.addInitializer(function (this: This) {
    // Put a bound copy on the instance, so `const f = obj.method` keeps `this`.
    Object.defineProperty(this, context.name, { value: method.bind(this) });
  });
}

class Counter {
  count = 0;

  @bound
  increment(): number {
    return ++this.count;
  }
}

console.log('5. addInitializer (@bound)');
const counter = new Counter();
const increment = counter.increment; // detached from the object, as when passed as a callback
increment();
console.log('  count after a detached call:', counter.count);

// ---------------------------------------------------------------------------
// 6. Metadata: decorators record data, and other code reads it later (like attributes)
// ---------------------------------------------------------------------------
type Route = { verb: 'GET' | 'POST'; path: string; handler: string };

function controller(prefix: string) {
  return function (_class: unknown, context: ClassDecoratorContext): void {
    context.metadata.prefix = prefix;
  };
}

function route(verb: Route['verb'], path: string) {
  return function (_method: unknown, context: ClassMethodDecoratorContext): void {
    const routes = (context.metadata.routes ??= []) as Route[];
    routes.push({ verb, path, handler: String(context.name) });
  };
}

@controller('api/task')
class TaskApiController {
  @route('GET', '{id}')
  getById(): void {}

  @route('POST', '')
  create(): void {}
}

// A tiny "framework" reads the metadata, the way ASP.NET Core reads [Route] and [HttpGet].
function printRouteTable(target: { [Symbol.metadata]: DecoratorMetadata | null }): void {
  const metadata = target[Symbol.metadata];
  const prefix = metadata?.prefix as string;
  for (const { verb, path, handler } of (metadata?.routes ?? []) as Route[]) {
    console.log(`  ${verb} /${[prefix, path].filter(Boolean).join('/')} -> ${handler}`);
  }
}

console.log('6. Decorator metadata');
printRouteTable(TaskApiController);
