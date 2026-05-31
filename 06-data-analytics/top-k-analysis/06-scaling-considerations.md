# Top-K Analysis System - Scaling Considerations

## Horizontal Scaling Strategy

### Kafka Scaling

#### Partition Scaling
```
Current: 50 partitions, 1M events/sec
At 2x: 100 partitions, 2M events/sec
At 5x: 250 partitions, 5M events/sec
At 10x: 500 partitions, 10M events/sec

Partition sizing rule:
  Target: 1 MB/sec per partition (write throughput)
  Current: 150 bytes x 20K events/partition/sec = 3 MB/sec
  Headroom: Each partition can handle 10 MB/sec

Adding partitions:
  - Create new topic with more partitions
  - Migrate consumers with rolling restart
  - Cannot reduce partitions (Kafka limitation)
  - Plan for 3-5 year growth upfront
```

#### Broker Scaling
```
Current: 12 brokers
Scaling triggers:
  - Disk utilization > 70%
  - Network utilization > 60%
  - CPU utilization > 75%
  - Replication lag > 10 seconds

Adding brokers:
  1. Add new broker to cluster
  2. Run partition reassignment tool
  3. Rebalance leaders across brokers
  4. Monitor until replication catches up

Vertical limits:
  - Single broker: ~200 MB/s throughput
  - Beyond: add more brokers (horizontal)
  - Network is usually the bottleneck
```

### Flink Scaling

#### Parallelism Scaling
```
Current: 50 parallelism (matches Kafka partitions)
Scaling approach:
  - Increase parallelism = more subtasks
  - Each subtask handles subset of partitions
  - State is redistributed on rescale

Auto-scaling triggers:
  - Backpressure > 10% for 5 minutes
  - Consumer lag > 60 seconds
  - CPU utilization > 80%

Rescaling process:
  1. Trigger savepoint
  2. Cancel job
  3. Restart with new parallelism
  4. Restore from savepoint
  5. State redistributed automatically

Time to rescale: 30-60 seconds
```

#### TaskManager Scaling
```
Current: 25 TaskManagers, 4 slots each = 100 slots
Scaling:
  - Add TaskManagers to cluster
  - Flink scheduler assigns new slots
  - No job restart needed for reactive scaling (Flink 1.13+)

Memory per TaskManager:
  - Heap: 64 GB (managed memory for state)
  - Off-heap: 64 GB (RocksDB, network buffers)
  - Total: 128 GB per node

Vertical limit: 256 GB per node (diminishing returns beyond)
```

### Redis Scaling

#### Cluster Resharding
```
Current: 10 primaries, 16384 hash slots
Scaling to 20 primaries:
  1. Add 10 new nodes to cluster
  2. Rebalance slots: CLUSTER REBALANCE
  3. Slots migrate live (no downtime)
  4. Migration rate: ~1000 keys/sec per slot

Scaling triggers:
  - Memory utilization > 75%
  - Operations/sec > 80K per node
  - Network bandwidth > 70%
  - Latency p99 > 5ms
```

#### Read Scaling
```
Read replicas per primary: 2 (current) -> 4 (scaled)
Benefits:
  - Query load distributed across replicas
  - Geographic read replicas for latency
  - Failover capacity

Limitation:
  - Replication lag under heavy write load
  - Stale reads acceptable for top-K (1-2 seconds)
```

### ClickHouse Scaling

#### Shard Addition
```
Current: 5 shards, 2 replicas each = 10 nodes
Scaling to 10 shards:
  1. Add 10 new nodes (5 shards x 2 replicas)
  2. Update distributed table configuration
  3. Rebalance data: ALTER TABLE MOVE PARTITION
  4. New data automatically routes to new shards

Shard key: cityHash64(dimension, item_id)
  - Even distribution across shards
  - Same item always on same shard
  - Enables local aggregation
```

#### Query Scaling
```
Bottleneck: Complex analytical queries scanning large partitions
Solutions:
  - Add more replicas (read scaling)
  - Materialized views (pre-computation)
  - Query result caching (Redis, 60-second TTL)
  - Partition pruning (query only relevant partitions)
  - Sampling for exploratory queries
```

## Performance Optimization

### Batching

