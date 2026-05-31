# Top-K Analysis System - Tradeoffs and Alternatives

## Algorithm Tradeoffs

### Count-Min Sketch vs Space-Saving vs Lossy Counting vs Exact

| Criteria | Count-Min Sketch | Space-Saving | Lossy Counting | Exact (HashMap) |
|----------|-----------------|--------------|----------------|-----------------|
| Space complexity | O(w x d) | O(k) | O(1/e x log(eN)) | O(N) |
| Time per update | O(d) hash ops | O(1) amortized | O(1) | O(1) |
| Accuracy | e-approximate (over-counts) | Guaranteed top-K | e-approximate | 100% exact |
| Error type | Only over-estimates | Bounded error on counts | Under-estimates possible | None |
| Memory (1M items, K=100) | ~2 MB | ~10 KB | ~50 KB | ~50 MB |
| Memory (1B items, K=100) | ~2 MB (same!) | ~10 KB (same!) | ~50 KB | ~50 GB |
| Merge-friendly | Yes (element-wise add) | No (complex merge) | Yes | Yes (sum values) |
| Best for | High cardinality counting | Small K, need accuracy | Memory-constrained | Small datasets |

**Deep Dive: Count-Min Sketch (CMS)**

```
Parameters:
- Width (w) = ceil(e/epsilon) where epsilon = error tolerance
- Depth (d) = ceil(ln(1/delta)) where delta = failure probability

Example: epsilon=0.001, delta=0.01
- Width = 2,718 counters per row
- Depth = 5 rows
- Total memory = 2,718 x 5 x 8 bytes = 108 KB
- Guarantees: count <= true_count + epsilon*N with probability 1-delta
```

**When to use each**:
- **CMS**: When you need to count billions of items and can tolerate over-counting by epsilon*N
- **Space-Saving**: When K is small (<1000) and you need the actual top-K items with bounded error
- **Lossy Counting**: When processing data in batches and memory is extremely constrained
- **Exact**: When dataset fits in memory (<10M unique items) or accuracy is legally required (billing)

**Our choice**: CMS + Space-Saving hybrid
- CMS for frequency estimation of all items
- Space-Saving to maintain the actual top-K set
- Periodic exact reconciliation from ClickHouse for drift correction

### Windowing Algorithm Tradeoffs

| Window Type | Memory | Latency | Smoothness | Implementation |
|-------------|--------|---------|------------|----------------|
| Tumbling (fixed) | Low (1 window) | Spiky (boundary effects) | Poor | Simple |
| Sliding (overlap) | High (window/slide ratio) | Smooth | Good | Medium |
| Session (gap-based) | Variable | Event-driven | N/A | Complex |
| Exponential Decay | Constant | Smooth | Excellent | Simple |

**Tumbling Windows**:
```
[0s----60s][60s----120s][120s----180s]
     W1         W2           W3

Pros: Clear boundaries, simple state management, easy to reason about
Cons: "Boundary effect" - an item trending at 55s-65s splits across two windows
Memory: O(K) per window
```

**Sliding Windows**:
```
[0s--------------60s]
   [5s--------------65s]
      [10s--------------70s]

Pros: Smooth transitions, no boundary effects
Cons: O(window_size/slide_size) memory multiplier
Memory: O(K x window/slide) - 12x for 60s window with 5s slide
```

**Exponential Decay**:
```
score(item, t) = SUM e^(-lambda*(t-ti)) for each event at time ti

Pros: Single score per item, naturally favors recency, constant memory
Cons: No clear "window", harder to explain, lambda tuning required
Memory: O(K) regardless of time range
```

**Our choice**: Tumbling windows (1min, 5min, 1hr) with exponential decay for trending detection. The boundary effect is acceptable because we maintain multiple window sizes.

## Storage Tradeoffs

### Redis vs Memcached vs Flink State vs DynamoDB

