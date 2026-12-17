# End-to-End Testing

> Angular · Topic 33 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

An **end-to-end (E2E) test** drives a real browser through the real Angular app, which talks to the real ASP.NET Core API and a real database. It is the only kind of test that proves the pieces work together: the dev proxy forwards `/api`, the login flow stores the token, the interceptor attaches it, the API validates the request, and the error message appears next to the right field. The price is speed and stability, so a team writes few of them, for the journeys that matter most. This note uses **Playwright** (from Microsoft), which the Angular CLI offers when you run `ng e2e`. It covers where E2E tests fit, setting up Playwright to start both the Angular app and the Task API, logging in once instead of in every test, creating test data through the API, locators and assertions, mocking where the real API is not the point, and debugging failures in CI.

## Where end-to-end tests fit

| | Unit and component tests ([Topic 32](../32-unit-and-component-testing/notes.md)) | API integration tests (`WebApplicationFactory`) | End-to-end tests (Playwright) |
| --- | --- | --- | --- |
| What is real | One class or component | The ASP.NET Core pipeline, usually with a test database | Browser, Angular app, dev server or production build, API, database |
| What is faked | Everything around it (`HttpTestingController`) | The client, sometimes external services | Ideally nothing; sometimes one external service |
| Speed | Milliseconds | Tens of milliseconds | Seconds per test |
| Catches | Logic and template bugs | Routing, filters, validation, auth, EF queries | Wiring, configuration, proxy, CORS, auth flows, real data shapes |
| How many | Thousands | Hundreds | Tens |

The usual shape is a pyramid: many fast tests at the bottom, a thin layer of E2E tests at the top covering login, the main create-edit-delete journeys and anything that broke in production before.

## Setting up Playwright in an Angular workspace

Either let the Angular CLI add it, or install Playwright directly:

```bash
ng e2e                              # with no e2e target, offers Playwright, Cypress, Nightwatch, WebdriverIO or Puppeteer
npm init playwright@latest          # or directly: adds @playwright/test, playwright.config.ts and a tests folder
npx playwright install chromium     # download a browser (CI: npx playwright install --with-deps chromium)

npx playwright test                 # run everything, headless
npx playwright test --ui            # UI mode: watch, time-travel through each step
npx playwright test --debug         # step through with the inspector
npx playwright codegen http://localhost:4200   # record clicks into test code
npx playwright show-report          # open the HTML report of the last run
```

Choosing Playwright in `ng e2e` installs the community `playwright-ng-schematics` package, which adds an `e2e` target to `angular.json` so `ng e2e` runs Playwright. Keep the tests in an `e2e/` folder at the workspace root, outside `src/`: `ng test` only picks up spec files under the project's source root, so the two kinds of tests never mix. Old Angular projects may still contain Protractor tests; Protractor is deprecated and no longer maintained, so those tests need rewriting.

## Starting the Angular app and the API for the tests

Playwright's `webServer` option starts processes before the tests and waits until a URL answers. An array starts several, here the Task API and the Angular dev server with its proxy ([Dev proxy, CORS and configuration](../24-dev-proxy-cors-and-configuration/notes.md)):

```ts
// playwright.config.ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,              // a forgotten test.only fails the CI run
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:4200',        // page.goto('/tasks') and request.post('/api/...') are relative to this
    trace: 'on-first-retry',                 // a full recording of every failed test that was retried
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
  ],
  webServer: [
    {
      name: 'API',
      command: 'dotnet run --project ../TaskApi --launch-profile https',   // path to the API project
      url: 'https://localhost:7060/Health/live',
      ignoreHTTPSErrors: true,               // the development certificate is not trusted on CI machines
      timeout: 120_000,                      // first run includes a build
      reuseExistingServer: !process.env.CI,  // locally, reuse the API you already have running
    },
    {
      name: 'Angular',
      command: 'npm start',                  // ng serve, with proxy.conf.json forwarding /api to the API
      url: 'http://localhost:4200',
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
```

