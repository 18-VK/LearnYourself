# Unit and Component Testing

> Angular · Topic 32 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

A **unit test** checks one class or function in isolation: a service, a pipe, a guard. A **component test** renders a component with its template into a test DOM, sets its inputs, clicks its buttons and checks what appears. Angular's `TestBed` makes both possible by giving each test its own dependency-injection container, so you can swap real services for fakes exactly as you would in an ASP.NET Core test host. This note covers the test runners (Vitest in new projects, Karma with Jasmine in older ones), `TestBed`, testing services, `HttpClient` code with `provideHttpClientTesting`, signals and effects, pipes and components, mocking through DI, and component harnesses, and compares all of it with xUnit and `WebApplicationFactory`.

## Test runners: Vitest, Karma and Jasmine

`ng test` builds the spec files (`*.spec.ts`) and runs them. Which framework runs them depends on when the project was created:

| | Vitest | Karma + Jasmine |
| --- | --- | --- |
| Projects | New CLI projects (the default since v21; `ng new --test-runner=karma` still offers Karma) | Projects created with older CLI versions |
| Where tests run | Node with a simulated DOM (`jsdom` or `happy-dom`) by default; real browsers with Vitest's browser mode | A real browser launched by Karma |
| Builder in `angular.json` | `@angular/build:unit-test` | `@angular/build:karma` (older: `@angular-devkit/build-angular:karma`) |
| Mock function | `vi.fn()` | `jasmine.createSpy('save')` |
| Spy on a method | `vi.spyOn(api, 'list').mockReturnValue(of(page))` | `spyOn(api, 'list').and.returnValue(of(page))` |
| Mock object | `{ list: vi.fn() }` | `jasmine.createSpyObj('TaskApi', ['list'])` |
| Fake timers | `vi.useFakeTimers()`, `vi.advanceTimersByTime(500)` | `fakeAsync(() => { ...; tick(500); })` (needs Zone.js) |
| Status | The direction of the Angular CLI | Still supported by Angular; the Karma project itself is deprecated |

```bash
ng test                      # watch mode
ng test --no-watch           # single run, for CI
ng test --coverage           # coverage report in coverage/
ng test --browsers=chromiumHeadless   # Vitest browser mode (needs @vitest/browser-playwright)
```

`describe`, `it`, `expect`, `beforeEach` and, in Vitest, `vi` are globals in Angular spec files (the spec `tsconfig` includes `vitest/globals` or `jasmine` types), so the examples below don't import them. `TestBed` code and most matchers (`toBe`, `toEqual`, `toHaveBeenCalledWith`) are identical under both runners; only mocks and fake timers differ, as the table shows.

Migrating an existing project is a schematic plus manual review: switch the builder, then run `ng g @schematics/angular:refactor-jasmine-vitest` to rewrite spies and matchers. Angular marks both the migration and the schematic experimental, so review every change.

## `TestBed`: a DI container for each test

`TestBed` (from `@angular/core/testing`) builds a fresh injector and test module before every test. `TestBed.configureTestingModule({ imports, providers })` lists what the test needs, the way `Program.cs` lists services: standalone components under test go in `imports`, and fakes replace real services in `providers`. `TestBed.inject(T)` then resolves a service, and `TestBed.createComponent(C)` creates a component with its template and returns a **fixture** (the component instance, its host element and its `ComponentRef`).

| ASP.NET Core test | Angular test |
| --- | --- |
| `new ServiceCollection().AddScoped<...>()` / `ConfigureTestServices` | `TestBed.configureTestingModule({ providers })` |
| `provider.GetRequiredService<T>()` | `TestBed.inject(T)` |
| Moq `new Mock<ITaskService>()` | `{ provide: TaskApi, useValue: { list: vi.fn() } }` |
| `WebApplicationFactory<Program>` + `HttpClient` | `TestBed.createComponent(...)` + DOM queries |
| xUnit creates a new class instance per test | `TestBed` is reset before every test |

Don't reconfigure `TestBed` after calling `createComponent` or `inject`; the module is fixed by then. `TestBed.compileComponents()` is only needed for components that use `@defer`.

## Testing a service

