# Web Application Security Notes: Server and Client Side

Dec 2, 2026 · @Aman Kumar

The server enforces security; the client only reduces exposure. Anything running in a browser can be read, changed or bypassed. Examples use ASP.NET Core.

## Core principles

- **Never trust input:** validate everything from browsers, APIs, files, queues and headers.
- **Deny by default:** access is refused unless a rule grants it.
- **Least privilege:** users, services and database accounts get only what they need.
- **Defence in depth:** assume any single control can fail.
- **Fail closed:** an error must never skip a check or leak details.
- **Use proven libraries:** do not write your own cryptography or authentication.
- **Threat model early:** list assets, entry points and abuse cases at design time.

## OWASP Top 10:2025

| Code | Risk | Main defence |
| --- | --- | --- |
| A01 | Broken Access Control | Server-side checks on every request and object |
| A02 | Security Misconfiguration | Hardened defaults, no debug in production |
| A03 | Software Supply Chain Failures | Pin, scan and verify dependencies |
| A04 | Cryptographic Failures | TLS, strong algorithms, managed keys |
| A05 | Injection | Parameterised queries, output encoding |
| A06 | Insecure Design | Threat modelling, abuse-case tests |
| A07 | Authentication Failures | MFA, strong hashing, rate limits |
| A08 | Software or Data Integrity Failures | Signed artifacts, safe deserialisation |
| A09 | Security Logging and Alerting Failures | Central logs with alerts |
| A10 | Mishandling of Exceptional Conditions | Global error handling, fail closed |

The main defence column is a short summary, not OWASP wording.

## Server side: authentication and passwords

- Prefer an identity provider or ASP.NET Core Identity over custom login code.
- Require MFA for admins; offer passkeys (WebAuthn) or an authenticator app.
- Hash passwords with a slow, salted algorithm. Never encrypt them or use plain SHA-256.
- Rate-limit and lock out repeated failures on login, OTP and password reset.
- Return the same message for unknown user and wrong password.
- Make reset tokens random, single-use and short-lived.
- Check new passwords against breached-password lists; allow long passphrases.

| Algorithm | OWASP setting | Use when |
| --- | --- | --- |
| Argon2id | 19 MiB memory, 2 iterations, parallelism 1 | First choice |
| scrypt | N=2^17, r=8, p=1 | Argon2id unavailable |
| bcrypt | Work factor 10 or more, 72-byte input limit | Legacy systems |
| PBKDF2-HMAC-SHA256 | 600,000 iterations | FIPS-140 required |

ASP.NET Core Identity uses PBKDF2. Check the iteration count and raise it with `PasswordHasherOptions.IterationCount`.

Identity's current hasher uses PBKDF2 with HMAC-SHA512, for which OWASP recommends 220,000 iterations.

## Server side: authorization

- Check permissions on the server for every request. Hiding a button is not access control.
- Check ownership of each object, not just the role. This stops IDOR attacks.
- Set a fallback policy so new endpoints are protected by default.
- Bind request bodies to DTOs, never to entities, to stop over-posting.
- In multi-tenant apps, take the tenant ID from the token, not the request.

```csharp
builder.Services.AddAuthorization(o =>
    o.FallbackPolicy = new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser().Build());

// Ownership check inside the query
var order = await db.Orders
    .SingleOrDefaultAsync(x => x.Id == id && x.UserId == currentUserId);
if (order is null) return NotFound();
```

## Server side: sessions and tokens

- Set cookies with `HttpOnly`, `Secure` and `SameSite=Lax` or `Strict`.
- Issue a new session ID after login; invalidate it on logout and password change.
- Apply both idle and absolute timeouts.
- Validate JWT signature, issuer, audience and expiry. Pin the allowed algorithms.
- Keep access tokens short-lived. Rotate refresh tokens, store them hashed and revoke on reuse.
- Put no secrets in a JWT: its payload is only encoded, not encrypted.
- For OAuth 2.0 and OpenID Connect, use authorization code flow with PKCE.

## Server side: input, injection and files

- Validate type, length, range and format on the server, using allow-lists.
- **SQL injection:** use EF Core LINQ or parameters. Never concatenate input into SQL, including dynamic SQL in stored procedures.
- Table and column names cannot be parameters, so map them from an allow-list.
- **Command injection:** avoid shell calls; if unavoidable, pass arguments as a list.
- **Path traversal:** generate file names yourself and confirm the resolved path stays in the target folder.
- **Uploads:** limit size, check extension and file signature, store outside the web root and scan for malware.
- **SSRF:** allow-list outbound hosts, block internal and cloud metadata addresses, and control redirects.
- **Deserialisation:** never use `BinaryFormatter` or type names chosen by the sender.
- **XML:** keep DTD processing and external entities disabled.

```csharp
// Unsafe
db.Users.FromSqlRaw("SELECT * FROM Users WHERE Email = '" + email + "'");

// Safe: the interpolated value becomes a parameter
db.Users.FromSql($"SELECT * FROM Users WHERE Email = {email}");
```

## Server side: data, secrets and transport

- Use HTTPS everywhere with TLS 1.2 or higher, preferably 1.3, and enable HSTS.
- Encrypt sensitive data at rest (TDE, disk or column encryption).
- Use AES-GCM for encryption and a cryptographic random generator for tokens.
- Keep secrets out of code, images and Git. Use a vault or secret manager, and rotate them.
- Use user secrets only for local development.
- Give the app a database login with minimal rights, never `sa`.
- Collect only needed data, set retention periods and encrypt backups. Test restores.

