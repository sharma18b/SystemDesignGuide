# Top-K Analysis System - Scale and Constraints

## Traffic Analysis

### Event Ingestion Rate

```
Average Events/Second:        1,000,000
Peak Events/Second:           5,000,000 (major events, viral content)
Sustained Peak Duration:      Up to 4 hours (e.g., Super Bowl, elections)
Daily Events (average):       86.4 billion
Daily Events (peak day):      200 billion
Monthly Events:               2.6 trillion
```

### Peak vs Average Calculations

```
Peak-to-Average Ratio:        5:1
Diurnal Pattern:              2:1 (daytime vs nighttime within single region)
Weekly Pattern:               1.3:1 (weekday vs weekend)
Seasonal Pattern:             2:1 (holiday season vs normal)

Provisioning Target:          Handle 3x average sustained (3M events/sec)
Burst Capacity:               5x average for 15 minutes (5M events/sec)
Auto-scaling Trigger:         >70% capacity utilization
Scale-up Time:                <2 minutes for additional capacity
```

### Query Traffic

```
Real-time Top-K Queries:      50,000/second average
Historical Queries:           5,000/second average
Trending Queries:             10,000/second average
Alert Evaluations:            10,000/second
Total Query Load:             75,000 queries/second

Peak Query Multiplier:        3x during trending events
Peak Query Load:              225,000 queries/second
```

### Read/Write Ratio

```
Writes (event ingestion):     1,000,000/sec
Reads (queries):              75,000/sec
Read:Write Ratio:             1:13 (write-heavy system)

Note: This is unusual - most systems are read-heavy.
Top-K systems are write-heavy because every user action
generates events, but only dashboards/APIs query results.
```

## Storage Breakdown

### Hot Tier (Redis) - Real-time State

```
Purpose: Active top-K lists, Count-Min Sketches, recent counters
Access Pattern: Sub-millisecond reads and writes
Retention: Current windows only (up to 1 week)

Components:
  Sorted Sets (top-K lists):
    - 100 dimensions x 5 windows x 1000 items x 100 bytes = 50 MB
    - With overhead: 200 MB

  Count-Min Sketches:
    - Per sketch: width=2048, depth=5, 4 bytes per cell
    - Size per sketch: 2048 x 5 x 4 = 40 KB
    - 100 dimensions x 5 windows x 40 KB = 20 MB
    - With larger sketches for accuracy: 10 GB

  Space-Saving Structures:
    - Per structure: 10,000 entries x 100 bytes = 1 MB
    - 100 dimensions x 5 windows x 1 MB = 500 MB

  Event Buffers (recent events for reprocessing):
    - Last 5 minutes of events: 5 x 60 x 1M x 150 bytes = 45 GB

  Metadata and Indexes:
    - Dimension configs, alert rules, etc: 1 GB

Total Hot Tier: ~60 GB
Replication (3x): 180 GB
Redis Cluster Size: 20 nodes x 16 GB = 320 GB (with headroom)
```

### Warm Tier (ClickHouse) - Recent Historical

```
Purpose: Aggregated counts, top-K snapshots, queryable history
Access Pattern: Millisecond-range analytical queries
Retention: 90 days

Components:
  Minute-level Aggregations:
    - 100M active items x 1440 minutes x 16 bytes = 2.3 TB/day
    - With compression (10:1): 230 GB/day
    - 90-day retention: 20.7 TB

  Hourly Aggregations:
    - 100M items x 24 hours x 16 bytes = 38.4 GB/day
    - 90-day retention: 3.5 TB

  Top-K Snapshots (every minute):
    - 100 dimensions x 5 windows x 1440 snapshots x 1000 items x 50 bytes
    - = 36 GB/day
    - 90-day retention: 3.2 TB

  Raw Event Samples (1% sampling):
    - 86.4B events x 1% x 150 bytes = 129.6 GB/day
    - 90-day retention: 11.7 TB

Total Warm Tier: ~40 TB
Replication (2x): 80 TB
ClickHouse Cluster: 20 nodes x 4 TB SSD = 80 TB
```

### Cold Tier (Object Storage / S3) - Long-term Archive