A service whose only dependencies come from `inject()` is tested through `TestBed`, with fakes for the dependencies:

```ts
// task-store.ts
import { Injectable, computed, inject, signal } from '@angular/core';
import { TaskApi, TaskResponse } from './task-api';

@Injectable({ providedIn: 'root' })
export class TaskStore {
  private readonly api = inject(TaskApi);
  private readonly _tasks = signal<TaskResponse[]>([]);
  readonly tasks = this._tasks.asReadonly();
  readonly openCount = computed(() => this._tasks().filter((t) => t.status !== 'Done').length);

  load() {
    this.api.list().subscribe((page) => this._tasks.set(page.tasks));
  }
}

// task-store.spec.ts
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TaskApi } from './task-api';
import { TaskStore } from './task-store';

it('counts open tasks after loading', () => {
  const tasks = [{ id: '1', title: 'Write notes', status: 'Todo' }, { id: '2', title: 'Review PR', status: 'Done' }];
  const fakeApi = { list: vi.fn(() => of({ tasks, page: 1, pageSize: 10, totalCount: 2, totalPages: 1 })) };
  TestBed.configureTestingModule({ providers: [{ provide: TaskApi, useValue: fakeApi }] });

  const store = TestBed.inject(TaskStore);
  store.load();

  expect(store.openCount()).toBe(1);
  expect(fakeApi.list).toHaveBeenCalledOnce();
});
```

`of(...)` emits synchronously, so the signals are already updated when `load()` returns. Signals themselves are plain synchronous values: set one, read a `computed`, assert. Faking only the shape the test needs (`useValue` with a partial object) is normal; if strict typing of the fake matters, type it as `Partial<TaskApi>` or build a small fake class.

## Testing `HttpClient` code with `provideHttpClientTesting`

For services that call the API, don't mock `HttpClient` itself. Angular's testing backend records every request and lets the test answer it:

```ts
// task-api.ts
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface TaskResponse { id: string; title: string; status: 'Todo' | 'InProgress' | 'Done'; }
export interface TaskListResponse { tasks: TaskResponse[]; page: number; pageSize: number; totalCount: number; totalPages: number; }

@Injectable({ providedIn: 'root' })
export class TaskApi {
  private readonly http = inject(HttpClient);

  list(status?: TaskResponse['status'], page = 1) {
    let params = new HttpParams().set('page', page);
    if (status) params = params.set('status', status);
    return this.http.get<TaskListResponse>('/api/Task', { params });
  }

  create(body: { title: string; description: string; projectId: string; dueDate: string }) {
    return this.http.post<TaskResponse>('/api/Task', body);
  }
}

// task-api.spec.ts
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { toApiError } from './api-error';   // the normaliser from Topic 31
import { TaskApi } from './task-api';

describe('TaskApi', () => {
  let api: TaskApi, http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });   // this order
    api = TestBed.inject(TaskApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());     // fails the test if a request was made that nobody expected

  it('sends the filter as query parameters', async () => {
    const result = firstValueFrom(api.list('Done', 2));

    const req = http.expectOne((r) => r.url === '/api/Task');
    expect(req.request.params.get('status')).toBe('Done');
    expect(req.request.params.get('page')).toBe('2');
    req.flush({ tasks: [], page: 2, pageSize: 10, totalCount: 0, totalPages: 0 });

    expect((await result).page).toBe(2);
  });

  it('surfaces the validation body on 400', async () => {
    const result = firstValueFrom(api.create({ title: '', description: 'x', projectId: 'p1', dueDate: '2020-01-01' }));

    http.expectOne('/api/Task').flush(
      { message: 'Validation Failed', errors: [{ field: 'Title', errors: ['Title should be provided and cannot be empty'] }] },
      { status: 400, statusText: 'Bad Request' },
    );

    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(toApiError(error as HttpErrorResponse).fieldErrors['title']).toEqual(['Title should be provided and cannot be empty']);
  });
});
```

