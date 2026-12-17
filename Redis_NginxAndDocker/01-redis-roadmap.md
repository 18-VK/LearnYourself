# Redis Learning Roadmap

> A structured path from zero to production-grade Redis. Four tracks:
> **Beginner → Intermediate → Advanced**, plus a **Must-Have** track that cuts
> across all levels (the things you cannot skip if Redis runs in production).
>
> Companion document: [02-redis-dotnet-guide.md](02-redis-dotnet-guide.md) applies
> every topic here in C# / .NET.

---

## How to use this roadmap

| Track | Goal | Typical time |
|---|---|---|
| Beginner | Run Redis, speak its language, use the 5 core data types | 1–2 weeks |
| Intermediate | Build real features: caching, queues, pub/sub, locks, Lua | 3–4 weeks |
| Advanced | Operate at scale: cluster, HA, persistence tuning, Redis 8 modules | 4–8 weeks |
| Must-Have | Non-negotiable knowledge for anyone who ships Redis to production | Ongoing |

Each item lists **What**, **Why it matters**, and a **Practice** task. Tick them off as you go.

---

## 🟢 Beginner

### 1. What Redis is (and is not)
- **What:** In-memory key-value data store, single-threaded command execution, optional persistence, sub-millisecond latency.
- **Why:** Knowing Redis is a *data-structure server*, not "just a cache", changes how you design with it.
- **Practice:** Write 5 sentences explaining when you would NOT use Redis (large blobs, relational queries, primary store for data you cannot lose without planning).

### 2. Install and run
- **What:** Docker (`docker run -p 6379:6379 redis:8`), Redis on WSL, or Redis Cloud free tier. Install `redis-cli` and RedisInsight (GUI).
- **Why:** Everything downstream assumes you have a local instance.
- **Practice:** Start Redis, run `PING`, `INFO server`, open the instance in RedisInsight.

### 3. Keys and basic commands
- **What:** `SET`, `GET`, `DEL`, `EXISTS`, `EXPIRE`, `TTL`, `PERSIST`, `KEYS` (never in prod), `SCAN`, `TYPE`, `RENAME`, `OBJECT ENCODING`.
- **Why:** Keys are the only index Redis gives you by default. Key naming is your schema.
- **Practice:** Model a user profile as keys using the `app:entity:id:field` convention. Set TTLs. Iterate with `SCAN`, not `KEYS`.

### 4. Strings
- **What:** Plain values, counters (`INCR`, `INCRBY`, `DECR`), `SETNX`, `SET ... EX/PX/NX/XX`, `MSET/MGET`, `APPEND`, `GETRANGE`, `SETRANGE`, bit ops (`SETBIT`, `GETBIT`, `BITCOUNT`).
- **Why:** 80% of real-world Redis usage is strings: cached JSON, counters, flags, tokens.
- **Practice:** Build a page-view counter and a "daily active users" bitmap.

### 5. Hashes
- **What:** `HSET`, `HGET`, `HGETALL`, `HMGET`, `HINCRBY`, `HDEL`, `HEXISTS`, `HSCAN`, field-level TTL (`HEXPIRE`, Redis ≥ 7.4).
- **Why:** Object storage without serializing the whole object. Memory-efficient for small objects (listpack encoding).
- **Practice:** Store a shopping cart as a hash; increment quantities atomically.

### 6. Lists
- **What:** `LPUSH/RPUSH`, `LPOP/RPOP`, `LRANGE`, `LLEN`, `LTRIM`, `LINDEX`, blocking pops `BLPOP/BRPOP`, `LMOVE`.
- **Why:** Simple queues, activity feeds, capped logs.
- **Practice:** Build a producer/consumer queue with `LPUSH` + `BRPOP`, capped with `LTRIM`.

### 7. Sets
- **What:** `SADD`, `SREM`, `SMEMBERS`, `SISMEMBER`, `SCARD`, `SINTER`, `SUNION`, `SDIFF`, `SRANDMEMBER`, `SPOP`, `SSCAN`.
- **Why:** Uniqueness, tagging, relationships, "who is online".
- **Practice:** Tag articles; find articles with tags A AND B using `SINTER`.

