# Docker Learning Roadmap (for the Redis + .NET path)

> Same four-track format as [01-redis-roadmap.md](01-redis-roadmap.md): **Beginner → Intermediate → Advanced**
> plus **Must-Have**. Scoped to what a .NET developer needs to run Redis locally, build multi-node
> Redis labs, containerize .NET apps, and run container-based tests. Kubernetes is out of scope.
>
> You only need the **Beginner** track to start the Redis roadmap. Intermediate unlocks the Redis
> Advanced labs (replication, Sentinel, Cluster) and Testcontainers.

---

## How the two roadmaps interlock

| Redis roadmap stage | Docker you need |
|---|---|
| Redis Beginner / Intermediate | Docker Beginner: run one container, exec into it, read logs |
| Redis Intermediate 11–12 (persistence, replication) | Docker Intermediate: volumes, Compose with 2+ services |
| Redis Advanced 1–2 (Sentinel, Cluster) | Docker Intermediate: Compose networks, healthchecks, depends_on |
| .NET guide §21 (Testcontainers) | Docker Beginner + Docker Desktop running |
| .NET guide §22 (Aspire) | Docker Beginner |
| Shipping the .NET app itself | Docker Intermediate/Advanced: Dockerfile, multi-stage, registries |

---

## 🟢 Beginner

### 1. What a container is (and is not)
- **What:** A process with its own filesystem, network namespace, and resource limits, sharing the host kernel. Images are read-only templates; containers are running instances. Not a VM.
- **Why:** Mental model for everything else. Explains why containers start in milliseconds and why data inside them disappears by default.
- **Practice:** Explain the difference between an image, a container, and a volume in three sentences.

### 2. Install Docker Desktop on Windows (WSL2 backend)
- **What:** Docker Desktop with the WSL2 engine; `wsl --install` if needed; enable "Use the WSL 2 based engine"; optional WSL integration for your Ubuntu distro.
- **Why:** Redis images are Linux images. WSL2 is the fastest and most compatible way to run them on Windows 11.
- **Practice:** `docker version`, `docker run hello-world`.

### 3. The eight commands you will use daily
- **What:**
  ```bash
  docker pull redis:8                               # download an image
  docker run -d --name redis -p 6379:6379 redis:8   # start detached, map port
  docker ps -a                                      # list containers
  docker logs -f redis                              # follow logs
  docker exec -it redis redis-cli                   # shell into a running container
  docker stop redis && docker start redis           # lifecycle
  docker rm -f redis                                # remove
  docker images / docker rmi redis:8                # manage images
  ```
- **Why:** These cover 90% of day-to-day usage.
- **Practice:** Start Redis, `exec` into `redis-cli`, `SET`/`GET`, stop and start the container, observe the key is still there (memory persisted because the container was not removed), then `rm -f` and observe it is gone.

### 4. Ports and localhost
- **What:** `-p hostPort:containerPort`, why `localhost:6379` from Windows reaches the container, what happens with two containers on the same host port.
- **Why:** Your .NET app on Windows connects to the container via the mapped port.
- **Practice:** Run a second Redis on `-p 6380:6379`. Connect to both from `redis-cli -p 6380` and from .NET.

### 5. Images, tags, and the Docker Hub page
- **What:** `redis:8`, `redis:8-alpine`, `redis:latest` (avoid `latest`), reading the official image README for env vars and volume paths (`/data`).
- **Why:** Tags pin versions; the image docs tell you how to configure it.
- **Practice:** Read https://hub.docker.com/_/redis. Find the data directory and the default command.

### 6. Passing configuration to a container
- **What:** Command override (`docker run redis:8 redis-server --maxmemory 100mb`), environment variables (`-e`), bind-mounting a config file (`-v ${PWD}/redis.conf:/usr/local/etc/redis/redis.conf`).
- **Why:** Needed to set `maxmemory`, `appendonly`, `requirepass` in labs.
- **Practice:** Run Redis with `--requirepass secret` and connect from .NET with `password=secret`.

### 7. Volumes: keeping data across container removal
- **What:** Named volumes (`-v redis-data:/data`), bind mounts, `docker volume ls/inspect/rm`.
- **Why:** Redis persistence labs (RDB/AOF) are meaningless without a volume.
- **Practice:** Start Redis with `--appendonly yes` and a named volume, write keys, `rm -f` the container, start a new one with the same volume, verify keys survived.

