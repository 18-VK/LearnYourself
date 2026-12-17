# Redis in .NET: Comprehensive Guide

> Companion to [01-redis-roadmap.md](01-redis-roadmap.md). Every section is tagged with the
> roadmap level it implements: 🟢 Beginner, 🟡 Intermediate, 🔴 Advanced, ⭐ Must-Have.
>
> Target stack: **.NET 8 / 9 / 10**, **StackExchange.Redis 2.8+**, **Redis 8**.
> All code is C# 12/13, nullable-enabled, async-first.

---

## Table of contents

1. [Library landscape](#1-library-landscape)
2. [Local setup](#2-local-setup-)
3. [Connecting: ConnectionMultiplexer done right](#3-connecting-connectionmultiplexer-done-right-)
4. [Core data types in C#](#4-core-data-types-in-c-)
5. [Serialization strategy](#5-serialization-strategy-)
6. [Key design and a typed key helper](#6-key-design-and-a-typed-key-helper-)
7. [Caching](#7-caching-)
   - 7.1 Cache-aside by hand
   - 7.2 IDistributedCache
   - 7.3 HybridCache (recommended)
   - 7.4 ASP.NET Core OutputCache
   - 7.5 Stampede protection and TTL jitter
   - 7.6 Invalidation strategies
8. [Transactions, WATCH, batching, pipelining](#8-transactions-watch-batching-pipelining-)
9. [Lua scripting and Redis Functions](#9-lua-scripting-and-redis-functions-)
10. [Pub/Sub](#10-pubsub-)
11. [Streams and consumer groups](#11-streams-and-consumer-groups-)
12. [Distributed locks](#12-distributed-locks-)
13. [Rate limiting](#13-rate-limiting-)
14. [Sessions, tokens, and ASP.NET Core integration](#14-sessions-tokens-and-aspnet-core-integration-)
15. [SignalR backplane and Data Protection keys](#15-signalr-backplane-and-data-protection-keys-)
16. [Leaderboards, geo, HyperLogLog, bitmaps](#16-leaderboards-geo-hyperloglog-bitmaps-)
17. [JSON, Search, and Vectors (NRedisStack / Redis.OM)](#17-json-search-and-vectors-nredisstack--redisom-)
18. [Resilience: timeouts, retries, circuit breakers](#18-resilience-timeouts-retries-circuit-breakers-)
19. [Observability: health checks, OpenTelemetry, logging](#19-observability-health-checks-opentelemetry-logging-)
20. [Sentinel and Cluster from .NET](#20-sentinel-and-cluster-from-net-)
21. [Testing with Testcontainers](#21-testing-with-testcontainers-)
22. [.NET Aspire integration](#22-net-aspire-integration-)
23. [Garnet and Valkey from .NET](#23-garnet-and-valkey-from-net-)
24. [Performance checklist](#24-performance-checklist-)
25. [Common pitfalls](#25-common-pitfalls-)
26. [Production readiness checklist](#26-production-readiness-checklist-)
27. [Reference project layout](#27-reference-project-layout)

---

## 1. Library landscape

| Package | Purpose | When to use |
|---|---|---|
| `StackExchange.Redis` | The de-facto .NET client. Multiplexed, async, supports Cluster, Sentinel, RESP3, Streams, Lua. | Always. Everything else builds on it. |
| `Microsoft.Extensions.Caching.StackExchangeRedis` | `IDistributedCache` implementation. | Simple byte[]-based caching, ASP.NET Core Session. |
| `Microsoft.Extensions.Caching.Hybrid` | `HybridCache`: L1 in-memory + L2 Redis, stampede protection, tags. | **Default choice for application caching in .NET 9+.** |
| `Microsoft.AspNetCore.OutputCaching.StackExchangeRedis` | Redis store for Output Caching middleware. | Caching HTTP responses across nodes. |
| `Microsoft.AspNetCore.SignalR.StackExchangeRedis` | SignalR backplane. | Scaling SignalR horizontally. |
| `Microsoft.AspNetCore.DataProtection.StackExchangeRedis` | Shared Data Protection key ring. | Any multi-instance ASP.NET Core app using cookies/antiforgery. |
| `NRedisStack` | Official client for JSON, Search, TimeSeries, Bloom, etc. | Redis 8 module features. |
| `Redis.OM` | Object mapping + LINQ over JSON/Hash with Search indexes. | Document-style modeling. |
| `AspNetCore.HealthChecks.Redis` | Health check. | Every app. |
| `Testcontainers.Redis` | Spin up real Redis in tests. | Integration tests. |
| `Aspire.StackExchange.Redis` (+ `.DistributedCaching`, `.OutputCaching`) | Aspire wiring with telemetry/health built in. | Aspire-based solutions. |
| `RedLock.net` | Redlock implementation. | Multi-master lock scenarios (read section 12 first). |
| `Polly` / `Microsoft.Extensions.Resilience` | Retry, timeout, circuit breaker. | Wrapping cache calls. |

Install the baseline:

```bash
dotnet add package StackExchange.Redis
dotnet add package Microsoft.Extensions.Caching.Hybrid
dotnet add package Microsoft.Extensions.Caching.StackExchangeRedis
dotnet add package AspNetCore.HealthChecks.Redis
```

---

## 2. Local setup 🟢

`docker-compose.yml` for a dev box (single node, with persistence and RedisInsight):

```yaml
services:
  redis:
    image: redis:8
    command: ["redis-server", "--appendonly", "yes", "--maxmemory", "256mb", "--maxmemory-policy", "allkeys-lru"]
    ports: ["6379:6379"]
    volumes: ["redis-data:/data"]
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10

  redisinsight:
    image: redis/redisinsight:latest
    ports: ["5540:5540"]
    depends_on: [redis]

volumes:
  redis-data:
```

```bash
docker compose up -d
docker exec -it $(docker ps -qf "ancestor=redis:8") redis-cli PING   # -> PONG
```

`appsettings.Development.json`:

```json
{
  "Redis": {
    "ConnectionString": "localhost:6379,abortConnect=false,connectTimeout=5000,syncTimeout=5000,asyncTimeout=5000,connectRetry=3,keepAlive=60,name=MyApp,defaultDatabase=0",
    "KeyPrefix": "myapp:"
  }
}
```

Important connection string options:

| Option | Meaning | Recommended |
|---|---|---|
| `abortConnect=false` | Keep retrying in the background if Redis is down at startup. | **Always false** in web apps. |
| `connectTimeout` | ms to establish TCP. | 5000 |
| `syncTimeout` / `asyncTimeout` | ms before an operation throws `RedisTimeoutException`. | 5000 (tune lower once you know p99). |
| `connectRetry` | Initial connect attempts. | 3 |
| `keepAlive` | Seconds between keepalive pings. | 60 |
| `ssl=true,sslHost=...` | TLS. | Required for any non-local Redis. |
| `password=` / `user=` | Auth / ACL user. | Use ACL users, never the default user in prod. |
| `allowAdmin=true` | Enables `FLUSHDB`, `CONFIG`, `INFO` from the client. | Only in tools/tests, never in app code. |
| `name=` | Client name visible in `CLIENT LIST`. | Set to app + instance. |
| `protocol=resp3` | Force RESP3. | Optional; needed for client-side caching features. |

---

## 3. Connecting: ConnectionMultiplexer done right ⭐

`ConnectionMultiplexer` is **expensive to create and designed to be shared**. One per process (per Redis endpoint). It is thread-safe. Register it as a singleton. Never create one per request.

```csharp
// RedisOptions.cs
public sealed class RedisOptions
{
    public const string SectionName = "Redis";
    public required string ConnectionString { get; init; }
    public string KeyPrefix { get; init; } = "";
}
```

```csharp
// RedisServiceCollectionExtensions.cs
using StackExchange.Redis;

public static class RedisServiceCollectionExtensions
{
    public static IServiceCollection AddRedis(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<RedisOptions>()
                .Bind(configuration.GetSection(RedisOptions.SectionName))
                .ValidateDataAnnotations()
                .ValidateOnStart();

        services.AddSingleton<IConnectionMultiplexer>(sp =>
        {
            var opts = sp.GetRequiredService<IOptions<RedisOptions>>().Value;
            var logger = sp.GetRequiredService<ILogger<ConnectionMultiplexer>>();

            var config = ConfigurationOptions.Parse(opts.ConnectionString);
            config.AbortOnConnectFail = false;              // belt and braces
            config.ClientName = $"{Environment.MachineName}-{Environment.ProcessId}";

            var mux = ConnectionMultiplexer.Connect(config);

            mux.ConnectionFailed += (_, e) =>
                logger.LogError(e.Exception, "Redis connection failed: {EndPoint} {FailureType}", e.EndPoint, e.FailureType);
            mux.ConnectionRestored += (_, e) =>
                logger.LogInformation("Redis connection restored: {EndPoint}", e.EndPoint);
            mux.ErrorMessage += (_, e) =>
                logger.LogWarning("Redis server error: {Message}", e.Message);
            mux.InternalError += (_, e) =>
                logger.LogError(e.Exception, "Redis internal error at {Origin}", e.Origin);

            return mux;
        });

        // IDatabase is cheap: a thin, thread-safe facade. Fine as a transient or scoped.
        services.AddTransient<IDatabase>(sp =>
            sp.GetRequiredService<IConnectionMultiplexer>().GetDatabase());

        return services;
    }
}
```

Usage in `Program.cs`:

```csharp
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddRedis(builder.Configuration);
```

Key facts:

- `IDatabase` is cheap; `GetDatabase()` returns a lightweight wrapper. Don't cache `IDatabase` for the lifetime of the app unless convenient; both are fine.
- **Always use the `*Async` methods.** Sync methods block a thread pool thread while waiting on the network.
- Fire-and-forget: pass `CommandFlags.FireAndForget` when you don't need the result (e.g. metrics increments). The command still gets sent, but you won't observe errors.
- Prefer `DemandReplica`/`PreferReplica` flags for read-heavy queries when replicas exist.

A `KeyPrefix` helps multi-tenant or multi-app sharing of one Redis. Apply it centrally (section 6) rather than at each call site.

---

## 4. Core data types in C# 🟢

All examples assume `IDatabase db` injected.

### Strings

```csharp
await db.StringSetAsync("user:42:name", "Ada", expiry: TimeSpan.FromMinutes(30));
string? name = await db.StringGetAsync("user:42:name");           // RedisValue -> implicit string? (null if missing)

long views = await db.StringIncrementAsync("page:home:views");     // INCR
await db.StringIncrementAsync("page:home:views", 10);               // INCRBY

// SET NX EX  (only set if not exists)
bool created = await db.StringSetAsync("lock:job:1", "token", TimeSpan.FromSeconds(30), When.NotExists);

// MGET / MSET
var pairs = new KeyValuePair<RedisKey, RedisValue>[]
{
    new("cfg:a", "1"), new("cfg:b", "2")
};
await db.StringSetAsync(pairs);
RedisValue[] values = await db.StringGetAsync(new RedisKey[] { "cfg:a", "cfg:b" });

// Get and set TTL in one call
RedisValueWithExpiry withTtl = await db.StringGetWithExpiryAsync("user:42:name");
```

### Hashes

```csharp
await db.HashSetAsync("cart:42", new HashEntry[]
{
    new("sku-100", 2),
    new("sku-200", 1)
});
await db.HashIncrementAsync("cart:42", "sku-100", 3);           // HINCRBY
RedisValue qty = await db.HashGetAsync("cart:42", "sku-100");   // 5
HashEntry[] all = await db.HashGetAllAsync("cart:42");          // avoid on huge hashes; use HashScanAsync
await db.KeyExpireAsync("cart:42", TimeSpan.FromDays(7));

// Iterate large hashes safely
await foreach (var entry in db.HashScanAsync("cart:42", pageSize: 250))
    Console.WriteLine($"{entry.Name}={entry.Value}");

// Field-level TTL (Redis >= 7.4)
await db.HashFieldExpireAsync("session:abc", new RedisValue[] { "csrf" }, TimeSpan.FromMinutes(5));
```

### Lists

```csharp
await db.ListLeftPushAsync("queue:emails", "msg-1");            // LPUSH
RedisValue job = await db.ListRightPopAsync("queue:emails");    // RPOP
await db.ListTrimAsync("log:recent", 0, 999);                   // keep last 1000
RedisValue[] page = await db.ListRangeAsync("log:recent", 0, 49);
```

StackExchange.Redis does **not** expose blocking pops (`BLPOP`) because they would block a multiplexed connection. Options: poll with a short delay, use Pub/Sub as a wake-up signal, or (preferred) use **Streams** (section 11).

### Sets

```csharp
await db.SetAddAsync("article:1:tags", new RedisValue[] { "redis", "dotnet" });
bool has = await db.SetContainsAsync("article:1:tags", "redis");
RedisValue[] both = await db.SetCombineAsync(SetOperation.Intersect, "tag:redis", "tag:dotnet");
await foreach (var m in db.SetScanAsync("article:1:tags")) { /* ... */ }
```

### Sorted sets

```csharp
await db.SortedSetAddAsync("leaderboard", "ada", 1500);
await db.SortedSetIncrementAsync("leaderboard", "ada", 25);
SortedSetEntry[] top10 = await db.SortedSetRangeByRankWithScoresAsync("leaderboard", 0, 9, Order.Descending);
long? rank = await db.SortedSetRankAsync("leaderboard", "ada", Order.Descending); // 0-based
await db.SortedSetRemoveRangeByScoreAsync("events", double.NegativeInfinity, DateTimeOffset.UtcNow.AddDays(-1).ToUnixTimeSeconds());
```

### Keys, TTL, scanning

```csharp
await db.KeyExpireAsync("k", TimeSpan.FromHours(1));
TimeSpan? ttl = await db.KeyTimeToLiveAsync("k");
await db.KeyDeleteAsync("k");                         // DEL  (blocking free)
await db.KeyDeleteAsync(new RedisKey[] { "a", "b" }); // multi-key
// Prefer UNLINK for large keys (non-blocking free):
await db.ExecuteAsync("UNLINK", "bigkey");

// SCAN via IServer (never KEYS in prod). Requires enumerating servers:
var mux = db.Multiplexer;
foreach (var endpoint in mux.GetEndPoints())
{
    var server = mux.GetServer(endpoint);
    if (server.IsReplica) continue;
    await foreach (var key in server.KeysAsync(pattern: "session:*", pageSize: 500))
        Console.WriteLine(key);
}
```

`IServer.KeysAsync` automatically uses `SCAN` when the server supports it.

---

## 5. Serialization strategy ⭐

Decide once, centralize, version.

| Format | Pros | Cons |
|---|---|---|
| `System.Text.Json` (UTF-8 bytes) | Built in, human readable in RedisInsight, source-gen for AOT. | Larger than binary. |
| MessagePack (`MessagePack-CSharp`) | Compact and fast, contractless or attributed. | Not readable in GUI. |
| Protobuf (`protobuf-net` / Google) | Schema-driven, cross-language. | More ceremony. |

Rule of thumb: start with `System.Text.Json`; switch to MessagePack when payload size or CPU shows up in profiles.

A small abstraction keeps the choice swappable:

```csharp
public interface IRedisSerializer
{
    byte[] Serialize<T>(T value);
    T? Deserialize<T>(ReadOnlyMemory<byte> data);
}

public sealed class SystemTextJsonRedisSerializer(JsonSerializerOptions? options = null) : IRedisSerializer
{
    private readonly JsonSerializerOptions _options = options ?? new(JsonSerializerDefaults.Web);

    public byte[] Serialize<T>(T value) => JsonSerializer.SerializeToUtf8Bytes(value, _options);
    public T? Deserialize<T>(ReadOnlyMemory<byte> data) => JsonSerializer.Deserialize<T>(data.Span, _options);
}
```

Versioning tip: include a schema version in the **key** (`user:v2:42`) rather than inside the payload. Deploying a breaking change then simply misses the cache instead of throwing on deserialize.

---

## 6. Key design and a typed key helper ⭐

Convention: `{app}:{entity}:{version}:{id}[:{field}]`, lowercase, colon-delimited, no spaces, short but readable.

```csharp
public static class Keys
{
    private const string App = "shop";

    public static RedisKey User(Guid id)             => $"{App}:user:v1:{id}";
    public static RedisKey UserSessions(Guid id)     => $"{App}:user:v1:{id}:sessions";
    public static RedisKey Product(int sku)          => $"{App}:product:v3:{sku}";
    public static RedisKey Cart(Guid userId)         => $"{App}:cart:v1:{{{userId}}}";       // hash tag for Cluster co-location
    public static RedisKey RateLimit(string client)  => $"{App}:ratelimit:{client}";
    public static RedisChannel Invalidation          => RedisChannel.Literal($"{App}:cache:invalidate");
}
```

Notes:

- The `{...}` **hash tag** forces keys with the same tag onto the same cluster slot, enabling multi-key operations (MULTI, Lua) across them in Redis Cluster.
- Apply a global prefix via `ConfigurationOptions` → there is no built-in prefix option in StackExchange.Redis; use `db.WithKeyPrefix("myapp:")` (extension in `StackExchange.Redis.KeyspaceIsolation`):

```csharp
using StackExchange.Redis.KeyspaceIsolation;
IDatabase prefixed = mux.GetDatabase().WithKeyPrefix("myapp:");
```

---

## 7. Caching 🟡

### 7.1 Cache-aside by hand

```csharp
public sealed class ProductCache(IDatabase db, IRedisSerializer serializer, IProductRepository repo)
{
    private static readonly TimeSpan BaseTtl = TimeSpan.FromMinutes(10);

    public async Task<Product?> GetAsync(int sku, CancellationToken ct)
    {
        RedisKey key = Keys.Product(sku);

        RedisValue cached = await db.StringGetAsync(key);
        if (cached.HasValue)
            return serializer.Deserialize<Product>((byte[])cached!);

        Product? product = await repo.FindAsync(sku, ct);
        if (product is null)
        {
            // negative caching: short TTL so a missing SKU does not hammer the DB
            await db.StringSetAsync(key, Array.Empty<byte>(), TimeSpan.FromSeconds(30));
            return null;
        }

        await db.StringSetAsync(key, serializer.Serialize(product), Jitter(BaseTtl));
        return product;
    }

    public Task InvalidateAsync(int sku) => db.KeyDeleteAsync(Keys.Product(sku));

    // Spread expirations so a batch of keys does not expire in the same second
    private static TimeSpan Jitter(TimeSpan ttl) =>
        ttl + TimeSpan.FromSeconds(Random.Shared.Next(0, (int)(ttl.TotalSeconds * 0.1)));
}
```

Negative-cache sentinel: distinguish "cached null" (empty byte array) from "not in cache" (`!cached.HasValue`). `Deserialize` would need to treat empty as null.

### 7.2 IDistributedCache

Lowest common denominator (byte[] in/out). Required by ASP.NET Core Session and some libraries.

```csharp
builder.Services.AddStackExchangeRedisCache(o =>
{
    o.InstanceName = "myapp:";                               // key prefix
    // Reuse the shared multiplexer instead of a second connection:
    o.ConnectionMultiplexerFactory = async () =>
        builder.Services.BuildServiceProvider().GetRequiredService<IConnectionMultiplexer>();
});
```

Better: resolve the multiplexer lazily without building a second provider:

```csharp
builder.Services.AddStackExchangeRedisCache(_ => { });
builder.Services.AddOptions<RedisCacheOptions>().Configure<IConnectionMultiplexer>((o, mux) =>
{
    o.InstanceName = "myapp:";
    o.ConnectionMultiplexerFactory = () => Task.FromResult(mux);
});
```

```csharp
public sealed class WeatherService(IDistributedCache cache)
{
    public async Task<Forecast?> GetAsync(string city, CancellationToken ct)
    {
        byte[]? bytes = await cache.GetAsync($"weather:{city}", ct);
        if (bytes is not null) return JsonSerializer.Deserialize<Forecast>(bytes);

        var forecast = await FetchAsync(city, ct);
        await cache.SetAsync($"weather:{city}", JsonSerializer.SerializeToUtf8Bytes(forecast),
            new DistributedCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(15),
                SlidingExpiration = TimeSpan.FromMinutes(5)
            }, ct);
        return forecast;
    }
}
```

Limitations: no stampede protection, no L1, manual serialization, no tags. That is why `HybridCache` exists.

### 7.3 HybridCache (recommended) ⭐

`Microsoft.Extensions.Caching.Hybrid` gives you: L1 (in-process `MemoryCache`) + L2 (`IDistributedCache` → Redis), **stampede protection** (one caller fills, others wait), tag-based invalidation, pluggable serialization, and a simple `GetOrCreateAsync`.

```csharp
builder.Services.AddStackExchangeRedisCache(o => o.InstanceName = "myapp:"); // L2
builder.Services.AddHybridCache(o =>
{
    o.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(10),       // L2 (Redis) TTL
        LocalCacheExpiration = TimeSpan.FromMinutes(1) // L1 TTL (keep short: L1 is per node and not invalidated by other nodes)
    };
    o.MaximumPayloadBytes = 1024 * 1024;              // refuse to cache > 1 MB
});
```

```csharp
public sealed class ProductService(HybridCache cache, IProductRepository repo)
{
    public Task<Product?> GetAsync(int sku, CancellationToken ct) =>
        cache.GetOrCreateAsync(
            $"product:{sku}",
            async token => await repo.FindAsync(sku, token),
            tags: ["products", $"category:{sku / 1000}"],
            cancellationToken: ct);

    public Task UpdateAsync(Product p, CancellationToken ct) =>
        Task.WhenAll(repo.SaveAsync(p, ct), cache.RemoveAsync($"product:{p.Sku}", ct).AsTask());

    public Task InvalidateCategoryAsync(int category, CancellationToken ct) =>
        cache.RemoveByTagAsync($"category:{category}", ct).AsTask();
}
```

Behavior notes:

- `GetOrCreateAsync` with a **state** overload avoids closure allocations on hot paths.
- L1 is **local**; node A's `RemoveAsync` evicts node A's L1 and the shared L2, but node B keeps its L1 copy until `LocalCacheExpiration`. Keep L1 TTL short, or broadcast invalidations via Pub/Sub (section 10) and call `RemoveAsync` on each node.
- Custom serializers: implement `IHybridCacheSerializer<T>` or `IHybridCacheSerializerFactory` (e.g. for MessagePack or Protobuf).
- Mark immutable DTOs with `[ImmutableObject(true)]` or use `sealed record` types so HybridCache can share L1 instances safely without defensive copies.

### 7.4 ASP.NET Core OutputCache

```csharp
builder.Services.AddStackExchangeRedisOutputCache(o => o.InstanceName = "myapp:oc:");
builder.Services.AddOutputCache(o =>
{
    o.AddBasePolicy(p => p.Expire(TimeSpan.FromSeconds(30)));
    o.AddPolicy("Catalog", p => p.Expire(TimeSpan.FromMinutes(5)).SetVaryByQuery("page", "size").Tag("catalog"));
});

var app = builder.Build();
app.UseOutputCache();

app.MapGet("/api/products", GetProducts).CacheOutput("Catalog");
app.MapPost("/api/products", async (IOutputCacheStore store, CancellationToken ct) =>
{
    // ... save ...
    await store.EvictByTagAsync("catalog", ct);
});
```

### 7.5 Stampede protection and TTL jitter

If you cannot use HybridCache, protect fills manually:

```csharp
public async Task<T?> GetOrSetAsync<T>(RedisKey key, Func<Task<T?>> factory, TimeSpan ttl)
{
    var cached = await db.StringGetAsync(key);
    if (cached.HasValue) return serializer.Deserialize<T>((byte[])cached!);

    RedisKey lockKey = key.Append(":lock");
    string token = Guid.NewGuid().ToString("N");

    if (await db.StringSetAsync(lockKey, token, TimeSpan.FromSeconds(10), When.NotExists))
    {
        try
        {
            var value = await factory();
            if (value is not null)
                await db.StringSetAsync(key, serializer.Serialize(value), Jitter(ttl));
            return value;
        }
        finally
        {
            await ReleaseLockAsync(lockKey, token); // see section 12
        }
    }

    // Someone else is filling: brief wait then re-read, else fall through to source
    await Task.Delay(50);
    cached = await db.StringGetAsync(key);
    return cached.HasValue ? serializer.Deserialize<T>((byte[])cached!) : await factory();
}
```

### 7.6 Invalidation strategies

| Strategy | How | Trade-off |
|---|---|---|
| TTL only | Set expiry, accept staleness window. | Simplest; stale up to TTL. |
| Write-through delete | On every write, `DEL` the key. | Needs discipline; races with concurrent reads (use short TTL as safety net). |
| Event-driven | DB change → publish on a channel → every node evicts L1 and L2. | Most correct; more moving parts. |
| Versioned keys | Bump `version` segment on deploy/schema change. | Clean for breaking changes; old keys expire naturally. |
| Tags (HybridCache/OutputCache) | `RemoveByTagAsync("products")`. | Great for grouped invalidation. |

Combine: event-driven + TTL safety net is the common production answer.

---

## 8. Transactions, WATCH, batching, pipelining 🟡

### Pipelining is automatic

StackExchange.Redis pipelines everything on the multiplexer. To exploit it, **don't await each call in a loop**; fire them and await together:

```csharp
// Slow: N round trips serialized
foreach (var sku in skus) await db.StringGetAsync(Keys.Product(sku));

// Fast: all requests in flight at once
var tasks = skus.Select(sku => db.StringGetAsync(Keys.Product(sku))).ToArray();
RedisValue[] results = await Task.WhenAll(tasks);

// Faster still for the same command: variadic MGET
RedisValue[] results2 = await db.StringGetAsync(skus.Select(Keys.Product).ToArray());
```

### Batch (grouped send, no atomicity)

```csharp
IBatch batch = db.CreateBatch();
var t1 = batch.StringIncrementAsync("stat:a");
var t2 = batch.HashSetAsync("obj:1", "f", "v");
batch.Execute();                 // sends everything contiguously
await Task.WhenAll(t1, t2);
```

### Transaction (MULTI/EXEC) with conditions (WATCH-like)

StackExchange.Redis does not expose `WATCH` directly (it can't on a multiplexed connection). Instead, `ITransaction` offers **conditions** that are checked atomically before `EXEC`:

```csharp
public async Task<bool> TransferAsync(string from, string to, long amount)
{
    var fromBalance = (long)await db.StringGetAsync($"acct:{from}");
    if (fromBalance < amount) return false;

    ITransaction tran = db.CreateTransaction();
    tran.AddCondition(Condition.StringEqual($"acct:{from}", fromBalance)); // optimistic concurrency
    _ = tran.StringDecrementAsync($"acct:{from}", amount);
    _ = tran.StringIncrementAsync($"acct:{to}", amount);

    bool committed = await tran.ExecuteAsync();  // false => condition failed, nothing applied; caller retries
    return committed;
}
```

Available conditions include `KeyExists`, `KeyNotExists`, `StringEqual`, `HashEqual`, `HashExists`, `ListLengthEqual`, `SortedSetContains`, etc.

For anything more complex than a condition + a few writes, use **Lua** (next section). It is simpler, atomic, and a single round trip.

---

## 9. Lua scripting and Redis Functions 🟡

### LuaScript with named parameters

```csharp
using StackExchange.Redis;

public sealed class Scripts
{
    // Atomic compare-and-delete (safe lock release)
    public static readonly LuaScript ReleaseLock = LuaScript.Prepare(@"
        if redis.call('GET', @key) == @token then
            return redis.call('DEL', @key)
        end
        return 0");

    // Token bucket rate limiter: returns {allowed(0/1), remaining}
    public static readonly LuaScript TokenBucket = LuaScript.Prepare(@"
        local tokens_key = @key
        local ts_key     = @key .. ':ts'
        local rate       = tonumber(@rate)       -- tokens per second
        local capacity   = tonumber(@capacity)
        local now        = tonumber(@now)        -- unix ms
        local requested  = tonumber(@requested)

        local tokens = tonumber(redis.call('GET', tokens_key)) or capacity
        local last   = tonumber(redis.call('GET', ts_key)) or now
        local delta  = math.max(0, now - last) / 1000.0
        tokens = math.min(capacity, tokens + delta * rate)

        local allowed = 0
        if tokens >= requested then
            tokens = tokens - requested
            allowed = 1
        end

        local ttl = math.ceil(capacity / rate) + 1
        redis.call('SET', tokens_key, tokens, 'EX', ttl)
        redis.call('SET', ts_key, now, 'EX', ttl)
        return { allowed, math.floor(tokens) }");
}
```

`LuaScript.Prepare` turns `@name` placeholders into `KEYS`/`ARGV` (parameters whose C# type is `RedisKey` become KEYS; others ARGV). This matters for Cluster routing.

```csharp
var result = (RedisResult[])await db.ScriptEvaluateAsync(Scripts.TokenBucket, new
{
    key = Keys.RateLimit(clientId),
    rate = 10,
    capacity = 100,
    now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
    requested = 1
});
bool allowed = (int)result[0] == 1;
long remaining = (long)result[1];
```

The library caches scripts by SHA (`EVALSHA`) and transparently falls back to `EVAL` on `NOSCRIPT`. For maximum control, use `LoadedLuaScript` via `script.Load(server)`.

### Redis Functions (Redis 7+)

Functions are loaded once into the server (persisted, replicated) and called with `FCALL`:

```lua
#!lua name=myapp
local function release_lock(keys, args)
  if redis.call('GET', keys[1]) == args[1] then return redis.call('DEL', keys[1]) end
  return 0
end
redis.register_function('release_lock', release_lock)
```

```csharp
// Load once at deploy/startup (needs allowAdmin or a privileged connection):
string lib = await File.ReadAllTextAsync("Scripts/myapp.lua");
foreach (var ep in mux.GetEndPoints())
    await mux.GetServer(ep).ExecuteAsync("FUNCTION", "LOAD", "REPLACE", lib);

// Call:
var released = (long)await db.ExecuteAsync("FCALL", "release_lock", 1, lockKey, token);
```

When to pick which:

- **Lua via `EVAL`** – app-owned logic, simple deployment, works everywhere.
- **Functions** – shared across apps, versioned server-side, survive restarts.

---

## 10. Pub/Sub 🟡

Fire-and-forget broadcast; messages are lost if nobody is subscribed. Perfect for cache invalidation and presence, wrong for job queues.

```csharp
// Publisher
ISubscriber pub = mux.GetSubscriber();
await pub.PublishAsync(Keys.Invalidation, $"product:{sku}");

// Subscriber (hosted service)
public sealed class CacheInvalidationListener(IConnectionMultiplexer mux, HybridCache cache, ILogger<CacheInvalidationListener> log)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        ISubscriber sub = mux.GetSubscriber();

        // Ordered delivery per channel (ChannelMessageQueue); use the callback overload for max throughput
        ChannelMessageQueue queue = await sub.SubscribeAsync(Keys.Invalidation);

        queue.OnMessage(async msg =>
        {
            string key = msg.Message!;
            log.LogDebug("Invalidating {Key}", key);
            await cache.RemoveAsync(key, stoppingToken);   // evict L1 on this node (L2 was already removed by the publisher)
        });

        stoppingToken.Register(() => queue.Unsubscribe());
        await Task.Delay(Timeout.Infinite, stoppingToken).ContinueWith(_ => { });
    }
}
```

Pattern subscriptions: `RedisChannel.Pattern("myapp:events:*")`. Sharded Pub/Sub (`SPUBLISH`, Redis 7 Cluster) is accessible via `db.ExecuteAsync("SPUBLISH", ...)` if needed.

Reconnection: StackExchange.Redis re-subscribes automatically after a connection drop, but messages published during the outage are gone. If that matters, use Streams.

---

## 11. Streams and consumer groups 🟡

Durable, replayable, at-least-once. The right choice for background jobs, event fan-out, and audit trails inside Redis.

### Producer

```csharp
public sealed class OrderEventPublisher(IDatabase db)
{
    private static readonly RedisKey Stream = "orders:events";

    public Task<RedisValue> PublishAsync(OrderCreated evt) =>
        db.StreamAddAsync(Stream,
            new NameValueEntry[]
            {
                new("type", nameof(OrderCreated)),
                new("orderId", evt.OrderId.ToString()),
                new("payload", JsonSerializer.Serialize(evt))
            },
            maxLength: 100_000,          // approximate trimming
            useApproximateMaxLength: true);
}
```

### Consumer group worker

```csharp
public sealed class OrderEventConsumer(IConnectionMultiplexer mux, ILogger<OrderEventConsumer> log) : BackgroundService
{
    private const string Stream = "orders:events";
    private const string Group = "fulfilment";
    private readonly string _consumer = $"{Environment.MachineName}-{Environment.ProcessId}";

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        IDatabase db = mux.GetDatabase();
        await EnsureGroupAsync(db);

        while (!ct.IsCancellationRequested)
        {
            try
            {
                // 1. Reclaim messages stuck with dead consumers (idle > 60s)
                StreamAutoClaimResult claimed = await db.StreamAutoClaimAsync(
                    Stream, Group, _consumer, minIdleTimeInMs: 60_000, startAtId: "0-0", count: 10);
                foreach (var entry in claimed.ClaimedEntries)
                    await HandleAsync(db, entry, ct);

                // 2. Read new messages (">" = never delivered to this group)
                StreamEntry[] entries = await db.StreamReadGroupAsync(Stream, Group, _consumer, ">", count: 20);

                if (entries.Length == 0)
                {
                    await Task.Delay(200, ct);  // StackExchange.Redis has no blocking XREADGROUP; poll politely
                    continue;
                }

                foreach (var entry in entries)
                    await HandleAsync(db, entry, ct);
            }
            catch (OperationCanceledException) { }
            catch (Exception ex)
            {
                log.LogError(ex, "Stream loop error");
                await Task.Delay(1000, ct);
            }
        }
    }

    private async Task HandleAsync(IDatabase db, StreamEntry entry, CancellationToken ct)
    {
        try
        {
            string? type = entry["type"];
            string? payload = entry["payload"];
            // ... idempotent processing (check a processed-set keyed by entry.Id or business id) ...

            await db.StreamAcknowledgeAsync(Stream, Group, entry.Id);
        }
        catch (Exception ex)
        {
            log.LogError(ex, "Failed message {Id}", entry.Id);
            await MoveToDeadLetterIfPoisonAsync(db, entry);
        }
    }

    private async Task MoveToDeadLetterIfPoisonAsync(IDatabase db, StreamEntry entry)
    {
        // XPENDING for this id gives delivery count
        StreamPendingMessageInfo[] pending = await db.StreamPendingMessagesAsync(Stream, Group, 1, _consumer, entry.Id, entry.Id);
        if (pending.Length > 0 && pending[0].DeliveryCount >= 5)
        {
            await db.StreamAddAsync("orders:events:dlq", entry.Values);
            await db.StreamAcknowledgeAsync(Stream, Group, entry.Id);
        }
    }

    private static async Task EnsureGroupAsync(IDatabase db)
    {
        try
        {
            await db.StreamCreateConsumerGroupAsync(Stream, Group, StreamPosition.NewMessages, createStream: true);
        }
        catch (RedisServerException ex) when (ex.Message.Contains("BUSYGROUP"))
        {
            // already exists
        }
    }
}
```

Checklist for Streams in production:

- Always `XACK`; monitor `XPENDING` size.
- Use `XAUTOCLAIM` to recover from crashed consumers.
- Enforce **idempotency** on the consumer (at-least-once delivery).
- Trim with `MAXLEN ~` or `MINID` so the stream doesn't grow forever.
- One consumer name per process instance; delete stale consumers with `XGROUP DELCONSUMER`.

---

## 12. Distributed locks 🟡

### Simple, correct single-instance lock

```csharp
public sealed class RedisLock(IDatabase db) 
{
    public async Task<IAsyncDisposable?> TryAcquireAsync(string resource, TimeSpan ttl)
    {
        RedisKey key = $"lock:{resource}";
        string token = Guid.NewGuid().ToString("N");

        bool acquired = await db.StringSetAsync(key, token, ttl, When.NotExists);
        return acquired ? new Handle(db, key, token) : null;
    }

    private sealed class Handle(IDatabase db, RedisKey key, string token) : IAsyncDisposable
    {
        public async ValueTask DisposeAsync()
        {
            // Compare-and-delete: never delete a lock you no longer own
            await db.ScriptEvaluateAsync(Scripts.ReleaseLock, new { key, token });
        }
    }
}

// Usage
await using var handle = await redisLock.TryAcquireAsync("report:daily", TimeSpan.FromSeconds(30));
if (handle is null) return; // someone else is doing it
await GenerateReportAsync();
```

StackExchange.Redis also ships `LockTakeAsync` / `LockReleaseAsync` / `LockExtendAsync` implementing exactly this pattern.

### Rules

1. TTL must exceed the worst-case work time, or extend the lock periodically (a "watchdog").
2. Release only with compare-and-delete (token check).
3. Locks are for **efficiency** (avoid duplicate work), not **correctness** across failover. Async replication means a failover can lose a lock. If correctness matters, use fencing tokens (monotonic counter checked by the protected resource) or a consensus store.
4. Redlock (`RedLock.net`) across 5 independent masters improves availability but still cannot promise correctness under clock drift/pauses. Read Kleppmann before adopting.

---

## 13. Rate limiting 🟡

### Sliding window log with a sorted set (exact, more memory)

```csharp
public async Task<bool> AllowAsync(string clientId, int limit, TimeSpan window)
{
    RedisKey key = Keys.RateLimit(clientId);
    long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    long windowStart = now - (long)window.TotalMilliseconds;

    ITransaction t = db.CreateTransaction();
    _ = t.SortedSetRemoveRangeByScoreAsync(key, double.NegativeInfinity, windowStart);
    _ = t.SortedSetAddAsync(key, $"{now}-{Guid.NewGuid():N}", now);
    var countTask = t.SortedSetLengthAsync(key);
    _ = t.KeyExpireAsync(key, window);
    await t.ExecuteAsync();

    return await countTask <= limit;
}
```

### Token bucket (Lua from section 9) – preferred for APIs

Already shown. Pair it with ASP.NET Core's `RateLimiter` middleware via a custom `RateLimiterPolicy` if you want it as middleware, or enforce in an endpoint filter:

```csharp
app.MapGet("/api/search", Search)
   .AddEndpointFilter(async (ctx, next) =>
   {
       var limiter = ctx.HttpContext.RequestServices.GetRequiredService<RedisRateLimiter>();
       string client = ctx.HttpContext.User.Identity?.Name ?? ctx.HttpContext.Connection.RemoteIpAddress!.ToString();
       if (!await limiter.AllowAsync(client)) return Results.StatusCode(StatusCodes.Status429TooManyRequests);
       return await next(ctx);
   });
```

---

## 14. Sessions, tokens, and ASP.NET Core integration 🟡

### ASP.NET Core Session on Redis

```csharp
builder.Services.AddStackExchangeRedisCache(o => o.InstanceName = "myapp:sess:");
builder.Services.AddSession(o =>
{
    o.IdleTimeout = TimeSpan.FromMinutes(20);
    o.Cookie.HttpOnly = true;
    o.Cookie.IsEssential = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
});
app.UseSession();
```

### Refresh-token store with "log out everywhere"

```csharp
public sealed class RefreshTokenStore(IDatabase db)
{
    public async Task IssueAsync(Guid userId, string tokenHash, TimeSpan ttl)
    {
        RedisKey tokenKey = $"auth:refresh:{tokenHash}";
        RedisKey userSet = Keys.UserSessions(userId);

        var t = db.CreateTransaction();
        _ = t.HashSetAsync(tokenKey, new HashEntry[] { new("user", userId.ToString()), new("issued", DateTimeOffset.UtcNow.ToUnixTimeSeconds()) });
        _ = t.KeyExpireAsync(tokenKey, ttl);
        _ = t.SetAddAsync(userSet, tokenHash);
        _ = t.KeyExpireAsync(userSet, ttl);
        await t.ExecuteAsync();
    }

    public async Task<Guid?> ValidateAndRotateAsync(string oldHash, string newHash, TimeSpan ttl)
    {
        RedisValue user = await db.HashGetAsync($"auth:refresh:{oldHash}", "user");
        if (!user.HasValue) return null;                   // expired, revoked, or replayed
        var userId = Guid.Parse(user!);
        await RevokeAsync(userId, oldHash);
        await IssueAsync(userId, newHash, ttl);
        return userId;
    }

    public Task RevokeAsync(Guid userId, string hash) =>
        Task.WhenAll(db.KeyDeleteAsync($"auth:refresh:{hash}"), db.SetRemoveAsync(Keys.UserSessions(userId), hash));

    public async Task RevokeAllAsync(Guid userId)
    {
        RedisValue[] hashes = await db.SetMembersAsync(Keys.UserSessions(userId));
        var keys = hashes.Select(h => (RedisKey)$"auth:refresh:{h}").Append(Keys.UserSessions(userId)).ToArray();
        await db.KeyDeleteAsync(keys);
    }
}
```

Store only **hashes** of tokens in Redis, never raw tokens.

---

## 15. SignalR backplane and Data Protection keys 🟡

```csharp
// Shared key ring: required for cookies/antiforgery to work across instances
builder.Services.AddDataProtection()
    .SetApplicationName("myapp")
    .PersistKeysToStackExchangeRedis(
        sp => sp.GetRequiredService<IConnectionMultiplexer>().GetDatabase(), "myapp:dp:keys");

// SignalR scale-out
builder.Services.AddSignalR()
    .AddStackExchangeRedis(o =>
    {
        o.Configuration.ChannelPrefix = RedisChannel.Literal("myapp:signalr");
        o.ConnectionFactory = async writer =>
        {
            var mux = await ConnectionMultiplexer.ConnectAsync(builder.Configuration["Redis:ConnectionString"]!, writer);
            return mux;
        };
    });
```

Note the SignalR backplane uses Pub/Sub heavily; keep it on a Redis instance separate from your eviction-heavy cache if traffic is high.

---

## 16. Leaderboards, geo, HyperLogLog, bitmaps 🔴

```csharp
// Leaderboard: top 10 with scores, plus "around me"
var top = await db.SortedSetRangeByRankWithScoresAsync("lb:season1", 0, 9, Order.Descending);
long? myRank = await db.SortedSetRankAsync("lb:season1", "ada", Order.Descending);
var around = await db.SortedSetRangeByRankWithScoresAsync("lb:season1", myRank!.Value - 2, myRank.Value + 2, Order.Descending);

// Geo: drivers within 2 km
await db.GeoAddAsync("drivers", 77.5946, 12.9716, "driver:1");
GeoRadiusResult[] near = await db.GeoSearchAsync("drivers", 77.59, 12.97, new GeoSearchCircle(2, GeoUnit.Kilometers),
    count: 10, order: Order.Ascending, options: GeoRadiusOptions.WithDistance);

// HyperLogLog: unique visitors
await db.HyperLogLogAddAsync("uv:2026-10-24", visitorId);
long approxUnique = await db.HyperLogLogLengthAsync("uv:2026-10-24");
await db.HyperLogLogMergeAsync("uv:week43", new RedisKey[] { "uv:2026-10-20", "uv:2026-10-21" /* ... */ });

// Bitmap: daily active flag per user id
await db.StringSetBitAsync("dau:2026-10-24", userIdAsInt, true);
long dau = await db.StringBitCountAsync("dau:2026-10-24");
```

---

## 17. JSON, Search, and Vectors (NRedisStack / Redis.OM) 🔴

Redis 8 bundles JSON, Query Engine (Search), Time Series, and probabilistic types.

```bash
dotnet add package NRedisStack
dotnet add package Redis.OM
```

### NRedisStack: JSON + Search

```csharp
using NRedisStack;
using NRedisStack.RedisStackCommands;
using NRedisStack.Search;
using NRedisStack.Search.Literals.Enums;

IDatabase db = mux.GetDatabase();
var json = db.JSON();
var ft = db.FT();

// Store documents
await json.SetAsync("product:1", "$", new { sku = 1, name = "Redis T-Shirt", price = 19.99, tags = new[] { "apparel", "redis" } });

// Create index once (idempotent guard)
try
{
    var schema = new Schema()
        .AddTextField(new FieldName("$.name", "name"))
        .AddNumericField(new FieldName("$.price", "price"))
        .AddTagField(new FieldName("$.tags.*", "tags"));

    await ft.CreateAsync("idx:products",
        new FTCreateParams().On(IndexDataType.JSON).Prefix("product:"), schema);
}
catch (RedisServerException ex) when (ex.Message.Contains("Index already exists")) { }

// Query: full text + numeric range + tag
SearchResult res = await ft.SearchAsync("idx:products",
    new Query("@name:shirt @price:[10 30] @tags:{redis}").Limit(0, 20));

foreach (var doc in res.Documents)
    Console.WriteLine(doc["$"]);   // raw JSON
```

### Vector similarity (RAG / semantic search)

```csharp
var schema = new Schema()
    .AddTextField(new FieldName("$.text", "text"))
    .AddVectorField(new FieldName("$.embedding", "embedding"), Schema.VectorField.VectorAlgo.HNSW,
        new Dictionary<string, object>
        {
            ["TYPE"] = "FLOAT32",
            ["DIM"] = 1536,
            ["DISTANCE_METRIC"] = "COSINE"
        });
await ft.CreateAsync("idx:docs", new FTCreateParams().On(IndexDataType.JSON).Prefix("doc:"), schema);

// Insert: embedding as float[] in JSON
await json.SetAsync("doc:1", "$", new { text = "Redis is fast", embedding = embeddingFloats });

// KNN query
byte[] queryVec = MemoryMarshal.AsBytes<float>(queryEmbedding).ToArray();
var q = new Query("*=>[KNN 5 @embedding $vec AS score]")
    .AddParam("vec", queryVec)
    .SetSortBy("score")
    .ReturnFields("text", "score")
    .Dialect(2);
var hits = await ft.SearchAsync("idx:docs", q);
```

### Redis.OM: typed models with LINQ

```csharp
using Redis.OM;
using Redis.OM.Modeling;

[Document(StorageType = StorageType.Json, Prefixes = ["Customer"])]
public class Customer
{
    [RedisIdField][Indexed] public string? Id { get; set; }
    [Indexed] public string FirstName { get; set; } = "";
    [Searchable] public string Bio { get; set; } = "";
    [Indexed] public int Age { get; set; }
}

var provider = new RedisConnectionProvider(mux);
await provider.Connection.CreateIndexAsync(typeof(Customer));
var customers = provider.RedisCollection<Customer>();

await customers.InsertAsync(new Customer { FirstName = "Ada", Age = 36, Bio = "Mathematician and engineer" });
var result = await customers.Where(c => c.Age > 30 && c.Bio.Contains("engineer")).ToListAsync();
```

---

## 18. Resilience: timeouts, retries, circuit breakers ⭐

Principles:

- Redis down must mean **degraded**, not **down**. Cache reads fall back to the source. Non-critical writes become fire-and-forget or are dropped.
- Retry **idempotent** operations only, with short backoff. `RedisTimeoutException` and `RedisConnectionException` are the two to handle.
- Use a circuit breaker so a dead Redis doesn't add 5 s of timeout to every request.

```csharp
using Polly;
using Polly.CircuitBreaker;
using Polly.Timeout;

builder.Services.AddResiliencePipeline("redis", p =>
{
    p.AddTimeout(TimeSpan.FromMilliseconds(500));
    p.AddRetry(new()
    {
        MaxRetryAttempts = 2,
        Delay = TimeSpan.FromMilliseconds(50),
        BackoffType = DelayBackoffType.Exponential,
        ShouldHandle = new PredicateBuilder()
            .Handle<RedisTimeoutException>()
            .Handle<RedisConnectionException>()
            .Handle<TimeoutRejectedException>()
    });
    p.AddCircuitBreaker(new()
    {
        FailureRatio = 0.5,
        MinimumThroughput = 20,
        SamplingDuration = TimeSpan.FromSeconds(10),
        BreakDuration = TimeSpan.FromSeconds(15),
        ShouldHandle = new PredicateBuilder()
            .Handle<RedisTimeoutException>()
            .Handle<RedisConnectionException>()
            .Handle<TimeoutRejectedException>()
    });
});
```

```csharp
public sealed class ResilientCache(IDatabase db, ResiliencePipelineProvider<string> pipelines, ILogger<ResilientCache> log)
{
    private readonly ResiliencePipeline _pipeline = pipelines.GetPipeline("redis");

    public async Task<RedisValue> TryGetAsync(RedisKey key, CancellationToken ct)
    {
        try
        {
            return await _pipeline.ExecuteAsync(async _ => await db.StringGetAsync(key), ct);
        }
        catch (BrokenCircuitException)
        {
            return RedisValue.Null;                       // treat as cache miss
        }
        catch (Exception ex) when (ex is RedisException or TimeoutRejectedException)
        {
            log.LogWarning(ex, "Redis GET failed for {Key}; treating as miss", key);
            return RedisValue.Null;
        }
    }
}
```

Reading a `RedisTimeoutException` message: it includes `qs` (queued), `in` (inbound bytes waiting), `busy`/`wr`, and thread-pool stats. High `in` → large responses; high `qs` with `wr` → Redis slow or a big key; `WORKER` thread starvation → you blocked threads somewhere (sync-over-async).

---

## 19. Observability: health checks, OpenTelemetry, logging ⭐

### Health checks

```csharp
builder.Services.AddHealthChecks()
    .AddRedis(sp => sp.GetRequiredService<IConnectionMultiplexer>(), name: "redis", tags: ["ready"]);

app.MapHealthChecks("/health/ready", new() { Predicate = r => r.Tags.Contains("ready") });
app.MapHealthChecks("/health/live",  new() { Predicate = _ => false });
```

### OpenTelemetry

`OpenTelemetry.Instrumentation.StackExchangeRedis` emits a span per command with `db.system=redis`, server address, and (optionally) the command statement.

```csharp
builder.Services.AddOpenTelemetry()
    .WithTracing(t => t
        .AddAspNetCoreInstrumentation()
        .AddRedisInstrumentation(o =>
        {
            o.SetVerboseDatabaseStatements = false;  // true leaks key names/values into traces
            o.FlushInterval = TimeSpan.FromSeconds(5);
        })
        .AddOtlpExporter());
```

### Application-level metrics worth tracking

| Metric | Why |
|---|---|
| Cache hit ratio per key family | Tells you whether caching earns its keep. |
| Redis op latency p50/p99 (from OTel spans) | Detects slow commands, big keys. |
| `RedisTimeoutException` count | Early warning of overload. |
| `ConnectionFailed` events | Network / failover. |
| Stream pending count (`XPENDING`) | Stuck consumers. |

Server side: run `redis_exporter`, alert on `evicted_keys` rising, `used_memory` > 80% of `maxmemory`, `connected_clients` spikes, `rejected_connections`, `instantaneous_ops_per_sec` drop, `master_link_status` down, `rdb_last_bgsave_status` not ok.

---

## 20. Sentinel and Cluster from .NET 🔴

### Sentinel

```csharp
var cfg = new ConfigurationOptions
{
    ServiceName = "mymaster",                  // the Sentinel-monitored master name
    EndPoints = { "sentinel1:26379", "sentinel2:26379", "sentinel3:26379" },
    Password = "app-secret",                   // password for the *data* nodes
    AbortOnConnectFail = false,
    TieBreaker = ""                            // recommended with Sentinel
};
var mux = await ConnectionMultiplexer.ConnectAsync(cfg);   // discovers the master through Sentinel and follows failovers
```

Connection string form: `sentinel1:26379,sentinel2:26379,serviceName=mymaster,password=...,abortConnect=false`.

### Cluster

Just list several nodes; the client fetches the slot map and routes automatically:

```csharp
var mux = await ConnectionMultiplexer.ConnectAsync("node1:7000,node2:7001,node3:7002,abortConnect=false");
```

Cluster rules that bite .NET developers:

- Multi-key commands (`MGET`, `MULTI`, Lua with multiple keys) must have all keys in the **same slot** → use hash tags `{userId}`.
- `SELECT` database is unsupported; database 0 only.
- `IServer.KeysAsync` must be run on each master; `mux.GetServers()` helps.
- `SPUBLISH` sharded pub/sub exists; regular `PUBLISH` broadcasts cluster-wide and costs more.

### Azure / AWS specifics

- **Azure Cache for Redis / Azure Managed Redis**: use TLS (`ssl=true`), port 6380 (or 10000 for Managed Redis), and Entra ID auth via `Microsoft.Azure.StackExchangeRedis` (`ConfigureForAzureWithTokenCredentialAsync`). Set `AbortOnConnectFail=false`; expect periodic maintenance disconnects.
- **AWS ElastiCache**: cluster-mode enabled → treat as Cluster; use the configuration endpoint. Enable in-transit encryption + AUTH tokens or IAM auth.

---

## 21. Testing with Testcontainers 🔴

```bash
dotnet add package Testcontainers.Redis
dotnet add package xunit
```

```csharp
public sealed class RedisFixture : IAsyncLifetime
{
    private readonly RedisContainer _container = new RedisBuilder().WithImage("redis:8").Build();
    public IConnectionMultiplexer Mux { get; private set; } = default!;

    public async Task InitializeAsync()
    {
        await _container.StartAsync();
        Mux = await ConnectionMultiplexer.ConnectAsync(_container.GetConnectionString() + ",allowAdmin=true");
    }

    public async Task DisposeAsync()
    {
        await Mux.DisposeAsync();
        await _container.DisposeAsync();
    }
}

[CollectionDefinition("redis")]
public sealed class RedisCollection : ICollectionFixture<RedisFixture>;

[Collection("redis")]
public sealed class RateLimiterTests(RedisFixture fx)
{
    [Fact]
    public async Task Allows_up_to_capacity_then_blocks()
    {
        var db = fx.Mux.GetDatabase();
        await fx.Mux.GetServers()[0].FlushDatabaseAsync();   // isolation between tests

        var limiter = new RedisRateLimiter(db, rate: 1, capacity: 3);
        Assert.True(await limiter.AllowAsync("c1"));
        Assert.True(await limiter.AllowAsync("c1"));
        Assert.True(await limiter.AllowAsync("c1"));
        Assert.False(await limiter.AllowAsync("c1"));
    }
}
```

Unit tests that don't need Redis: depend on `HybridCache`/your own interfaces and substitute them; avoid mocking `IDatabase` (its surface is huge and the semantics are what you want to test).

---

## 22. .NET Aspire integration 🔴

Aspire wires Redis, connection strings, health checks, and telemetry together.

```csharp
// AppHost/Program.cs
var builder = DistributedApplication.CreateBuilder(args);
var redis = builder.AddRedis("cache").WithRedisInsight().WithDataVolume();
builder.AddProject<Projects.Api>("api").WithReference(redis).WaitFor(redis);
builder.Build().Run();
```

```csharp
// Api/Program.cs
builder.AddRedisClient("cache");                 // IConnectionMultiplexer + health + OTel
builder.AddRedisDistributedCache("cache");       // IDistributedCache
builder.AddRedisOutputCache("cache");            // OutputCache store
builder.Services.AddHybridCache();
```

---

## 23. Garnet and Valkey from .NET 🔴

- **Valkey** (Linux Foundation fork of Redis 7.2, BSD license) speaks RESP identically. StackExchange.Redis works unchanged. Modules like JSON/Search are separate (`valkey-json`, `valkey-search`) and command sets may differ from Redis 8.
- **Microsoft Garnet** is a RESP-compatible cache-store written in .NET. It is a drop-in for most StackExchange.Redis workloads (strings, hashes, sets, sorted sets, lists, Pub/Sub, Lua subset) with higher throughput on many cores. Not every command is implemented (check its compatibility list); no Cluster-compatible Streams at the time of writing. You can even embed it in-process:

```csharp
// dotnet add package Microsoft.Garnet
using Garnet;
using var server = new GarnetServer(new GarnetServerOptions { Port = 6379 });
server.Start();
```

Practical stance: develop against the engine you deploy. If the target is Garnet or Valkey, run that image in Docker and in Testcontainers.

---

## 24. Performance checklist ⭐

- [ ] One `ConnectionMultiplexer` per process, singleton, `abortConnect=false`.
- [ ] Async everywhere; no `.Result`/`.Wait()` on Redis calls.
- [ ] Batch reads with `MGET`/`HMGET` or concurrent tasks; never await inside a loop over N keys.
- [ ] Values small (< 100 KB); compress or split larger payloads; set `HybridCache.MaximumPayloadBytes`.
- [ ] Collections paginated (`SCAN`, `ZRANGE ... LIMIT`), never `SMEMBERS`/`HGETALL` on unbounded keys.
- [ ] `UNLINK` instead of `DEL` for large keys.
- [ ] TTL on every cache key, with jitter.
- [ ] `CommandFlags.FireAndForget` for non-critical writes (metrics, last-seen).
- [ ] Lua/Functions for multi-step atomic logic; `ITransaction` with conditions for simple CAS.
- [ ] Separate Redis instances (or at least databases on non-cluster) for cache vs queue vs session vs SignalR.
- [ ] RESP3 + client-side tracking considered for extremely hot read keys.
- [ ] Measure: hit ratio, p99 command latency, timeout count; set SLOs.

---

## 25. Common pitfalls ⭐

| Pitfall | Symptom | Fix |
|---|---|---|
| Creating a multiplexer per request | Thousands of connections, `RedisConnectionException`, Redis CPU spike | Singleton multiplexer. |
| Sync-over-async | `RedisTimeoutException` with `WORKER` thread starvation in message | Use `*Async` end to end; set `ThreadPool.SetMinThreads` only as a stopgap. |
| `KEYS *` in prod | Multi-second stall, timeouts everywhere | `IServer.KeysAsync` (SCAN) off-peak, or maintain your own index sets. |
| Big values (MBs) | High `in` in timeout message, memory fragmentation | Split/compress; store blobs elsewhere, cache pointers. |
| Caching without TTL | OOM, evictions of important keys | TTL + eviction policy. |
| Cache stampede on expiry | DB spikes every N minutes | HybridCache, jitter, lock-on-fill. |
| L1 cache never invalidated on other nodes | Users see stale data on some requests | Pub/Sub invalidation or short L1 TTL. |
| Using Pub/Sub as a queue | Lost messages on restart | Streams with consumer groups. |
| Lock release with plain `DEL` | Deleting another holder's lock after your TTL expired | Lua compare-and-delete. |
| Non-idempotent Stream consumers | Duplicate side effects after redelivery | Idempotency keys; `SETNX processed:{id}`. |
| Multi-key ops across slots in Cluster | `CROSSSLOT` errors | Hash tags `{tenant}`. |
| `allowAdmin=true` in app config | Accidental `FLUSHALL` | Only in tooling/tests. |
| Default user with no ACL | Full access from any compromised app | Per-app ACL users with key/command restrictions. |
| Storing raw tokens/PII in Redis without TLS | Data exposure | TLS, hash tokens, encrypt sensitive fields. |
| Logging `SetVerboseDatabaseStatements=true` | Keys and values in trace backend | Keep false in production. |

---

## 26. Production readiness checklist ⭐

**Server**
- [ ] `maxmemory` set with headroom; policy chosen per workload (`allkeys-lfu` for cache, `noeviction` for queues/sessions).
- [ ] Persistence decision documented (none / RDB / AOF everysec / both).
- [ ] Replication + Sentinel or Cluster, failover **tested**.
- [ ] TLS on, `protected-mode yes`, no public exposure, ACL users per app, dangerous commands disabled for app users.
- [ ] `slowlog-log-slower-than` set (e.g. 10 ms) and reviewed; `latency-monitor-threshold` on.
- [ ] `redis_exporter` → dashboards + alerts (memory, evictions, clients, replication link, bgsave status, hit ratio).
- [ ] Backups scheduled and a **restore drill** done.
- [ ] Upgrade path and engine/licence choice (Redis 8 AGPL, Valkey, Garnet, managed) recorded.

**Application**
- [ ] Singleton multiplexer with `abortConnect=false`, timeouts tuned, client name set.
- [ ] Key naming convention + registry document; versioned keys.
- [ ] Serialization format chosen and versioned.
- [ ] TTL + jitter on every cache key; stampede protection (HybridCache).
- [ ] Invalidation strategy documented and implemented (events + TTL safety net).
- [ ] Resilience: timeouts, retry on idempotent ops, circuit breaker, graceful degradation to source.
- [ ] Health checks (`/health/ready`) include Redis.
- [ ] OpenTelemetry spans for Redis; verbose statements off.
- [ ] Streams: ACK, autoclaim, DLQ, idempotent consumers, trimming.
- [ ] Locks: token-based release, TTL > work time, documented as "efficiency not correctness".
- [ ] Integration tests against a real Redis via Testcontainers (same image as prod).
- [ ] Load test with realistic payload sizes and hit ratios before go-live.

---

## 27. Reference project layout

```
src/
  MyApp.Api/
    Program.cs                      # AddRedis, AddHybridCache, AddOutputCache, health, OTel
    appsettings.json                # Redis:ConnectionString, Redis:KeyPrefix
  MyApp.Infrastructure.Redis/
    RedisOptions.cs
    RedisServiceCollectionExtensions.cs
    Keys.cs                         # typed key builders with hash tags
    Serialization/
      IRedisSerializer.cs
      SystemTextJsonRedisSerializer.cs
    Caching/
      ProductCache.cs               # or HybridCache-based services
      CacheInvalidationListener.cs  # Pub/Sub → HybridCache.RemoveAsync
    Locking/
      RedisLock.cs
    RateLimiting/
      RedisRateLimiter.cs           # Lua token bucket
    Scripts/
      Scripts.cs                    # LuaScript.Prepare(...) definitions
      myapp.lua                     # Redis Functions library
    Streams/
      OrderEventPublisher.cs
      OrderEventConsumer.cs         # BackgroundService with XAUTOCLAIM + DLQ
    Resilience/
      ResilientCache.cs             # Polly pipeline wrapper
tests/
  MyApp.Infrastructure.Redis.Tests/
    RedisFixture.cs                 # Testcontainers.Redis
    RateLimiterTests.cs
    StreamsConsumerTests.cs
docker-compose.yml                  # redis:8 + redisinsight
```

---

### Where to go next

Work through [01-redis-roadmap.md](01-redis-roadmap.md) level by level and implement each roadmap item with the matching section here. When all ⭐ Must-Have boxes in sections 24–26 are ticked for a real service, you are production ready.
