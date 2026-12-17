# Nginx Roadmap

## Must-Know Core (the 20% you'll use 80% of the time)
These come up in almost every real deployment, so learn them first.

- **Config structure**: `nginx.conf`, contexts (`main`, `events`, `http`, `server`, `location`), `include`, `conf.d/` and `sites-enabled/`
- **Daily commands**: `nginx -t` (test config), `nginx -s reload`, `systemctl status nginx`
- **`server` blocks**: `listen`, `server_name`, how nginx picks a server for a request
- **`location` matching**: exact (`=`), prefix, `^~`, regex (`~`, `~*`) and the priority order. This is the most common source of confusion.
- **Reverse proxy**: `proxy_pass`, `proxy_set_header Host/X-Real-IP/X-Forwarded-For/X-Forwarded-Proto`
- **HTTPS**: certificates, `ssl_certificate`, redirect 80 → 443, Let's Encrypt/Certbot
- **Logs**: `access_log`, `error_log`, where they live and how to read them
- **Debugging**: 502 vs 504 vs 404 and what causes each

---

## 1. Beginner
**Goal:** run nginx and serve things correctly.

1. What nginx is: web server, reverse proxy, load balancer. Event-driven architecture vs thread-per-request.
2. Install (apt/yum, official repo, or Docker `nginx:alpine`) and the directory layout (`/etc/nginx`, `/var/log/nginx`, `/usr/share/nginx/html`)
3. Serve static files: `root` vs `alias`, `index`, `try_files`
4. Custom error pages (`error_page`)
5. Multiple sites on one server with virtual hosts
6. Basic HTTPS with a self-signed cert, then Let's Encrypt
7. Reading access and error logs

**Practice:** host a static site, then a second one on a different domain/subdomain.

---

## 2. Intermediate
**Goal:** put nginx in front of real applications.

1. **Reverse proxy in depth**: proxy headers, timeouts (`proxy_connect_timeout`, `proxy_read_timeout`), buffering, WebSocket support (`Upgrade`/`Connection` headers)
2. **Load balancing**: `upstream`, round-robin, `least_conn`, `ip_hash`, weights, health behavior (`max_fails`, `fail_timeout`), `keepalive`
3. **Compression and static performance**: `gzip`, `expires`/`Cache-Control`, `sendfile`, `tcp_nopush`
4. **Redirects and rewrites**: `return` vs `rewrite`, canonical domain, www/non-www
5. **Rate limiting**: `limit_req_zone`, `limit_req`, `limit_conn`
6. **Basic security**: hide version (`server_tokens off`), security headers (HSTS, X-Content-Type-Options, CSP), `allow`/`deny`, basic auth
7. **Variables and maps**: `$host`, `$uri`, `$request_uri`, `map`, `if` and why it's "evil" inside `location`
8. **Docker + nginx**: nginx container as a gateway in front of app containers, Docker Compose networking, mounting configs

**Practice:** nginx + Docker Compose in front of two instances of an ASP.NET Core (Kestrel) API with load balancing, HTTPS, forwarded headers, and rate limiting. In ASP.NET Core, remember `UseForwardedHeaders` so the app sees the real client IP and scheme.

---

## 3. Advanced
**Goal:** performance, security hardening, and production operations.

1. **Caching**: `proxy_cache_path`, `proxy_cache_key`, cache validity, `proxy_cache_use_stale`, cache bypass, microcaching, `proxy_cache_lock`
2. **TLS hardening**: TLS 1.2/1.3 only, cipher suites, OCSP stapling, session resumption, HTTP/2 and HTTP/3 (QUIC), Mozilla SSL config generator, SSL Labs testing
3. **Tuning**: `worker_processes auto`, `worker_connections`, `worker_rlimit_nofile`, buffer sizes, `keepalive_timeout`, OS-level limits (file descriptors, sysctl)
4. **Auth patterns**: `auth_request` (delegate auth to a service), JWT validation approaches, client certificate auth (mTLS)
5. **Microservices gateway**: path-based routing, API versioning at the edge, CORS handling, request size limits (`client_max_body_size`), request ID propagation
6. **gRPC and TCP/UDP proxying**: `grpc_pass`, the `stream` module
7. **Observability**: custom `log_format` (JSON, upstream timing `$upstream_response_time`), `stub_status`, Prometheus exporter, shipping logs to ELK/Loki
8. **Zero-downtime ops**: graceful reload, blue/green and canary routing with `split_clients`, config management in Git
9. **CI/CD**: validate config with `nginx -t` in GitHub Actions, templated configs (`envsubst`), deploy pipeline
10. **Security and WAF**: ModSecurity/Coraza, fail2ban, bot and DDoS mitigation basics
11. **Extending**: modules, njs (JavaScript), OpenResty/Lua (optional)
12. **Kubernetes**: nginx Ingress Controller, annotations, how it differs from plain nginx

**Practice:** build a full gateway with caching, JSON logs, rate limits, auth_request, a canary release, and a CI pipeline that tests the config.

---

## Suggested Timeline

| Phase | Time | Milestone |
|---|---|---|
| Must-Know + Beginner | 1 week | Static site + HTTPS on a VPS or local Docker |
| Intermediate | 2-3 weeks | Load-balanced app behind nginx in Compose |
| Advanced | 4-6 weeks | Production-grade gateway with caching, observability and CI |

---

## Resources
- Official docs at nginx.org (especially the "Beginner's Guide" and the module reference)
- *Nginx Cookbook* (O'Reilly) for recipes
- DigitalOcean's nginx tutorials for practical walkthroughs
- Mozilla SSL Configuration Generator for TLS settings
- Practice by breaking things on purpose: wrong `proxy_pass` slashes, bad `location` order, and a stopped upstream will teach you more than reading will.
