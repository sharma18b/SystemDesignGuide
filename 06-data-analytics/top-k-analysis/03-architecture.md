# Top-K Analysis System - Architecture

## High-Level Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                        Event Sources                              │
│  (Mobile Apps, Web Apps, APIs, IoT Devices, Clickstreams)        │
└───────────────────────────────┬──────────────────────────────────┘
                                │
                    ┌───────────▼───────────┐
                    │   Load Balancer /      │
                    │   API Gateway          │
                    └───────────┬───────────┘
                                │
                    ┌───────────▼───────────┐
                    │   Ingestion Service    │
                    │   (Validation,         │
                    │    Enrichment,         │
                    │    Deduplication)      │
                    └───────────┬───────────┘
                                │
                    ┌───────────▼───────────┐
                    │      Apache Kafka      │
                    │   (Event Stream Bus)   │
                    │   50 partitions        │
                    └───────────┬───────────┘
                                │
              ┌─────────────────┼─────────────────┐
              │                 │                  │
    ┌─────────▼────────┐ ┌─────▼──────┐  ┌───────▼───────┐
    │  Apache Flink     │ │  Flink     │  │  Flink        │
    │  (Real-time       │ │  (Trending │  │  (Alerting    │
    │   Top-K)          │ │   Detection│  │   Engine)     │
    │                   │ │   Job)     │  │               │
    │  - Count-Min      │ │            │  │               │
    │  - Space-Saving   │ │  - Velocity│  │  - Threshold  │
    │  - Heavy Hitters  │ │  - Anomaly │  │  - Rules      │
    └────────┬──────────┘ └─────┬──────┘  └───────┬───────┘
             │                  │                  │
     ┌───────┴──────────────────┴──────────────────┘
     │
     ├──────────────────┐──────────────────┐
     │                  │                  │
┌────▼────┐      ┌──────▼──────┐    ┌──────▼──────┐
│  Redis  │      │  ClickHouse │    │  Alert      │
│ Cluster │      │  Cluster    │    │  Router     │
│(Real-time│     │ (Historical)│    │ (Webhook,   │
│ Top-K)  │      │             │    │  Slack,     │
└────┬────┘      └──────┬──────┘    │  PagerDuty) │
     │                  │           └─────────────┘
     └────────┬─────────┘
              │
     ┌────────▼────────┐
     │   Query Service  │
     │   (REST + WS +   │
     │    gRPC)         │
     └────────┬─────────┘
              │
     ┌────────▼────────┐
     │   CDN / Cache    │
     │   (CloudFront)   │
     └─────────────────┘
```

## Component Descriptions

### Ingestion Layer

#### API Gateway / Load Balancer
- Terminates TLS connections
- Rate limiting per client (token bucket: 10K events/sec per client)
- Request validation (schema check, size limits)
- Geographic routing to nearest data center
- Health check and circuit breaking for downstream services

#### Ingestion Service
- **Validation**: Schema validation, field type checking, timestamp bounds
- **Enrichment**: Add server timestamp, geo-IP lookup, user-agent parsing
- **Deduplication**: Bloom filter for recent event IDs (1% false positive acceptable)
- **Batching**: Micro-batch events (100ms window) before Kafka produce
- **Back-pressure**: Reject with 429 when Kafka produce latency > 500ms
- Stateless, horizontally scalable (20 instances)

### Message Bus Layer (Kafka)

#### Topic Design
- `events-raw`: All incoming events, 50 partitions, key=dimension+item_id
- `events-enriched`: After validation/enrichment, 50 partitions
- `topk-updates`: Computed top-K changes, 10 partitions, key=dimension
- `trending-alerts`: Detected trends and alerts, 5 partitions
- `dead-letter`: Failed events for retry/investigation, 5 partitions

#### Partitioning Strategy
- Partition by hash(dimension + item_id) for event locality
- Ensures same item always goes to same Flink subtask
- Enables local pre-aggregation before global merge
- Rebalancing: Use sticky partitioner to reduce cross-partition shuffles

### Stream Processing Layer (Apache Flink)

#### Job 1: Real-time Top-K Computation
- Consumes from `events-enriched`
- Maintains per-partition Count-Min Sketch and Space-Saving structure
- Emits top-K updates to Redis every 1 second
- Checkpoints state every 60 seconds to S3

#### Job 2: Trending Detection
- Consumes from `events-enriched`
- Computes velocity (current rate vs baseline rate)
- Detects anomalies using z-score against rolling average
- Emits trending items to `trending-alerts` topic

#### Job 3: Alerting Engine
- Consumes from `topk-updates` and `trending-alerts`
- Evaluates user-defined alert rules
- Deduplicates alerts (suppress same alert within cooldown window)
- Routes alerts to appropriate channels

### Storage Layer

#### Redis (Real-time Serving)
- Sorted sets for current top-K lists
- Serialized Count-Min Sketches for count queries
- Pub/Sub for WebSocket push notifications
- TTL-based expiration for window management

#### ClickHouse (Historical Analytics)
- Columnar storage for time-series aggregations
- Materialized views for pre-computed rollups
- Distributed queries across shards
- ReplicatedMergeTree for high availability

### Query Layer

#### Query Service
- REST API for request/response queries
- WebSocket for real-time streaming updates
- gRPC for internal service-to-service communication
- Query routing: real-time queries to Redis, historical to ClickHouse
- Response caching with 1-second TTL for hot queries

## Algorithm Deep Dives

### Count-Min Sketch (CMS)

#### Overview
A probabilistic data structure for frequency estimation in data streams. Uses multiple hash functions to map items to a 2D array of counters.

#### Data Structure
```
Width (w): 4096 columns
Depth (d): 5 rows (one per hash function)

