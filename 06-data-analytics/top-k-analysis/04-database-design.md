# Top-K Analysis System - Database Design

## Storage Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    Storage Tiers                              │
├─────────────────┬──────────────────┬────────────────────────┤
│   Hot Tier      │   Warm Tier      │   Cold Tier            │
│   (Redis)       │   (ClickHouse)   │   (S3 + Parquet)      │
│                 │                  │                        │
│   Real-time     │   90-day         │   3-year archive       │
│   top-K lists   │   historical     │   compliance +         │
│   CMS state     │   aggregations   │   model training       │
│   <5ms access   │   <200ms access  │   minutes access       │
└─────────────────┴──────────────────┴────────────────────────┘
```

## Redis Data Model

### Sorted Sets for Top-K Lists

```redis
# Key pattern: topk:{dimension}:{window}:{region}
# Type: Sorted Set
# Score: Event count
# Member: Item identifier

# Example: Top URLs in the last hour (global)
ZADD topk:url:1hour:global 15234 "/home"
ZADD topk:url:1hour:global 12341 "/products"
ZADD topk:url:1hour:global 9876 "/about"
ZADD topk:url:1hour:global 8543 "/api/v1/users"
ZADD topk:url:1hour:global 7210 "/checkout"

# Query top-10
ZREVRANGE topk:url:1hour:global 0 9 WITHSCORES

# Query rank of specific item
ZREVRANK topk:url:1hour:global "/home"

# Query score of specific item
ZSCORE topk:url:1hour:global "/home"

# TTL management (auto-expire old windows)
EXPIRE topk:url:1min:global 120      # 2 minutes (buffer)
EXPIRE topk:url:5min:global 600      # 10 minutes
EXPIRE topk:url:1hour:global 7200    # 2 hours
EXPIRE topk:url:1day:global 172800   # 2 days
EXPIRE topk:url:1week:global 1209600 # 2 weeks
```

### Count-Min Sketch Storage

```redis
# Redis has native CMS support via RedisBloom module
# Key pattern: cms:{dimension}:{window}

# Initialize sketch
CMS.INITBYDIM cms:url:1hour 4096 5

# Increment count for item
CMS.INCRBY cms:url:1hour "/home" 1

# Query estimated count
CMS.QUERY cms:url:1hour "/home"

# For custom implementations, store as binary string:
# Key: cms_raw:{dimension}:{window}
# Value: Serialized byte array of the sketch
SET cms_raw:url:1hour <binary_data>

# Metadata about the sketch
HSET cms_meta:url:1hour width 4096
HSET cms_meta:url:1hour depth 5
HSET cms_meta:url:1hour total_count 1523400
HSET cms_meta:url:1hour last_updated "2026-01-08T10:30:00Z"
```

### HyperLogLog for Unique Counts

```redis
# Track unique users/sources per item (anti-spam, deduplication)
# Key pattern: hll:{dimension}:{item_id}:{window}

# Add user to item's unique counter
PFADD hll:url:/home:1hour "user_12345"
PFADD hll:url:/home:1hour "user_67890"

# Get approximate unique count
PFCOUNT hll:url:/home:1hour
# Returns: 2 (approximately)

# Merge multiple HLLs (e.g., combine hourly into daily)
PFMERGE hll:url:/home:1day hll:url:/home:hour1 hll:url:/home:hour2 ...

# Memory: ~12 KB per HLL (fixed regardless of cardinality)
# Error: 0.81% standard error
```

### Redis Streams for Event Log

```redis
# Recent event log for debugging and replay
# Key pattern: stream:{dimension}

# Add event to stream
XADD stream:url MAXLEN ~100000 * \
  item "/home" \
  timestamp "1704729600000" \
  source "web" \
  user_id "u_12345"

# Read recent events
XRANGE stream:url - + COUNT 100

# Consumer group for processing
XGROUP CREATE stream:url topk-processor $ MKSTREAM
XREADGROUP GROUP topk-processor worker-1 COUNT 100 BLOCK 1000 STREAMS stream:url >

# Trim old events (keep last 100K per dimension)
XTRIM stream:url MAXLEN ~ 100000
```

### Real-time Trending State

```redis
# Store velocity data for trending detection
# Key pattern: velocity:{dimension}:{item_id}