### 8. Sorted Sets
- **What:** `ZADD`, `ZRANGE` (with `BYSCORE`, `REV`, `LIMIT`), `ZRANK`, `ZSCORE`, `ZINCRBY`, `ZREMRANGEBYSCORE`, `ZPOPMIN/ZPOPMAX`, `ZRANGESTORE`.
- **Why:** Leaderboards, priority queues, time-indexed data, rate limiting windows.
- **Practice:** Build a game leaderboard with top-10 and "my rank" queries.

### 9. Expiration and eviction basics
- **What:** TTL semantics, lazy vs active expiry, `maxmemory` and `maxmemory-policy` (`noeviction`, `allkeys-lru`, `volatile-lru`, `allkeys-lfu`, ...).
- **Why:** Without a TTL strategy, Redis becomes a memory leak.
- **Practice:** Set `maxmemory 10mb` and `allkeys-lru`, fill it, observe evictions via `INFO stats`.

### 10. Client libraries and connection basics
- **What:** How clients talk RESP (REdis Serialization Protocol), RESP2 vs RESP3, connection pooling vs multiplexing, pipelining concept.
- **Why:** You will spend most time in a client library, not `redis-cli`.
- **Practice:** Connect from your language of choice (see .NET guide), SET/GET a key, measure round-trip latency.

### Beginner checkpoint
You can: run Redis locally, pick the correct data type for a problem, set TTLs deliberately, and avoid `KEYS *`.

---

## 🟡 Intermediate

### 1. Caching patterns
- **What:** Cache-aside (lazy loading), read-through, write-through, write-behind, refresh-ahead. Cache stampede prevention (locking, probabilistic early expiry, request coalescing). Negative caching. Cache key versioning.
- **Why:** Caching is the number-one Redis use case; doing it wrong causes stale data and thundering herds.
- **Practice:** Implement cache-aside with TTL jitter and a stampede guard.

### 2. Atomicity: transactions and optimistic locking
- **What:** `MULTI/EXEC/DISCARD`, `WATCH` for check-and-set, why Redis transactions have no rollback.
- **Why:** Multi-step updates must not interleave with other clients.
- **Practice:** Implement a "transfer balance" operation with `WATCH`; make it retry on conflict.

### 3. Pipelining and batching
- **What:** Sending many commands without waiting for each reply; difference from transactions; client-side batching.
- **Why:** Round-trip time dominates latency. Pipelining gives 5–10× throughput.
- **Practice:** Insert 100k keys with and without pipelining; compare times.

### 4. Lua scripting and Functions
- **What:** `EVAL`, `EVALSHA`, `SCRIPT LOAD`, `KEYS[]`/`ARGV[]`, Redis Functions (`FUNCTION LOAD`, `FCALL`, Redis ≥ 7), when to use Lua vs. MULTI.
- **Why:** Server-side atomic logic (rate limiters, conditional updates) with a single round trip.
- **Practice:** Write a sliding-window rate limiter in Lua. Convert it to a Redis Function.

### 5. Pub/Sub
- **What:** `PUBLISH`, `SUBSCRIBE`, `PSUBSCRIBE`, sharded Pub/Sub (`SPUBLISH`, Redis 7), fire-and-forget semantics, no persistence, no delivery guarantee.
- **Why:** Real-time notifications, cache invalidation broadcasts, SignalR-style backplanes.
- **Practice:** Build a cache-invalidation channel: when a DB row updates, publish; all app nodes evict their local copy.

### 6. Streams
- **What:** `XADD`, `XRANGE`, `XREAD`, consumer groups (`XGROUP`, `XREADGROUP`, `XACK`, `XPENDING`, `XCLAIM`, `XAUTOCLAIM`), `MAXLEN` trimming, dead-letter handling.
- **Why:** Durable, replayable, at-least-once messaging inside Redis. The right tool when Pub/Sub's "lose it if nobody is listening" is unacceptable.
- **Practice:** Build an order-processing pipeline with a consumer group, idle-message reclaim, and a dead-letter stream.

### 7. Distributed locks
- **What:** `SET key token NX PX ttl`, release with Lua compare-and-delete, lock extension, Redlock algorithm and its criticisms (Kleppmann vs antirez), fencing tokens.
- **Why:** Coordinating work across many app instances. Easy to get subtly wrong.
- **Practice:** Implement a lock with a unique token and safe release; then kill the holder mid-work and observe TTL expiry.