┌─────┬─────┬─────┬─────┬─────┬─────┐
│  h1 │  3  │  0  │  7  │  2  │ ... │  Row 0 (hash function 1)
├─────┼─────┼─────┼─────┼─────┼─────┤
│  h2 │  1  │  5  │  0  │  4  │ ... │  Row 1 (hash function 2)
├─────┼─────┼─────┼─────┼─────┼─────┤
│  h3 │  6  │  2  │  3  │  0  │ ... │  Row 2 (hash function 3)
├─────┼─────┼─────┼─────┼─────┼─────┤
│  h4 │  0  │  4  │  1  │  8  │ ... │  Row 3 (hash function 4)
├─────┼─────┼─────┼─────┼─────┼─────┤
│  h5 │  2  │  1  │  5  │  3  │ ... │  Row 4 (hash function 5)
└─────┴─────┴─────┴─────┴─────┴─────┘
```

#### Hash Functions
```python
# Use pairwise independent hash functions
# Murmur3 with different seeds for each row
def hash_function(item, seed, width):
    return murmurhash3(item, seed) % width

# Update: increment counter at each row
def update(item, count=1):
    for i in range(depth):
        j = hash_function(item, seeds[i], width)
        table[i][j] += count

# Query: return minimum across all rows (least over-counted)
def query(item):
    return min(table[i][hash_function(item, seeds[i], width)]
               for i in range(depth))
```

#### Error Bounds
```
Given:
  w = width of sketch
  d = depth of sketch
  N = total count of all items
  f(x) = true frequency of item x

Guarantee:
  query(x) >= f(x)                    (never underestimates)
  query(x) <= f(x) + epsilon * N      (overestimate bounded)

Where:
  epsilon = e / w = 2.718 / 4096 = 0.000663
  delta = e^(-d) = e^(-5) = 0.0067

Interpretation:
  With 99.3% probability, the count estimate is within
  0.066% of the total stream size of the true count.

For N = 1 billion events:
  Maximum overestimate: 0.000663 * 1B = 663,000
  This is acceptable for items with counts > 10M (top items)
  For items with counts < 663K, CMS alone is insufficient
```

#### Conservative Update Optimization
```python
# Standard update: always increment
def standard_update(item):
    for i in range(depth):
        table[i][hash(item, i)] += 1

# Conservative update: only increment minimum counters
def conservative_update(item):
    min_count = query(item)
    for i in range(depth):
        j = hash(item, seeds[i])
        table[i][j] = max(table[i][j], min_count + 1)

# Reduces over-counting by 2-5x in practice
```

### Heavy Hitters (Misra-Gries Algorithm)

#### Overview
Deterministic algorithm that finds all items with frequency > N/k using O(k) space. Guarantees no false negatives for items above the threshold.

#### Algorithm
```python
class MisraGries:
    def __init__(self, k):
        self.k = k
        self.counters = {}  # item -> count, at most k-1 entries

    def process(self, item):
        if item in self.counters:
            # Item already tracked: increment
            self.counters[item] += 1
        elif len(self.counters) < self.k - 1:
            # Space available: start tracking
            self.counters[item] = 1
        else:
            # No space: decrement all counters
            to_remove = []
            for key in self.counters:
                self.counters[key] -= 1
                if self.counters[key] == 0:
                    to_remove.append(key)
            for key in to_remove:
                del self.counters[key]

    def get_heavy_hitters(self, threshold):
        # Returns candidates; need second pass for exact counts
        return {item: count for item, count in self.counters.items()
                if count >= threshold}