### 8. Cleaning up
- **What:** `docker system df`, `docker system prune`, `docker volume prune` (destructive), Docker Desktop disk usage settings.
- **Why:** Images and volumes quietly eat disk.
- **Practice:** Check `docker system df`, prune stopped containers.

### Beginner checkpoint
You can start, inspect, configure, persist, and remove a single Redis container, and connect to it from .NET. **Start the Redis roadmap now.**

---

## 🟡 Intermediate

### 1. Docker Compose fundamentals
- **What:** `compose.yaml` (`services`, `image`, `command`, `ports`, `volumes`, `environment`, `depends_on`, `healthcheck`, `restart`), `docker compose up -d / down / logs -f / ps / exec`.
- **Why:** Multi-container labs (Redis + RedisInsight, Redis + your API) in one file you can commit.
- **Practice:** The `docker-compose.yml` from the .NET guide §2 (Redis + RedisInsight). Add your API as a third service later.

### 2. Compose networking and service discovery
- **What:** Default network per project, services reach each other by **service name** (`redis:6379`), `ports` vs `expose`, `host.docker.internal` to reach the Windows host from a container.
- **Why:** When your .NET app runs in a container, the connection string is `redis:6379`, not `localhost:6379`.
- **Practice:** Run the API in Compose; set `Redis__ConnectionString=redis:6379,abortConnect=false` via environment.

### 3. Healthchecks and startup ordering
- **What:** `healthcheck: test: ["CMD", "redis-cli", "ping"]`, `depends_on: condition: service_healthy`, `restart: unless-stopped`.
- **Why:** Your app should wait for Redis to be ready; Sentinel/Cluster bootstrapping needs ordering.
- **Practice:** Add healthcheck to Redis and make the API depend on it being healthy.

### 4. Redis replication lab (primary + replica)
- **What:** Two `redis` services; the replica runs `redis-server --replicaof redis-primary 6379`.
- **Why:** Redis roadmap Intermediate 12.
- **Practice:** Use the Compose file below. Write to primary, read from replica, inspect `INFO replication` on both.

```yaml
# compose.replication.yaml
services:
  redis-primary:
    image: redis:8
    command: ["redis-server", "--appendonly", "yes"]
    ports: ["6379:6379"]
    healthcheck: { test: ["CMD", "redis-cli", "ping"], interval: 3s, timeout: 2s, retries: 10 }

  redis-replica:
    image: redis:8
    command: ["redis-server", "--replicaof", "redis-primary", "6379"]
    ports: ["6380:6379"]
    depends_on:
      redis-primary: { condition: service_healthy }
```

### 5. Redis Sentinel lab (1 primary, 2 replicas, 3 sentinels)
- **What:** Sentinel containers with a mounted `sentinel.conf`. Sentinels discover replicas automatically.
- **Why:** Redis roadmap Advanced 1. Test automatic failover and client reconnection from .NET (guide §20).
- **Practice:** Bring it up, `docker compose stop redis-primary`, watch `docker compose logs -f sentinel-1` for `+switch-master`, confirm your .NET app recovers.

```yaml
# compose.sentinel.yaml
x-redis: &redis
  image: redis:8
  healthcheck: { test: ["CMD", "redis-cli", "ping"], interval: 3s, timeout: 2s, retries: 10 }

x-sentinel: &sentinel
  image: redis:8
  command: ["sh", "-c", "cp /tmp/sentinel.conf /etc/sentinel.conf && redis-sentinel /etc/sentinel.conf"]
  volumes: ["./sentinel.conf:/tmp/sentinel.conf:ro"]
  depends_on:
    redis-primary: { condition: service_healthy }
    redis-replica-1: { condition: service_healthy }
    redis-replica-2: { condition: service_healthy }

services:
  redis-primary:
    <<: *redis
    command: ["redis-server", "--appendonly", "yes"]
    ports: ["6379:6379"]

  redis-replica-1:
    <<: *redis
    command: ["redis-server", "--replicaof", "redis-primary", "6379"]
    ports: ["6380:6379"]
    depends_on: { redis-primary: { condition: service_healthy } }

  redis-replica-2:
    <<: *redis
    command: ["redis-server", "--replicaof", "redis-primary", "6379"]
    ports: ["6381:6379"]
    depends_on: { redis-primary: { condition: service_healthy } }

  sentinel-1: { <<: *sentinel, ports: ["26379:26379"] }
  sentinel-2: { <<: *sentinel, ports: ["26380:26379"] }
  sentinel-3: { <<: *sentinel, ports: ["26381:26379"] }
```