### 8. Rate limiting and counters
- **What:** Fixed window, sliding window log (sorted set), sliding window counter, token bucket, leaky bucket, GCRA.
- **Why:** API protection, abuse prevention, fair usage.
- **Practice:** Implement token-bucket in Lua; load test it.

### 9. Session storage and auth tokens
- **What:** Storing sessions as hashes with TTL, refresh-token rotation, token blacklists with TTL, sliding expiration.
- **Why:** Stateless app tiers need shared session state.
- **Practice:** Session store with sliding TTL and a "log out everywhere" that invalidates all sessions for a user.

### 10. Memory optimization
- **What:** `MEMORY USAGE`, `MEMORY DOCTOR`, encodings (listpack, intset, quicklist), `hash-max-listpack-entries`, small-key hashing trick, compressing values, avoiding big keys, `OBJECT FREQ`.
- **Why:** Memory is the cost dimension of Redis.
- **Practice:** Compare memory of 1M `user:id` string keys vs bucketed hashes.

### 11. Persistence basics
- **What:** RDB snapshots (`save`, `BGSAVE`), AOF (`appendonly`, `appendfsync always|everysec|no`), multi-part AOF (Redis 7), RDB+AOF hybrid, fork cost and copy-on-write.
- **Why:** Decides what you lose on crash. Cache-only vs source-of-truth deployments differ wildly.
- **Practice:** Configure AOF `everysec`, `kill -9` Redis, restart, verify data.

### 12. Replication
- **What:** Primary/replica, `REPLICAOF`, async replication, `WAIT`, replica reads (`READONLY`), replication lag, full vs partial resync, `min-replicas-to-write`.
- **Why:** The foundation of HA and read scaling.
- **Practice:** Run a primary + 1 replica in Docker Compose. Write to primary, read from replica, measure lag with `INFO replication`.

### 13. Security basics
- **What:** `requirepass`, ACLs (`ACL SETUSER`, categories, key patterns, channel patterns), TLS, `protected-mode`, renaming/disabling dangerous commands (`FLUSHALL`, `CONFIG`, `DEBUG`), never exposing 6379 publicly.
- **Why:** Redis with no auth on the internet is compromised within hours.
- **Practice:** Create an app user with read/write on `app:*` only and no `FLUSH*`/`CONFIG`.

### 14. Observability
- **What:** `INFO` sections, `SLOWLOG`, `LATENCY DOCTOR`, `CLIENT LIST`, `MONITOR` (never in prod for long), keyspace notifications, `redis_exporter` + Prometheus/Grafana, RedisInsight profiler.
- **Why:** You cannot tune what you cannot see.
- **Practice:** Set `slowlog-log-slower-than 1000`, generate a slow command, read `SLOWLOG GET`.

### Intermediate checkpoint
You can: design a cache with invalidation, build a reliable queue on Streams, write an atomic Lua script, lock safely, read `INFO` and `SLOWLOG`, and run a replicated pair.

---

## 🔴 Advanced

### 1. High availability with Sentinel
- **What:** Sentinel quorum, failover process, client discovery via Sentinel, `down-after-milliseconds`, split-brain considerations.
- **Why:** Automatic failover for non-cluster deployments.
- **Practice:** 1 primary, 2 replicas, 3 sentinels in Compose. Kill the primary; observe promotion; verify client reconnects.

### 2. Redis Cluster
- **What:** 16384 hash slots, `CLUSTER` commands, hash tags `{...}`, `MOVED`/`ASK` redirections, resharding, multi-key limitations, cluster bus, `cluster-require-full-coverage`, scaling out/in.
- **Why:** Horizontal write scaling and more memory than one node.
- **Practice:** 6-node cluster (3 primaries, 3 replicas). Reshard live. Design keys with hash tags so a user's data colocates.

### 3. Persistence deep dive and durability trade-offs
- **What:** Fork latency and THP (transparent huge pages), `no-appendfsync-on-rewrite`, AOF rewrite tuning, disk I/O, `rdb-save-incremental-fsync`, diskless replication, what "durable" really means with async replication.
- **Why:** Production outages often trace back to persistence configuration.
- **Practice:** Benchmark `appendfsync always` vs `everysec` under `redis-benchmark`.