```
Purpose: Historical analysis, compliance, model training
Access Pattern: Batch queries, seconds-to-minutes latency
Retention: 3 years

Components:
  Daily Aggregations:
    - 100M items x 365 days x 16 bytes = 584 GB/year
    - 3-year retention: 1.75 TB

  Hourly Aggregations (compressed):
    - 3.5 TB x 12 months x 3 years = 126 TB

  Top-K Snapshots (hourly):
    - 100 dims x 5 windows x 24 x 365 x 1000 x 50 bytes = 22 TB/year
    - 3-year retention: 66 TB

  Raw Events (compressed, sampled):
    - 11.7 TB x 12 months x 3 years = 421 TB

Total Cold Tier: ~615 TB (3-year)
Storage Class: S3 Glacier for data >1 year old
```

## Network Bandwidth

### Ingestion Bandwidth

```
Event Size: 150 bytes average
Events/Second: 1,000,000
Ingestion Bandwidth: 150 MB/s = 1.2 Gbps

Peak (5x): 750 MB/s = 6 Gbps

Kafka Replication (3x): 450 MB/s additional
Total Ingestion Network: 1.2 GB/s peak
```

### Internal Communication

```
Flink to Redis Updates:
  - 100K updates/sec x 200 bytes = 20 MB/s

Flink to ClickHouse Writes:
  - Batch writes every 10 seconds
  - 10M records x 50 bytes / 10 sec = 50 MB/s

Cross-partition Aggregation:
  - Partial results between Flink workers
  - 50 partitions x 10K items x 16 bytes x 10/sec = 80 MB/s

Redis Replication:
  - 3 replicas x 20 MB/s = 60 MB/s

Total Internal: ~250 MB/s = 2 Gbps
```

### Query Response Bandwidth

```
Average Response Size: 5 KB (top-100 list with counts)
Queries/Second: 75,000
Query Bandwidth: 375 MB/s = 3 Gbps

WebSocket Streaming:
  - 10,000 active subscriptions x 1 KB update x 1/sec = 10 MB/s

Total Egress: ~400 MB/s = 3.2 Gbps
```

### Cross-datacenter Sync

```
State Synchronization: 50 MB/s between regions
Event Replication: 150 MB/s (full event stream to DR)
Total Cross-DC: 200 MB/s = 1.6 Gbps
```

## Memory Requirements for Probabilistic Data Structures

### Count-Min Sketch Sizing

```
Parameters:
  epsilon (error rate): 0.001 (0.1% error)
  delta (failure probability): 0.01 (99% confidence)

Dimensions:
  width (w) = ceil(e/epsilon) = ceil(2.718/0.001) = 2,718 ~ 4,096 (power of 2)
  depth (d) = ceil(ln(1/delta)) = ceil(ln(100)) = 5

Memory per Sketch:
  Cells: 4,096 x 5 = 20,480
  Bytes per cell: 4 (32-bit counter) or 8 (64-bit counter)
  Size (32-bit): 20,480 x 4 = 80 KB
  Size (64-bit): 20,480 x 8 = 160 KB

For Higher Accuracy (epsilon = 0.0001):
  width = ceil(e/0.0001) = 27,183 ~ 32,768
  depth = 5
  Size (64-bit): 32,768 x 5 x 8 = 1.28 MB

Total CMS Memory (100 dimensions x 5 windows):
  Standard accuracy: 500 x 160 KB = 80 MB
  High accuracy: 500 x 1.28 MB = 640 MB
```

### Space-Saving Algorithm Memory

```
Parameters:
  m (monitored items): 10 x K (monitor 10x more than needed)
  K = 1,000 (top-1000)
  m = 10,000

Per Entry:
  Item ID: 32 bytes (hash or string)
  Count: 8 bytes
  Error bound: 8 bytes
  Linked list pointers: 16 bytes
  Total per entry: 64 bytes

Memory per Structure:
  10,000 entries x 64 bytes = 640 KB

Total Space-Saving Memory (100 dimensions x 5 windows):
  500 x 640 KB = 320 MB
```

### HyperLogLog for Unique Counts

```
Purpose: Count unique users/sources per item (for deduplication)
Precision: 14 bits (16,384 registers)
Memory per HLL: 12 KB
Error rate: 0.81%

HLLs needed: Top-10,000 items x 100 dimensions = 1M HLLs
Total HLL Memory: 1,000,000 x 12 KB = 12 GB

Optimization: Only maintain HLL for items in top-K candidates
Reduced: Use Redis HyperLogLog (sparse representation): ~2 KB average
Optimized: 5,000,000 x 2 KB = 10 GB
```

### Total Memory Budget

