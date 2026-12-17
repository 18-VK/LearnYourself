# Real-Time Updates with SignalR

> Angular · Topic 25 · Examples run in an Angular CLI app (setup: [Topic 1](../01-overview-cli-and-project-structure/notes.md))

HTTP is request and response: the client asks, the server answers. Some screens need the server to speak first: a task changed by a colleague, a stock level, a job that finished. ASP.NET Core SignalR keeps a connection open between browser and server and lets either side call methods on the other. The browser side is the `@microsoft/signalr` npm package. This note adds a small hub to the Phase 2 Task API (which has none today), then wraps the client in an Angular service that handles the connection lifecycle, automatic reconnect and the access token, and exposes hub events as Observables and signals.

## What SignalR Adds Over Raw WebSockets

Phase 3 compares [long polling, Server-Sent Events and WebSockets](../../../Phase3-FrontEnd/04-browser-platform/03-networking-cors-caching/notes.md#real-time-updates-long-polling-server-sent-events-and-websockets). SignalR sits on top of them:

| Concern | Raw `WebSocket` | SignalR |
| --- | --- | --- |
| Transport | WebSockets only | Negotiates WebSockets, falls back to Server-Sent Events, then long polling |
| Message format | Bytes or strings you define | Named method calls with JSON (or MessagePack) arguments |
| Reconnect | Write it yourself | `withAutomaticReconnect()` |
| Keep-alive and dead-connection detection | Write it yourself | Built-in pings (client sends every 15 s, times out after 30 s of silence by default) |
| Addressing | One socket | `Clients.All`, `Clients.Group(...)`, `Clients.User(...)`, `Clients.Caller` |
| Authentication | Token in the URL or first message | ASP.NET Core authentication, `[Authorize]` on the hub |
| Scale-out | Your problem | Redis backplane or Azure SignalR Service |

The C# side maps closely:

| ASP.NET Core / .NET | Angular / JavaScript client |
| --- | --- |
| `Hub<ITaskClient>` on the server | The server end of the connection |
| `Clients.Group(g).TaskChanged(evt)` | `connection.on('TaskChanged', handler)` |
| Public hub method `JoinProject(Guid)` | `connection.invoke('JoinProject', projectId)` |
| .NET client `HubConnectionBuilder().WithUrl(...).WithAutomaticReconnect()` | `new HubConnectionBuilder().withUrl(...).withAutomaticReconnect()` |
| `IHubContext<TaskHub, ITaskClient>` in a controller | (nothing: the client only receives) |

## A Hub for the Task API

The hub pushes a `TaskChanged` event to everyone watching a project when a task's status changes. A strongly typed client interface (`Hub<ITaskClient>`) means the compiler checks the method names you call on clients.

```csharp
// Src/API/Hubs/TaskHub.cs
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

public record TaskChangedEvent(Guid TaskId, Guid? ProjectId, string Status, string ChangedBy);

public interface ITaskClient
{
    Task TaskChanged(TaskChangedEvent change);
}

[Authorize]
public class TaskHub : Hub<ITaskClient>
{
    // Called by the browser: start receiving events for one project
    public Task JoinProject(Guid projectId) =>
        Groups.AddToGroupAsync(Context.ConnectionId, $"project:{projectId}");

    public Task LeaveProject(Guid projectId) =>
        Groups.RemoveFromGroupAsync(Context.ConnectionId, $"project:{projectId}");
}
```

The controller publishes after a successful update, through `IHubContext`, which can reach clients from outside the hub:

```csharp
// TaskController: inject IHubContext<TaskHub, ITaskClient> hub
[HttpPatch("{Id:guid}/status")]
public async Task<ActionResult<TaskResponse>> UpdateStatus([FromBody] UpdateTaskStatusRequest obj, [FromRoute] Guid Id, CancellationToken ct)
{
    // ... existing code that updates and maps to response ...
    await _hub.Clients.Group($"project:{response.ProjectId}")
        .TaskChanged(new TaskChangedEvent(Id, response.ProjectId, response.Status!, User.FindFirst("sub")!.Value));
    return Ok(response);
}
```

In a stricter Clean Architecture layout, the Application layer would define an `ITaskNotifier` interface and an API-layer class would implement it with `IHubContext`, so services do not depend on SignalR.

### Wiring it into `Program.cs`

Four things are specific to this API:

```csharp
builder.Services.AddSignalR();

// 1. Browsers cannot set an Authorization header on WebSockets or Server-Sent Events,
//    so the JS client sends the token as ?access_token=...; read it for hub paths only.
//    (Inside AddJwtBearer in AuthInfrastructure.cs)
options.Events = new JwtBearerEvents
{
    OnMessageReceived = context =>
    {
        var accessToken = context.Request.Query["access_token"];
        if (!string.IsNullOrEmpty(accessToken) && context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
            context.Token = accessToken;
        return Task.CompletedTask;
    }
};

// 2. Clients.User(id) needs a user id. The default provider reads ClaimTypes.NameIdentifier,
//    but MapInboundClaims = false leaves the token's "sub" claim unmapped, so supply it:
builder.Services.AddSingleton<IUserIdProvider, SubClaimUserIdProvider>();

// 3. Map the hub, and keep it out of the global rate limiter (see below)
app.MapHub<TaskHub>("/hubs/tasks").DisableRateLimiting();

public class SubClaimUserIdProvider : IUserIdProvider
{
    public string? GetUserId(HubConnectionContext connection) => connection.User?.FindFirst("sub")?.Value;
}
```

The fourth is the rate limiter. The Task API chains a token bucket (10 requests per 5 seconds per `X-ClientId`) with a **global concurrency limiter of 5 permits**. A WebSocket request stays "in progress" for as long as the connection is open, so it would hold one of those 5 permits for hours: five connected browsers and every other API call gets `429`. Long polling would also burn through the token bucket. `.DisableRateLimiting()` on `MapHub`, the same call the health-check endpoints already use, avoids both; limit hub abuse with per-method checks instead.

> **Note:** Query strings end up in server and proxy logs. Over HTTPS the token is encrypted in transit, but make sure your logging does not record `access_token`, and keep access tokens short-lived (the Task API's last 12 minutes).

### Development: proxy or CORS

With the dev-server proxy from [Topic 24](../24-dev-proxy-cors-and-configuration/notes.md), add an entry that also forwards the WebSocket upgrade:

```json
{
  "/api/**": { "target": "https://localhost:7060", "secure": false },
  "/hubs/**": { "target": "https://localhost:7060", "secure": false, "ws": true }
}
```

Connecting cross-origin instead needs CORS on the API, and the client must use an absolute hub URL. The JavaScript client sends credentials by default (`withCredentials` defaults to `true`, because load balancers often use cookies for sticky sessions), so the CORS policy needs `AllowCredentials()` with explicit origins, or the client must pass `withCredentials: false` when nothing relies on cookies.

## The Angular Client

```bash
npm install @microsoft/signalr
```

### Connection lifecycle

A `HubConnection` moves through `HubConnectionState` values: `Disconnected`, `Connecting`, `Connected`, `Reconnecting`, `Disconnecting`. The rules that shape the service:

- **Register handlers with `on` before `start()`**, so no early message is lost.
- **`withAutomaticReconnect()` only covers connections that were established.** It waits 0, 2, 10 and 30 seconds between attempts and then gives up; during that time the state is `Reconnecting` and `onreconnecting` fires, and success fires `onreconnected` with a new connection id. After the last failure, `onclose` fires.
- **The initial `start()` is never retried for you.** If the API is down when the page loads, you must retry it yourself.
- **The server sees a reconnect as a brand-new connection**: group memberships are gone, and any events sent while disconnected were missed.

### The service

```ts
// task-hub.service.ts
import { Injectable, effect, inject, isDevMode, signal } from '@angular/core';
import { HubConnection, HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr';
import { Observable, firstValueFrom, share } from 'rxjs';
import { AuthService } from '../auth/auth.service';

export interface TaskChangedEvent {           // SignalR's JSON protocol uses camelCase
  taskId: string;
  projectId: string | null;
  status: string;
  changedBy: string;
}

@Injectable({ providedIn: 'root' })
export class TaskHubService {
  private readonly auth = inject(AuthService);
  private readonly joinedProjects = new Set<string>();
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly connection: HubConnection = new HubConnectionBuilder()
    .withUrl('/hubs/tasks', {
      // Called before every HTTP request SignalR makes, including negotiate and each reconnect
      accessTokenFactory: async () =>
        this.auth.expiresWithin(60_000) ? firstValueFrom(this.auth.refreshAccessToken()) : (this.auth.accessToken() ?? ''),
    })
    .withAutomaticReconnect({
      // Backoff with jitter, so thousands of clients do not reconnect in the same second
      nextRetryDelayInMilliseconds: ({ previousRetryCount, elapsedMilliseconds }) =>
        elapsedMilliseconds > 5 * 60_000 ? null : Math.min(30_000, 1_000 * 2 ** previousRetryCount) * (0.5 + Math.random() / 2),
    })
    .configureLogging(isDevMode() ? LogLevel.Information : LogLevel.Warning)
    .build();

  /** Connection state as a signal, for a "Live" / "Reconnecting..." badge. */
  readonly state = signal<HubConnectionState>(HubConnectionState.Disconnected);

  /** Hub event as a hot Observable shared by all subscribers. */
  readonly taskChanged$ = this.fromHub<TaskChangedEvent>('TaskChanged');

  constructor() {
    this.connection.onreconnecting(() => this.state.set(HubConnectionState.Reconnecting));
    this.connection.onreconnected(async () => {
      this.state.set(HubConnectionState.Connected);
      for (const id of this.joinedProjects) await this.connection.invoke('JoinProject', id); // groups were lost
    });
    this.connection.onclose(() => {
      this.state.set(HubConnectionState.Disconnected);
      if (this.auth.isLoggedIn()) this.scheduleStart(5_000);  // automatic reconnect gave up
    });

    // Connect while logged in, disconnect on logout
    effect(() => (this.auth.isLoggedIn() ? this.scheduleStart(0) : void this.stop()));
  }

  async joinProject(projectId: string): Promise<void> {
    this.joinedProjects.add(projectId);
    if (this.connection.state === HubConnectionState.Connected) await this.connection.invoke('JoinProject', projectId);
  }

  async leaveProject(projectId: string): Promise<void> {
    this.joinedProjects.delete(projectId);
    if (this.connection.state === HubConnectionState.Connected) await this.connection.invoke('LeaveProject', projectId);
  }

  private fromHub<T>(method: string): Observable<T> {
    return new Observable<T>((subscriber) => {
      const handler = (payload: T) => subscriber.next(payload);
      this.connection.on(method, handler);
      return () => this.connection.off(method, handler);   // unsubscribe removes only this handler
    }).pipe(share());
  }

  private scheduleStart(delayMs: number, attempt = 0): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(async () => {
      if (this.connection.state !== HubConnectionState.Disconnected) return;
      this.state.set(HubConnectionState.Connecting);
      try {
        await this.connection.start();
        this.state.set(HubConnectionState.Connected);
        for (const id of this.joinedProjects) await this.connection.invoke('JoinProject', id);
      } catch {
        this.state.set(HubConnectionState.Disconnected);
        this.scheduleStart(Math.min(30_000, 1_000 * 2 ** attempt), attempt + 1);   // initial start is not retried for you
      }
    }, delayMs);
  }

  private async stop(): Promise<void> {
    clearTimeout(this.retryTimer);
    this.joinedProjects.clear();
    await this.connection.stop();
  }
}
```

Why it is built this way:

| Decision | Reason |
| --- | --- |
| One root service, one connection | Each `HubConnection` is a socket; one per component would open many and duplicate events |
| `accessTokenFactory` refreshes when needed | It runs before negotiate and every reconnect, so a reconnect 20 minutes later must not send an expired token |
| `joinedProjects` replayed after `start` and `onreconnected` | A reconnect is a new connection id on the server, so group membership must be rebuilt |
| `effect` on `isLoggedIn()` | The hub has `[Authorize]`; connecting before login fails, and staying connected after logout leaks events |
| `share()` on the event Observable | One `connection.on` handler for all subscribers; the handler is removed when the last one unsubscribes |
| Jittered backoff | A server restart disconnects everyone at once; fixed delays make everyone retry at the same instant |

Method names are case-insensitive on the client: the server's `TaskChanged` matches `on('TaskChanged', ...)` or `on('taskchanged', ...)`.

### Hub events as Observables or signals

An Observable keeps every event, which suits "apply each change"; a signal keeps only the latest value, which suits "show the current state". Use both where they fit:

```ts
// task-board.ts
import { Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { filter } from 'rxjs';
import { TaskChangedEvent, TaskHubService } from './task-hub.service';

interface TaskRow { id: string; title: string; status: string; }

@Component({
  selector: 'app-task-board',
  template: `
    @if (hub.state() !== HubState.Connected) {
      <p role="status">Live updates paused ({{ hub.state() }})</p>
    }
    @if (lastChange(); as change) {
      <p>Last change: task {{ change.taskId }} is now {{ change.status }}</p>
    }
    <ul>
      @for (t of tasks(); track t.id) {
        <li>{{ t.title }}: {{ t.status }}</li>
      }
    </ul>
  `,
})
export class TaskBoard implements OnInit {
  readonly projectId = input.required<string>();
  protected readonly hub = inject(TaskHubService);
  protected readonly HubState = HubConnectionState;
  protected readonly tasks = signal<TaskRow[]>([]);              // filled from the HTTP API
  protected readonly lastChange = toSignal(this.hub.taskChanged$, { initialValue: null });
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    void this.hub.joinProject(this.projectId());
    this.destroyRef.onDestroy(() => void this.hub.leaveProject(this.projectId()));

    this.hub.taskChanged$
      .pipe(filter((e) => e.projectId === this.projectId()), takeUntilDestroyed(this.destroyRef))
      .subscribe((e: TaskChangedEvent) =>
        this.tasks.update((rows) => rows.map((r) => (r.id === e.taskId ? { ...r, status: e.status } : r))),
      );
  }
}
```

- `toSignal` subscribes immediately and unsubscribes when the component is destroyed; `lastChange()` is `null` until the first event.
- `takeUntilDestroyed` ends the explicit subscription with the component ([Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md)).
- Updating a signal from a hub callback is all the change detection needs, with or without Zone.js.
- For bursts (a bulk import changing 500 tasks), batch with `bufferTime(250)` and apply one update per batch instead of re-rendering 500 times.

### Consistency: events are hints, the API is the truth

Events and HTTP responses race. Your own `PATCH` response and the `TaskChanged` event for it can arrive in either order; events sent during a disconnect are lost; a retried server action can publish twice. Rules that keep the UI correct:

- **Make event handling idempotent**: replace the item by id rather than appending or toggling.
- **Re-fetch after a reconnect**: in `onreconnected` (or when `state` returns to `Connected`), reload the visible list from the API, because anything sent while disconnected is gone. For very short drops, `withStatefulReconnect()` on the client plus `AllowStatefulReconnects` in the server's `MapHub` options buffers and replays messages.
- **Ignore stale events** when the payload carries a version or timestamp older than what the UI already shows.
- **Do not put large payloads in events**: send ids and the changed fields, and let the client fetch details over HTTP with normal caching and authorization.

## Token Expiry on an Open Connection

By default an established WebSocket connection keeps working after its access token expires: authentication happened once, when it connected, and SignalR caches that user for the connection's lifetime. That also means a revoked user or a removed role is not noticed until the connection closes. Options:

| Option | Effect |
| --- | --- |
| Do nothing | Connection lives on; every reconnect calls `accessTokenFactory` and re-authenticates |
| `CloseOnAuthenticationExpiration = true` in the `MapHub` options | The server closes the connection when the token expires; the client reconnects with a fresh token |
| Authorization checks inside hub methods against current data | Sensitive operations see the user's current rights, whatever the connection's cached principal says |
| Authentication refresh (.NET 11 and later: `withAuthenticationRefresh()` on the client, `EnableAuthenticationRefresh` on the server) | The client swaps in a new token on the open connection without reconnecting; check that both your server and client versions have it |

Long polling and Server-Sent Events make a new HTTP request each time, so they fail once the token they send has expired, which `accessTokenFactory` prevents by returning a fresh one.

## Scaling Out

A connection lives on one server. With two API instances behind a load balancer:

- **Messages**: a `Clients.Group(...)` call on server A only reaches connections on A. A backplane (Redis, `AddStackExchangeRedis`) or Azure SignalR Service forwards messages between servers.
- **Sticky sessions**: negotiate and the following requests must reach the same server, unless the client uses WebSockets only with `skipNegotiation: true` or Azure SignalR Service handles the connections.
- **Proxies** (nginx, YARP, gateways) must allow the WebSocket upgrade and long idle connections.

## Common Mistakes

- **Calling `start()` before registering `on` handlers**, and missing the first messages.
- **Assuming `withAutomaticReconnect()` retries the first connection.** It does not; a page loaded while the API is down never connects unless you retry `start()`.
- **Creating a `HubConnection` per component**, which opens several sockets and delivers every event several times.
- **Forgetting to rejoin groups after a reconnect**, so updates silently stop.
- **Treating events as the source of truth** without re-fetching after a reconnect.
- **Not reading `access_token` from the query string on the server**, so the hub returns `401` while the REST API works with the same token.
- **Leaving the hub behind a concurrency rate limiter**, as the Task API's global limiter would, so a handful of open connections blocks the whole API.
- **Relying on `Clients.User(...)` with `MapInboundClaims = false`** and no custom `IUserIdProvider`, so user-targeted messages reach nobody.
- **Leaking subscriptions** to `taskChanged$` in components without `takeUntilDestroyed` or `toSignal`.
- **Logging full request URLs** on the server, which writes access tokens into log files.

## Key Takeaways

- SignalR gives you named method calls over the best available transport, plus reconnect, keep-alives, groups and authentication; `@microsoft/signalr` is the browser client.
- The Task API needs a hub, `AddSignalR`, `MapHub` with rate limiting disabled, the `access_token` query-string hook in `AddJwtBearer`, and a `sub`-based `IUserIdProvider`.
- Wrap one `HubConnection` in a root Angular service: start it after login, stop it on logout, retry the initial start yourself, and rebuild groups after every reconnect.
- `accessTokenFactory` runs before every HTTP request SignalR makes, so return a token that is valid now.
- Expose hub events as shared Observables for "every event" and signals (`toSignal`, `state`) for "latest value".
- Events are notifications, not the database: handle them idempotently and re-fetch after reconnecting.

## Interview Questions

### Junior (0–1 year)

**Q1. What is SignalR, and why use it instead of polling the API every few seconds?**
SignalR is an ASP.NET Core library for real-time communication: it keeps a connection open between client and server so the server can push messages the moment something happens, and the client can call server methods over the same connection. It picks WebSockets when available and falls back to Server-Sent Events or long polling. Compared with polling it delivers updates immediately and avoids thousands of requests that mostly return "nothing changed".

**Q2. How do you receive a server event in Angular with `@microsoft/signalr`?**
Build a connection with `new HubConnectionBuilder().withUrl('/hubs/tasks').withAutomaticReconnect().build()`, register a handler with `connection.on('TaskChanged', (evt) => ...)`, then call `await connection.start()`. Register handlers before starting so no message is missed. In Angular, keep the connection in a root service and expose the event as an Observable or a signal.

**Q3. What is the difference between `invoke` and `send` on a `HubConnection`?**
`invoke('Method', ...args)` calls a hub method and returns a promise that resolves with the method's return value, or rejects if the server method throws. `send('Method', ...args)` resolves as soon as the message has been sent and does not wait for the server, so it cannot return data or report server errors. Use `invoke` when you need the result or confirmation.

**Q4. What does `withAutomaticReconnect()` do with no arguments?**
After an established connection is lost, it tries to reconnect after 0, 2, 10 and 30 seconds, then stops and fires `onclose`. While trying, the state is `Reconnecting` and `onreconnecting` fires; on success `onreconnected` fires with the new connection id. It does not retry a failed initial `start()`, and you can pass an array of delays or an `IRetryPolicy` to change the timing.

**Q5. Why can't the browser send an `Authorization` header on a WebSocket, and how does SignalR authenticate instead?**
The browser's `WebSocket` and `EventSource` APIs have no way to set custom headers. So the JavaScript client takes the token from `accessTokenFactory` and appends it as an `access_token` query-string parameter for those transports. The server must copy it into `context.Token` in the JWT bearer `OnMessageReceived` event, usually only for hub paths. Cookies are the alternative when the app uses cookie authentication.

### Mid-level (2–4 years)

**Q6. How would you wrap a SignalR connection in an Angular service?**
One `providedIn: 'root'` service owns a single `HubConnection`. It starts the connection when the user logs in and stops it on logout (an `effect` on the auth state), retries the initial start with backoff, tracks `state` in a signal from `onreconnecting`, `onreconnected` and `onclose`, and replays group joins after every (re)connect. Each hub event is exposed as an Observable built with `new Observable` that registers `connection.on` and removes the same handler with `connection.off` on unsubscribe, shared with `share()`. Components use `toSignal` or `takeUntilDestroyed`, so nothing leaks.

**Q7. After a network blip, a user stops receiving updates for the project they are viewing. What happened?**
Automatic reconnect succeeded, but to the server it is a new connection with a new connection id, and group membership belongs to the old one. The client joined `project:{id}` once and never re-joined, so group messages no longer reach it. Events sent while it was disconnected were also lost. Fix: remember joined groups on the client and re-invoke `JoinProject` in `onreconnected` (or let the server re-add groups in `OnConnectedAsync` based on the user), then re-fetch the visible data to cover the gap.

**Q8. What does the Task API need on the server before the Angular client can connect?**
`AddSignalR()` and `MapHub<TaskHub>("/hubs/tasks")`; `[Authorize]` on the hub; an `OnMessageReceived` handler in `AddJwtBearer` that reads `access_token` from the query string for `/hubs` paths; an `IUserIdProvider` that reads `sub`, because `MapInboundClaims = false` means there is no `NameIdentifier` claim; `.DisableRateLimiting()` on the hub, because its global concurrency limiter would be held by open connections; and either a dev-server proxy entry with `ws: true` or a CORS policy with `AllowCredentials` (or `withCredentials: false` on the client).

**Q9. The access token expires while a SignalR connection is open. What happens, and what can you do?**
By default nothing visible: a WebSocket connection authenticated at connect time and keeps the cached user until it closes, so it keeps receiving events even after logout elsewhere or a role change. Long polling and Server-Sent Events send a new request each time and fail with an expired token unless `accessTokenFactory` returns a fresh one. To enforce expiry, set `CloseOnAuthenticationExpiration` so the server closes the connection and the client reconnects with a new token; check current permissions inside sensitive hub methods; and in versions that support it, use authentication refresh to swap the token on the open connection.

**Q10. Should hub events be exposed as Observables or as signals?**
Both, for different needs. An event stream where every message matters (apply each task change, show each notification, batch with `bufferTime`, combine with HTTP calls through `switchMap`) is naturally an Observable. "What is true now" (connection state, the latest message, the number of unread notifications) is a signal, which templates read without subscriptions and which works with zoneless change detection. `toSignal(hub.taskChanged$, { initialValue: null })` converts where needed, keeping only the latest value.

**Q11. `Clients.User(userId).TaskChanged(...)` reaches nobody in the Task API. Why?**
`Clients.User` targets connections whose `Context.UserIdentifier` matches, and the default `IUserIdProvider` reads the `ClaimTypes.NameIdentifier` claim. The Task API sets `MapInboundClaims = false`, so the token's `sub` claim stays `sub` and is never mapped to `NameIdentifier`; every connection's user identifier is `null`. Register a custom provider that returns `connection.User?.FindFirst("sub")?.Value`; the value must be unique per user, which a user id is.

### Senior (5+ years)

**Q12. After adding SignalR to the Task API, the whole API starts returning `429` once a few users are online. How do you find and fix the cause?**
The `429` comes from the rate limiter, so look at its configuration: a token bucket per `X-ClientId` chained with a global concurrency limiter of 5 permits and no queue. A concurrency permit is held until the request finishes, and a WebSocket request finishes only when the connection closes, so five open hub connections hold every permit and all other requests are rejected; long-polling clients also drain the anonymous token bucket. Confirm by correlating `429`s with the number of open connections (logs, `dotnet-counters`, or simply opening five tabs). Fix by excluding the hub with `.DisableRateLimiting()` on `MapHub`, keeping hub method calls cheap, and protecting the hub with authentication and per-method checks instead of request-rate limits. Recommendation: never put long-lived connections behind a concurrency limiter designed for short requests; review the rate-limiting policy whenever a new kind of endpoint is added.

**Q13. Your app must run on four API instances. How do you scale SignalR?**
Each connection lives on one instance, so a message published on instance A must reach connections on B, C and D. Options: a Redis backplane, which publishes every message to every server (simple, but every server handles all traffic and Redis becomes critical infrastructure), or Azure SignalR Service, which holds the client connections itself and scales independently (managed, costs money, adds a cloud dependency). Without the managed service, the load balancer needs sticky sessions so negotiate and the following requests reach the same server, unless clients use WebSockets with `skipNegotiation`. Proxies must allow upgrades and long idle timeouts, and deployments should drain connections gradually. Recommendation: Azure SignalR Service for cloud-hosted apps with many connections; Redis backplane plus sticky sessions for self-hosted, moderate scale; and in both cases design clients to reconnect with jitter and re-fetch state.

**Q14. Users report the task board sometimes shows an old status after they change it. How do you design real-time updates so the UI stays consistent?**
The likely cause is ordering: the user's `PATCH` response arrives, then an older event (or an event from a concurrent change) overwrites it, or an event was missed during a reconnect. Treat the API as the source of truth and events as hints: include a version (row version or `updatedAt`) in both HTTP responses and events, and apply a change only if it is newer than what the store holds; make handlers idempotent (replace by id); after a reconnect, re-fetch the visible data; for your own actions, update optimistically and reconcile with the response. Keep payloads small (ids, changed fields) so authorization and caching stay on the HTTP path. Recommendation: version every entity the board shows, let a single store apply "newer wins", and re-sync on reconnect; that removes the whole class of race conditions instead of patching individual ones.

**Q15. After every deployment, the API is overwhelmed for a minute as clients reconnect. How do you prevent it?**
A deployment closes every connection at once. With fixed retry delays (the default 0, 2, 10, 30 seconds) every client retries at the same instants, and each reconnect also triggers negotiate, authentication, group joins and a data re-fetch: a thundering herd. Spread the load: a custom `IRetryPolicy` with exponential backoff and random jitter, a random delay before the post-reconnect re-fetch, rolling deployments that drain instances gradually instead of stopping them all, and enough capacity (or Azure SignalR Service) to absorb reconnects. Watch connection counts and negotiate rates during deployments. Recommendation: jittered backoff in the client from day one, plus rolling, draining deployments, because both are cheap to add early and painful to add during an incident.

> **Note:** Related questions answered elsewhere: [Networking: CORS and caching](../../../Phase3-FrontEnd/04-browser-platform/03-networking-cors-caching/notes.md) (choosing between WebSockets, Server-Sent Events and polling); [Signals and RxJS together](../14-signals-and-rxjs-interop/notes.md) (`toSignal`, `takeUntilDestroyed` and leaks); [Authentication and authorization](../23-authentication-and-authorization/notes.md) (access and refresh tokens); [State management](../27-state-management/notes.md) (applying pushed changes to a store).

## References

- [Microsoft Learn: ASP.NET Core SignalR JavaScript client](https://learn.microsoft.com/en-us/aspnet/core/signalr/javascript-client)
- [Microsoft Learn: Authentication and authorization in ASP.NET Core SignalR](https://learn.microsoft.com/en-us/aspnet/core/signalr/authn-and-authz)
- [Microsoft Learn: Use hubs in ASP.NET Core SignalR](https://learn.microsoft.com/en-us/aspnet/core/signalr/hubs)
- [Microsoft Learn: Manage users and groups in SignalR](https://learn.microsoft.com/en-us/aspnet/core/signalr/groups)
- [Microsoft Learn: ASP.NET Core SignalR configuration](https://learn.microsoft.com/en-us/aspnet/core/signalr/configuration)
- [Microsoft Learn: ASP.NET Core SignalR hosting and scaling](https://learn.microsoft.com/en-us/aspnet/core/signalr/scale)
- [Microsoft Learn: Rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit)
- [npm: @microsoft/signalr](https://www.npmjs.com/package/@microsoft/signalr)
- [Angular: RxJS interop with Angular signals](https://angular.dev/ecosystem/rxjs-interop)