```conf
# sentinel.conf  (the sh -c copy above is needed because Sentinel rewrites its config file)
port 26379
sentinel resolve-hostnames yes
sentinel announce-hostnames yes
sentinel monitor mymaster redis-primary 6379 2
sentinel down-after-milliseconds mymaster 5000
sentinel failover-timeout mymaster 10000
sentinel parallel-syncs mymaster 1
```

Note for .NET clients running on Windows: Sentinel announces container hostnames (`redis-primary`), which Windows cannot resolve. Either run your .NET app inside Compose too, or add the service names to `C:\Windows\System32\drivers\etc\hosts` pointing to `127.0.0.1` for the lab.

### 6. Redis Cluster lab (3 primaries + 3 replicas)
- **What:** Six nodes with `--cluster-enabled yes`, then one `redis-cli --cluster create` bootstrap step.
- **Why:** Redis roadmap Advanced 2. Hash slots, `MOVED`, hash tags, resharding.
- **Practice:** Bring it up, run `redis-cli -c -p 7000 CLUSTER NODES`, connect from .NET with all six endpoints, trigger a `CROSSSLOT` error on purpose, fix it with a hash tag.

```yaml
# compose.cluster.yaml
x-node: &node
  image: redis:8
  command: >
    sh -c "redis-server --port $$PORT --cluster-enabled yes --cluster-announce-ip 127.0.0.1
           --cluster-announce-port $$PORT --cluster-announce-bus-port $$((PORT+10000)) --appendonly yes"
  network_mode: host          # simplest way for a Windows host client to reach every node; Linux-engine only (WSL2 OK)

services:
  n7000: { <<: *node, environment: { PORT: 7000 } }
  n7001: { <<: *node, environment: { PORT: 7001 } }
  n7002: { <<: *node, environment: { PORT: 7002 } }
  n7003: { <<: *node, environment: { PORT: 7003 } }
  n7004: { <<: *node, environment: { PORT: 7004 } }
  n7005: { <<: *node, environment: { PORT: 7005 } }

  cluster-init:
    image: redis:8
    network_mode: host
    depends_on: [n7000, n7001, n7002, n7003, n7004, n7005]
    command: >
      sh -c "sleep 3 && echo yes | redis-cli --cluster create
             127.0.0.1:7000 127.0.0.1:7001 127.0.0.1:7002
             127.0.0.1:7003 127.0.0.1:7004 127.0.0.1:7005 --cluster-replicas 1"
```

If `network_mode: host` is not available in your Docker Desktop setup, run the cluster on a user-defined network and run your .NET test client as a Compose service on the same network.

### 7. Writing a Dockerfile for a .NET app
- **What:** Multi-stage build (`mcr.microsoft.com/dotnet/sdk:10.0` → `mcr.microsoft.com/dotnet/aspnet:10.0`), layer caching (`COPY *.csproj` + `dotnet restore` first), `ASPNETCORE_HTTP_PORTS`, non-root user, `.dockerignore`.
- **Why:** Ship the app the same way everywhere; required for Compose-based end-to-end labs.
- **Practice:** Containerize the API from the .NET guide and run it against the Compose Redis.

```dockerfile
# Dockerfile
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY *.sln ./
COPY src/MyApp.Api/*.csproj src/MyApp.Api/
COPY src/MyApp.Infrastructure.Redis/*.csproj src/MyApp.Infrastructure.Redis/
RUN dotnet restore src/MyApp.Api/MyApp.Api.csproj
COPY . .
RUN dotnet publish src/MyApp.Api/MyApp.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
COPY --from=build /app .
ENTRYPOINT ["dotnet", "MyApp.Api.dll"]
```

```
# .dockerignore
**/bin/
**/obj/
**/.vs/
**/.git/
**/node_modules/
```