```
Count-Min Sketches:     640 MB (high accuracy)
Space-Saving:           320 MB
HyperLogLog:            10 GB
Sorted Sets:            200 MB
Event Buffers:          45 GB
Metadata:               1 GB
Total Working Memory:   ~57 GB
With 2x headroom:       ~115 GB
```

## Infrastructure Sizing

### Kafka Cluster

```
Purpose: Event ingestion, buffering, replay
Throughput: 1M events/sec x 150 bytes = 150 MB/s
With replication (3x): 450 MB/s write throughput

Cluster Size:
  Brokers: 12 nodes
  CPU: 16 cores per broker
  Memory: 64 GB per broker (page cache)
  Storage: 4 TB NVMe SSD per broker (7-day retention)
  Network: 10 Gbps per broker

Topics:
  events-raw: 50 partitions, 3 replicas, 7-day retention
  events-enriched: 50 partitions, 3 replicas, 3-day retention
  topk-updates: 10 partitions, 3 replicas, 1-day retention
  alerts: 5 partitions, 3 replicas, 7-day retention

Total Kafka Storage: 12 x 4 TB = 48 TB
Effective Storage (after replication): 16 TB
Daily Ingestion: 12.96 TB -> 7-day retention = 90.7 TB raw
With compression (LZ4, 3:1): 30 TB -> fits in 48 TB cluster
```

### Flink Cluster

```
Purpose: Stream processing, aggregation, top-K computation
Parallelism: 50 (matches Kafka partitions)

Cluster Size:
  TaskManagers: 25 nodes
  Slots per TaskManager: 4 (total 100 slots)
  CPU: 32 cores per node
  Memory: 128 GB per node (64 GB heap + 64 GB off-heap for state)
  State Backend: RocksDB with incremental checkpointing
  Checkpoint Storage: S3 (shared state)

JobManager:
  Nodes: 3 (HA with ZooKeeper)
  CPU: 8 cores
  Memory: 32 GB

Checkpoint Interval: 60 seconds
Checkpoint Duration: <10 seconds
State Size: ~60 GB distributed across TaskManagers
Recovery Time: <30 seconds (from latest checkpoint)
```

### Redis Cluster

```
Purpose: Real-time top-K serving, Count-Min Sketch storage
Access Pattern: High-throughput reads and writes

Cluster Size:
  Primary Nodes: 10
  Replica Nodes: 20 (2 replicas per primary)
  Total Nodes: 30
  Memory per Node: 32 GB
  Total Memory: 320 GB (effective: 106 GB per primary after overhead)
  CPU: 8 cores per node
  Network: 10 Gbps per node

Operations:
  Writes: 200K ops/sec (ZADD, ZINCRBY, CMS updates)
  Reads: 100K ops/sec (ZREVRANGE, ZSCORE)
  Total: 300K ops/sec
  Per-node: 30K ops/sec (well within Redis capacity)

Persistence:
  RDB snapshots: Every 5 minutes
  AOF: Enabled with everysec fsync
  Backup: Daily to S3
```

### ClickHouse Cluster

```
Purpose: Historical analytics, aggregated queries, reporting
Access Pattern: Analytical queries over time-series data

Cluster Size:
  Shards: 5
  Replicas per Shard: 2
  Total Nodes: 10
  CPU: 64 cores per node (analytical workloads)
  Memory: 256 GB per node
  Storage: 10 TB NVMe SSD per node
  Total Storage: 100 TB

Performance:
  Insert Rate: 500K rows/sec (batched)
  Query Throughput: 1,000 queries/sec
  Scan Rate: 1 GB/sec per node
  Compression Ratio: 10:1 (LZ4 + column encoding)

Replication:
  ZooKeeper: 3-node ensemble
  Replication Lag: <5 seconds
  Distributed DDL: Coordinated via ZooKeeper
```

## Cost Analysis

### Compute Costs (Monthly)

```
Kafka Cluster (12 nodes):         $7,358/month
Flink Cluster (25 TaskManagers):  $30,660/month
Flink JobManagers (3 nodes):      $841/month
Redis Cluster (30 nodes):         $17,520/month
ClickHouse Cluster (10 nodes):    $19,783/month
API Servers (20 nodes):           $4,964/month
Total Compute:                    $81,126/month
```

### Storage Costs (Monthly)

```
Kafka Storage (48 TB gp3 SSD):    $3,840/month
S3 Standard (40 TB warm):         $920/month
S3 Glacier (615 TB cold):         $2,460/month
Total Storage:                    $7,220/month
```