### 4. Latency engineering
- **What:** Big keys and big values, `O(N)` commands (`HGETALL`, `SMEMBERS`, `LRANGE 0 -1`), `UNLINK` vs `DEL`, lazy freeing config, `LATENCY HISTOGRAM`, client output buffer limits, I/O threads (`io-threads`), NUMA, swap, `tcp-keepalive`.
- **Why:** Redis is single-threaded for commands; one slow command blocks everyone.
- **Practice:** Find the top 10 biggest keys with `redis-cli --bigkeys` and `--memkeys`; refactor one.

### 5. Client-side caching (tracking)
- **What:** `CLIENT TRACKING`, RESP3 push invalidations, default vs broadcast mode, how libraries implement local caches with server-driven invalidation.
- **Why:** Near-zero latency reads for hot data with correctness guarantees.
- **Practice:** Enable tracking, modify a key from another client, observe the invalidation message.

### 6. Keyspace notifications and expiry events
- **What:** `notify-keyspace-events`, `__keyevent@0__:expired`, reliability caveats (Pub/Sub based, best effort).
- **Why:** Reacting to TTL expiry (e.g., session timeouts) without polling.
- **Practice:** Subscribe to expired events; log session timeouts.

### 7. Redis 8 built-in modules (formerly Redis Stack)
- **What (bundled in Redis 8 Open Source):**
  - **JSON** (`JSON.SET`, `JSON.GET`, JSONPath)
  - **Query Engine / Search** (`FT.CREATE`, `FT.SEARCH`, `FT.AGGREGATE`; full-text, numeric, tag, geo, **vector similarity** with HNSW/FLAT)
  - **Time Series** (`TS.ADD`, `TS.RANGE`, compaction rules)
  - **Probabilistic**: Bloom, Cuckoo, Count-Min Sketch, Top-K, t-digest
  - **Vector Sets** (`VADD`, `VSIM`)
- **Why:** Secondary indexes, document store, semantic search for AI/RAG workloads, all inside Redis.
- **Practice:** Index JSON product documents; run a full-text + numeric-range query; add a vector field and do KNN search with embeddings.

### 8. Geospatial
- **What:** `GEOADD`, `GEOSEARCH`, `GEODIST`, geohash internals (sorted-set backed).
- **Why:** "Find drivers within 2 km" without a GIS database.
- **Practice:** Store 10k points; query within a radius with `GEOSEARCH ... BYRADIUS ... ASC COUNT 10`.

### 9. HyperLogLog
- **What:** `PFADD`, `PFCOUNT`, `PFMERGE`; 12 KB for ~0.81% error cardinality.
- **Why:** Unique visitors at scale for pennies of memory.
- **Practice:** Count unique IPs per day and merge into a weekly estimate.

### 10. Multi-tenancy and key isolation
- **What:** Prefix-based tenancy vs `SELECT db` (not supported in Cluster), ACL-enforced key patterns, per-tenant memory accounting strategies.
- **Why:** SaaS products share Redis across customers.
- **Practice:** Design an ACL set per tenant and enforce it.

### 11. Capacity planning and benchmarking
- **What:** `redis-benchmark`, `memtier_benchmark`, ops/sec vs payload size, network as the real bottleneck, sizing memory with overhead (+30–50% for fork/COW headroom), `maxmemory` vs physical RAM.
- **Why:** Right-sizing prevents both outages and overspend.
- **Practice:** Produce a sizing sheet for 10M keys of 500 B with 24 h TTL at 20k writes/sec.

### 12. Operations: upgrades, migrations, backups
- **What:** Rolling upgrades via replicas, `redis-cli --rdb`, `DUMP/RESTORE`, `MIGRATE`, RIOT (Redis Input/Output Tool), live replication-based migration, backup verification.
- **Why:** Day-2 operations are where teams get burned.
- **Practice:** Migrate a dataset from one instance to another with zero write downtime.

### 13. Managed and alternative engines
- **What:** Redis Cloud, Azure Cache for Redis / Azure Managed Redis, AWS ElastiCache and MemoryDB, GCP Memorystore. Compatible forks/alternatives: **Valkey** (Linux Foundation fork of 7.2), **Microsoft Garnet** (.NET-based, RESP-compatible), **Dragonfly**, **KeyDB**. Licensing history (BSD → SSPL/RSAL → AGPLv3 in Redis 8).
- **Why:** Choosing where/how to run Redis is an architectural decision with cost, feature, and lock-in implications.
- **Practice:** Write a one-page comparison for your organization's use case.