### 8. Dockerfile-less: `dotnet publish` to a container
- **What:** The SDK's built-in container publish: `dotnet publish -c Release /t:PublishContainer -p ContainerRepository=myapp -p ContainerImageTag=1.0.0`. Properties in the csproj (`ContainerBaseImage`, `ContainerPort`, `ContainerUser`).
- **Why:** Simplest path for .NET apps; produces the same kind of image with no Dockerfile to maintain.
- **Practice:** Publish the API this way, then `docker run -p 8080:8080 myapp:1.0.0`.

### 9. Environment-based configuration for .NET in containers
- **What:** `Redis__ConnectionString` double-underscore env var mapping, `ASPNETCORE_ENVIRONMENT`, Compose `env_file`, secrets (never bake passwords into images).
- **Why:** Same image across dev/stage/prod.
- **Practice:** Remove `localhost` from `appsettings.json`; supply it per environment via Compose.

### 10. Logs, inspect, stats, debugging
- **What:** `docker logs --since 10m`, `docker inspect`, `docker stats`, `docker exec -it api /bin/bash`, `docker compose top`, `docker events`.
- **Why:** Diagnose "it works on my machine but not in the container".
- **Practice:** Break the Redis connection string on purpose, find the error in `docker compose logs api`.

### 11. Testcontainers for .NET
- **What:** `Testcontainers.Redis` starts a throwaway `redis:8` per test run (guide §21). Ryuk reaper cleans up. Reuse mode for faster local runs.
- **Why:** Integration tests against real Redis, no shared state between developers.
- **Practice:** Run the test fixture from the guide; watch containers appear and disappear in Docker Desktop.

### Intermediate checkpoint
You can: run Redis replication, Sentinel, and Cluster labs with Compose, containerize the .NET app, wire it to Redis by service name, and run Testcontainers tests.

---

## 🔴 Advanced

### 1. Image size, security, and base image choice
- **What:** `aspnet:10.0-alpine`, `aspnet:10.0-noble-chiseled` (distroless), `docker scout cves`, non-root (`USER $APP_UID`), read-only root filesystem, pinning digests.
- **Why:** Smaller attack surface and faster pulls.
- **Practice:** Compare image sizes of default vs chiseled; run `docker scout quickview myapp:1.0.0`.

### 2. Build performance
- **What:** BuildKit cache mounts (`--mount=type=cache,target=/root/.nuget/packages`), layer ordering, `docker build --platform`, multi-arch with `buildx` (ARM hosts/Graviton).
- **Why:** CI minutes and developer time.
- **Practice:** Add a NuGet cache mount; measure rebuild time after a one-line code change.

### 3. Resource limits and Redis memory
- **What:** `--memory`, `--cpus`, Compose `deploy.resources.limits`, how `maxmemory` must be below the container memory limit, OOM-kill vs Redis eviction, Transparent Huge Pages warning inside containers.
- **Why:** Redis in a 512 MB container with `maxmemory 1gb` will be OOM-killed, not evicted.
- **Practice:** Set a 256 MB container limit and `maxmemory 200mb`; fill it; confirm eviction rather than a crash.

### 4. Networking deep dive
- **What:** Bridge vs host vs none, user-defined networks, DNS inside Compose, `--network-alias`, port publishing semantics, why `cluster-announce-ip` exists.
- **Why:** Redis Cluster and Sentinel announce addresses; wrong addressing is the number-one lab failure.
- **Practice:** Rebuild the Cluster lab on a user-defined bridge network with the client inside Compose.

### 5. Compose for full local environments
- **What:** Profiles (`--profile tools`), multiple Compose files (`-f base.yaml -f override.yaml`), `watch` for hot reload, `.env` interpolation, named projects (`-p`).
- **Why:** One repo, several lab topologies (single, replication, sentinel, cluster) without duplication.
- **Practice:** Make `docker compose --profile sentinel up` switch topologies.

### 6. Registries and shipping images
- **What:** `docker login`, tagging conventions (`registry/app:gitsha`, never mutable `latest` in prod), pushing to GHCR / ACR / ECR / Docker Hub, image retention.
- **Why:** The image is the deployable unit.
- **Practice:** Push the API image to GitHub Container Registry from your machine, pull it on another.