```
Kafka Producer Batching:
  - Batch size: 64 KB or 100ms (whichever first)
  - Reduces network round trips by 10x
  - Compression (LZ4): 3:1 ratio on batches
  - Throughput gain: 5x vs unbatched

Flink to Redis Batching:
  - Pipeline ZADD commands (100 per pipeline)
  - Reduces round trips: 100 commands in 1 RTT
  - Throughput: 200K ops/sec vs 20K unbatched

Flink to ClickHouse Batching:
  - Batch insert every 10 seconds
  - Batch size: 100K-1M rows
  - ClickHouse optimized for large inserts
  - Avoid small inserts (creates many parts)
```

### Pre-aggregation

```
Local Pre-aggregation (per Flink subtask):
  - Aggregate 1 second of events locally
  - Emit partial counts (not individual events)
  - Reduces downstream data by 100-1000x

Example:
  Input: 20K events/sec per subtask
  After 1-sec aggregation: ~5K unique items with counts
  Reduction: 4x fewer messages downstream

Hierarchical Aggregation:
  Tier 1 (local): 50 subtasks, 1-sec windows
  Tier 2 (partition): 10 aggregators, merge partials
  Tier 3 (global): 1 aggregator, final top-K
  Total reduction: 1000x from raw events to final output
```

### Compression

```
Kafka Messages:
  - LZ4 compression: 3:1 ratio, minimal CPU overhead
  - Batch-level compression (not per-message)
  - Saves 66% network bandwidth

Redis State:
  - Count-Min Sketch: store as compressed binary
  - Sorted sets: Redis handles internally
  - Streams: LZ4 compression on entries

ClickHouse Storage:
  - Column-level codecs: DoubleDelta for timestamps, T64 for integers
  - General compression: ZSTD level 3
  - Effective ratio: 10:1 for time-series data
  - 1 TB raw -> 100 GB on disk
```

## Bottleneck Analysis

### At 2x Scale (2M events/sec)

```
Component Analysis:
  Kafka: 300 MB/s ingestion -> OK (capacity: 2.4 GB/s with 12 brokers)
  Flink: 2M events/sec -> OK (increase parallelism to 100)
  Redis: 400K writes/sec -> BOTTLENECK (current: 300K capacity)
  ClickHouse: 1M inserts/sec -> OK (batched)

Action: Scale Redis from 10 to 15 primaries
Cost increase: ~$8,760/month
```

### At 5x Scale (5M events/sec)

```
Component Analysis:
  Kafka: 750 MB/s -> Need 20 brokers (from 12)
  Flink: 5M events/sec -> Need 60 TaskManagers (from 25)
  Redis: 1M writes/sec -> Need 30 primaries (from 10)
  ClickHouse: 2.5M inserts/sec -> Need 10 shards (from 5)
  Network: 3.75 GB/s -> Need 25 Gbps links

Bottleneck order:
  1. Flink compute (first to saturate)
  2. Redis write throughput
  3. Network bandwidth
  4. Kafka broker count

Total cost at 5x: ~$350K/month (2.8x cost for 5x scale)
```

### At 10x Scale (10M events/sec)

```
Component Analysis:
  Kafka: 1.5 GB/s -> 40 brokers, dedicated network
  Flink: 10M events/sec -> 120 TaskManagers
  Redis: 2M writes/sec -> 60 primaries (or switch to KeyDB)
  ClickHouse: 5M inserts/sec -> 20 shards
  Network: 7.5 GB/s -> 100 Gbps backbone

Architecture changes needed:
  - Multi-region deployment (single region network limits)
  - Sampling for non-critical dimensions (reduce 10x to 3x)
  - Tiered processing (hot dimensions real-time, cold batch)
  - Custom in-memory aggregation (bypass Redis for hot path)

Total cost at 10x: ~$800K/month
```

## Auto-scaling Policies

### Flink Auto-scaling

```yaml
autoscaling:
  metric: kafka_consumer_lag_seconds
  target: 30  # seconds
  min_parallelism: 50
  max_parallelism: 200
  scale_up:
    threshold: 60  # lag > 60 seconds
    cooldown: 300  # 5 minutes between scale-ups
    increment: 10  # add 10 parallelism
  scale_down:
    threshold: 10  # lag < 10 seconds for 15 min
    cooldown: 900  # 15 minutes between scale-downs
    decrement: 5
```