### 14. Internals (for the curious and for debugging)
- **What:** Event loop (ae), SDS strings, dict rehashing, radix trees for streams, listpack, replication backlog, reading `redis.conf` from top to bottom.
- **Why:** Explains *why* the best practices exist.
- **Practice:** Read `redis.conf` fully. Read the `t_hash.c` encoding-switch logic.

### Advanced checkpoint
You can: run Sentinel or Cluster with failover tested, diagnose latency with tooling, use JSON/Search/Vector features, and plan capacity and migrations.

---

## ⭐ Must-Have (regardless of level)

These are the non-negotiables. If you ship Redis to production, know all of them.

| # | Must-have | One-line rule |
|---|---|---|
| 1 | **Never run `KEYS`, `FLUSHALL`, `SMEMBERS`/`HGETALL` on huge keys, or `MONITOR` in production** | Use `SCAN`, `UNLINK`, paginated reads. Disable dangerous commands via ACL. |
| 2 | **Every key has an owner, a naming convention, and (usually) a TTL** | `service:entity:id[:field]`, documented in a key registry. |
| 3 | **Set `maxmemory` and an explicit eviction policy** | Cache → `allkeys-lru`/`allkeys-lfu`; source-of-truth → `noeviction` + alerts. |
| 4 | **Authentication, ACLs, TLS, no public exposure** | Default-deny network. App user cannot `CONFIG`/`FLUSH*`/`DEBUG`. |
| 5 | **Know your durability story** | Cache-only (no persistence) vs AOF `everysec` vs replica + `WAIT`. Write it down. |
| 6 | **Avoid big keys and hot keys** | Keep values < 100 KB, collections < 10k elements where practical. Shard hot counters. |
| 7 | **Pipeline and batch; never N+1 round trips** | Network RTT, not Redis, is your bottleneck. |
| 8 | **Atomicity via Lua/Functions or MULTI, never read-modify-write from the client** | Race conditions appear only under load. |
| 9 | **One long-lived multiplexer per process, with timeouts and retry configured** | Connection churn kills Redis and your app. |
| 10 | **Handle failure: timeouts, reconnects, fallback to source** | A Redis outage must degrade the app, not take it down. Circuit breakers. |
| 11 | **Observe: `INFO`, `SLOWLOG`, `LATENCY`, memory fragmentation, connected clients, evicted keys, hit ratio** | Dashboards and alerts before go-live. |
| 12 | **Test failover before production does it for you** | Kill the primary in staging on purpose. |
| 13 | **Versioned cache keys and explicit invalidation strategy** | Decide: TTL only, event-driven, or both. Document it. |
| 14 | **Serialization contract** | Choose one format (JSON/MessagePack/Protobuf), version it, keep it backward compatible. |
| 15 | **Idempotency for consumers** | Streams/queues are at-least-once. Dedupe on the consumer. |
| 16 | **Separate instances per workload class** | Do not mix cache, queue, and session on one instance with one eviction policy. |
| 17 | **Understand the licence and the engine you run** | Redis 8 (AGPLv3), Valkey (BSD), managed offerings. Legal/ops impact. |
| 18 | **Backups and restore drills** | A backup you have never restored is a hope, not a backup. |

---

## Suggested resources

- Official docs: https://redis.io/docs/latest/
- Commands reference: https://redis.io/docs/latest/commands/
- Redis University (free courses): https://university.redis.io/
- *Redis in Action* (Josiah Carlson) for practical patterns
- Martin Kleppmann, "How to do distributed locking" (and antirez's reply)
- RedisInsight GUI: https://redis.io/insight/
- `redis_exporter` for Prometheus: https://github.com/oliver006/redis_exporter
- .NET specifics → see [02-redis-dotnet-guide.md](02-redis-dotnet-guide.md)

---

## Progress tracker

```
Beginner      [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10
Intermediate  [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10  [ ] 11  [ ] 12  [ ] 13  [ ] 14
Advanced      [ ] 1  [ ] 2  [ ] 3  [ ] 4  [ ] 5  [ ] 6  [ ] 7  [ ] 8  [ ] 9  [ ] 10  [ ] 11  [ ] 12  [ ] 13  [ ] 14
Must-Have     [ ] 1-18 reviewed and applied to current project
```