| Criteria | Redis | Memcached | Flink State (RocksDB) | DynamoDB |
|----------|-------|-----------|----------------------|----------|
| Data structures | Sorted sets, hashes | Key-value only | Key-value, list, map | Key-value, document |
| Persistence | RDB + AOF | None | Checkpoints | Fully durable |
| Clustering | Redis Cluster (16K slots) | Client-side sharding | Operator-level | Managed |
| Max latency (p99) | 1-2ms | 0.5-1ms | 0.1ms (local) | 5-10ms |
| Throughput/node | 100K ops/sec | 200K ops/sec | 500K ops/sec (local) | 40K WCU |
| Cost (per GB/month) | $13 (ElastiCache) | $10 | $0 (included in compute) | $25 |
| Sorted range queries | Native (ZRANGEBYSCORE) | Not supported | Custom implementation | GSI (expensive) |
| TTL support | Per-key | Per-key | Per-state | Per-item |
| Failure recovery | Replica promotion (~5s) | Cold restart | Checkpoint restore (~30s) | Automatic |

**Decision matrix**:
- **Redis**: Best for serving layer (sorted sets for top-K, sub-ms reads, persistence)
- **Memcached**: Only if you need simple caching with no persistence requirement
- **Flink State**: Best for intermediate computation (zero network overhead, co-located with processing)
- **DynamoDB**: Best for durable historical storage with unpredictable access patterns

**Our choice**: Flink RocksDB state for computation + Redis for serving + ClickHouse for historical

### Why not just Redis for everything?

```
Problem: Redis state is separate from Flink processing
- Every CMS update requires network round-trip: +0.5ms per event
- At 100K events/sec: 100K x 0.5ms = 50 seconds of cumulative latency per second
- Solution: Keep hot state in Flink, flush to Redis periodically (every 1-5 seconds)
```

## Processing Framework Tradeoffs

### Flink vs Spark Streaming vs Kafka Streams vs Custom

| Criteria | Apache Flink | Spark Structured Streaming | Kafka Streams | Custom (Go/Rust) |
|----------|-------------|---------------------------|---------------|-------------------|
| Latency | True streaming (ms) | Micro-batch (100ms-1s) | True streaming (ms) | True streaming (us) |
| Throughput | 1M+ events/sec/node | 500K events/sec/node | 200K events/sec/node | 2M+ events/sec/node |
| State management | Built-in (RocksDB) | Built-in (HDFS) | Built-in (RocksDB) | Manual |
| Exactly-once | Yes (checkpoints) | Yes (WAL) | Yes (transactions) | Manual |
| Windowing | Rich (tumbling, sliding, session) | Tumbling, sliding | Tumbling, sliding, session | Manual |
| Deployment | Standalone, YARN, K8s | YARN, K8s | Library (no cluster) | Any |
| Operational complexity | High (JobManager, TMs) | Medium (Spark cluster) | Low (just JVMs) | Low |
| Ecosystem | Connectors for everything | Spark ecosystem | Kafka ecosystem only | Build everything |
| Savepoints/migration | Yes | Limited | No (changelog topics) | Manual |

**When to choose each**:

- **Flink**: Complex event processing, multiple window types, large state, need savepoints for upgrades
- **Spark Streaming**: Already have Spark cluster, batch+stream unified, ML integration needed
- **Kafka Streams**: Simple transformations, want library (not framework), Kafka-only pipeline
- **Custom**: Ultra-low latency (<1ms), simple logic, team has systems programming expertise

**Our choice**: Flink for the core counting pipeline (complex windowing, large state, exactly-once), with Kafka Streams for simple enrichment/routing.

**Why not Kafka Streams?**
```
Limitation for top-K:
- No native support for Count-Min Sketch state
- Window state stored in RocksDB but no incremental checkpoints
- Rebalancing on scale-out loses in-memory state (must rebuild from changelog)
- At 100K events/sec with 10M unique items, changelog topic grows to 100 GB/day
```

## Consistency Tradeoffs

### Strong vs Eventual Consistency by Component

| Component | Consistency Level | Justification |
|-----------|------------------|---------------|
| Event ingestion | At-least-once | Duplicates acceptable (idempotent counting) |
| CMS counting | Eventual (within window) | Approximate by design |
| Top-K serving (Redis) | Eventual (1-5s stale) | Users tolerate slight staleness |
| Historical queries (ClickHouse) | Strong (per-query) | Analytical queries need point-in-time consistency |
| Configuration | Strong (ZooKeeper) | Dimension definitions must be consistent |
| Cross-region merge | Eventual (30-60s) | Global view is inherently delayed |