### Redis Auto-scaling

```yaml
autoscaling:
  metrics:
    - name: memory_utilization
      threshold_up: 75%
      threshold_down: 40%
    - name: operations_per_second
      threshold_up: 80000
      threshold_down: 20000
  actions:
    scale_up:
      type: add_shard
      cooldown: 600  # 10 minutes
    scale_down:
      type: remove_shard
      cooldown: 3600  # 1 hour (conservative)
```

### API Server Auto-scaling

```yaml
autoscaling:
  metric: request_latency_p95
  target: 50ms
  min_instances: 10
  max_instances: 100
  scale_up:
    cpu_threshold: 70%
    latency_threshold: 100ms
    cooldown: 120
  scale_down:
    cpu_threshold: 30%
    cooldown: 300
```

## Hot Partition Handling

### Problem: Zipf Distribution

```
In top-K systems, data follows Zipf's law:
  - Top 1% of items receive 50% of events
  - Top 10% receive 80% of events
  - Single viral item can receive 10% of all traffic

Impact:
  - Kafka partition with hot item: 10x more traffic
  - Flink subtask processing hot item: CPU saturated
  - Redis key hotspot: single shard overloaded
```

### Mitigation Strategies

```
1. Salted Partitioning:
   Key = hash(dimension + item_id + random(0,3)) % partitions
   - Spreads hot item across 4 partitions
   - Requires merge step at aggregation layer
   - Trade-off: more network, less skew

2. Dedicated Hot-Item Processing:
   - Maintain list of known hot items (top-100)
   - Route hot items to dedicated processing pipeline
   - Separate Redis cluster for hot items
   - More resources allocated to hot path

3. Local Pre-aggregation:
   - Aggregate locally for 1 second before emitting
   - Hot item: 100K events -> 1 count update
   - Eliminates downstream hotspot
   - Trade-off: 1-second additional latency

4. Adaptive Partitioning:
   - Monitor partition load in real-time
   - Dynamically split hot partitions
   - Merge cold partitions
   - Complex but optimal
```

## Multi-Region Deployment

### Architecture

```
Region 1 (US-East): Primary
  - Full processing pipeline
  - Authoritative top-K results
  - All write traffic from US users

Region 2 (EU-West): Secondary
  - Full processing pipeline
  - Authoritative for EU data
  - GDPR-compliant (EU data stays in EU)

Region 3 (AP-Southeast): Read Replica
  - Cached results from primary
  - Local ingestion, forwarded to primary
  - Low-latency reads for APAC users

Cross-region sync:
  - Kafka MirrorMaker 2: event replication
  - Redis CRDT: conflict-free top-K merge
  - ClickHouse: async replication
```

### Global Top-K Merge

```
Challenge: Compute global top-K from regional results
Approach:
  1. Each region computes local top-K (K * 10 items)
  2. Global coordinator merges regional results
  3. Final global top-K = merge of all regional top-K
  4. Merge frequency: every 5 seconds

Accuracy:
  - If true top-K item is in regional top-K*10: guaranteed correct
  - For K=100, track top-1000 per region
  - Accuracy > 99% for global top-100
```

## Capacity Planning Methodology

### Step 1: Baseline Measurement

```
Measure current system:
  - Events/sec (average, p95, p99, max)
  - Query latency (p50, p95, p99)
  - Resource utilization (CPU, memory, disk, network)
  - Error rates and timeouts
  - Cost per event processed
```

### Step 2: Growth Modeling

```
Inputs:
  - Historical growth rate (last 12 months)
  - Planned product launches (step-function growth)
  - Seasonal patterns (holiday peaks)
  - New dimensions/use cases planned

Model:
  projected_load = current_load * (1 + growth_rate)^months
  peak_load = projected_load * peak_multiplier * safety_margin
  
  Where:
    growth_rate = 0.04 (4% monthly = 60% annual)
    peak_multiplier = 5 (major events)
    safety_margin = 1.3 (30% headroom)
```

### Step 3: Resource Mapping

```
For each component, map load to resources:
  Kafka: events/sec -> brokers needed
  Flink: events/sec -> TaskManagers needed
  Redis: ops/sec + memory -> nodes needed
  ClickHouse: query/sec + storage -> nodes needed
  Network: bandwidth -> link capacity needed

Include:
  - Failure tolerance (N+2 for critical components)
  - Maintenance windows (rolling upgrades)
  - Burst capacity (auto-scaling headroom)
```

