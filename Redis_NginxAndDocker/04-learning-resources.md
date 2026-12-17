# Learning Resources: YouTube Playlists for Redis and Docker

> Curated video resources mapped to the roadmap tracks. Links were checked on 2026-10-24.
> Where a channel attribution could not be confirmed from the search, it is marked *(unverified channel)*.
> Video content ages; prefer anything dated 2024 or later for .NET specifics (HybridCache, .NET 9/10 containers).

---

## Recommended watching order

| Week | Watch | Then do |
|---|---|---|
| 1 | Docker: TechWorld with Nana full course (first half) | Docker roadmap Beginner 1–8 |
| 1 | Redis: Web Dev Simplified crash course | Redis roadmap Beginner 1–3 |
| 2 | Redis: freeCodeCamp full course | Redis roadmap Beginner 4–10 |
| 3 | .NET: Nick Chapsas Redis video + Milan Jovanović HybridCache videos | .NET guide §3–§7 |
| 4 | Docker: TechWorld with Nana second half + Compose playlist | Docker roadmap Intermediate 1–6 (Redis labs) |
| 5 | .NET: dotnet channel "Containers with .NET and Docker for Beginners" | Docker roadmap Intermediate 7–11 |
| 6+ | Redis University channel, Redis Inc. channel for Streams/Search/JSON deep dives | Redis roadmap Intermediate and Advanced |

---

## Redis

### Beginner

- **Redis Crash Course** by Web Dev Simplified (about 28 minutes). Install, core commands, expiry, one Node example. The fastest way to see what Redis feels like.
  https://www.youtube.com/watch?v=OCOWjTPu9DI
- **Redis Course - In-Memory Database Tutorial** on freeCodeCamp.org (full course, several hours). Data structures, transactions, Pub/Sub, scripting, benchmarking. Maps almost one-to-one to Redis roadmap Beginner and the first half of Intermediate.
  https://www.youtube.com/watch?v=XCsS_NVAa1g
- **Redis Tutorial for Beginners** by Net Ninja (series). Uses Redis Cloud and Redis Stack, so it also introduces JSON and Search early. Episode 1:
  https://www.youtube.com/watch?v=8sHCdz_tOjk
  Episode 12, Redis Stack introduction: https://www.youtube.com/watch?v=m7uJQRVlBv0
- **Redis Beginner Tutorial** series by Automation Step by Step (what Redis is, installing on Windows/Mac/Linux, GUI clients). Episode 1:
  https://www.youtube.com/watch?v=HNDtcXVo5ow
- **Redis Tutorial for Beginners** playlist *(unverified channel)*:
  https://www.youtube.com/playlist?list=PLS1QulWo1RIYZZxQdap7Sd0ARKFI-XVsd

### Intermediate and Advanced

- **Redis University** official channel. Playlists per course (data structures, Streams, Search, JSON, Redis for .NET). Pair with the free self-paced courses at https://university.redis.io/
  https://www.youtube.com/c/RedisUniversity/playlists
- **Redis Inc.** official channel. Conference talks (RedisConf/RedisDays), feature deep dives, Redis 8 Query Engine and vector search.
  https://www.youtube.com/@Redisinc
- **Redis Explained: 6 Things It Does Besides Caching** *(unverified channel)*. Good 10-minute overview of Streams, Pub/Sub, locks, leaderboards, geo, rate limiting before you build each one.
  https://www.youtube.com/watch?v=sfOwHq7ziJE

### Redis with .NET

- **How to effectively use Redis Cache in .NET Core** by Nick Chapsas. StackExchange.Redis fundamentals, DI registration, IDistributedCache. Covers .NET guide §3 and §7.2.
  https://www.youtube.com/watch?v=jwek4w6als4
- **Caching Is Finally Awesome in .NET 9 with HybridCache!** by Milan Jovanović. The recommended caching approach from .NET guide §7.3.
  https://www.youtube.com/watch?v=PDIKTbbkmCk
- **Use Redis With HybridCache to Cache Your EF Core Data!** by Milan Jovanović. HybridCache with Redis as the L2 tier.
  https://www.youtube.com/watch?v=A4iEVoYpgnk
- **A Step-by-Step Guide for the Cache-Aside Pattern + Stampede Protection** by Milan Jovanović. Matches .NET guide §7.1 and §7.5.
  https://www.youtube.com/watch?v=CVQz0E33ft4
- **Distributed Caching In ASP.NET Core With Redis** by Milan Jovanović.
  https://www.youtube.com/watch?v=Tt5zIKVMMbs