**The consistency spectrum for top-K**:
```
Strong <----------------------------------------------> Eventual
  |                                                        |
  | Billing/SLA    Dashboard    Trending    Exploration
  | (exact count)  (5s stale)  (30s stale) (minutes ok)
```

**Key insight**: Top-K is inherently approximate, so strong consistency adds cost without proportional value. The exception is when top-K drives business decisions (ad ranking, content moderation) where eventual consistency could cause revenue loss or policy violations.

## Managed vs Self-Hosted

| Component | Managed Option | Self-Hosted | Cost Ratio | Choose Managed When |
|-----------|---------------|-------------|------------|-------------------|
| Kafka | MSK, Confluent Cloud | Apache Kafka | 2-3x | Team < 5 engineers, < 500K events/sec |
| Flink | Kinesis Data Analytics, Ververica | Apache Flink | 3-5x | Simple jobs, no custom operators |
| Redis | ElastiCache, Redis Cloud | Redis OSS | 1.5-2x | Almost always (ops overhead not worth it) |
| ClickHouse | ClickHouse Cloud | Self-hosted | 2-4x | < 10 TB, no custom patches needed |

**Break-even analysis**:
```
Self-hosted Kafka (6 brokers):
- EC2: 6 x $0.20/hr = $876/month
- EBS: 6 x 2TB x $0.08/GB = $960/month
- Engineer time: 0.25 FTE x $15K/month = $3,750/month
- Total: $5,586/month

MSK (6 brokers, same spec):
- MSK: 6 x $0.21/hr + storage = $1,880/month
- Engineer time: 0.05 FTE x $15K/month = $750/month
- Total: $2,630/month

Verdict: MSK wins until ~20 brokers or custom requirements
```

## Sampling Strategies

### Uniform Random Sampling

```
Sample rate: 10% (process 1 in 10 events)
Multiply counts by 10 for estimates

Accuracy at different volumes:
- 1K events/sec: +/-10% error (too few samples)
- 10K events/sec: +/-3% error (acceptable)
- 100K events/sec: +/-1% error (good)
- 1M events/sec: +/-0.3% error (excellent)
```

### Stratified Sampling

```
# Sample more from rare dimensions, less from common ones
high_volume_dimensions: 1% sample rate
medium_volume_dimensions: 10% sample rate
low_volume_dimensions: 100% (no sampling)

# Benefit: Better accuracy for tail dimensions
# Cost: More complex routing logic
```

### Reservoir Sampling (for bounded memory)

```
# Maintain fixed-size sample of N items from unbounded stream
# Each new item replaces random existing item with probability N/items_seen
# Guarantees uniform sample without knowing stream size

Use case: When you need exact top-K from a sample
Memory: O(N) regardless of stream size
```

### Sampling Impact on Top-K Accuracy

| Sample Rate | Top-10 Accuracy | Top-100 Accuracy | Memory Savings |
|-------------|----------------|-----------------|----------------|
| 100% (no sampling) | 100% | 100% | 0% |
| 50% | 99.5% | 98% | 50% |
| 10% | 95% | 85% | 90% |
| 1% | 80% | 60% | 99% |

**Rule of thumb**: For top-K accuracy, you need at least 10xK events per window after sampling. If K=100 and window=1 minute, you need at least 1000 sampled events/minute for 95% accuracy.

## Batch vs Stream vs Lambda Architecture

### Pure Streaming (Our Choice)

```
Events -> Kafka -> Flink -> Redis -> API
                    |
              ClickHouse (for history)
```

**Pros**: Lowest latency, single codebase, simpler operations
**Cons**: Approximate results, harder to backfill, state management complexity

### Pure Batch

```
Events -> S3 -> Spark (hourly) -> Database -> API
```

**Pros**: Exact results, simple retry, cheap compute (spot instances)
**Cons**: High latency (minutes to hours), no real-time, large storage

### Lambda Architecture