HSET velocity:hashtag:#AI current_rate 523
HSET velocity:hashtag:#AI baseline_rate 152
HSET velocity:hashtag:#AI growth_rate 3.44
HSET velocity:hashtag:#AI trending_since "2026-01-08T09:15:00Z"
HSET velocity:hashtag:#AI peak_rate 890

# Sorted set of currently trending items
ZADD trending:hashtag:1hour 3.44 "#AI"
ZADD trending:hashtag:1hour 2.87 "#SystemDesign"
ZADD trending:hashtag:1hour 2.15 "#SuperBowl"

# TTL for velocity data (auto-cleanup)
EXPIRE velocity:hashtag:#AI 3600
```

### Pub/Sub for Real-time Updates

```redis
# Publish top-K changes for WebSocket consumers
PUBLISH topk:url:1hour:updates '{
  "type": "rank_change",
  "dimension": "url",
  "window": "1hour",
  "changes": [
    {"item": "/home", "new_rank": 1, "old_rank": 1, "count": 15234},
    {"item": "/products", "new_rank": 2, "old_rank": 3, "count": 12341},
    {"item": "/new-page", "new_rank": 5, "old_rank": null, "count": 6543}
  ],
  "timestamp": "2026-01-08T10:30:01Z"
}'

# Subscribe pattern for all dimensions
PSUBSCRIBE topk:*:updates
```

## ClickHouse Schema

### Events Table (Raw Aggregated)

```sql
CREATE TABLE events_aggregated ON CLUSTER '{cluster}'
(
    timestamp DateTime CODEC(DoubleDelta, LZ4),
    dimension LowCardinality(String),
    item_id String CODEC(ZSTD(3)),
    window LowCardinality(String),
    count UInt64 CODEC(T64, LZ4),
    unique_users UInt64 CODEC(T64, LZ4),
    region LowCardinality(String) DEFAULT 'global',
    metadata String CODEC(ZSTD(3)) DEFAULT ''
)
ENGINE = ReplicatedMergeTree('/clickhouse/tables/{shard}/events_aggregated', '{replica}')
PARTITION BY (toYYYYMMDD(timestamp), dimension)
ORDER BY (dimension, window, timestamp, item_id)
TTL timestamp + INTERVAL 90 DAY
SETTINGS index_granularity = 8192,
         merge_with_ttl_timeout = 86400;
```

### Top-K Snapshots Table

```sql
CREATE TABLE topk_snapshots ON CLUSTER '{cluster}'
(
    snapshot_time DateTime CODEC(DoubleDelta, LZ4),
    dimension LowCardinality(String),
    window LowCardinality(String),
    region LowCardinality(String) DEFAULT 'global',
    rank UInt16 CODEC(T64, LZ4),
    item_id String CODEC(ZSTD(3)),
    count UInt64 CODEC(T64, LZ4),
    previous_rank UInt16 CODEC(T64, LZ4) DEFAULT 0,
    velocity Float32 CODEC(Gorilla, LZ4) DEFAULT 0.0,
    unique_users UInt64 CODEC(T64, LZ4) DEFAULT 0
)
ENGINE = ReplicatedMergeTree('/clickhouse/tables/{shard}/topk_snapshots', '{replica}')
PARTITION BY (toYYYYMM(snapshot_time), dimension)
ORDER BY (dimension, window, region, snapshot_time, rank)
TTL snapshot_time + INTERVAL 1 YEAR DELETE,
    snapshot_time + INTERVAL 90 DAY TO VOLUME 'cold'
SETTINGS index_granularity = 8192;
```

### Materialized Views for Pre-aggregation

```sql
-- Hourly rollup from minute-level data
CREATE MATERIALIZED VIEW events_hourly_mv ON CLUSTER '{cluster}'
TO events_hourly
AS SELECT
    toStartOfHour(timestamp) AS hour,
    dimension,
    item_id,
    sum(count) AS total_count,
    max(unique_users) AS max_unique_users,
    region
FROM events_aggregated
GROUP BY hour, dimension, item_id, region;

-- Daily rollup
CREATE MATERIALIZED VIEW events_daily_mv ON CLUSTER '{cluster}'
TO events_daily
AS SELECT
    toStartOfDay(timestamp) AS day,
    dimension,
    item_id,
    sum(count) AS total_count,
    max(unique_users) AS max_unique_users,
    region