- `provideHttpClient()` must come **before** `provideHttpClientTesting()`, which replaces its backend. Add interceptors the normal way (`provideHttpClient(withInterceptors([authInterceptor]))`) to test them together with the service.
- `expectOne` takes a URL string or a predicate; with query parameters, a predicate on `r.url` plus `r.request.params` is clearer than matching the full URL.
- `flush(body, { status, statusText })` simulates an error response; `req.error(new ProgressEvent('error'))` simulates a network failure (status 0). `toApiError` is the normaliser from [Error handling and debugging](../31-error-handling-and-debugging/notes.md); testing it against the real Task API shapes is one of the most valuable unit tests in the client.

## Testing signals, effects and `inject()`-based functions

Effects are scheduled, not run immediately. `TestBed.tick()` runs pending effects and change detection, so the test can assert their result (it replaced the older `TestBed.flushEffects()`):

```ts
// task-filter.ts
import { Injectable, InjectionToken, effect, inject, signal } from '@angular/core';

export const FILTER_STORAGE = new InjectionToken<Pick<Storage, 'getItem' | 'setItem'>>('FILTER_STORAGE', {
  providedIn: 'root',
  factory: () => localStorage,
});

@Injectable({ providedIn: 'root' })
export class TaskFilter {
  private readonly storage = inject(FILTER_STORAGE);
  readonly status = signal(this.storage.getItem('task-filter') ?? 'All');

  constructor() {
    effect(() => this.storage.setItem('task-filter', this.status()));
  }
}

// task-filter.spec.ts
import { TestBed } from '@angular/core/testing';
import { FILTER_STORAGE, TaskFilter } from './task-filter';

it('persists the chosen filter', () => {
  const storage = { getItem: vi.fn(() => null), setItem: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: FILTER_STORAGE, useValue: storage }] });

  const filter = TestBed.inject(TaskFilter);
  filter.status.set('Done');
  TestBed.tick();                                   // run the pending effect

  expect(storage.setItem).toHaveBeenLastCalledWith('task-filter', 'Done');
});
```

Injecting `localStorage` through a token, instead of using the global, is what makes this testable; the same idea as injecting `TimeProvider` instead of calling `DateTime.Now` in C#.

Functional guards, resolvers and interceptors call `inject()`, so they must run inside an injection context. `TestBed.runInInjectionContext` provides one:

```ts
// auth.guard.ts
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthState } from './auth-state';   // any service with isLoggedIn(): boolean

export const authGuard: CanActivateFn = () =>
  inject(AuthState).isLoggedIn() || inject(Router).createUrlTree(['/login']);

// auth.guard.spec.ts
import { TestBed } from '@angular/core/testing';
import { provideRouter, UrlTree } from '@angular/router';

it('redirects anonymous users to login', () => {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: AuthState, useValue: { isLoggedIn: () => false } }],
  });

  const result = TestBed.runInInjectionContext(() => authGuard({} as never, {} as never));

  expect(result).toBeInstanceOf(UrlTree);
  expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/login');
});
```

For full navigation tests (route parameters, guards and the routed component together), `RouterTestingHarness.create()` and `harness.navigateByUrl('/tasks/1')` from `@angular/router/testing` render routes for real.

## Testing pipes

A pure pipe is a class with a `transform` method, so most pipe tests need no `TestBed` at all:

```ts
// task-status-label.pipe.ts
import { Pipe, PipeTransform } from '@angular/core';

@Pipe({ name: 'taskStatusLabel' })
export class TaskStatusLabelPipe implements PipeTransform {
  transform(status: 'Todo' | 'InProgress' | 'Done'): string {
    return status === 'InProgress' ? 'In progress' : status === 'Todo' ? 'To do' : 'Done';
  }
}

// task-status-label.pipe.spec.ts
it('formats statuses for display', () => {
  expect(new TaskStatusLabelPipe().transform('InProgress')).toBe('In progress');
  expect(new TaskStatusLabelPipe().transform('Todo')).toBe('To do');
});
```

If the pipe uses `inject()` (for example `LOCALE_ID`), create it with `TestBed.runInInjectionContext(() => new MyPipe())`. Also test it once through a component template if its output depends on change detection (an impure pipe).

## Testing components