## Server side: security headers and API hardening

| Header | Recommended value |
| --- | --- |
| Strict-Transport-Security | `max-age=63072000; includeSubDomains; preload` |
| Content-Security-Policy | Build per application (see the CSP notes below) |
| X-Content-Type-Options | `nosniff` |
| X-Frame-Options | `DENY`, or CSP `frame-ancestors` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Permissions-Policy | `geolocation=(), camera=(), microphone=()` |
| Cross-Origin-Opener-Policy | `same-origin` |
| Cache-Control | `no-store` on sensitive responses |
| Server, X-Powered-By | Remove |

Roll out HSTS carefully: `includeSubDomains` and `preload` are hard to undo.

- **CORS:** list exact origins. Never combine any origin with credentials. CORS is not authorization.
- **Rate limiting:** use `AddRateLimiter`, with stricter limits on login and costly endpoints.
- **Limits:** cap body size, page size, query depth and request time.
- **Errors:** return Problem Details without stack traces; disable the developer exception page and open Swagger in production.
- **Webhooks:** verify signatures and timestamps to stop forgery and replay.

```csharp
app.UseExceptionHandler("/error");
app.UseHsts();
app.UseHttpsRedirection();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    await next();
});
app.UseRouting();
app.UseCors("web");
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
```

This assumes the exception handler route, CORS policy and services are registered.

## Server side: logging, dependencies, Docker and CI/CD

- Log logins, failures, access denials, privilege changes and admin actions.
- Never log passwords, tokens or full personal data. Use structured logging to limit log forging.
- Centralise logs and alert on unusual patterns. Keep an incident response plan.
- Run `dotnet list package --vulnerable --include-transitive` and enable Dependabot.
- Add secret scanning and static analysis (for example CodeQL) to the pipeline.
- **Docker:** use minimal pinned base images, run as non-root, use multi-stage builds and scan images.
- **GitHub Actions:** set minimal `permissions`, pin third-party actions to a commit SHA and prefer OIDC over stored cloud keys.
- Do not run untrusted pull request code with access to secrets.
- Patch the OS and runtime, close unused ports and keep databases off the public internet.

## Client side: browser security

- **XSS:** rely on framework auto-escaping. Prefer `textContent` to `innerHTML`.
- Avoid `Html.Raw`, `dangerouslySetInnerHTML`, `bypassSecurityTrust*` and `eval` on user data.
- Sanitise any user-supplied HTML with a maintained library such as DOMPurify.
- Block `javascript:` URLs in user-supplied links.
- **CSP:** start in report-only mode, use nonces or hashes and avoid `unsafe-inline`.
- **CSRF:** with cookie authentication, use antiforgery tokens plus `SameSite`. Never change state on GET.
- **Token storage:** avoid `localStorage` for tokens. Prefer HttpOnly cookies, often through a backend-for-frontend.
- **Secrets:** never ship API secrets in JavaScript or mobile apps; proxy calls through your server.
- **Third-party scripts:** keep them few and add Subresource Integrity to CDN files.
- **Clickjacking:** set `frame-ancestors`.
- **postMessage:** send to an exact origin and check `event.origin` on receipt.
- **Open redirects:** allow only local or listed return URLs.
- **External links:** use `rel="noopener noreferrer"`.
- **Caching:** clear sensitive state on logout; keep it out of URLs and service worker caches.
- Client validation helps usability only. Repeat every check on the server.

```http
Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-{random}';
  object-src 'none'; base-uri 'self'; frame-ancestors 'none'
```

Generate a new nonce for every response.

## Attack and defence quick reference

| Attack | Server side | Client side |
| --- | --- | --- |
| XSS | Encode output, send CSP | Safe DOM APIs, sanitise HTML |
| CSRF | Validate antiforgery token | Send token with requests |
| SQL injection | Parameterised queries | None that counts |
| IDOR | Ownership checks | None that counts |
| Brute force | Rate limits, lockout, MFA | CAPTCHA widget, verified on server |
| Session theft | Secure cookies, rotation, expiry | No tokens in web storage |
| Man-in-the-middle | TLS, HSTS | Certificate pinning in mobile apps where justified |
| Clickjacking | `frame-ancestors` header | None needed beyond the header |
| SSRF | Outbound allow-list | None that counts |
| Denial of service | Limits, timeouts, WAF or CDN | Debounce and back off retries |

## Release checklist

- [ ] Every endpoint requires authorization or is deliberately public
- [ ] Object ownership tested with a second user account
- [ ] No raw SQL built from input
- [ ] No secrets in code, history or images
- [ ] HTTPS, HSTS and security headers verified
- [ ] CORS limited to known origins
- [ ] Rate limits on login, OTP and reset
- [ ] Errors reveal no internal details
- [ ] Dependency and image scans reviewed
- [ ] Logging and alerts working
- [ ] Backup restore tested

## Sources

Checked 2 Dec 2026. Other guidance in these notes is general practice, not verified against these pages.

- [OWASP Top 10:2025](https://top10.owasp.org/2025/0x00_2025-Introduction/)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP HTTP Headers Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html)