- **Production-Ready Distributed Locking in .NET Using a Single Library** by Milan Jovanović. Companion to .NET guide §12.
  https://www.youtube.com/watch?v=SzLhUq1Hezk
- **Faster .NET apps with Redis Output Caching** *(unverified channel)*. Companion to .NET guide §7.4.
  https://www.youtube.com/watch?v=p9W_od3Nezg
- **Redis Caching in ASP.NET Core .NET 10** *(unverified channel)*. Recent walkthrough on the current runtime.
  https://www.youtube.com/watch?v=9iryzz5-zkc
- **RU102N: Redis for .NET Developers** (Redis University, free self-paced course with videos, not a YouTube playlist). The most structured .NET-specific option.
  https://university.redis.io/

---

## Docker

### Beginner

- **Docker Tutorial for Beginners [FULL COURSE in 3 Hours]** by TechWorld with Nana. The standard recommendation. Images, containers, ports, volumes, networking, Compose, Dockerfile, registries. Covers Docker roadmap Beginner fully and most of Intermediate 1–3.
  https://www.youtube.com/watch?v=3c-iBn73dDE
  Same content as a chaptered playlist: https://www.youtube.com/playlist?list=PLy7NrYWoggjzfAHlUusx2wuDwfCrmJYcs
- **Docker Tutorial for Beginners - A Full DevOps Course on How to Run Applications in Containers** on freeCodeCamp.org (made by KodeKloud, about 2 hours, with free hands-on labs). Good alternative if you prefer labs over demos.
  https://www.youtube.com/watch?v=fqMOX6JJhGo
- **Docker and Kubernetes - Full Course for Beginners** *(unverified channel)*. Only if you want a first look at Kubernetes as well; otherwise skip for now.
  https://www.youtube.com/watch?v=Wf2eSG3owoA

### Intermediate

- **Ultimate Docker Compose Tutorial** playlist by TechWorld with Nana. Exactly what the Redis replication, Sentinel, and Cluster labs in Docker roadmap Intermediate 4–6 need.
  https://www.youtube.com/playlist?list=PLpm99KpnMKpY_TlyFbQPaG6RSnGGDEKbR
- **TechWorld with Nana** channel for follow-ups (Docker Compose, GitHub Actions with Docker, Docker networking).
  https://www.youtube.com/c/techworldwithnana

### Docker with .NET

- **Containers with .NET and Docker for Beginners** playlist by the official dotnet channel. Dockerfiles for ASP.NET Core, Visual Studio and VS Code tooling, multi-container apps. Covers Docker roadmap Intermediate 7–9.
  https://www.youtube.com/playlist?list=PLdo4fOcmZ0oXss45l49Q8h-Omuwo2FD-U
- **What's New in Containers for .NET 10** (dotnet channel). SDK container publish, chiseled images, current defaults. Pair with Docker roadmap Intermediate 8 and Advanced 1.
  https://www.youtube.com/watch?v=IfhxdKKd4GU
- **.NET Containers advancements in .NET 8** (dotnet channel). Non-root by default, `ASPNETCORE_HTTP_PORTS`, chiseled Ubuntu images.
  https://www.youtube.com/watch?v=scIAwLrruMY

---

## Non-video references worth bookmarking

| Topic | Link |
|---|---|
| Redis docs (commands, data types, clients) | https://redis.io/docs/latest/ |
| StackExchange.Redis guide on redis.io | https://redis.io/docs/latest/develop/clients/dotnet/ |
| StackExchange.Redis docs (configuration, pipelining, timeouts) | https://stackexchange.github.io/StackExchange.Redis/ |
| HybridCache docs | https://learn.microsoft.com/aspnet/core/performance/caching/hybrid |
| Official Redis Docker image | https://hub.docker.com/_/redis |
| Docker Get Started | https://docs.docker.com/get-started/ |
| .NET SDK container publish | https://learn.microsoft.com/dotnet/core/containers/sdk-publish |
| Testcontainers for .NET | https://dotnet.testcontainers.org/ |

---

## How to judge a video before investing time

- Check the upload date. Anything about .NET caching before late 2024 predates HybridCache.
- Prefer videos that show `redis-cli` output or RedisInsight alongside code, so you can see what the data looks like in Redis.
- Skip any .NET video that creates a `ConnectionMultiplexer` per request or uses `.Result` on Redis calls. Those habits are the two most common production bugs (see .NET guide §25).