```ts
// task-card.ts
import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-task-card',
  template: `
    <h3>{{ title() }}</h3>
    <button type="button" (click)="completed.emit()">Mark done</button>
  `,
})
export class TaskCard {
  readonly title = input.required<string>();
  readonly completed = output<void>();
}

// task-card.spec.ts
import { TestBed } from '@angular/core/testing';
import { TaskCard } from './task-card';

describe('TaskCard', () => {
  async function setup() {
    TestBed.configureTestingModule({ imports: [TaskCard] });
    const fixture = TestBed.createComponent(TaskCard);
    fixture.componentRef.setInput('title', 'Write notes');   // what a parent's [title] binding would do
    await fixture.whenStable();                               // let Angular render
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, el, button: el.querySelector('button')! };
  }

  it('shows the title', async () => {
    const { el } = await setup();
    expect(el.querySelector('h3')?.textContent).toBe('Write notes');
  });

  it('emits completed when the button is clicked', async () => {
    const { fixture, button } = await setup();
    const spy = vi.fn();
    fixture.componentInstance.completed.subscribe(spy);

    button.click();

    expect(spy).toHaveBeenCalledOnce();
  });
});
```

Points that trip people up:

- **Nothing renders until change detection runs.** `createComponent` does not render synchronously. In zoneless apps (the default for new projects in recent versions) use `await fixture.whenStable()` after creating the component and after every change; older Zone.js-based projects call `fixture.detectChanges()`. The CLI's generated spec uses whichever matches the project.
- **Set inputs with `fixture.componentRef.setInput`**, never by assigning to the property: signal inputs are read-only, and `setInput` goes through the same path as a real binding. Since v20.1 you can also pass bindings when creating the component: `TestBed.createComponent(TaskCard, { bindings: [inputBinding('title', () => 'Write notes'), outputBinding('completed', spy)] })`, with both functions imported from `@angular/core`.
- **Simulate the user through the DOM**, not by calling component methods: `button.click()`, or for text fields set `input.value = 'x'` and `input.dispatchEvent(new Event('input'))`, then `await fixture.whenStable()`.
- **Replace heavy children** with `TestBed.overrideComponent(Parent, { remove: { imports: [Chart] }, add: { imports: [ChartStub] } })`, and component-level providers with `overrideComponent(..., { set: { providers: [...] } })`.
- **`errorOnUnknownElements`** in `configureTestingModule` turns a forgotten import into a failing test instead of a console warning.

Many teams also use Angular Testing Library (`@testing-library/angular`), which wraps `TestBed` and queries the DOM the way users and screen readers find things (`getByRole('button', { name: 'Mark done' })`), which encourages accessible markup.

## Component harnesses

A **component harness** is a class that knows how to interact with a component through its public behaviour: "click the Save button", "select the second option", "get the error text". Tests talk to the harness instead of to CSS selectors, so when the component's internal DOM changes, only the harness changes. Angular Material ships a harness for every component, and the CDK lets you write your own:

```ts
// task-form.spec.ts: TaskForm has a matInput with id="title" and a Save button that calls TaskApi.create
import { TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatButtonHarness } from '@angular/material/button/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { of } from 'rxjs';
import { TaskApi } from './task-api';
import { TaskForm } from './task-form';

it('saves a task', async () => {
  const fakeApi = { create: vi.fn(() => of({ id: '1', title: 'Write notes', status: 'InProgress' })) };
  TestBed.configureTestingModule({ imports: [TaskForm], providers: [{ provide: TaskApi, useValue: fakeApi }] });
  const fixture = TestBed.createComponent(TaskForm);
  const loader = TestbedHarnessEnvironment.loader(fixture);

  const title = await loader.getHarness(MatInputHarness.with({ selector: '#title' }));
  await title.setValue('Write notes');
  const save = await loader.getHarness(MatButtonHarness.with({ text: 'Save' }));
  await save.click();
  expect(fakeApi.create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Write notes' }));
});
```

```ts
// task-card.harness.ts: a harness for your own component
import { ComponentHarness } from '@angular/cdk/testing';

export class TaskCardHarness extends ComponentHarness {
  static hostSelector = 'app-task-card';

  private readonly heading = this.locatorFor('h3');
  private readonly doneButton = this.locatorFor('button');

  async getTitle() { return (await this.heading()).text(); }
  async markDone() { return (await this.doneButton()).click(); }
}
```

