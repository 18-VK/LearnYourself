// Classes demo.
// Parameter properties are not erasable syntax, so plain `node script.ts` fails with
// ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX. Run: node --experimental-transform-types script.ts
export {};

// 1. Fields and a constructor. Under strict mode every field must be initialized
//    in its declaration or in the constructor (strictPropertyInitialization).
class TaskItem {
  id: string;
  title: string;
  done = false;
  dueDate?: string; // optional, so no initializer needed

  constructor(id: string, title: string) {
    this.id = id;
    this.title = title;
  }
}
const item = new TaskItem("t1", "Write notes");
console.log("1. fields:", JSON.stringify(item));

// 2. Parameter properties: a modifier on a constructor parameter declares
//    the field and assigns it in one step.
class TaskApiClient {
  constructor(
    private readonly baseUrl: string,
    public retries = 3,
  ) {}

  url(path: string): string {
    return `${this.baseUrl}/api/${path}`;
  }
}
const client = new TaskApiClient("https://localhost:7060");
console.log("2. parameter properties:", client.url("tasks"), Object.keys(client));

// 3. TypeScript `private` is compile-time only; JavaScript `#private` is enforced at runtime.
class TokenStore {
  private refreshToken = "r-123";
  #accessToken = "a-456";

  static isTokenStore(value: object): value is TokenStore {
    return #accessToken in value; // brand check: only real instances have #accessToken
  }
  peek(): string {
    return this.#accessToken.slice(0, 2);
  }
}
const store = new TokenStore();
// @ts-expect-error Property 'refreshToken' is private and only accessible within class 'TokenStore'.
store.refreshToken;
console.log("3. private:", store["refreshToken"], JSON.stringify(store), Object.keys(store));
console.log("   #private:", store.peek(), TokenStore.isTokenStore(store), TokenStore.isTokenStore({ refreshToken: "x" }));

// 4. readonly: assignable only in the declaration or the constructor
class ProjectRef {
  readonly id: string;
  constructor(id: string) {
    this.id = id;
  }
}
const ref = new ProjectRef("p1");
// @ts-expect-error Cannot assign to 'id' because it is a read-only property.
ref.id = "p2";
console.log("4. readonly:", ref.id); // the assignment above still ran: readonly is not enforced at runtime

// 5. static members and a static initialization block
class IdGenerator {
  static #next: number;
  static readonly prefix = "t-";
  static {
    IdGenerator.#next = 100; // runs once, when the class is defined
  }
  static nextId(): string {
    return `${IdGenerator.prefix}${IdGenerator.#next++}`;
  }
}
console.log("5. static:", IdGenerator.nextId(), IdGenerator.nextId());

// 6. abstract classes, override, and super
abstract class Notifier {
  abstract channel(): string; // subclasses must implement it
  notify(message: string): string {
    return `[${this.channel()}] ${message}`;
  }
}
class EmailNotifier extends Notifier {
  override channel(): string {
    return "email";
  }
}
class UrgentEmailNotifier extends EmailNotifier {
  override notify(message: string): string {
    return super.notify(message.toUpperCase());
  }
}
// @ts-expect-error Cannot create an instance of an abstract class.
new Notifier();
console.log("6. abstract:", new EmailNotifier().notify("task due"), "|", new UrgentEmailNotifier().notify("task due"));

// 7. implements checks the class against an interface; it changes nothing at runtime
interface Logger {
  log(message: string): void;
}
class MemoryLogger implements Logger {
  readonly lines: string[] = [];
  log(message: string): void {
    this.lines.push(message);
  }
}
const logger = new MemoryLogger();
logger.log("started");
console.log("7. implements:", logger.lines);

// 8. Class types are structural: a plain object with the same shape fits the type
const fake: TaskItem = { id: "t9", title: "Fake", done: true };
console.log("8. structural:", fake.title, fake instanceof TaskItem);

// 9. Accessors: get/set run code on property access
class PageRequest {
  #pageSize = 10;
  get pageSize(): number {
    return this.#pageSize;
  }
  set pageSize(value: number) {
    this.#pageSize = Math.min(Math.max(value, 1), 50); // clamp like a server-side limit
  }
}
const page = new PageRequest();
page.pageSize = 500;
console.log("9. accessors:", page.pageSize);