FROM events_aggregated
GROUP BY day, dimension, item_id, region;
```

### AggregatingMergeTree for Efficient Rollups

```sql
-- Use AggregatingMergeTree for incremental aggregation
CREATE TABLE events_hourly ON CLUSTER '{cluster}'
(
    hour DateTime CODEC(DoubleDelta, LZ4),
    dimension LowCardinality(String),
    item_id String CODEC(ZSTD(3)),
    region LowCardinality(String) DEFAULT 'global',
    total_count AggregateFunction(sum, UInt64),
    max_unique_users AggregateFunction(max, UInt64),
    uniq_sources AggregateFunction(uniq, String)
)
ENGINE = ReplicatedAggregatingMergeTree('/clickhouse/tables/{shard}/events_hourly', '{replica}')
PARTITION BY toYYYYMM(hour)
ORDER BY (dimension, hour, item_id, region)
TTL hour + INTERVAL 1 YEAR
SETTINGS index_granularity = 8192;

-- Query with merge
SELECT
    dimension,
    item_id,
    sumMerge(total_count) AS count,
    maxMerge(max_unique_users) AS unique_users
FROM events_hourly
WHERE hour BETWEEN '2026-01-01' AND '2026-01-08'
  AND dimension = 'url'
GROUP BY dimension, item_id
ORDER BY count DESC
LIMIT 100;
```

### Trending History Table

```sql
CREATE TABLE trending_history ON CLUSTER '{cluster}'
(
    detected_at DateTime CODEC(DoubleDelta, LZ4),
    dimension LowCardinality(String),
    item_id String CODEC(ZSTD(3)),
    region LowCardinality(String),
    growth_rate Float32 CODEC(Gorilla, LZ4),
    current_count UInt64 CODEC(T64, LZ4),
    baseline_count UInt64 CODEC(T64, LZ4),
    peak_rank UInt16 CODEC(T64, LZ4),
    duration_minutes UInt32 CODEC(T64, LZ4),
    ended_at Nullable(DateTime) CODEC(DoubleDelta, LZ4)
)
ENGINE = ReplicatedMergeTree('/clickhouse/tables/{shard}/trending_history', '{replica}')
PARTITION BY toYYYYMM(detected_at)
ORDER BY (dimension, region, detected_at, item_id)
TTL detected_at + INTERVAL 3 YEAR
SETTINGS index_granularity = 8192;
```

## Kafka Topic Design

### Topic Configuration

```yaml
topics:
  events-raw:
    partitions: 50
    replication_factor: 3
    retention_ms: 604800000  # 7 days
    retention_bytes: -1       # unlimited (time-based only)
    cleanup_policy: delete
    compression_type: lz4
    max_message_bytes: 1048576  # 1 MB
    min_insync_replicas: 2

  events-enriched:
    partitions: 50
    replication_factor: 3
    retention_ms: 259200000  # 3 days
    cleanup_policy: delete
    compression_type: lz4
    min_insync_replicas: 2

  topk-updates:
    partitions: 10
    replication_factor: 3
    retention_ms: 86400000   # 1 day
    cleanup_policy: compact  # Keep latest per key
    compression_type: zstd
    min_insync_replicas: 2
    # Key: dimension:window:region
    # Value: serialized top-K list

  trending-alerts:
    partitions: 5
    replication_factor: 3
    retention_ms: 604800000  # 7 days
    cleanup_policy: delete
    compression_type: zstd

  dead-letter:
    partitions: 5
    replication_factor: 3
    retention_ms: 2592000000  # 30 days
    cleanup_policy: delete
```

### Partitioning Strategy

```
events-raw / events-enriched:
  Key: hash(dimension + ":" + item_id) % 50
  Rationale: Co-locate same item on same partition for local aggregation
  Trade-off: Hot items cause partition skew

  Mitigation for hot items:
    Key: hash(dimension + ":" + item_id + ":" + salt) % 50
    Where salt = random(0, 4) for known hot items
    Requires merge step at aggregation layer

topk-updates:
  Key: dimension + ":" + window + ":" + region
  Rationale: Each key represents one top-K list
  Compaction: Latest value per key = current top-K state

trending-alerts:
  Key: dimension + ":" + item_id
  Rationale: Deduplication of alerts for same item
