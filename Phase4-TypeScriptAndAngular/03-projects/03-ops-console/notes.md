# Project 3: Ops Console (Capstone)

> Project · Topic 3 · A design and build plan with code sketches. The scope and milestones come from the [Angular + .NET roadmap](../../../Redis_NginxAndDocker/05-angular-dotnet-roadmap.md); build it in an Angular CLI app (setup: [Topic 1](../../02-angular/01-overview-cli-and-project-structure/notes.md)) next to a new .NET 10 API

Ops Console is the roadmap's capstone: an internal admin app for a product catalogue. Warehouse staff search and sort thousands of products, edit them, and watch stock levels change live while other people adjust them. It combines everything from Phase 4 with the [Redis](../../../Redis_NginxAndDocker/02-redis-dotnet-guide.md) and [Docker](../../../Redis_NginxAndDocker/03-docker-roadmap.md) roadmaps: server-side paging, sorting and filtering in ASP.NET Core with EF Core, a Redis-backed cache, a SignalR hub that pushes stock changes, and Docker Compose for the whole stack. Unlike Projects 1 and 2, there is no existing API: you design both sides. This note is the plan: the architecture, the API contract, the four hard parts with code sketches, a milestone list, and the decisions an interviewer will ask you to defend.

## Scope

The roadmap builds the capstone in three versions, one per level:

| Version | Features | Roadmap checkpoint |
| --- | --- | --- |
| Beginner | Product list from the API, routing to a detail page, Angular Material layout, client-side paging | Beginner checkpoint |
| Intermediate | Login with JWT and roles, **server-side paging, filter and sort**, product edit form with server validation, **live stock badge through SignalR**, **Redis caching**, generated API client, unit and end-to-end tests, **Docker Compose** with the API and Redis | Intermediate checkpoint |
| Advanced | Zoneless and `@defer`, feature-sliced architecture, PWA with offline stock adjustments, CI pipeline, browser-to-database tracing | Advanced checkpoint |

This note covers the Intermediate version in depth, because that is where the four hard parts are. The Angular side reuses Project 2's auth service, interceptors and error mapping unchanged.

## Architecture

```text
Browser (Angular)                              Docker Compose network
──────────────────                             ───────────────────────────────────────────
ProductListPage ──HTTP /api/products──┐        ┌──────────── web (nginx) ────────────┐
StockService ─────WebSocket /hubs/stock┼──────▶│ serves dist/ · proxies /api, /hubs  │
AuthService + interceptors ───────────┘        └──────────────┬──────────────────────┘
                                                              ▼
                                               ┌──────────── api (ASP.NET Core) ─────┐
                                               │ minimal APIs · StockHub · HybridCache│
                                               └───┬─────────────────────┬───────────┘
                                                   ▼                     ▼
                                            sql (SQL Server)     redis: cache L2 +
                                                                 SignalR backplane
```