```

#### Guarantees
```
- Any item with frequency > N/k is guaranteed to be in output
- Items in output may have frequency <= N/k (false positives possible)
- True count >= reported count >= true count - N/k
- Space: O(k) entries
- Time: O(1) per element (amortized)
```

### Space-Saving Algorithm

#### Overview
Maintains a fixed-size summary of the stream that tracks the top-K items with their approximate counts. More accurate than Count-Min Sketch for top-K specifically.

#### Stream-Summary Data Structure
```
Stream-Summary (capacity m = 10,000)

Doubly-linked list of buckets (by count):

Bucket(count=15234) -> ["/home", "/api/v1"]
     |
Bucket(count=12341) -> ["/products"]
     |
Bucket(count=9876)  -> ["/about", "/login"]
     |
...
     |
Bucket(count=1)     -> ["/rare-page-xyz"]

Each entry also stores:
  - item_id
  - count (current estimated count)
  - error (maximum overestimation)
```

#### Algorithm
```python
class SpaceSaving:
    def __init__(self, capacity):
        self.capacity = capacity
        self.items = {}        # item -> (count, error)
        self.min_count = 0     # count of least frequent tracked item

    def process(self, item):
        if item in self.items:
            # Already monitored: increment count
            count, error = self.items[item]
            self.items[item] = (count + 1, error)
        elif len(self.items) < self.capacity:
            # Space available: add with count 1, error 0
            self.items[item] = (1, 0)
        else:
            # Replace minimum element
            min_item = self._find_min()
            min_count = self.items[min_item][0]
            del self.items[min_item]
            # New item gets min_count + 1, error = min_count
            self.items[item] = (min_count + 1, min_count)

    def get_top_k(self, k):
        sorted_items = sorted(self.items.items(),
                            key=lambda x: x[1][0], reverse=True)
        return [(item, count, error)
                for item, (count, error) in sorted_items[:k]]

    def guaranteed_top_k(self, k):
        """Items guaranteed to be in true top-K"""
        top = self.get_top_k(k)
        if len(top) < k:
            return top
        threshold = top[k-1][1]  # count of k-th item
        return [(item, count, error) for item, count, error in top
                if count - error > threshold]
```

#### Accuracy Properties
```
- If an item is in the true top-K, Space-Saving will have it monitored
  (with high probability when m >> K)
- Error bound per item: at most N/m where N=total events, m=capacity
- For m=10,000 and N=1 billion: max error = 100,000
- Top items with counts > 1M have <10% relative error
- Recommended: m >= 10*K for >99% accuracy on top-K
```

### Lossy Counting

#### Overview
Divides the stream into windows of width w = ceil(1/epsilon). Maintains counts with bounded error, periodically pruning low-count items.

#### Algorithm
```python
class LossyCounting:
    def __init__(self, epsilon):
        self.epsilon = epsilon
        self.width = int(math.ceil(1.0 / epsilon))
        self.counts = {}       # item -> (count, delta)
        self.total = 0
        self.current_bucket = 1

    def process(self, item):
        self.total += 1
        if item in self.counts:
            count, delta = self.counts[item]
            self.counts[item] = (count + 1, delta)
        else:
            self.counts[item] = (1, self.current_bucket - 1)

        # End of bucket: prune
        if self.total % self.width == 0:
            self.current_bucket += 1
            self._prune()

    def _prune(self):
        to_remove = [item for item, (count, delta) in self.counts.items()
                     if count + delta <= self.current_bucket]
        for item in to_remove:
            del self.counts[item]

    def get_frequent(self, support_threshold):
        """Items with frequency >= support_threshold * N"""
        threshold = (support_threshold - self.epsilon) * self.total
        return {item: count for item, (count, delta) in self.counts.items()
                if count >= threshold}
```

#### Properties
```
- Memory: O((1/epsilon) * log(epsilon * N))
- No false negatives for items with frequency >= (s - epsilon) * N
- False positives have frequency >= (s - epsilon) * N
- Suitable for finding items above a frequency threshold
```

## Windowing Strategies

### Tumbling Windows (Fixed, Non-overlapping)

```
Time: ──────────────────────────────────────────────────>
      |  Window 1  |  Window 2  |  Window 3  |  Window 4  |
      |  [0, 60s)  | [60s,120s) |[120s,180s) |[180s,240s) |