```

### Message Schema (Avro)

```json
{
  "type": "record",
  "name": "TopKEvent",
  "namespace": "com.topk.events",
  "fields": [
    {"name": "event_id", "type": "string"},
    {"name": "timestamp", "type": "long", "logicalType": "timestamp-millis"},
    {"name": "dimension", "type": "string"},
    {"name": "item_id", "type": "string"},
    {"name": "count", "type": "long", "default": 1},
    {"name": "source", "type": ["null", "string"], "default": null},
    {"name": "region", "type": ["null", "string"], "default": null},
    {"name": "user_id", "type": ["null", "string"], "default": null},
    {"name": "metadata", "type": ["null", {"type": "map", "values": "string"}], "default": null}
  ]
}
```

## Data Lifecycle Management

### TTL Strategy

```
Redis:
  - 1-minute window data: TTL = 2 minutes
  - 5-minute window data: TTL = 10 minutes
  - 1-hour window data: TTL = 2 hours
  - 1-day window data: TTL = 2 days
  - 1-week window data: TTL = 2 weeks
  - Velocity/trending state: TTL = 1 hour (auto-cleanup)
  - HyperLogLog: TTL matches window + 1 hour buffer

ClickHouse:
  - Minute-level aggregations: 90 days then DELETE
  - Hourly aggregations: 1 year then move to cold volume
  - Daily aggregations: 3 years then DELETE
  - Top-K snapshots: 1 year hot, then cold volume
  - Trending history: 3 years

Kafka:
  - Raw events: 7 days
  - Enriched events: 3 days
  - Top-K updates: 1 day (compacted)
  - Alerts: 7 days
  - Dead letter: 30 days

S3 (Cold):
  - Standard: first 90 days
  - Infrequent Access: 90 days - 1 year
  - Glacier: 1-3 years
  - Glacier Deep Archive: >3 years (compliance only)
```

### Compaction and Archival

```sql
-- ClickHouse partition management
-- Drop old partitions (automated via TTL, but manual override available)
ALTER TABLE events_aggregated DROP PARTITION '20250101';

-- Move partition to cold storage
ALTER TABLE topk_snapshots MOVE PARTITION '202501' TO VOLUME 'cold';

-- Optimize (force merge of parts)
OPTIMIZE TABLE events_aggregated PARTITION '20260108' FINAL;
```

## Index Design for Historical Queries

### ClickHouse Primary Index

```sql
-- Primary key (ORDER BY) serves as the clustered index
-- Queries that filter on prefix of ORDER BY are fast

-- events_aggregated: ORDER BY (dimension, window, timestamp, item_id)
-- Fast queries:
--   WHERE dimension = 'url' AND window = '1hour' AND timestamp BETWEEN ...
--   WHERE dimension = 'url' AND window = '1hour' AND timestamp = ... AND item_id = ...

-- topk_snapshots: ORDER BY (dimension, window, region, snapshot_time, rank)
-- Fast queries:
--   WHERE dimension = 'url' AND window = '1hour' AND region = 'us-east'
--     AND snapshot_time BETWEEN ... AND rank <= 100
```

### Secondary Indexes (Skipping Indexes)

```sql
-- Bloom filter index for item_id lookups
ALTER TABLE events_aggregated
ADD INDEX idx_item_id item_id TYPE bloom_filter(0.01) GRANULARITY 4;

-- MinMax index for count-based filtering
ALTER TABLE events_aggregated
ADD INDEX idx_count count TYPE minmax GRANULARITY 4;

-- Set index for region filtering
ALTER TABLE topk_snapshots
ADD INDEX idx_region region TYPE set(100) GRANULARITY 4;
```

## Sharding Strategy

### Redis Sharding

```
Strategy: Hash-slot based (Redis Cluster)
Slots: 16,384 hash slots distributed across 10 primaries
Key distribution: CRC16(key) % 16384

Slot assignment:
  Node 1: slots 0-1637
  Node 2: slots 1638-3276
  ...
  Node 10: slots 14746-16383

Hash tags for co-location:
  topk:{url}:1hour:global  -- {url} is the hash tag
  cms:{url}:1hour          -- same slot as above
  hll:{url}:/home:1hour    -- same slot

Benefits:
  - Multi-key operations within same hash tag
  - MULTI/EXEC transactions within same slot
  - Lua scripts accessing keys in same slot