- The URL must return a 2xx, 3xx or 400–403 status before tests start. The Task API's `/Health/live` endpoint includes its SQL Server check, so it returns success only when the database is reachable, and it is anonymous and excluded from rate limiting, so polling it is safe.
- The API process inherits Playwright's environment variables. The Task API refuses to start without a reachable database, its signing keys and the `TASK_MNG_ADMIN_PWD` variable, so a CI job sets `TASK_MNG_ADMIN_PWD`, `ConnectionStrings__DefaultConnection` and the `jwt__PublicKeyPath`/`jwt__PrivateKeyPath` settings as environment variables (ASP.NET Core reads `__` as the `:` section separator), points the connection string at a SQL Server service container with migrations applied, and generates a key pair for the run.
- Testing against `ng serve` is convenient; testing against the production build (`ng build`, served the way production serves it) catches build-only problems such as budgets, minification and `MapFallbackToFile` routes ([Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md)). Many teams run E2E against the dev server on pull requests and against a deployed staging environment after merge.

## Logging in: it depends on where the app keeps its session

Logging in through the form in every test is slow and repeats the same steps hundreds of times. Playwright's answer is a **setup project** that logs in once and saves the browser's **storage state** (cookies, `localStorage` and, if asked, IndexedDB) to a file that every test starts from. Whether that works depends on where your app keeps the session:

| Session kept in | Captured by storage state? | Approach |
| --- | --- | --- |
| `HttpOnly` cookie (cookie auth or a BFF) | Yes | Setup project + `storageState` |
| `localStorage` | Yes | Setup project + `storageState` |
| IndexedDB | Only with `storageState({ path, indexedDB: true })` | Setup project + `storageState` |
| `sessionStorage` | No | Save it in setup; restore it with `context.addInitScript` (Playwright's documented workaround) |
| Memory only | No; a reload logs the user out | Log in at the start of each test, then navigate inside the app |

For an app whose session survives a reload, the documented pattern is:

```ts
// e2e/auth.setup.ts
import { test as setup, expect } from '@playwright/test';

setup('log in once', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(process.env.E2E_USER_EMAIL ?? '');
  await page.getByLabel('Password').fill(process.env.E2E_USER_PASSWORD ?? '');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();   // wait until login finished

  await page.context().storageState({ path: 'playwright/.auth/user.json' });
});

// playwright.config.ts, in projects:
// { name: 'chromium', use: { ...devices['Desktop Chrome'], storageState: 'playwright/.auth/user.json' }, dependencies: ['setup'] }
```

Add `playwright/.auth` to `.gitignore`: the file contains live session tokens. For several roles, save one file per role (`admin.json`, `user.json`) and pick one per file or `describe` block with `test.use({ storageState: 'playwright/.auth/admin.json' })`.

The Angular client in [Authentication and authorization](../23-authentication-and-authorization/notes.md) keeps the Task API's access token in memory, so a reload loses it and storage state has nothing to capture. Two consequences: each test logs in first (a fixture, below), and after logging in a test must move around **by clicking links**, because `page.goto('/tasks/new')` reloads the app and logs the user out. That second rule surprises everyone the first time.

## Test data: create it through the API, per test

Tests that share data interfere: one test deletes the project another is reading, and parallel workers make it random. Each test should create what it needs, with unique names, and remove it afterwards. Playwright **fixtures** do this cleanly: setup before `use`, teardown after, even when the test fails.

```ts
// e2e/fixtures.ts
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';

const appUrl = 'http://localhost:4200';   // API calls go through the dev proxy, like the app's
const user = { email: process.env.E2E_USER_EMAIL ?? '', password: process.env.E2E_USER_PASSWORD ?? '' };
type Project = { id: string; name: string };

export const test = base.extend<{ project: Project; loggedInPage: Page }, { api: APIRequestContext }>({
  // One API login per worker, used only to seed and clean up data.
  api: [async ({ playwright }, use, workerInfo) => {
    const clientId = { 'X-ClientId': `e2e-worker-${workerInfo.parallelIndex}` };   // own rate-limit bucket
    const anonymous = await playwright.request.newContext({ baseURL: appUrl, extraHTTPHeaders: clientId });
    const login = await anonymous.post('/api/auth/login', { data: user });
    expect(login.ok()).toBe(true);
    const { accessToken } = await login.json();
    await anonymous.dispose();

    const api = await playwright.request.newContext({
      baseURL: appUrl,
      extraHTTPHeaders: { ...clientId, Authorization: `Bearer ${accessToken}` },
    });
    await use(api);
    await api.dispose();
  }, { scope: 'worker' }],

  // A fresh project for every test that asks for one, deleted afterwards (its tasks cascade).
  project: async ({ api }, use, testInfo) => {
    const res = await api.post('/api/Project', {
      data: { name: `E2E ${testInfo.testId}`, description: 'Created by an end-to-end test', dueDate: '2099-12-31' },
    });
    expect(res.status()).toBe(201);
    const project: Project = await res.json();
    await use(project);
    await api.delete(`/api/Project/${project.id}`);
  },

  // The client keeps its token in memory, so every test logs in through the form.
  loggedInPage: async ({ page }, use) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password').fill(user.password);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
    await use(page);
  },
});

export { expect } from '@playwright/test';
```

The test user itself is created by a setup file, so a fresh database works too. The Task API answers a duplicate registration with a deliberately vague 400 (it doesn't reveal which emails exist), which the setup accepts on a reused database:

```ts
// e2e/user.setup.ts
import { test as setup, expect } from '@playwright/test';

setup('make sure the test user exists', async ({ request }) => {
  const res = await request.post('/api/auth/register', {
    data: { firstName: 'E2E', lastName: 'User', email: process.env.E2E_USER_EMAIL, password: process.env.E2E_USER_PASSWORD },
  });
  if (!res.ok()) {
    expect(await res.json()).toEqual({ errors: ['Unable to register with the provided details.'] });
  }
});
```

Seeding through the API (rather than SQL scripts) keeps the tests independent of the schema and exercises the same validation real users hit. Use SQL or a seeding endpoint only for data the API can't create, and keep such endpoints out of production builds.

## Writing tests: locators and web-first assertions

```ts
// e2e/tasks.spec.ts
import { test, expect } from './fixtures';

test('creates a task in a project', async ({ loggedInPage: page, project }) => {
  await page.getByRole('link', { name: 'New task' }).click();             // navigate inside the app, no reload
  await page.getByLabel('Title').fill('Write end-to-end tests');
  await page.getByLabel('Description').fill('Cover the create-task journey');
  await page.getByLabel('Project').selectOption({ label: project.name });
  await page.getByLabel('Due date').fill('2099-12-31');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('row', { name: /Write end-to-end tests/ })).toBeVisible();
});

test('shows the API validation message next to the field', async ({ loggedInPage: page, project }) => {
  await page.getByRole('link', { name: 'New task' }).click();
  await page.getByLabel('Title').fill('Past task');
  await page.getByLabel('Description').fill('Due date is in the past');
  await page.getByLabel('Project').selectOption({ label: project.name });
  await page.getByLabel('Due date').fill('2020-01-01');                   // only the server checks this rule
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText('The Due Date must be in the future.')).toBeVisible();
});
```

- **Locate elements the way users find them**: `getByRole` with an accessible name, `getByLabel`, `getByText`, and `getByTestId` (a `data-testid` attribute) only when there is no user-facing handle. These survive CSS and markup changes, and they fail when the page is inaccessible, which is a bonus ([Accessibility](../29-accessibility/notes.md)).
- **Assertions retry.** `await expect(locator).toBeVisible()` keeps checking until it passes or the timeout (5 seconds by default) runs out, and actions such as `click()` wait for the element to be visible, enabled and stable. Never add `page.waitForTimeout(2000)`; wait for something the user would see.
- **Assert on outcomes**, such as the new row or the error text, not on internals such as which requests were made.
- **Fail on console errors.** Collect them with `page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))` and `page.on('pageerror', (e) => errors.push(e.message))`, then `expect(errors).toEqual([])` at the end, so a test notices an exception the UI swallowed.
- **Accessibility scans** fit here too: `@axe-core/playwright` runs axe against the rendered page with `const results = await new AxeBuilder({ page }).analyze()`, then `expect(results.violations).toEqual([])`.

## Mocking the network when the real API is not the point

Some states are hard to produce with the real API: a 500, a timeout, an empty list for a user who has data, a 429. `page.route` intercepts requests from the page and answers them:

```ts
test('shows a friendly message when the API fails', async ({ loggedInPage: page }) => {
  await page.route('**/api/Task*', (route) =>
    route.fulfill({ status: 500, json: { title: 'Internal Server Error', status: 500, detail: 'Internal server error' } }),
  );
  await page.getByRole('link', { name: 'Tasks' }).click();
  await expect(page.getByRole('alert')).toContainText('Something went wrong');
});
```

Keep mocked tests few and labelled as such: every mocked response is a copy of the API's contract that can drift. For most error-state coverage, component tests with `HttpTestingController` ([Topic 32](../32-unit-and-component-testing/notes.md)) are faster and just as convincing.

## Running against the Task API: rate limits and parallel workers

The Task API's rate limiter is written into `Program.cs`, not configuration: a token bucket of 10 requests per 5 seconds per `X-ClientId` header (requests without the header share one `anonymous` bucket), chained with a global concurrency limit of 5 requests with no queue. A parallel E2E run hits both and gets `429 Too Many Requests` failures that look random. Mitigations, from cheapest:

- Run few workers against this API (`workers: 2` above), and give API seeding calls their own `X-ClientId` per worker, as the fixture does.
- Check which `X-ClientId` the browser's requests carry; if the app's interceptor ([HTTP interceptors](../22-http-interceptors/notes.md)) sends one constant value, every test browser shares one bucket.
- Make the limits configurable (an API change), so a test environment can raise them, the same way the connection string is overridden.

## Debugging failures, locally and in CI

| Tool | Use it for |
| --- | --- |
| `npx playwright test --ui` | Writing tests: watch mode, a timeline with DOM snapshots for every step |
| `npx playwright test --debug` | Pausing at each action with the inspector |
| Trace viewer (`trace: 'on-first-retry'`, then `npx playwright show-trace trace.zip`, or open it from the HTML report) | CI failures: every action, DOM snapshot, console message and network request of the failed attempt |
| HTML report (`npx playwright show-report`) | Overview of a run, with screenshots and traces attached; upload `playwright-report/` as a CI artifact |
| `npx playwright codegen http://localhost:4200` | Recording a first draft and finding good locators |

A test that passes on retry is **flaky**, and Playwright reports it as such. Treat flaky tests as bugs: the usual causes are shared data, a missing wait for an outcome, animations, or a dependency on test order.

## Compared with testing in .NET

| .NET | Angular + Playwright |
| --- | --- |
| `WebApplicationFactory<Program>` integration tests (in-process, test server) | The closest equivalent is an API-level test with Playwright's `request` fixture; real E2E adds the browser and the Angular app |
| xUnit fixtures (`IClassFixture`, `IAsyncLifetime`) | Playwright fixtures, test-scoped or `{ scope: 'worker' }` |
| A test database per run, migrations applied at start | The same database setup, behind the API that `webServer` starts |
| Playwright for .NET (`Microsoft.Playwright`, with NUnit, MSTest or xUnit integration) | Playwright Test in TypeScript; same browser engine and API, different language and runner |

## Common Mistakes

- **Too many E2E tests**, covering every validation rule and edge case that component or API tests should cover, so the suite takes an hour and nobody trusts it.
- **Tests that depend on each other or on existing data** ("the project named Demo"), which break when run alone, in a different order or in parallel.
- **Fixed sleeps** (`waitForTimeout`) instead of web-first assertions, which make tests both slow and flaky.
- **CSS and XPath selectors** tied to markup (`div > ul li:nth-child(2) button`) instead of roles, labels and text.
- **`page.goto` after logging in** when the app keeps its token in memory, which reloads the app and silently logs out.
- **Committing `playwright/.auth/`** or real credentials; use environment variables and CI secrets.
- **Ignoring the API's startup requirements in CI** (database, keys, environment variables), so the `webServer` times out with no obvious cause; read the API's output in the log, labelled by the server `name`.
- **Running many workers against a rate-limited API** and chasing the resulting 429s as flaky tests.
- **Retrying flaky tests forever** instead of fixing them; retries hide real race conditions in the app too.

## Key Takeaways

- E2E tests run a real browser against the real Angular app, API and database; keep them few and focused on critical journeys.
- `ng e2e` offers Playwright (via `playwright-ng-schematics`), or `npm init playwright@latest` adds it directly; keep tests in `e2e/`, outside `src/`.
- `webServer` starts the API and the Angular dev server before tests and waits for a URL; the API needs its database, keys and environment variables in CI too.
- Storage state reuses a login only if the session lives in cookies, `localStorage` or IndexedDB; for in-memory tokens, log in per test and navigate by clicking.
- Create test data per test through the API with fixtures, use unique names and clean up in teardown.
- Use role and label locators with web-first assertions, mock with `page.route` only for states the real API can't produce, and debug CI failures with traces.

## Interview Questions

### Junior (0–1 year)

**Q1. What is an end-to-end test, and how is it different from a component test?**
An end-to-end test drives a real browser through the running application, which calls the real API and database, the way a user would: open the page, fill the form, click Save, check the result. A component test renders one component in a test DOM with its dependencies faked, for example with `HttpTestingController` answering HTTP calls. E2E tests catch wiring and configuration problems that component tests can't (proxy, auth flow, real response shapes), but they are slower and more fragile, so there are far fewer of them.

**Q2. What does `ng e2e` do in a new Angular project?**
New projects have no end-to-end target, so `ng e2e` offers to add one: Playwright, Cypress, Nightwatch, WebdriverIO or Puppeteer. Choosing Playwright installs `playwright-ng-schematics`, which configures an `e2e` target so `ng e2e` runs Playwright tests. Older projects may contain Protractor tests from the time it was the default; Protractor is deprecated and no longer maintained.

**Q3. Why prefer `getByRole` and `getByLabel` over CSS selectors?**
They find elements the way users and assistive technologies do, by role and accessible name ("the Save button", "the Title field"), so they keep working when class names, wrappers or element order change. They also fail when a control has no accessible name, which surfaces accessibility bugs. CSS or XPath selectors tied to markup structure break on harmless refactors. Use `getByTestId` only when nothing user-facing identifies the element.

**Q4. Why is `await page.waitForTimeout(2000)` a bad idea?**
It waits a fixed time: too long and the suite is slow, too short on a busy CI machine and the test fails. Playwright actions already wait for elements to be visible, enabled and stable, and web-first assertions such as `await expect(locator).toBeVisible()` retry until they pass or time out. Wait for the outcome the user would see, such as the new row or the error text, not for a period of time.

**Q5. What does the `webServer` option in `playwright.config.ts` do?**
It starts one or more processes before the tests, such as `npm start` for the Angular dev server and `dotnet run` for the API, and waits until each configured URL responds. `reuseExistingServer: !process.env.CI` lets developers keep their own servers running locally while CI always starts fresh ones. `timeout` covers slow first builds, and `ignoreHTTPSErrors` allows a development certificate.

### Mid-level (2–4 years)

**Q6. How do you avoid logging in at the start of every test?**
Use a setup project that logs in once and saves the context's storage state with `page.context().storageState({ path })`, then give the test projects `storageState: 'playwright/.auth/user.json'` and `dependencies: ['setup']`. Every test starts with those cookies and `localStorage` values. This only works if the app's session survives a reload: cookies, `localStorage` or IndexedDB (with `indexedDB: true`). Tokens in `sessionStorage` need the documented `addInitScript` workaround, and tokens held only in memory can't be restored, so those tests log in through a fixture. Keep `playwright/.auth` out of git.

**Q7. How do you manage test data for E2E tests?**
Each test creates its own data and removes it, so tests can run alone, in any order and in parallel. A Playwright fixture calls the API (for the Task API, `POST /api/Project` with an authenticated request context), hands the created entity to the test, and deletes it after `use()` even when the test fails. Names include something unique, such as the test id. Seeding through the API keeps tests independent of the database schema. Reference data that every test needs (roles, the test user) comes from a setup project or the API's own seeding, and CI starts from a fresh database.

**Q8. When do you mock the network in an E2E test, and when do you use the real API?**
Use the real API for the journeys the suite exists to protect: that is the point of E2E. Mock with `page.route(...).fulfill(...)` for states the real system can't produce on demand, such as a 500, a slow response, a 429 or a third-party outage, and say in the test name that it is mocked. Most error-state coverage is cheaper in component tests with `HttpTestingController`. Every mocked response is a copy of the API contract, so keep them few and derived from real responses.

**Q9. A test passes locally but fails in CI about one time in five. How do you investigate?**
Enable `trace: 'on-first-retry'` (or `retain-on-failure`) and open the trace from the HTML report artifact: it shows each action, the DOM before and after, console messages and network calls, which usually reveals the cause. Common ones are a missing wait for an outcome (asserting before the save finished), shared or leftover data, animations, a slower CI machine exposing a race in the app, rate limiting from parallel workers, and test order dependencies. Reproduce locally with `--repeat-each=20` and the same worker count. Fix the cause; don't raise timeouts or add sleeps.

**Q10. How do you test that admin-only screens are hidden from normal users?**
Prepare one session per role, for example a setup project that saves `playwright/.auth/admin.json` and `user.json`, or fixtures that log in as each role. Then write tests with `test.use({ storageState: ... })` (or the matching fixture) that check what each role sees: the admin can open the admin area, and the normal user doesn't see the link and is redirected or shown "forbidden" when opening the URL directly. Also test the API itself (a 403 for the user role), because hiding UI is not security; that test belongs in the API's integration tests.

**Q11. What breaks when E2E tests run in parallel against one shared backend?**
Shared data: tests that edit or delete the same records, or count rows, interfere; per-test data with unique names fixes it. Shared accounts: one test logging out or changing a password affects others, so use separate accounts per worker for tests that change account state. Server limits: the Task API's rate limiter allows 10 requests per 5 seconds per `X-ClientId` and 5 concurrent requests overall, so many workers produce 429s. Limit workers, give each worker its own client id for API calls, or make the limits configurable for test environments.

### Senior (5+ years)

**Q12. How would you decide which journeys get E2E tests for the Task Management client?**
Start from risk and value: what would hurt most if it broke unnoticed, and what can only be verified with everything running. For this client that is register and login (proxy, tokens, interceptor), the create-edit-delete task flow including a server-side validation error shown on the field, role-based access to the admin area, and session expiry with refresh. Everything else, such as each validation rule, formatting, empty and error states, belongs in component tests and API integration tests, which are faster and more precise. Review the list when production incidents happen: a bug that escaped is a candidate for one new E2E test. Recommendation: about ten to twenty journeys run on every pull request, a time budget for the whole suite (for example under ten minutes), and a rule that new E2E tests must justify why a lower-level test can't catch the same failure.

**Q13. Design the environment E2E tests run in, for an Angular app and an ASP.NET Core API with SQL Server.**
Options are the developer setup (`webServer` starting `ng serve` and `dotnet run`), Docker Compose (the API, a SQL Server container and the built Angular app behind the same web server as production), or a deployed staging environment. Per pull request, a disposable environment is best: a fresh database with migrations applied, generated signing keys, secrets from the CI store, and the production build of the Angular app, so build and hosting problems show up too. Staging adds infrastructure realism (TLS, real hosting, configuration) but is shared, so tests there must be read-mostly or fully self-cleaning. Recommendation: Docker Compose per pull request with the production build and a fresh database, plus a small smoke suite against staging after each deployment.

**Q14. The E2E suite has become flaky and slow, and developers rerun CI until it passes. What do you do?**
Measure first: Playwright reports flaky tests (passed on retry) and per-test durations, so list the worst offenders. Quarantine tests that fail intermittently (tag them and run them in a separate, non-blocking job) so the main suite is trusted again, and fix them by cause: missing waits for outcomes, shared data, order dependencies, environment limits such as rate limiting. Move tests that check details rather than journeys down to component or API tests. Speed up the rest with API-based setup instead of UI steps, reused sessions where the app allows it, sharding across CI machines, and parallel workers sized to what the backend can handle. Recommendation: a zero-flake policy on the blocking suite, quarantine with an owner and a deadline, and a per-pull-request time budget enforced in CI.

**Q15. The team knows C# better than TypeScript. Should the E2E tests use Playwright for .NET instead?**
Playwright for .NET (`Microsoft.Playwright`, with NUnit, MSTest or xUnit integration) drives the same browsers with the same locator and assertion model, so either works technically. The TypeScript runner has more built in for this use: `webServer`, setup projects and dependencies, fixtures, UI mode, the HTML report and test generation are designed around it, and the tests live next to the Angular code, so front-end developers maintain them in the same pull request as the UI change. C# tests fit when the same team owns API and UI tests and wants one language, or when tests must share .NET helpers and data builders. Recommendation: write E2E tests in TypeScript in the Angular repository so they change with the UI, and keep API-level integration tests in C# with `WebApplicationFactory`.

> **Note:** Related questions answered elsewhere: [Unit and component testing](../32-unit-and-component-testing/notes.md) (`TestBed`, `HttpTestingController`, test strategy across layers), [Authentication and authorization](../23-authentication-and-authorization/notes.md) (where the client keeps tokens), [Dev proxy, CORS and configuration](../24-dev-proxy-cors-and-configuration/notes.md) (the `/api` proxy), [Building and deploying with ASP.NET Core](../41-building-and-deploying-with-aspnet-core/notes.md) (CI pipelines and Docker Compose).

## References

- [Angular CLI: `ng e2e`](https://angular.dev/cli/e2e)
- [Playwright: Installation](https://playwright.dev/docs/intro)
- [Playwright: Authentication](https://playwright.dev/docs/auth)
- [Playwright: Web server](https://playwright.dev/docs/test-webserver)
- [Playwright: Fixtures](https://playwright.dev/docs/test-fixtures)
- [Playwright: Locators](https://playwright.dev/docs/locators)
- [Playwright: Best practices](https://playwright.dev/docs/best-practices)
- [Playwright: Mock APIs](https://playwright.dev/docs/mock)
- [Playwright: Trace viewer](https://playwright.dev/docs/trace-viewer-intro)
- [Playwright: Accessibility testing](https://playwright.dev/docs/accessibility-testing)
- [Playwright for .NET](https://playwright.dev/dotnet/docs/intro)
- [playwright-ng-schematics on npm](https://www.npmjs.com/package/playwright-ng-schematics)
- [Microsoft Learn: Integration tests in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/test/integration-tests)