```
Speed layer: Kafka -> Flink -> Redis (approximate, real-time)
Batch layer: S3 -> Spark -> ClickHouse (exact, hourly)
Serving layer: Merge(Redis, ClickHouse) -> API
```

**Pros**: Best of both (real-time + exact), self-correcting
**Cons**: Two codebases, merge complexity, higher cost, operational burden

### Kappa Architecture (Recommended Alternative)

```
Events -> Kafka (retain 7 days) -> Flink -> Redis + ClickHouse
                                     ^
                              Replay from Kafka for corrections
```

**Pros**: Single codebase, replay for corrections, simpler than Lambda
**Cons**: Kafka retention cost, replay takes time, state rebuild on changes

**Our choice**: Kappa architecture. Stream-first with Kafka replay capability for corrections. Avoids Lambda's dual-codebase problem while maintaining correctability.

## Cost vs Accuracy vs Latency Triangle

```
                    Accuracy
                       ^
                      / \
                     /   \
                    /     \
          Exact   /  $$$$  \   Batch + exact counting
         Batch   /    $$    \  Stream + reconciliation
                /     $      \
               /---------------\
              /   Stream only    \
             /    (approximate)   \
            v---------------------v
         Cost                    Latency
      (Low cost,               (Low latency,
       high latency,            high cost,
       high accuracy)           lower accuracy)
```

| Configuration | Latency | Accuracy | Monthly Cost (100K eps) |
|--------------|---------|----------|------------------------|
| Batch only (Spark hourly) | 1 hour | 100% | $3,000 |
| Stream only (Flink + CMS) | 2-5 seconds | 95-99% | $12,000 |
| Stream + hourly reconciliation | 2-5s (stream), exact (hourly) | 99.5% | $15,000 |
| Stream + exact counting | 2-5 seconds | 100% | $45,000 |

**Key insight**: Going from 95% to 99% accuracy costs 25% more. Going from 99% to 100% costs 3x more. Most use cases don't need 100%.

## Real-World Decision Examples

### Twitter Trending Topics

**Architecture**: Custom stream processing (Heron) + Manhattan (KV store)
- Uses exponential decay with half-life of 30 minutes
- Filters by geography using user location
- Anti-gaming: Unique user counting (HyperLogLog), bot detection
- Scale: ~500K tweets/sec, top-30 per country (200+ countries)
- **Key tradeoff**: Chose velocity (rate of change) over raw count to surface "trending" vs "popular"

### Google Search Trends

**Architecture**: Dremel + custom streaming pipeline
- Processes billions of queries/day
- Normalizes by total search volume (relative popularity, not absolute)
- Multi-granularity: real-time (minutes), daily, weekly, yearly
- Privacy: Differential privacy noise added, minimum threshold for reporting
- **Key tradeoff**: Privacy over precision -- won't show trends below threshold to prevent individual identification

### YouTube Trending

**Architecture**: Proprietary ML pipeline
- Not purely count-based: factors in view velocity, share rate, geographic diversity
- Intentionally NOT just "most viewed" -- curated signal
- Updates every 15 minutes
- Anti-gaming: View legitimacy scoring, sudden spike detection
- **Key tradeoff**: Relevance/quality over raw popularity -- editorial judgment encoded in algorithm

### Spotify Wrapped / Charts

**Architecture**: Spark batch + Kafka streaming hybrid
- Daily charts: Batch processing (exact counts)
- Real-time "Now Playing": Stream processing (approximate)
- Unique listener counting: HyperLogLog with 0.5% error
- Scale: 500M+ users, billions of streams/day
- **Key tradeoff**: Lambda architecture -- accepts complexity for both real-time and exact historical

### Key Lessons from Industry

1. **No one uses exact counting at scale** -- all major systems use approximation
2. **Anti-gaming is as important as counting** -- manipulation detection is a first-class concern
3. **"Top" doesn't always mean "highest count"** -- velocity, diversity, and quality signals matter
4. **Privacy constraints shape architecture** -- differential privacy and minimum thresholds are standard
5. **Multi-signal ranking beats single-metric** -- real systems combine counts with other signals

These tradeoffs guide architectural decisions for top-K analysis systems, balancing accuracy, latency, cost, and operational complexity based on specific business requirements.