| Concern | Decision | Why |
| --- | --- | --- |
| Paging | Offset paging (`page`, `pageSize`) with a total count | An admin table needs page numbers and "showing 26–50 of 4,812"; the data changes slowly compared with a feed |
| Live data | SignalR, server to client only | Stock changes are pushed; writes stay ordinary HTTP calls with validation and auth |
| Caching | HybridCache: memory (L1) plus Redis (L2), tag invalidation | Repeated catalogue queries skip SQL; every API instance shares L2 |
| Hosting | nginx serves the Angular build and proxies `/api` and `/hubs` | One origin, so no CORS; no Node process in production |
| Auth | JWT access token with role claims (Project 2's pattern) | Reuses the client code; the hub needs the token too |

## The API Contract

Write the contract first; both sides build against it.

| Method and route | Request | Response | Role |
| --- | --- | --- | --- |
| `GET /api/products` | `?q=&sort=name&page=1&pageSize=25` (`sort` is `sku`, `name` or `price`, `-name` for descending) | `PagedResult<ProductRow>` | Any signed-in user |
| `GET /api/products/{sku}` | | `ProductDetail` with `rowVersion` | Any signed-in user |
| `PUT /api/products/{sku}` | `{ name, price, description, rowVersion }` | `ProductDetail`; `409` if `rowVersion` is stale; `400` with field errors | `Editor` |
| `POST /api/products/{sku}/stock-adjustments` | `{ delta, reason }` | `StockChanged` | `Warehouse` |
| Hub `/hubs/stock`, event `StockChanged` | | `{ sku, quantity, version }` | Any signed-in user |

```ts
// The same shapes in TypeScript (generate them from OpenAPI once the API exists)
export interface PagedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export interface ProductRow {
  sku: string;
  name: string;
  price: number;
  stock: number;
  stockVersion: number; // increases with every stock change; orders HTTP snapshots and hub messages
}

export interface StockChanged {
  sku: string;
  quantity: number;
  version: number;
}
```

`stockVersion` is the key design choice. A page fetched over HTTP and a message pushed over the hub can arrive in either order; comparing versions tells the client which value is newer.

## Hard Part 1: Server-Side Paging, Sorting and Filtering

### The API endpoint

```csharp
public sealed record ProductQuery(string? Q, string? Sort, int Page = 1, int PageSize = 25)
{
    // Clamp and allow-list everything that reaches SQL
    public ProductQuery Normalise() => this with
    {
        Q = string.IsNullOrWhiteSpace(Q) ? null : Q.Trim(),
        Sort = Sort is "sku" or "-sku" or "name" or "-name" or "price" or "-price" ? Sort : "sku",
        Page = Math.Max(1, Page),
        PageSize = Math.Clamp(PageSize, 1, 100),
    };
}

app.MapGet("/api/products", async ([AsParameters] ProductQuery query, AppDbContext db, HybridCache cache, CancellationToken ct) =>
{
    var q = query.Normalise();
    var key = $"products:v1:q={q.Q}:sort={q.Sort}:page={q.Page}:size={q.PageSize}";

    return await cache.GetOrCreateAsync(key, async token =>
    {
        var products = db.Products.AsNoTracking();
        if (q.Q is not null)
            products = products.Where(p => p.Name.Contains(q.Q) || p.Sku.StartsWith(q.Q));

        products = q.Sort switch
        {
            "name" => products.OrderBy(p => p.Name).ThenBy(p => p.Sku),
            "-name" => products.OrderByDescending(p => p.Name).ThenBy(p => p.Sku),
            "price" => products.OrderBy(p => p.Price).ThenBy(p => p.Sku),
            "-price" => products.OrderByDescending(p => p.Price).ThenBy(p => p.Sku),
            "-sku" => products.OrderByDescending(p => p.Sku),
            _ => products.OrderBy(p => p.Sku),
        };

        var total = await products.CountAsync(token);
        var items = await products
            .Skip((q.Page - 1) * q.PageSize)
            .Take(q.PageSize)
            .Select(p => new ProductRow(p.Sku, p.Name, p.Price, p.Stock, p.StockVersion))
            .ToListAsync(token);
        return new PagedResult<ProductRow>(items, q.Page, q.PageSize, total);
    },
    tags: ["products"],
    cancellationToken: ct);
}).RequireAuthorization();
```

- **Allow-list the sort.** Never build `ORDER BY` from a raw query string; map each allowed value to a typed `OrderBy`.
- **A unique tie-breaker** (`ThenBy(p => p.Sku)`) makes the order stable. Without it, rows with the same name can swap between pages, so one product appears twice and another never.
- **Clamp `pageSize`**, or one request for `pageSize=1000000` reads the whole table.
- **Index** what you filter and sort by (`Sku` unique, `Name`, `Price`). `Contains` on `Name` becomes `LIKE '%x%'`, which cannot use an index; at catalogue scale that is acceptable, and full-text search is the next step if it is not.

### The Angular page

Search, sort and page live in the URL, exactly as in Project 2, and Angular Material's table, sort header and paginator drive them:

```ts
// features/products/product-list-page.ts
import { Component, computed, inject, input } from '@angular/core';
import { httpResource } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { MatTableModule } from '@angular/material/table';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { StockService } from '../../core/stock/stock.service';
import type { PagedResult, ProductRow } from '../../core/api/types';

@Component({
  selector: 'app-product-list-page',
  imports: [MatTableModule, MatSortModule, MatPaginatorModule, MatFormFieldModule, MatInputModule],
  templateUrl: './product-list-page.html',
})
export class ProductListPage {
  readonly q = input<string>();
  readonly sort = input<string>();
  readonly page = input(1, { transform: (v: string | undefined) => Math.max(1, Number(v) || 1) });
  readonly pageSize = input(25, { transform: (v: string | undefined) => Number(v) || 25 });

  protected readonly stock = inject(StockService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly searchInput = new Subject<string>();
  protected readonly columns = ['sku', 'name', 'price', 'stock'];

  protected readonly products = httpResource<PagedResult<ProductRow>>(() => ({
    url: '/api/products',
    params: { q: this.q() ?? '', sort: this.sort() ?? 'sku', page: this.page(), pageSize: this.pageSize() },
  }));
  protected readonly rows = computed(() => this.products.value()?.items ?? []);
  protected readonly sortActive = computed(() => (this.sort() ?? 'sku').replace('-', ''));
  protected readonly sortDirection = computed(() => (this.sort()?.startsWith('-') ? 'desc' : 'asc'));

  constructor() {
    // Typing updates the URL 300 ms after the last keystroke
    this.searchInput
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((q) => this.navigate({ q: q || null, page: 1 }));
    // Messages missed while the hub was disconnected: reload the snapshot
    this.stock.reconnected.pipe(takeUntilDestroyed()).subscribe(() => this.products.reload());
  }

  protected search(value: string): void {
    this.searchInput.next(value.trim());
  }

  protected sortBy(sort: Sort): void {
    const value = sort.direction === '' ? null : sort.direction === 'desc' ? `-${sort.active}` : sort.active;
    this.navigate({ sort: value, page: 1 });
  }

  protected pageChange(event: PageEvent): void {
    this.navigate({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  private navigate(queryParams: Record<string, string | number | null>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }
}
```

```html
<!-- features/products/product-list-page.html -->
<mat-form-field>
  <mat-label>Search by name or SKU</mat-label>
  <input matInput #searchBox [value]="q() ?? ''" (input)="search(searchBox.value)" />
</mat-form-field>

<table mat-table [dataSource]="rows()" matSort [matSortActive]="sortActive()"
       [matSortDirection]="sortDirection()" (matSortChange)="sortBy($event)">
  <ng-container matColumnDef="sku">
    <th mat-header-cell *matHeaderCellDef mat-sort-header>SKU</th>
    <td mat-cell *matCellDef="let p">{{ p.sku }}</td>
  </ng-container>
  <ng-container matColumnDef="name">
    <th mat-header-cell *matHeaderCellDef mat-sort-header>Name</th>
    <td mat-cell *matCellDef="let p">{{ p.name }}</td>
  </ng-container>
  <ng-container matColumnDef="price">
    <th mat-header-cell *matHeaderCellDef mat-sort-header>Price</th>
    <td mat-cell *matCellDef="let p">{{ p.price }}</td>
  </ng-container>
  <ng-container matColumnDef="stock">
    <th mat-header-cell *matHeaderCellDef>Stock</th>
    <td mat-cell *matCellDef="let p">
      <span class="stock-badge" [class.low]="stock.quantityFor(p) < 5">{{ stock.quantityFor(p) }}</span>
    </td>
  </ng-container>
  <tr mat-header-row *matHeaderRowDef="columns"></tr>
  <tr mat-row *matRowDef="let row; columns: columns"></tr>
</table>

<mat-paginator [length]="products.value()?.totalCount ?? 0" [pageIndex]="page() - 1" [pageSize]="pageSize()"
               [pageSizeOptions]="[10, 25, 50, 100]" (page)="pageChange($event)" />
```

Material's table, sort and paginator still use structural-directive syntax (`*matCellDef`), which is normal for library APIs even in a codebase that uses `@if` and `@for` everywhere else. The table and paginator emit events; the URL is the state; the resource refetches. That one-way loop is what makes the back button and shared links work. Styling and the Material setup are covered in [Styling, theming and UI libraries](../../02-angular/28-styling-theming-and-ui-libraries/notes.md).

## Hard Part 2: Redis Caching on the API

The roadmap's [Redis guide](../../../Redis_NginxAndDocker/02-redis-dotnet-guide.md) recommends HybridCache (its section 7.3): an in-process memory cache (L1) in front of Redis (L2), with stampede protection, so only one request per key runs the SQL query while the others wait for its result.

```csharp
builder.Services.AddStackExchangeRedisCache(o =>
{
    o.Configuration = builder.Configuration.GetConnectionString("Redis");
    o.InstanceName = "ops:";
});
builder.Services.AddHybridCache(o => o.DefaultEntryOptions = new HybridCacheEntryOptions
{
    Expiration = TimeSpan.FromMinutes(5),          // L2 (Redis)
    LocalCacheExpiration = TimeSpan.FromSeconds(30) // L1: short, because other instances cannot evict it
});
```

Invalidation on writes uses the `products` tag that every cached page carries:

```csharp
app.MapPut("/api/products/{sku}", async (string sku, UpdateProduct body, AppDbContext db, HybridCache cache, CancellationToken ct) =>
{
    var product = await db.Products.SingleOrDefaultAsync(p => p.Sku == sku, ct);
    if (product is null) return Results.NotFound();
    db.Entry(product).Property(p => p.RowVersion).OriginalValue = body.RowVersion; // optimistic concurrency
    product.Name = body.Name;
    product.Price = body.Price;
    try
    {
        await db.SaveChangesAsync(ct);
    }
    catch (DbUpdateConcurrencyException)
    {
        return Results.Conflict(new { error = "Someone else changed this product. Reload and try again." });
    }
    await cache.RemoveByTagAsync("products", ct);
    return Results.Ok(ProductDetail.From(product));
}).RequireAuthorization("Editor");
```

What to cache, and what not to:

| Data | Cache? | Reason |
| --- | --- | --- |
| Catalogue pages (name, price, SKU) | Yes, tag `products`, minutes | Read constantly, changed rarely |
| Product detail | Yes, key `product:{sku}`, removed on edit | Cheap to invalidate precisely |
| Stock quantity | It rides along in the cached page, but the client overrides it with hub messages | Stock changes far more often than the catalogue; invalidating every page on each change would empty the cache |
| Per-user data (permissions, drafts) | No, or per-user keys | Never let one user's response be served to another |

Because stock in a cached page can be up to 30 seconds (L1) or 5 minutes (L2) old, the client must prefer newer hub values, which is exactly what `stockVersion` allows (Hard Part 3). The alternative, invalidating on every stock change, is discussed in Q14.

## Hard Part 3: Live Stock With SignalR

### The server

Stock changes are atomic updates in SQL, then one broadcast:

```csharp
public sealed record StockAdjustment(int Delta, string Reason);
public sealed record StockChanged(string Sku, int Quantity, long Version);

[Authorize]
public sealed class StockHub : Hub { } // server-to-client only: clients call no hub methods

app.MapPost("/api/products/{sku}/stock-adjustments", async (
    string sku, StockAdjustment body, AppDbContext db, IHubContext<StockHub> hub, CancellationToken ct) =>
{
    // One UPDATE statement: concurrent adjustments cannot overwrite each other
    var updated = await db.Products.Where(p => p.Sku == sku).ExecuteUpdateAsync(s => s
        .SetProperty(p => p.Stock, p => p.Stock + body.Delta)
        .SetProperty(p => p.StockVersion, p => p.StockVersion + 1), ct);
    if (updated == 0) return Results.NotFound();

    var change = await db.Products.AsNoTracking().Where(p => p.Sku == sku)
        .Select(p => new StockChanged(p.Sku, p.Stock, p.StockVersion)).SingleAsync(ct);
    await hub.Clients.All.SendAsync("StockChanged", change, ct);
    return Results.Ok(change);
}).RequireAuthorization("Warehouse");

app.MapHub<StockHub>("/hubs/stock");
```

Two server details are easy to miss:

- **Browsers cannot set an `Authorization` header on a WebSocket.** The SignalR client sends the token as an `access_token` query parameter instead, and the JWT handler must be told to read it for hub paths:

  ```csharp
  options.Events = new JwtBearerEvents
  {
      OnMessageReceived = context =>
      {
          var token = context.Request.Query["access_token"];
          if (!string.IsNullOrEmpty(token) && context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
              context.Token = token;
          return Task.CompletedTask;
      }
  };
  ```

- **More than one API instance needs a backplane.** Without it, a stock change handled by instance A reaches only the clients connected to A. The Redis backplane (Redis guide section 15) relays every message through Redis pub/sub: `builder.Services.AddSignalR().AddStackExchangeRedis(redisConnectionString, o => o.Configuration.ChannelPrefix = RedisChannel.Literal("ops:signalr"));`.

`Clients.All` is fine for an internal tool with tens of users. With many users and a large catalogue, clients would join groups for the SKUs on their current page, which cuts traffic but adds join and leave calls on every page change.

### The client

```ts
// core/stock/stock.service.ts
import { Injectable, inject, signal } from '@angular/core';
import { HubConnectionBuilder, HubConnectionState } from '@microsoft/signalr';
import { Subject, firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import type { ProductRow, StockChanged } from '../api/types';

@Injectable({ providedIn: 'root' })
export class StockService {
  private readonly auth = inject(AuthService);
  private readonly live = signal(new Map<string, StockChanged>());
  readonly state = signal<HubConnectionState>(HubConnectionState.Disconnected);
  readonly reconnected = new Subject<void>();

  private readonly connection = new HubConnectionBuilder()
    .withUrl('/hubs/stock', {
      // Called on every connect and reconnect: always hand over a fresh token
      accessTokenFactory: async () => (await firstValueFrom(this.auth.validAccessToken())) ?? '',
    })
    .withAutomaticReconnect()
    .build();

  constructor() {
    this.connection.on('StockChanged', (change: StockChanged) =>
      this.live.update((map) => {
        const known = map.get(change.sku);
        if (known && known.version >= change.version) return map; // duplicate or out of order
        return new Map(map).set(change.sku, change);
      }),
    );
    this.connection.onreconnecting(() => this.state.set(HubConnectionState.Reconnecting));
    this.connection.onreconnected(() => {
      this.state.set(HubConnectionState.Connected);
      this.reconnected.next(); // pages refetch: messages sent while we were away are lost
    });
    this.connection.onclose(() => this.state.set(HubConnectionState.Disconnected));
  }

  async start(): Promise<void> {
    if (this.connection.state !== HubConnectionState.Disconnected) return;
    this.state.set(HubConnectionState.Connecting);
    try {
      await this.connection.start(); // automatic reconnect does not cover the first start
      this.state.set(HubConnectionState.Connected);
    } catch {
      this.state.set(HubConnectionState.Disconnected);
      setTimeout(() => void this.start(), 5_000);
    }
  }

  /** The newest known quantity: the hub's value if it is newer than the page's snapshot. */
  quantityFor(row: ProductRow): number {
    const live = this.live().get(row.sku);
    return live && live.version > row.stockVersion ? live.quantity : row.stock;
  }
}
```

Start the connection after login (for example from the shell when `auth.isLoggedIn()` becomes true) and stop it on logout. `quantityFor` reads a signal, so every badge re-renders when a message for its SKU arrives, without any subscription in the page. Show `state()` in the header ("Live" or "Reconnecting…"), so users know when the numbers may be stale. The client library, reconnect behaviour and wrapping hub events as signals are covered in [Real-time updates with SignalR](../../02-angular/25-signalr-real-time/notes.md).

In development the Angular proxy must forward WebSockets too:

```json
{
  "/api": { "target": "http://localhost:5000", "secure": false },
  "/hubs": { "target": "http://localhost:5000", "secure": false, "ws": true }
}
```

## Hard Part 4: Docker Compose for the Whole Stack

The [Docker roadmap](../../../Redis_NginxAndDocker/03-docker-roadmap.md) teaches Compose, service discovery by name and health checks (Intermediate sections 1–3) and the .NET Dockerfile (section 7). Ops Console adds two services: SQL Server and nginx with the Angular build.

```yaml
# compose.yaml
services:
  sql:
    image: mcr.microsoft.com/mssql/server:2022-latest
    environment:
      ACCEPT_EULA: "Y"
      MSSQL_SA_PASSWORD: ${SQL_SA_PASSWORD}   # from a .env file that is not committed
    volumes:
      - sql-data:/var/opt/mssql

  redis:
    image: redis:7-alpine
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      retries: 10

  api:
    build: ./api
    environment:
      ConnectionStrings__Sql: "Server=sql;Database=OpsConsole;User Id=sa;Password=${SQL_SA_PASSWORD};TrustServerCertificate=True"
      ConnectionStrings__Redis: "redis:6379,abortConnect=false"
    depends_on:
      redis:
        condition: service_healthy
      sql:
        condition: service_started   # EF Core's EnableRetryOnFailure covers SQL Server's slow first start

  web:
    build: ./web
    ports:
      - "8080:80"
    depends_on:
      - api

volumes:
  sql-data:
```

Inside the network, services reach each other by service name (`redis:6379`, `http://api:8080`), never `localhost`. Only `web` publishes a port, so the browser sees one origin and the API, Redis and SQL Server stay private.

```dockerfile
# web/Dockerfile: build with Node, serve with nginx (no Node in the final image)
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx ng build --configuration production

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/ops-console/browser /usr/share/nginx/html
```

```nginx
# web/nginx.conf
server {
  listen 80;
  root /usr/share/nginx/html;

  location / {
    try_files $uri $uri/ /index.html;   # deep links such as /products?page=3 load the app
  }

  location /api/ {
    proxy_pass http://api:8080;
    proxy_set_header Host $host;
  }

  location /hubs/ {
    proxy_pass http://api:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;   # WebSocket upgrade for SignalR
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
  }
}
```

`docker compose up --build` then serves the whole app at `http://localhost:8080`. The API image comes from the Docker roadmap's multi-stage .NET Dockerfile. Running several API instances (`docker compose up --scale api=2`) is the roadmap's backplane exercise; note that SignalR then also needs sticky sessions, or clients restricted to WebSockets (see Q13). Serving the build from ASP.NET Core instead of nginx is the other option in [Building and deploying with ASP.NET Core](../../02-angular/41-building-and-deploying-with-aspnet-core/notes.md).

## Build Plan

| Milestone | Done when | Topics |
| --- | --- | --- |
| 1. API skeleton | `Product` entity, migration, seeded with a few thousand rows; `GET /api/products` pages, sorts and filters | Phase 2 EF Core notes |
| 2. Angular list | Material table with sort header and paginator driven by the URL; debounced search | [Routing](../../02-angular/15-routing-and-lazy-loading/notes.md), [Data fetching with signals](../../02-angular/21-resource-and-httpresource/notes.md), [RxJS operators](../../02-angular/13-rxjs-operators/notes.md) |
| 3. Auth and roles | Project 2's auth service and interceptors; `Editor` and `Warehouse` policies; role-based menu | [Authentication](../../02-angular/23-authentication-and-authorization/notes.md) |
| 4. Edit form | Reactive form with server errors and a `409` "changed by someone else" message | [Reactive forms](../../02-angular/18-reactive-forms/notes.md) |
| 5. Redis | HybridCache with Redis L2; tag invalidation on edits; cache hit rate visible in logs | Redis guide sections 7.3 and 7.6 |
| 6. Live stock | Hub, atomic adjustments, versioned badge; reconnect refetches the page | [SignalR](../../02-angular/25-signalr-real-time/notes.md) |
| 7. Compose | `docker compose up --build` runs SQL Server, Redis, the API and nginx; data survives `down`/`up` | Docker roadmap Intermediate |
| 8. Tests | Unit tests for the stock reconciliation and query normalisation; Playwright: adjust stock in one browser, see the badge change in another | [Unit testing](../../02-angular/32-unit-and-component-testing/notes.md), [End-to-end testing](../../02-angular/33-end-to-end-testing/notes.md) |
| 9. Generated client | OpenAPI types replace the hand-written ones | [OpenAPI-generated clients](../../02-angular/26-openapi-generated-clients/notes.md) |

## Common Mistakes

- **Building `ORDER BY` from the query string.** Allow-list sort keys and map them to typed `OrderBy` calls.
- **Sorting without a unique tie-breaker.** Rows with equal values swap between pages; add `ThenBy(p => p.Sku)`.
- **No upper bound on `pageSize`.** One request can read the whole table.
- **Loading every product and paging in the browser** once the catalogue grows; the roadmap's rule is server-side paging for any list that can grow.
- **Read-modify-write stock updates** (`product.Stock += delta; SaveChanges()`) without a concurrency check: two adjustments at once lose one of them.
- **Trusting the order of HTTP responses and hub messages.** Compare versions; a late snapshot must not overwrite a newer pushed value.
- **Ignoring the gap during a reconnect.** Messages sent while the client was disconnected are gone; refetch after `onreconnected`.
- **A static token for the hub.** `accessTokenFactory` runs on every reconnect; return a fresh token, or reconnects fail once the first token expires.
- **Forgetting the WebSocket upgrade headers in nginx** (or `ws: true` in the dev proxy): SignalR falls back to slower transports or fails to connect.
- **`localhost` in connection strings inside containers.** Use the Compose service name.
- **Caching per-user responses under a shared key**, so one user sees another user's data.

## Key Takeaways

- Design the contract first, including a version number that orders snapshots and pushed updates.
- Server-side paging needs an allow-listed sort, a unique tie-breaker, a clamped page size and indexes.
- Keep table state in the URL; Material's sort and paginator emit events, the router updates inputs, and the resource refetches.
- HybridCache gives an L1/L2 cache with stampede protection; invalidate with tags, keep L1 short, and do not cache data that changes every second.
- SignalR pushes, HTTP writes. Read the token from the query string for hubs, use a Redis backplane for several instances, and refetch after reconnecting.
- Compose runs the stack with one public port behind nginx, which serves the build and proxies `/api` and `/hubs`.

## Interview Questions

### Junior (0–1 year)

**Q1. Why does the product table page, sort and filter on the server instead of loading all products once?**
The catalogue can hold thousands of products, and it grows. Loading all of them makes the first screen slow, uses memory on every device, and sends data the user never looks at. The server can use indexes to sort and filter and returns only one page plus a total count, so the response size stays constant however big the catalogue gets. Client-side paging is fine only for small lists that cannot grow, which is why it is just the Beginner version of the capstone.

**Q2. What does `withAutomaticReconnect()` do, and what does it not do?**
After a connection that was working drops, it retries automatically, by default after 0, 2, 10 and 30 seconds, then gives up and fires `onclose`. While it retries, `onreconnecting` fires, and `onreconnected` fires when it succeeds. It does not retry a failed first `start()`, so the app needs its own retry for that. It also cannot replay messages sent while the client was disconnected, so the page must refetch its data after reconnecting.

**Q3. Why does the production web container run nginx instead of Node?**
`ng build` produces static files: `index.html`, JavaScript bundles and CSS. Serving static files needs a web server, not a JavaScript runtime. Node is needed only to build them (the first stage of the Dockerfile), and only an app that uses server-side rendering needs Node at runtime. nginx also proxies `/api` and `/hubs` to the API, which keeps everything on one origin, so there is no CORS to configure.

**Q4. Why must the API allow-list the `sort` parameter?**
If the sort value reached SQL as text, a request could inject SQL or sort by a column that has no index and slow the database down. Mapping a small set of allowed values (`name`, `-price`) to typed `OrderBy` expressions makes injection impossible, keeps every sort backed by an index, and turns unknown values into a safe default. The same goes for `pageSize`, which is clamped.

**Q5. What is the Redis backplane for?**
Each API instance only knows the SignalR clients connected to it. When instance A handles a stock adjustment, `Clients.All` on A reaches only A's clients. The backplane publishes every hub message to Redis, and every instance subscribes and forwards it to its own clients, so all users see the change whichever instance they are connected to. With a single instance it is not needed.

### Mid-level (2–4 years)

**Q6. A stock message arrives before the HTTP page that contains the same product. How does the client avoid showing an old number?**
Both carry a version: the row's `stockVersion` and the message's `version`, both incremented by the same SQL update. The client keeps the newest message per SKU and shows the hub value only when its version is greater than the snapshot's. A late or cached page with an older version therefore cannot overwrite a newer pushed value, and an older duplicate message is ignored. Without versions, whichever arrives last wins, which is wrong half the time.

**Q7. Why does the cache key contain every query parameter, and how are cached pages invalidated after an edit?**
The response depends on `q`, `sort`, `page` and `pageSize`, so each combination is a different entry; a key missing one of them would serve page 1 for a request for page 2. Invalidating every possible combination by key is impossible, so every page entry carries the `products` tag, and an edit calls `RemoveByTagAsync("products")`. The expiration (5 minutes in Redis, 30 seconds in memory) is the safety net if an invalidation is missed, and the `v1` segment in the key lets a deploy with a new response shape start with a clean cache.

**Q8. How does the browser authenticate to the SignalR hub, and what is the risk of that method?**
The browser WebSocket API cannot set request headers, so the SignalR client puts the token in the `access_token` query parameter, and the API's `OnMessageReceived` event copies it into `context.Token` for `/hubs` paths. Query strings tend to end up in access logs, proxy logs and monitoring tools, so a token there can leak. Mitigations are short-lived access tokens, not logging query strings for hub paths, and HTTPS everywhere.

**Q9. After a laptop wakes from sleep, the stock badges show old numbers even though the hub says "Live". Why, and how do you fix it?**
While the connection was down, the server sent stock messages that never reached this client, and SignalR does not replay them. Reconnecting only resumes future messages. The fix is to treat `onreconnected` as "my data may be stale": the service emits `reconnected` and the page reloads its current snapshot. A long-term option is a "changes since version N" endpoint, so the client can fetch just the gap.

**Q10. How do you keep search, sort and page in the URL without navigating on every keystroke?**
Push keystrokes into a `Subject`, then `debounceTime(300)` and `distinctUntilChanged()` before navigating, and use `takeUntilDestroyed()` so the subscription ends with the page. Navigation merges query parameters and resets `page` to 1 whenever the filter or sort changes, because page 7 of the old result is meaningless for the new one. The inputs bound from the URL feed the resource, so the request follows the URL rather than the keystrokes.

**Q11. Two warehouse users adjust the same product's stock at the same moment. How does the API avoid losing one of the adjustments?**
A read-modify-write in C# (`product.Stock += delta`, then `SaveChanges`) lets both requests read 10 and both write their own result, losing one change. The endpoint instead runs one `UPDATE ... SET Stock = Stock + @delta, StockVersion = StockVersion + 1` through `ExecuteUpdateAsync`, which the database applies atomically per row. The product edit endpoint, which replaces several fields, uses a `RowVersion` concurrency token instead and returns `409` when it is stale, so the user can reload and retry.

**Q12. How would you test the live stock badge end to end?**
With Playwright, open two browser contexts signed in as different users on the same product page. In one, adjust the stock through the UI or a direct API call; in the other, assert that the badge text changes within a timeout, without a reload. Run the stack with Docker Compose so the real hub, Redis and SQL Server are involved, seed known data, and add a test that stops and restarts the API container to check that the page reconnects and refetches.

### Senior (5+ years)

**Q13. You scale the API to three instances behind nginx. What breaks, and what do you change?**
SignalR's negotiate step and the connection that follows must reach the same instance; with round-robin load balancing they may not, and connections fail. Either enable sticky sessions on the load balancer, or configure clients to skip negotiation and use WebSockets only, which needs no stickiness. Messages need the Redis backplane, or users on other instances miss updates. HybridCache's L2 is shared, but each instance's L1 is not invalidated by the others, so edits can look stale for up to the L1 lifetime. Rate limits, Data Protection keys and anything else held in memory per instance also need a shared store.

Recommendation: WebSockets-only transport (or sticky sessions if older clients need fallbacks), the Redis backplane, a short L1 lifetime, and Data Protection keys in Redis before adding the second instance.

**Q14. During a busy shift, stock changes every second and someone suggests invalidating the `products` tag on every change so cached pages are never stale. What do you say?**
Every invalidation empties every cached page, so the hit rate collapses exactly when traffic is highest, and every request goes back to SQL. Stock is volatile data; catalogue data is not. Options: keep stock in the cached pages but let clients override it with versioned hub values (current design); serve stock separately from a fast store, such as a Redis hash per SKU updated with each adjustment, and merge it into responses; or cache pages for only a few seconds.

Recommendation: separate volatile from stable data. Cache the catalogue aggressively, deliver stock by push with versions, and invalidate the catalogue only when catalogue fields change.

**Q15. Should the Ops Console use server-side rendering? Should it work offline?**
SSR helps public pages that need search-engine indexing and a fast first paint on cold visits. Ops Console sits behind a login, is used all day by the same people, and caches its bundles after the first visit, so SSR would add a Node server for little gain. Offline support is a business question: if warehouse Wi-Fi drops, stock adjustments could queue in IndexedDB and replay later, but each adjustment then needs an idempotency key, and the UI must show pending changes and resolve conflicts with adjustments other users made in the meantime.

Recommendation: no SSR. Add PWA caching of the app shell for fast loads, and build offline adjustments only if users really lose connectivity, with idempotency keys and a visible pending queue.

**Q16. Users report that stock badges "freeze" after a while, although the rest of the page works. How do you investigate?**
Look at the connection state first: if the header shows "Reconnecting" or nothing at all, check browser DevTools (the WebSocket frames, and a `/hubs/stock/negotiate` request answered with `401`) and the API logs. A common cause is the token: the hub connection is authenticated when it starts, and a reconnect calls `accessTokenFactory`; if that returns the original, expired token, every reconnect fails and the connection closes for good. Other causes are a proxy that drops idle connections faster than SignalR's keep-alive (15 seconds by default) or lacks the upgrade headers, and an exception in the client's `StockChanged` handler.

Recommendation: return a fresh token from `accessTokenFactory`, show the connection state to users, log `onclose` errors to monitoring, alert on negotiate failures, and fall back to polling the current page when the hub stays disconnected.

> **Note:** Related questions answered elsewhere: [Real-time updates with SignalR](../../02-angular/25-signalr-real-time/notes.md) (connection lifecycle, hub events as signals or Observables) · [Performance optimization](../../02-angular/36-performance-optimization/notes.md) (virtual scrolling, `track`) · [Angular front-end system design](../../04-interview/03-angular-system-design/notes.md) (designing an admin app in an interview) · [Project 2](../02-task-api-angular-client/notes.md) (the auth service and interceptors reused here).

## References

- [Angular + .NET roadmap (capstone definition)](../../../Redis_NginxAndDocker/05-angular-dotnet-roadmap.md)
- [Microsoft Learn: ASP.NET Core SignalR JavaScript client](https://learn.microsoft.com/en-us/aspnet/core/signalr/javascript-client)
- [Microsoft Learn: Authentication and authorization in ASP.NET Core SignalR](https://learn.microsoft.com/en-us/aspnet/core/signalr/authn-and-authz)
- [Microsoft Learn: Set up a Redis backplane for ASP.NET Core SignalR scale-out](https://learn.microsoft.com/en-us/aspnet/core/signalr/redis-backplane)
- [Microsoft Learn: HybridCache library in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/hybrid)
- [Microsoft Learn: EF Core ExecuteUpdate and ExecuteDelete](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete)
- [Angular Material: Table](https://material.angular.dev/components/table/overview)
- [Docker Docs: Compose file reference](https://docs.docker.com/reference/compose-file/)
- [nginx: WebSocket proxying](https://nginx.org/en/docs/http/websocket.html)