### Network Costs (Monthly)

```
Cross-AZ Transfer:                $5,200/month
Internet Egress (with CDN):       $15,000/month
Inter-region Replication:         $10,400/month
Total Network:                    $30,600/month
```

### Total Monthly Cost

```
Compute:           $81,126
Storage:           $7,220
Network:           $30,600
Monitoring/Ops:    $5,000
Managed Services:  $3,000
Total:             $126,946/month (~$1.52M/year)

Cost per Billion Events: $1.47
Cost per Million Queries: $0.056
```

## Growth Projections

### 1-Year Projection

```
Event Volume Growth: 50% YoY
Year 1 Events/sec: 1.5M average, 7.5M peak
Storage Growth: 60% (more dimensions, longer retention)
Query Growth: 100% (more consumers, dashboards)

Infrastructure Scaling:
  Kafka: 12 -> 18 brokers
  Flink: 25 -> 40 TaskManagers
  Redis: 30 -> 45 nodes
  ClickHouse: 10 -> 15 nodes

Projected Cost: $190,000/month
```

### 3-Year Projection

```
Event Volume Growth: 3.4x (50% compound)
Year 3 Events/sec: 3.4M average, 17M peak
Storage: 4x growth (new dimensions, compliance requirements)
Queries: 5x growth (more internal consumers)

Infrastructure Scaling:
  Kafka: 12 -> 40 brokers
  Flink: 25 -> 85 TaskManagers
  Redis: 30 -> 100 nodes
  ClickHouse: 10 -> 35 nodes

Projected Cost: $450,000/month

Optimization Opportunities:
  - Reserved instances: 30% savings
  - Spot instances for Flink: 60% savings on compute
  - Tiered storage: 40% savings on storage
  - Optimized after savings: ~$270,000/month
```

## Comparison with Real-World Systems

### Twitter Trending Topics

```
Scale: ~500K tweets/second, 6,000 trending topics globally
Approach: Custom streaming infrastructure (Heron -> Kafka Streams)
Latency: Trends update every 5 minutes
Infrastructure: Thousands of servers dedicated to analytics
Key Insight: Separate "trending" from "popular" (velocity vs volume)
```

### Google Trending Searches

```
Scale: ~100K searches/second (estimated 8.5B searches/day)
Approach: Custom MapReduce + streaming (Millwheel -> Dataflow)
Latency: Updates every 5 minutes, some real-time
Infrastructure: Massive Borg-managed clusters
Key Insight: Filter evergreen queries, focus on breakout patterns
```

### YouTube Trending

```
Scale: ~500K views/second, 500 hours of video uploaded/minute
Approach: Combination of view velocity + engagement signals
Latency: Trending page updates every 15 minutes
Infrastructure: Spanner for counts, Bigtable for time-series
Key Insight: Multi-signal ranking (views, shares, comments, freshness)
```

### Amazon Best Sellers

```
Scale: ~100K orders/second during peak (Prime Day)
Approach: Hourly batch + real-time streaming hybrid
Latency: Best seller lists update hourly
Infrastructure: DynamoDB for counts, Kinesis for streaming
Key Insight: Category-level computation, not just global
```

### Spotify Wrapped / Charts

```
Scale: ~1M streams/minute, 100M+ tracks
Approach: Batch processing (daily charts) + streaming (real-time)
Latency: Charts update daily, some real-time signals
Infrastructure: Google Cloud Dataflow + BigQuery
Key Insight: Deduplication critical (same user, same song)
```

## Capacity Planning Summary

### Resource Utilization Targets

```
CPU Utilization:        60-70% average, <85% peak
Memory Utilization:     70-80% (leave room for spikes)
Disk I/O:              <70% of provisioned IOPS
Network:               <60% of link capacity
Kafka Lag:             <30 seconds under normal load
Flink Backpressure:    <5% of time
Redis Memory:          <75% of allocated
ClickHouse Queries:    <2 second p95 for analytical queries
```

### Scaling Triggers

```
Scale Up When:
  - CPU > 70% for 5 minutes
  - Kafka consumer lag > 60 seconds
  - Flink backpressure > 10%
  - Redis memory > 80%
  - Query latency p95 > 200ms

Scale Down When:
  - CPU < 30% for 30 minutes
  - All latency SLAs met with headroom
  - No backpressure for 1 hour
```

This scale analysis provides the foundation for provisioning and operating a high-performance top-K analysis system capable of handling billions of daily events with sub-second query latency.