### 7. CI with containers
- **What:** GitHub Actions / Azure Pipelines: build image, run Testcontainers tests (Docker-in-Docker vs service containers), push on main, cache layers (`actions/cache` or registry cache).
- **Why:** Automate the loop you have been doing by hand.
- **Practice:** A pipeline that builds, runs tests against a Redis service container, and pushes on green.

### 8. Observability of containers
- **What:** Log drivers (json-file rotation `max-size`), `docker stats`, exporting Redis metrics with a `redis_exporter` sidecar + Prometheus + Grafana in Compose.
- **Why:** Mirrors what production monitoring looks like.
- **Practice:** Add `oliver006/redis_exporter`, Prometheus, and Grafana to Compose; chart `redis_memory_used_bytes`.

### 9. Orchestration awareness
- **What:** When Compose stops being enough; what Kubernetes, Azure Container Apps, AWS ECS, and .NET Aspire deployment give you; what changes for Redis (StatefulSets, operators, managed Redis instead of self-hosted).
- **Why:** Know the next step without committing to it yet.
- **Practice:** Read the Aspire deployment docs for Azure Container Apps; note where Redis becomes a managed resource.

### 10. Alternative runtimes and tools
- **What:** Podman (Docker-compatible CLI), Rancher Desktop, WSL2-native Docker Engine without Docker Desktop (licence considerations for large companies), Dev Containers in VS Code.
- **Why:** Docker Desktop licensing and corporate policy sometimes force a choice.
- **Practice:** Open the project as a VS Code Dev Container with Redis as a sidecar service.

### Advanced checkpoint
You can: produce small secure images fast, control resources so Redis evicts instead of dying, run any Redis topology locally, ship images to a registry via CI, and monitor containers.

---

## ⭐ Must-Have (regardless of level)

| # | Must-have | One-line rule |
|---|---|---|
| 1 | **Pin image tags** | `redis:8.2`, `aspnet:10.0`, never `latest` in anything committed. |
| 2 | **Data lives in volumes, never in the container layer** | If `docker rm` loses data you cared about, the design is wrong. |
| 3 | **Never expose Redis to the internet from a container** | Publish ports only to `127.0.0.1:6379:6379` on shared machines, or do not publish at all in Compose. |
| 4 | **No secrets in images or committed Compose files** | `.env` (git-ignored), Docker/Compose secrets, or a secret manager. |
| 5 | **Container memory limit > Redis `maxmemory`** | Otherwise the kernel kills Redis before Redis can evict. |
| 6 | **Healthchecks on every long-running service** | `depends_on: condition: service_healthy`. |
| 7 | **Run as non-root** | `USER $APP_UID` in .NET images; official Redis image already drops privileges. |
| 8 | **`.dockerignore` with `bin/`, `obj/`, `.git/`** | Smaller context, faster builds, no leaked files. |
| 9 | **Multi-stage builds; SDK never ships in the runtime image** | Size and attack surface. |
| 10 | **Same image across environments; config via environment variables** | `Redis__ConnectionString`, `ASPNETCORE_ENVIRONMENT`. |
| 11 | **Know the eight daily commands and `docker compose logs -f`** | Debugging starts with logs. |
| 12 | **Clean up** | `docker system df` weekly; prune stopped containers and dangling images. |
| 13 | **Test against the engine and version you deploy** | Same `redis:8.x` (or Valkey/Garnet) tag in Compose, Testcontainers, and production. |
| 14 | **Understand `localhost` vs service name vs `host.docker.internal`** | Most "cannot connect" issues are this. |

---

## Suggested resources

- Docker docs, "Get started": https://docs.docker.com/get-started/
- Docker Compose reference: https://docs.docker.com/compose/
- Official Redis image: https://hub.docker.com/_/redis
- .NET container images and guidance: https://learn.microsoft.com/dotnet/core/docker/introduction
- SDK container publish: https://learn.microsoft.com/dotnet/core/containers/sdk-publish
- Testcontainers for .NET: https://dotnet.testcontainers.org/
- YouTube playlists for Docker and Redis → see [04-learning-resources.md](04-learning-resources.md)

---

## Progress tracker

```
Beginner      [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8
Intermediate  [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10  [ ] 11
Advanced      [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10
Must-Have     [ ] 1-14 reviewed and applied
```
