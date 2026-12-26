# Rate Limiting & Throttling Notes

## 1. What it is

**Rate limiting** caps how many requests a client can make in a period (e.g. 100 per minute). Once the cap is hit, the server rejects further requests.
**Throttling** is often used interchangeably, but strictly it means *slowing down* excess requests (queueing or delaying them) rather than outright rejecting them.

Why use it:
- Protects the API from misbehaving or abusive clients (bugs, retry storms, scrapers, brute force).
- Keeps resource usage fair across users/tenants.
- Protects downstream dependencies (DB, third-party APIs).
- Controls cost on metered resources.

---

## 2. Status codes

| Code | Meaning | When |
|---|---|---|
| `429 Too Many Requests` | The client sent too many requests | The standard response for rate limit rejection |
| `503 Service Unavailable` | The server is overloaded or down | Server-wide overload, maintenance (not specific to one client) |

ASP.NET Core's rate limiter returns **503 by default**. Set `RejectionStatusCode = 429` to follow convention (see section 6).

---

## 3. `Retry-After`

Tells the client how long to wait before retrying. Sent with `429` or `503`.

Two valid formats:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 30
```
(a number of **seconds** to wait)

```http
HTTP/1.1 503 Service Unavailable
Retry-After: Wed, 21 Oct 2026 07:28:00 GMT
```
(an absolute **HTTP-date** to retry after)

Use case: well-built clients read this and back off automatically instead of hammering the server.

---

## 4. `X-RateLimit-*` headers

Informational headers that let clients see their quota **before** they hit the wall.

```http
HTTP/1.1 200 OK
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 42
X-RateLimit-Reset: 1792568880
```

| Header | Meaning |
|---|---|
| `X-RateLimit-Limit` | Max requests allowed in the current window |
| `X-RateLimit-Remaining` | Requests left in the current window |
| `X-RateLimit-Reset` | When the window resets |

Caveats:
- These are a **convention, not a formal standard**. Providers differ on `Reset`: GitHub uses a Unix epoch timestamp, others use seconds-until-reset. Always check the API's docs.
- There is an IETF draft that proposes unprefixed `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (reset as seconds remaining). As far as I know it is not a finished standard yet.
- `Retry-After` is the one that is a real HTTP standard.
- ASP.NET Core's built-in rate limiter does **not** add `X-RateLimit-*` headers for you. You add them yourself or use a library (e.g. AspNetCoreRateLimit).

Typical response when over the limit:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 30
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1792568880
Content-Type: application/json

{"error":"rate_limit_exceeded","message":"Try again in 30 seconds."}
```

---

## 5. Algorithms

| Algorithm | How it works | Pros | Cons |
|---|---|---|---|
| **Fixed window** | Count requests per fixed time slot (e.g. per minute); reset at the boundary | Simple, cheap | Burst at window edges: 100 at 0:59 + 100 at 1:00 = 200 in 2 seconds |
| **Sliding window** | Window moves continuously (split into segments) | Smoother, avoids edge bursts | Slightly more state/CPU |
| **Token bucket** | Bucket refills tokens at a steady rate; each request spends one | Allows controlled bursts, steady average rate | Two parameters to tune |
| **Concurrency** | Limits requests **in flight at once**, not per time | Protects slow/expensive endpoints | Doesn't cap total volume |

Rule of thumb: token bucket for general APIs, concurrency limit for expensive endpoints (reports, exports), fixed/sliding window for simple quotas.

---

## 6. Server side: ASP.NET Core (built-in, .NET 7+)

### Setup with a per-user policy

```csharp
using System.Globalization;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

builder.Services.AddRateLimiter(options =>
{
    // Default is 503. Use 429 for rate limiting.
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

    options.AddPolicy("per-user", httpContext =>
    {
        // Partition: one bucket per user, falling back to IP for anonymous callers
        var key = httpContext.User.Identity?.IsAuthenticated == true
            ? httpContext.User.FindFirstValue(ClaimTypes.NameIdentifier)!
            : httpContext.Connection.RemoteIpAddress?.ToString() ?? "anonymous";

        return RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 100,                 // 100 requests...
            Window = TimeSpan.FromMinutes(1),  // ...per minute
            QueueLimit = 0                     // 0 = reject immediately; >0 = queue (throttle)
        });
    });

    // Add Retry-After and a body on rejection
    options.OnRejected = async (context, cancellationToken) =>
    {
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
        {
            context.HttpContext.Response.Headers.RetryAfter =
                ((int)retryAfter.TotalSeconds).ToString(CultureInfo.InvariantCulture);
        }

        context.HttpContext.Response.ContentType = "application/json";
        await context.HttpContext.Response.WriteAsync(
            "{\"error\":\"rate_limit_exceeded\",\"message\":\"Too many requests.\"}", cancellationToken);
    };
});
```

### Middleware order

```csharp
app.UseRouting();
app.UseCors("WebApp");        // before the limiter, so 429 responses still carry CORS headers
app.UseAuthentication();      // before the limiter if the partition key uses User
app.UseAuthorization();
app.UseRateLimiter();
app.MapControllers();
```

### Applying policies

```csharp
[EnableRateLimiting("per-user")]    // on a controller or action
[DisableRateLimiting]               // opt an action out
app.MapGet("/ping", () => "ok").RequireRateLimiting("per-user");   // minimal API
```

### Other limiter types

```csharp
// Token bucket: bursts allowed, steady refill
RateLimitPartition.GetTokenBucketLimiter(key, _ => new TokenBucketRateLimiterOptions
{
    TokenLimit = 20,                              // bucket size (max burst)
    TokensPerPeriod = 5,                          // refill amount...
    ReplenishmentPeriod = TimeSpan.FromSeconds(1),// ...per second
    QueueLimit = 0,
    AutoReplenishment = true
});