```

### ClickHouse Sharding

```sql
-- Distributed table (query router)
CREATE TABLE events_aggregated_dist ON CLUSTER '{cluster}'
AS events_aggregated
ENGINE = Distributed('{cluster}', 'default', 'events_aggregated', 
                     cityHash64(dimension, item_id));

-- Shard key: cityHash64(dimension, item_id)
-- Ensures same item lands on same shard
-- Enables local aggregation without cross-shard queries for single-item lookups

-- For top-K queries (need global view):
-- Query hits all shards, merges results at coordinator
SELECT item_id, sum(count) as total
FROM events_aggregated_dist
WHERE dimension = 'url' AND timestamp >= now() - INTERVAL 1 HOUR
GROUP BY item_id
ORDER BY total DESC
LIMIT 100;
```

## Data Consistency Model

### Redis Consistency

```
Write Path:
  - Flink writes to Redis primary (ZADD, ZINCRBY)
  - Async replication to 2 replicas (default)
  - Replication lag: <1ms typical, <100ms under load

Read Path:
  - Query Service reads from replica (READONLY mode)
  - Acceptable staleness: <1 second for real-time top-K
  - For exact counts: read from primary (rare)

Conflict Resolution:
  - Last-write-wins for sorted set scores
  - ZADD with GT flag: only update if new score > current
  - Prevents stale Flink workers from overwriting newer data
```

### ClickHouse Consistency

```
Write Path:
  - Flink batch-inserts every 10 seconds
  - ReplicatedMergeTree ensures all replicas receive data
  - Insert is acknowledged after quorum write (2/2 replicas)

Read Path:
  - Queries can hit any replica (load balanced)
  - Eventual consistency: replica lag <5 seconds
  - For strict consistency: use FINAL keyword (slower)

Deduplication:
  - ClickHouse deduplicates inserts by block hash
  - Retried inserts (from Flink recovery) are idempotent
  - Deduplication window: 100 recent blocks per partition
```

## Backup and Recovery Strategy

### Redis Backup

```
Automated Backups:
  - RDB snapshot every 5 minutes (point-in-time)
  - AOF with everysec fsync (1-second data loss max)
  - Daily RDB upload to S3 (cross-region)

Recovery Scenarios:
  1. Single node failure: Automatic failover to replica (<5 seconds)
  2. Full cluster loss: Restore from S3 RDB + replay from Kafka
  3. Data corruption: Restore specific keys from RDB backup

Recovery Time:
  - Failover: 1-5 seconds
  - Full restore (60 GB): ~10 minutes from S3
  - Kafka replay (catch up): ~5 minutes for 1 hour of data

Note: Redis data is reconstructable from Kafka events.
Worst case: replay last 7 days of events through Flink pipeline.
```

### ClickHouse Backup

```
Automated Backups:
  - Incremental backups daily (clickhouse-backup tool)
  - Full backup weekly to S3
  - Replication provides real-time redundancy

Backup Strategy:
  - Use clickhouse-backup with S3 remote storage
  - Incremental: only new parts since last backup
  - Compression: ZSTD level 3 for backup files

Recovery Scenarios:
  1. Single node: Replica serves reads, restore from backup
  2. Shard loss: Restore from S3 backup + replay from Kafka
  3. Full cluster: Restore all shards from S3 (parallel)

Recovery Time:
  - Single node (10 TB): ~2 hours from S3
  - Full cluster (100 TB): ~4 hours (parallel restore)

Retention:
  - Daily incrementals: 30 days
  - Weekly fulls: 12 weeks
  - Monthly fulls: 12 months
```

### Disaster Recovery

```
Multi-Region Setup:
  - Primary: us-east-1 (full read/write)
  - DR: us-west-2 (warm standby)

Replication:
  - Kafka MirrorMaker 2: async replication to DR region
  - Redis: Cross-region replication via Redis Enterprise
  - ClickHouse: Async insert replication via Kafka consumer in DR

RPO (Recovery Point Objective): <5 minutes
RTO (Recovery Time Objective): <30 minutes

Failover Process:
  1. Detect primary region failure (health checks)
  2. Promote DR Kafka cluster to primary
  3. Switch DNS to DR region API endpoints
  4. DR Flink jobs start processing from last offset
  5. DR Redis becomes primary (may have 5-min stale data)
  6. Rebuild state from Kafka replay if needed
```

This database design provides a multi-tier storage architecture optimized for the distinct access patterns of real-time top-K serving, historical analytics, and long-term archival.