Harness methods are asynchronous, and the harness environment waits for change detection and pending work before and after each action, so tests need fewer `whenStable` calls. Publish a harness alongside each shared component of a design system, so consumers' tests survive your refactors.

## Common Mistakes

- **Forgetting to run change detection** (`await fixture.whenStable()` or `detectChanges()`), then concluding the template is broken.
- **Assigning to inputs** (`component.title = ...`) instead of `fixture.componentRef.setInput('title', ...)`.
- **Mocking `HttpClient` by hand** instead of using `provideHttpClientTesting`, or providing `provideHttpClientTesting()` before `provideHttpClient()`.
- **No `httpTesting.verify()`**, so unexpected or duplicate requests go unnoticed.
- **Calling `TestBed.configureTestingModule` after `inject` or `createComponent`**, which throws because the module is already built.
- **Asserting on an effect without `TestBed.tick()`**, so the effect has not run yet.
- **Testing implementation details**: calling private methods, asserting on CSS classes that only exist for styling, or counting change detection runs. Test what a user or a caller can observe.
- **Using browser APIs that `jsdom` doesn't implement** (`matchMedia`, `IntersectionObserver`, layout sizes) without stubs or Vitest browser mode, and getting `TypeError`s that look like app bugs.
- **Real timers and real time** (`setTimeout` of 300 ms, `new Date()`) in tests, which makes them slow and flaky; use fake timers and inject a clock.

## Key Takeaways

- `ng test` runs spec files with Vitest in new CLI projects and Karma with Jasmine in older ones; `TestBed` works the same in both, only mocks and fake timers differ.
- `TestBed` is a fresh DI container per test: configure providers, `TestBed.inject` services, `TestBed.createComponent` components, and replace dependencies with `useValue` fakes, like `ConfigureTestServices` in ASP.NET Core.
- Test `HttpClient` code with `provideHttpClient()` then `provideHttpClientTesting()`, answer requests with `HttpTestingController.expectOne(...).flush(...)`, and call `verify()` after each test.
- Signals are synchronous; effects need `TestBed.tick()`; `inject()`-based functions need `TestBed.runInInjectionContext`.
- Test components through their inputs (`setInput`), outputs (`subscribe`) and DOM, waiting for rendering with `whenStable()` (zoneless) or `detectChanges()` (Zone.js).
- Component harnesses hide DOM details behind a stable API; Angular Material provides one for every component.

## Interview Questions

### Junior (0–1 year)

**Q1. What is `TestBed`?**
It is Angular's testing utility that creates a test module and its dependency-injection container for each test. You configure it with `TestBed.configureTestingModule({ imports, providers })`, get services with `TestBed.inject(Service)`, and create components with `TestBed.createComponent(Component)`, which returns a fixture with the component instance and its rendered DOM. It is reset before every test, so tests don't share state.

**Q2. Which test runner does the Angular CLI use?**
New projects use Vitest, which became the default in v21; it runs tests in Node with a simulated DOM, or in real browsers with its browser mode. Projects created with older CLI versions use Karma, which runs tests in a real browser, with Jasmine as the test framework. Angular still supports Karma, and an experimental schematic helps migrate Jasmine specs to Vitest. `TestBed` code is the same in both; spies and fake timers differ.

**Q3. You changed an input in a component test, but the DOM still shows the old value. Why?**
The template only updates when change detection runs, and the test has to trigger or wait for it. In a zoneless project, call `await fixture.whenStable()` after the change; in a Zone.js-based project, call `fixture.detectChanges()`. Also make sure the input was set with `fixture.componentRef.setInput(...)`, not by assigning to the property, which signal inputs don't allow.

**Q4. How do you check that a component emitted an output?**
Subscribe to it in the test: `fixture.componentInstance.completed.subscribe(spy)` (an `output()` has a `subscribe` method), then trigger the behaviour through the DOM, for example `button.click()`, and assert `expect(spy).toHaveBeenCalledOnce()` or `toHaveBeenCalledWith(value)`. Since v20.1 you can also pass `outputBinding('completed', spy)` in the `bindings` option of `TestBed.createComponent`.