// Sliding window
RateLimitPartition.GetSlidingWindowLimiter(key, _ => new SlidingWindowRateLimiterOptions
{
    PermitLimit = 100,
    Window = TimeSpan.FromMinutes(1),
    SegmentsPerWindow = 6                         // window moves in 10-second steps
});

// Concurrency: max requests in flight
RateLimitPartition.GetConcurrencyLimiter(key, _ => new ConcurrencyLimiterOptions
{
    PermitLimit = 4,
    QueueLimit = 2
});
```

### Adding `X-RateLimit-*` headers yourself

The built-in limiter only gives you `Retry-After` metadata on rejection. For `Limit`/`Remaining`/`Reset` on every response you need your own counter (e.g. a custom middleware backed by `IMemoryCache`/Redis) or a library such as AspNetCoreRateLimit. Add the headers before the response starts:

```csharp
context.Response.OnStarting(() =>
{
    context.Response.Headers["X-RateLimit-Limit"] = limit.ToString();
    context.Response.Headers["X-RateLimit-Remaining"] = remaining.ToString();
    context.Response.Headers["X-RateLimit-Reset"] = resetEpochSeconds.ToString();
    return Task.CompletedTask;
});
```

### Important server-side notes

- **Behind a proxy/load balancer**: `RemoteIpAddress` is the proxy's IP unless you configure `UseForwardedHeaders`. Without it, all users share one bucket.
- **Multiple instances**: the built-in limiter is **in-memory per instance**. Limits are not shared across servers. For a global limit use a distributed store (Redis) or enforce at the gateway/CDN (API Gateway, Nginx, Cloudflare).
- **Choose the partition key carefully**: per IP penalizes users behind shared NAT; per user needs authentication; per API key suits public APIs.
- **Stricter limits on sensitive endpoints**: login, password reset, OTP (brute-force protection).

---

## 7. Client side: handling `429` properly

Rules for a well-behaved client:
1. If `Retry-After` exists, **wait that long** before retrying.
2. If not, use **exponential backoff with jitter** (1s, 2s, 4s... plus random offset).
3. Cap the number of retries.
4. Only retry safe/idempotent requests (or ones with idempotency keys).
5. Watch `X-RateLimit-Remaining` and slow down **before** hitting zero.

### JavaScript

```javascript
async function fetchWithBackoff(url, options = {}, maxRetries = 4) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, options);
    if (res.status !== 429 && res.status !== 503) return res;
    if (attempt >= maxRetries) return res;            // give up

    const retryAfter = res.headers.get('Retry-After');
    let delayMs;
    if (retryAfter) {
      const secs = Number(retryAfter);
      delayMs = Number.isNaN(secs)
        ? Math.max(0, new Date(retryAfter) - Date.now())   // HTTP-date form
        : secs * 1000;                                      // seconds form
    } else {
      const base = 2 ** attempt * 1000;                     // 1s, 2s, 4s, 8s
      delayMs = base + Math.random() * 250;                 // jitter
    }
    await new Promise(r => setTimeout(r, delayMs));
  }
}
```

### C# (`HttpClient`)

```csharp
public static async Task<HttpResponseMessage> SendWithBackoffAsync(
    HttpClient client, Func<HttpRequestMessage> requestFactory, int maxRetries = 4)
{
    for (var attempt = 0; ; attempt++)
    {
        var response = await client.SendAsync(requestFactory());   // new request per attempt
        if (response.StatusCode != HttpStatusCode.TooManyRequests || attempt >= maxRetries)
            return response;

        var delay = response.Headers.RetryAfter?.Delta
                    ?? (response.Headers.RetryAfter?.Date - DateTimeOffset.UtcNow)
                    ?? TimeSpan.FromSeconds(Math.Pow(2, attempt))
                       + TimeSpan.FromMilliseconds(Random.Shared.Next(0, 250));

        response.Dispose();
        await Task.Delay(delay);
    }
}
```

In production, prefer a resilience library (Polly / `Microsoft.Extensions.Http.Resilience`) instead of a hand-rolled loop.

---

## 8. CORS interaction

Browser JS can only read response headers that are CORS-safelisted or listed in `Access-Control-Expose-Headers`. `Retry-After` and `X-RateLimit-*` are **not** readable cross-origin by default:

```csharp
.WithExposedHeaders("Retry-After", "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset")
```

Also keep `UseCors` **before** `UseRateLimiter`. Otherwise the 429 response has no CORS headers and the browser shows a CORS error instead of the real rate limit error.

---

## 9. Testing

```bash
# Hammer the endpoint and watch the status codes flip to 429
for i in $(seq 1 120); do
  curl -s -o /dev/null -w "%{http_code}\n" https://localhost:5001/api/tasks/categories
done | sort | uniq -c

# Inspect headers on a rejected request
curl -i https://localhost:5001/api/tasks/categories
```

---

## 10. Quick cheat sheet

| Goal | Approach |
|---|---|
| Reject excess requests | `QueueLimit = 0`, return `429` |
| Smooth out bursts instead of rejecting | `QueueLimit > 0` (queued, throttled) |
| Tell client when to retry | `Retry-After` (seconds or HTTP-date) |
| Show quota to client | `X-RateLimit-Limit/Remaining/Reset` (convention, not standard) |
| Allow bursts but cap average rate | Token bucket |
| Protect expensive endpoints | Concurrency limiter |
| Limit across multiple servers | Redis-backed limiter or gateway/CDN |
| Browser JS must read the headers | `WithExposedHeaders(...)` |
| Client behavior on 429 | Honor `Retry-After`, else exponential backoff + jitter, cap retries |