Properties:
  - Each event belongs to exactly one window
  - Simple to implement, low state overhead
  - Results emitted at window boundary
  - Use case: "Top-K in the last complete minute"
```

### Sliding Windows (Overlapping)

```
Time: ──────────────────────────────────────────────────>
      |────── Window 1 (60s) ──────|
           |────── Window 2 (60s) ──────|
                |────── Window 3 (60s) ──────|

Slide: 10 seconds
Window: 60 seconds
Overlap: 50 seconds

Properties:
  - Events belong to multiple windows (window_size / slide = 6 windows)
  - Higher state overhead (6x for this example)
  - Smoother results, updated every slide interval
  - Use case: "Top-K in the last 60 seconds, updated every 10 seconds"

Implementation (Panes optimization):
  - Divide window into panes of size = slide (10s each)
  - Maintain per-pane aggregates
  - Window result = merge of 6 panes
  - When pane expires, subtract from window aggregate
  - Reduces recomputation from O(window) to O(slide)
```

### Session Windows (Gap-based)

```
Properties:
  - Window boundaries defined by inactivity gap
  - Variable-length windows
  - Use case: "Top-K per user session" or "Top-K per event burst"
  - Gap timeout: configurable (e.g., 30 minutes of inactivity)
```

### Exponential Decay Windows

```
Weight of event at time t: w(t) = e^(-lambda * (now - t))

Properties:
  - Recent events weighted more heavily than old events
  - No hard window boundary (smooth decay)
  - Single counter per item (weighted sum)
  - Lambda controls decay rate (half-life = ln(2) / lambda)
  - Use case: "Trending now" with recency bias

Implementation:
  - Store (count, last_update_time) per item
  - On query: adjusted_count = count * e^(-lambda * (now - last_update))
  - On update: count = count * e^(-lambda * (now - last_update)) + 1
```

## Multi-Tier Aggregation

### Local -> Partition -> Global Pipeline

```
Tier 1: Local Pre-aggregation (per Flink subtask)
  - Each subtask maintains local Count-Min Sketch
  - Aggregation window: 1 second
  - Output: local top-K candidates (K * 10 items)

Tier 2: Partition-level Merge
  - Merge local candidates per dimension
  - Maintain partition-level Space-Saving structure
  - Output: partition top-K (K * 5 items)

Tier 3: Global Top-K
  - Single operator merges all partition results
  - Final ranking and count reconciliation
  - Output: exact global top-K
  - Write to Redis and ClickHouse
```

### Why Multi-Tier?

```
Problem with single-tier global aggregation:
  - 1M events/sec all routed to single operator = bottleneck
  - Network shuffle of all events is expensive

Multi-tier benefits:
  - Tier 1 reduces data by 100x (1M events -> 10K candidates)
  - Tier 2 reduces by 10x (10K -> 1K per dimension)
  - Tier 3 processes only 1K items per dimension
  - Total reduction: 1000x less data at global level
  - Enables horizontal scaling at Tier 1
```

## Exactly-Once vs At-Least-Once Semantics

### At-Least-Once (Recommended for Top-K)

```
Configuration:
  - Kafka consumer: auto-commit disabled, commit after processing
  - Flink checkpointing: aligned barriers
  - Redis writes: idempotent ZADD (last-write-wins)

Failure scenario:
  1. Flink processes events, updates local state
  2. Checkpoint triggers, state saved to S3
  3. Flink writes to Redis
  4. If crash before Kafka offset commit:
     - Events replayed from last committed offset
     - Counts may be slightly inflated (double-counted)

Impact on Top-K:
  - Slight over-counting during recovery (seconds of data)
  - Top-K ranking unlikely to change from small over-count
  - Acceptable for approximate top-K use case
```

### Exactly-Once (When Required)

```
Configuration:
  - Kafka transactions (read-process-write atomically)
  - Flink exactly-once with two-phase commit sinks
  - Redis: use Lua scripts for atomic read-modify-write

Trade-offs:
  - 2-3x higher latency (transaction overhead)
  - Lower throughput (barrier alignment causes backpressure)
  - More complex failure recovery
  - Required for: billing, exact leaderboards, compliance

Implementation:
  - Flink TwoPhaseCommitSinkFunction for Redis
  - Kafka transactional producer (isolation.level=read_committed)
  - Checkpoint interval aligned with transaction timeout