### Mid-level (2–4 years)

**Q5. How do you test a service that calls the API through `HttpClient`?**
Provide `provideHttpClient()` followed by `provideHttpClientTesting()`, inject the service and `HttpTestingController`, call the service method, then find the request with `expectOne(urlOrPredicate)`, assert on its method, parameters, headers and body, and answer it with `req.flush(body)`, or `flush(body, { status: 400, statusText: 'Bad Request' })` for an error. Convert the Observable with `firstValueFrom` before flushing and await it after. Call `httpTesting.verify()` in `afterEach` so stray requests fail the test. To test interceptors with the service, register them in `provideHttpClient(withInterceptors([...]))`.

**Q6. How do you mock a dependency in an Angular test, and why can't you just write `new TaskStore(fakeApi)`?**
Replace it through DI: `providers: [{ provide: TaskApi, useValue: { list: vi.fn(() => of(page)) } }]`, or `useClass` with a fake class, then get the class under test with `TestBed.inject`. Services that use `inject()` have no constructor parameters, and `inject()` only works inside an injection context, so `new TaskStore()` outside `TestBed` throws NG0203. If you really want a plain `new`, do it inside `TestBed.runInInjectionContext`. For providers declared on a component, use `TestBed.overrideComponent(..., { set: { providers } })`.

**Q7. How do you test an `effect`?**
Effects are scheduled rather than run synchronously, so after changing the signals they read, call `TestBed.tick()`, which runs pending effects (and change detection) before you assert. For example, set a filter signal, `TestBed.tick()`, then check that a fake storage's `setItem` was called. Inject anything the effect writes to (storage, document, a logger) through DI so the test can observe it. In older code you will see `TestBed.flushEffects()`, which `tick()` replaced.

**Q8. What are component harnesses, and why use them instead of `querySelector`?**
A harness is a class, built on `@angular/cdk/testing`, that exposes a component's behaviour as asynchronous methods: `getTitle()`, `markDone()`, `setValue()`. Tests use `TestbedHarnessEnvironment.loader(fixture).getHarness(MatButtonHarness.with({ text: 'Save' }))` instead of CSS selectors, so internal DOM changes break the harness in one place, not hundreds of tests. Harnesses also wait for change detection and async work automatically. Angular Material provides one for every component, and design systems should ship harnesses for theirs.

**Q9. How do you unit-test a functional route guard?**
A functional guard calls `inject()`, so run it in an injection context: configure `TestBed` with `provideRouter([])` and fakes for the services the guard reads, then call `TestBed.runInInjectionContext(() => authGuard(route, state))`. Assert on the result: `true`, or a `UrlTree` you can serialise with `Router.serializeUrl` and compare to `'/login'`. To test it together with the router, define routes using the guard and use `RouterTestingHarness.create()` with `navigateByUrl`, then check which component rendered.

**Q10. What changes when migrating tests from Karma and Jasmine to Vitest?**
The builder changes to `@angular/build:unit-test`, Karma's config files go, and the experimental `refactor-jasmine-vitest` schematic rewrites `spyOn`/`jasmine.createSpy` to `vi.spyOn`/`vi.fn` and adjusts matchers; complex spies need manual work. `fakeAsync`, `tick` and `waitForAsync` depend on Zone.js, so either add the Zone.js Vitest patch or move to native `async`/`await` and Vitest fake timers. Tests now run in a simulated DOM by default, so browser APIs `jsdom` lacks (`matchMedia`, layout, `IntersectionObserver`) need stubs, or the affected tests run in Vitest's browser mode. Migrate in batches and compare pass rates and coverage before and after.

### Senior (5+ years)

**Q11. Design the test strategy for an Angular client of the Task API, and compare it with how you test the API itself.**
On the API side you would unit-test services with xUnit and fakes, and test endpoints in-process with `WebApplicationFactory`, which runs the real pipeline (routing, filters, `ValidationFilter`, auth) against a test database. The Angular side mirrors that. Many fast unit tests for logic with no DOM: the error normaliser, mappers, stores, guards, pipes. Component tests for each screen's behaviour, with `HttpTestingController` answering requests using the API's real response shapes (copied from Swagger or generated from the OpenAPI document). A small number of Playwright tests run the real app against the real API for the critical journeys ([End-to-end testing](../33-end-to-end-testing/notes.md)). Contract checks, generated clients or schema validation, catch API drift between the two. Recommendation: put most effort in component tests with realistic HTTP fakes, keep end-to-end tests few and focused on journeys, and make the API's OpenAPI document the shared source of truth so client fakes cannot silently diverge.