## Cost Optimization at Scale

### Spot/Preemptible Instances

```
Flink TaskManagers:
  - Stateless processing (state in S3 checkpoints)
  - Spot instances: 60-70% cost savings
  - Graceful handling of spot interruptions
  - Checkpoint before termination (2-minute warning)
  - Recovery: restore from checkpoint on new instance

Savings: $30,660/month -> $10,731/month (65% savings)
```

### Reserved Capacity

```
Always-on components (Redis, Kafka, ClickHouse):
  - 1-year reserved: 30% savings
  - 3-year reserved: 50% savings
  - Applies to baseline capacity (not burst)

Savings on $60K/month baseline: $18K-30K/month
```

### Tiered Processing

```
Not all dimensions need real-time processing:
  Hot dimensions (top 10): Real-time (Flink + Redis)
  Warm dimensions (next 40): Near-real-time (5-min batch)
  Cold dimensions (remaining): Hourly batch (ClickHouse only)

Cost impact:
  - Hot: $2,000/dimension/month
  - Warm: $200/dimension/month
  - Cold: $50/dimension/month
  
  100 dimensions all hot: $200K/month
  10 hot + 40 warm + 50 cold: $30,500/month (85% savings)
```

## Monitoring for Scaling Decisions

### Key Metrics Dashboard

```
Ingestion Health:
  - Events/sec (current vs capacity)
  - Kafka consumer lag (seconds behind)
  - Flink backpressure (% of time)
  - Error rate (failed events / total)

Processing Health:
  - Top-K update latency (event to Redis)
  - Checkpoint duration (seconds)
  - State size (GB, growth rate)
  - GC pauses (frequency, duration)

Serving Health:
  - Query latency (p50, p95, p99)
  - Cache hit rate (%)
  - Redis memory utilization (%)
  - Active WebSocket connections

Cost Efficiency:
  - Cost per billion events
  - Cost per million queries
  - Resource utilization efficiency
  - Waste (over-provisioned resources)
```

### Alerting Thresholds

```yaml
alerts:
  - name: high_consumer_lag
    condition: kafka_lag > 120 seconds
    severity: warning
    action: page on-call, consider scaling

  - name: critical_consumer_lag
    condition: kafka_lag > 300 seconds
    severity: critical
    action: auto-scale Flink, page on-call

  - name: redis_memory_high
    condition: redis_memory_pct > 80%
    severity: warning
    action: plan shard addition

  - name: query_latency_degraded
    condition: query_p95 > 200ms for 5 min
    severity: warning
    action: check ClickHouse, add API replicas

  - name: flink_checkpoint_failing
    condition: checkpoint_failures > 3 consecutive
    severity: critical
    action: investigate state backend, page on-call
```

## Load Testing Approach

### Synthetic Load Generation

```
Tool: Custom load generator (Go-based for high throughput)

Test scenarios:
  1. Steady state: 1M events/sec for 1 hour
  2. Ramp up: 0 -> 5M events/sec over 10 minutes
  3. Burst: 10M events/sec for 5 minutes
  4. Hot item: Single item receives 50% of traffic
  5. Recovery: Kill Flink job, measure recovery time
  6. Failover: Kill Redis primary, measure impact

Metrics to capture:
  - End-to-end latency (event to queryable)
  - Query latency under load
  - Error rates during scaling events
  - Resource utilization at each tier
  - Cost per event at different scales
```

### Chaos Engineering

```
Experiments:
  1. Kill random Flink TaskManager -> verify recovery
  2. Network partition between Flink and Redis -> verify degradation
  3. ClickHouse node failure -> verify query routing
  4. Kafka broker failure -> verify replication
  5. Full Redis cluster restart -> verify Kafka replay recovery
  6. Inject 10x traffic spike -> verify auto-scaling

Success criteria:
  - No data loss (events eventually processed)
  - Query latency < 500ms during failures
  - Recovery time < 5 minutes
  - No manual intervention required
```

This scaling strategy ensures the top-K analysis system can grow from 1M to 10M+ events/sec while maintaining latency SLAs and optimizing costs.