```

## Failure Handling and Recovery

### Flink Job Failure

```
Detection: JobManager heartbeat timeout (30 seconds)
Recovery Steps:
  1. JobManager detects TaskManager failure
  2. Reschedule failed tasks on available TaskManagers
  3. Restore state from latest checkpoint (S3)
  4. Resume processing from checkpointed Kafka offsets
  5. Catch up on buffered events (Kafka retention = 7 days)

Recovery Time: 30-60 seconds
Data Loss: Events between last checkpoint and failure (max 60 seconds)
Impact: Stale top-K results for ~1 minute during recovery
```

### Redis Failure

```
Detection: Sentinel/Cluster health check (1 second interval)
Recovery Steps:
  1. Redis Sentinel promotes replica to primary
  2. Clients redirect to new primary (automatic with Sentinel)
  3. Brief write failures during failover (1-3 seconds)
  4. Flink retries failed writes with exponential backoff

Recovery Time: 1-5 seconds (automatic failover)
Data Loss: Writes in-flight during failover (sub-second)
Impact: Queries served from replica during failover (slightly stale)
```

### Kafka Broker Failure

```
Detection: ZooKeeper session timeout (6 seconds)
Recovery Steps:
  1. Controller detects broker failure
  2. Leader election for affected partitions
  3. Producers/consumers redirect to new leaders
  4. Under-replicated partitions catch up from ISR

Recovery Time: 6-30 seconds for leader election
Data Loss: None (if ISR >= 2, which is guaranteed with RF=3)
Impact: Brief producer latency spike during leader election
```

### ClickHouse Node Failure

```
Detection: ZooKeeper health check
Recovery Steps:
  1. Queries automatically routed to replica
  2. Failed node replaced or recovered
  3. Replica catches up from replication log

Recovery Time: Immediate for reads (replica serves)
Data Loss: None (synchronous replication within shard)
Impact: Reduced query capacity until node recovers
```

## Component Interaction Sequences

### Event Ingestion Flow

```
Client -> API Gateway -> Ingestion Service -> Kafka -> Flink -> Redis/ClickHouse

Sequence:
  1. Client sends event via HTTP POST
  2. API Gateway validates auth token, applies rate limit
  3. Ingestion Service validates schema, enriches event
  4. Ingestion Service produces to Kafka (async, batched)
  5. Kafka acknowledges (acks=all for durability)
  6. Ingestion Service returns 202 Accepted to client
  7. Flink consumes event from Kafka
  8. Flink updates local Count-Min Sketch and Space-Saving
  9. Every 1 second: Flink emits top-K update to Redis
  10. Every 10 seconds: Flink batch-inserts aggregates to ClickHouse
```

### Real-time Query Flow

```
Client -> Query Service -> Redis -> Client

Sequence:
  1. Client requests GET /api/v1/topk?dimension=url&window=1hour&k=100
  2. Query Service checks local cache (1-second TTL)
  3. Cache miss: Query Service reads from Redis ZREVRANGE
  4. Redis returns sorted set (top-K with scores)
  5. Query Service formats response, updates cache
  6. Returns JSON response to client

Latency breakdown:
  - Network (client to service): 10ms
  - Cache check: 0.1ms
  - Redis query: 2ms
  - Serialization: 1ms
  - Network (service to client): 10ms
  - Total: ~25ms typical
```

### WebSocket Streaming Flow

```
Client -> Query Service (WS) -> Redis Pub/Sub -> Client

Sequence:
  1. Client opens WebSocket connection
  2. Client subscribes to dimension=url, window=1hour
  3. Query Service subscribes to Redis channel "topk:url:1hour:updates"
  4. Flink publishes update to Redis Pub/Sub on each top-K change
  5. Query Service receives update, pushes to WebSocket client
  6. Client receives real-time top-K delta

Update frequency: Every 1-5 seconds (configurable)
Payload: Only changed items (delta), not full list
```

### Historical Query Flow

```
Client -> Query Service -> ClickHouse -> Client

Sequence:
  1. Client requests historical top-K (e.g., "top URLs last Tuesday")
  2. Query Service routes to ClickHouse (not Redis)
  3. ClickHouse queries topk_snapshots table
  4. If exact snapshot exists: return directly
  5. If not: aggregate from minute-level data
  6. Query Service caches result (longer TTL for historical)
  7. Returns response to client

Latency: 50-200ms depending on query complexity
```

This architecture provides a scalable, fault-tolerant system for real-time top-K analysis with clear separation of concerns between ingestion, processing, storage, and serving layers.