**Q12. After moving to zoneless change detection, a third of the component tests fail intermittently in CI. How do you approach it?**
Most such failures come from tests that relied on Zone.js doing work implicitly: `fixture.detectChanges()` sprinkled to force rendering, `fakeAsync` and `tick()` to drive timers, or `fixture.autoDetectChanges()`. Without Zone.js, rendering happens when Angular's scheduler runs, so tests must wait for it: replace forced detection with `await fixture.whenStable()` after each interaction, use harnesses (which wait for stability themselves), and replace `fakeAsync` with Vitest fake timers or real `async`/`await`. Intermittent failures also point to real timers and shared state: find them by running the failing files repeatedly with a fixed seed and in isolation. Recommendation: fix the waiting model rather than adding retries, use harnesses or `whenStable` consistently, ban real timers in unit tests, and enable retries in CI only as a temporary measure with a tracked list of quarantined tests.

**Q13. The unit test suite has grown to 4,000 tests and takes 15 minutes in CI. How do you make it fast again?**
Measure where the time goes (Vitest reports per-file durations) before changing anything. Typical causes: tests that render whole feature trees when they test one component (replace heavy children with stubs or test smaller units), real timers and debounces, very large `TestBed` setups imported into every spec, and running in real browsers when a simulated DOM would do. Then use the tooling: Vitest runs test files in parallel workers, a large workspace can run each project's tests as separate parallel CI jobs, and watch mode reruns only the affected tests while developers work. Move tests that only check logic out of `TestBed` entirely. Recommendation: profile, then fix the slowest 10% of files first, which usually removes most of the time; keep real-browser runs for the small set of tests that need real layout or browser APIs.

**Q14. Management wants 90% line coverage enforced in CI. What is your position?**
Coverage shows what was never executed, which is useful, but a high number doesn't show that the behaviour was checked: tests without meaningful assertions, or tests of trivial code, raise it just as much. A hard global threshold pushes teams to test getters and generated code and to avoid refactoring. Better: track coverage trends per area, require coverage of changed lines in pull requests so new code comes with tests, set higher expectations for critical logic (auth, money, the error normaliser) than for presentational components, and check test quality with reviews or occasional mutation testing. Recommendation: no single global gate; enforce coverage on changed code, protect critical modules with explicit tests, and report the trend rather than chasing a number.

> **Note:** Related questions answered elsewhere: [End-to-end testing](../33-end-to-end-testing/notes.md) (Playwright against the real app and API), [Signals](../06-signals/notes.md) (how `computed` and `effect` work), [Dependency injection and services](../11-dependency-injection-and-services/notes.md) (providers, `useValue`, injection context), [Change detection and zoneless](../35-change-detection-and-zoneless/notes.md) (what zoneless changes).

## References

- [Angular: Testing overview](https://angular.dev/guide/testing)
- [Angular: Basics of testing components](https://angular.dev/guide/testing/components-basics)
- [Angular: Component testing scenarios](https://angular.dev/guide/testing/components-scenarios)
- [Angular: Testing services](https://angular.dev/guide/testing/services)
- [Angular: Testing pipes](https://angular.dev/guide/testing/pipes)
- [Angular: HTTP client testing](https://angular.dev/guide/http/testing)
- [Angular: Migrating from Karma to Vitest](https://angular.dev/guide/testing/migrating-to-vitest)
- [Angular: Component harnesses overview](https://angular.dev/guide/testing/component-harnesses-overview)
- [Angular API: `TestBed`](https://angular.dev/api/core/testing/TestBed)
- [Vitest documentation](https://vitest.dev/guide/)
- [Angular Testing Library](https://testing-library.com/docs/angular-testing-library/intro/)
- [Microsoft Learn: Integration tests in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/test/integration-tests)
