# Top-K Analysis System - Variations and Follow-ups

## Detailed Variations

### 1. Trending Detection System (Velocity-Based)

**Core difference from Top-K**: Trending measures rate of change, not absolute count. An item with 1000 views that got 900 in the last hour is "trending" while an item with 10,000 views that gets 100/hour is not.

**Architecture**:
```
Events -> Kafka -> Flink (dual window) -> Scoring -> Redis -> API
                      |                      |
                 Current Window        Historical Baseline
                  (last 1 hour)         (last 7 days avg)

Trending Score = (current_rate - baseline_rate) / baseline_rate
               = (900/hr - 100/hr) / 100/hr = 8.0 (strongly trending)
```

**Key components**:
- **Dual-window processing**: Maintain both short-term (1hr) and long-term (7d) counts
- **Z-score normalization**: Detect statistical anomalies vs normal variance
- **Velocity calculation**: First derivative of count over time
- **Acceleration detection**: Second derivative to catch "about to trend" items

**Scoring formula**:
```python
def trending_score(item):
    current_rate = counts_last_hour[item] / 1  # events per hour
    baseline_rate = counts_last_7d[item] / (7 * 24)  # avg events per hour
    std_dev = historical_std_dev[item]
    
    if baseline_rate == 0:
        return current_rate * novelty_boost  # New item bonus
    
    z_score = (current_rate - baseline_rate) / max(std_dev, 1)
    velocity = current_rate / baseline_rate
    
    # Combine signals
    return z_score * log(current_rate) * velocity_weight(velocity)
```

**Challenges unique to trending**:
- Cold start: New items have no baseline (use category average)
- Periodic patterns: Monday morning spikes aren't "trending" (seasonal decomposition)
- Flash-in-the-pan vs sustained: Require minimum duration before declaring "trending"

### 2. Personalized Top-K (Per-User Recommendations)

**Core difference**: Instead of global top-K, compute top-K relevant to each user based on their history and preferences.

**Architecture**:
```
                    User Profile Store
                          |
Events -> Kafka -> Flink -+-> Per-Segment Top-K -> Redis
                          |
                    Collaborative Filtering Model
                          |
Query: GET /top-k?user=123
  -> Fetch user segments [tech, gaming, US-west]
  -> Blend segment top-K lists with personalization weights
  -> Re-rank with user preference model
  -> Return personalized top-K
```

**Personalization strategies**:

1. **Segment-based** (simple, scalable):
```
# Pre-compute top-K per segment
segments: [age_group, location, interest_category]
total_segments: 50 age x 200 geo x 100 interest = 1M combinations
storage: 1M x 100 items x 50 bytes = 5 GB in Redis

# Query: intersect user's segments, weighted blend
user_segments = get_segments(user_id)  # [25-34, US-West, Technology]
results = weighted_merge([
    (0.5, topk["Technology"]),
    (0.3, topk["US-West"]),
    (0.2, topk["25-34"])
])
```

2. **Collaborative filtering** (accurate, expensive):
```
# User-item interaction matrix factorization
# Find similar users, recommend their top items
similar_users = find_nearest_neighbors(user_embedding, k=50)
candidate_items = union(top_items[u] for u in similar_users)
scores = dot_product(user_embedding, item_embeddings[candidate_items])
return top_k(scores, k=100)
```

3. **Hybrid approach** (recommended):
```
# Global top-K as base (70% weight)
# Segment top-K for relevance (20% weight)  
# Personal history for diversity (10% weight)
final_score = 0.7 * global_rank + 0.2 * segment_rank + 0.1 * personal_affinity
```

**Challenges**:
- Cold start for new users (use demographic defaults)
- Filter bubbles (inject diversity with epsilon-greedy exploration)
- Privacy (can't store raw user history, use embeddings)
- Scale: Can't compute per-user in real-time for 100M users (use segments)

### 3. Multi-Dimensional Top-K (OLAP Cube Approach)

**Core difference**: Support top-K queries across arbitrary dimension combinations (e.g., "top products in Electronics category in California for users aged 25-34").

**Architecture**:
```
Events -> Kafka -> Flink -> ClickHouse (OLAP) -> Query Engine -> API
                              |
                    Materialized Views for common combinations
                              |
                    Pre-aggregated cubes for fast queries

Query: SELECT item, count(*) as cnt
       FROM events
       WHERE category = 'Electronics'
         AND state = 'CA'
         AND age_group = '25-34'
         AND timestamp > now() - interval 1 hour
       GROUP BY item
       ORDER BY cnt DESC
       LIMIT 100
```

**OLAP cube design**:
```
Dimensions:
- Time: minute, hour, day, week, month
- Geography: country, state, city
- Category: L1, L2, L3 (3 levels)
- User segment: age, gender, subscription_tier
- Platform: web, ios, android

Total dimension combinations: 5 x 4 x 3 x 3 x 3 = 540 possible cubes
Pre-materialized: Top 20 most-queried combinations
On-demand: Remaining combinations computed at query time
```

**Storage strategy**:
```
# Pre-aggregated cubes in ClickHouse
CREATE MATERIALIZED VIEW top_k_by_category_geo
ENGINE = AggregatingMergeTree()
PARTITION BY toYYYYMM(event_time)
ORDER BY (category_l1, country, event_hour)
AS SELECT
    category_l1,
    country,
    toStartOfHour(event_time) as event_hour,
    item_id,
    countState() as view_count
FROM events
GROUP BY category_l1, country, event_hour, item_id;
```

**Challenges**:
- Cube explosion: N dimensions with M values each = M^N cells
- Sparse cubes: Most combinations have too few events for meaningful top-K
- Query latency: Ad-hoc dimension combinations can't be pre-computed
- Solution: Approximate with sampling for rare combinations, exact for popular ones

### 4. Real-Time Gaming Leaderboards

**Core difference**: Need exact rankings, support rank queries ("what's my rank?"), and handle ties. Updates must be visible within 1 second.

**Architecture**:
```
Game Events -> Kafka -> Score Processor -> Redis Sorted Sets -> API
                              |
                    Score validation (anti-cheat)
                              |
                    Achievement triggers

Redis data model:
- ZADD leaderboard:global {score} {player_id}
- ZADD leaderboard:weekly:{week} {score} {player_id}
- ZADD leaderboard:friends:{user_id} {score} {friend_id}
```

**Key operations and complexity**:
```
# Update score: O(log N)
ZADD leaderboard:global 15000 player_123

# Get top-K: O(log N + K)
ZREVRANGE leaderboard:global 0 99 WITHSCORES

# Get player rank: O(log N)
ZREVRANK leaderboard:global player_123

# Get nearby players (rank +/- 5): O(log N + 10)
rank = ZREVRANK leaderboard:global player_123
ZREVRANGE leaderboard:global (rank-5) (rank+5) WITHSCORES
```

**Scaling for 100M players**:
```
Problem: Single Redis sorted set with 100M members = ~10 GB
Solution: Tiered leaderboard

Tier 1 (Top 10,000): Single Redis sorted set, exact ranks
Tier 2 (10K-1M): Sharded by score range, approximate ranks
Tier 3 (1M+): Bucket-based (score ranges), estimated percentile

# Rank estimation for Tier 3:
estimated_rank = bucket_start_rank + position_in_bucket
accuracy: +/- 100 ranks (acceptable for non-competitive players)
```

**Anti-cheat considerations**:
- Score validation: Server-authoritative scoring, reject impossible scores
- Rate limiting: Max score increase per time period
- Statistical detection: Flag scores > 3 standard deviations from player's history
- Replay verification: Store game replay data, verify top scores

### 5. Distributed Top-K with Privacy (Differential Privacy)

**Core difference**: Compute top-K while guaranteeing that no individual user's contribution can be inferred from the output.

**Architecture**:
```
User Events -> Local DP Noise -> Aggregator -> Noisy Top-K -> API
                  |
          (epsilon-differential privacy per user)

# Each user's contribution is bounded and noised
# Aggregated result is differentially private
```

**Differential privacy implementation**:
```python
def private_top_k(counts, epsilon, k):
    """
    Exponential mechanism for top-K selection.
    epsilon: privacy budget (lower = more private, less accurate)
    """
    sensitivity = 1  # Each user contributes at most 1 count
    
    # Add Laplace noise to each count
    noisy_counts = {}
    for item, count in counts.items():
        noise = np.random.laplace(0, sensitivity / epsilon)
        noisy_counts[item] = count + noise
    
    # Select top-K from noisy counts
    top_k = sorted(noisy_counts.items(), key=lambda x: -x[1])[:k]
    
    # Report noisy counts (not true counts)
    return [(item, noisy_count) for item, noisy_count in top_k]

# Privacy guarantee:
# For epsilon=1.0: Adding/removing any single user changes
# output probability by at most e^1 = 2.7x
```

**Accuracy vs privacy tradeoff**:

| Epsilon | Privacy Level | Top-10 Accuracy | Top-100 Accuracy |
|---------|--------------|-----------------|------------------|
| 0.1 | Very high privacy | 60% | 40% |
| 0.5 | High privacy | 80% | 65% |
| 1.0 | Moderate privacy | 90% | 80% |
| 5.0 | Low privacy | 98% | 95% |
| infinity | No privacy | 100% | 100% |

**Practical considerations**:
- Privacy budget composition: Each query consumes epsilon; total budget is finite
- Minimum threshold: Don't report items with count < threshold (prevents rare item identification)
- Aggregation period: Longer windows = more data = better accuracy at same privacy level

### 6. Top-K with Fairness Constraints (Diversity in Results)

**Core difference**: Ensure top-K results represent diverse categories/sources, not just highest counts. Prevents monopolization by a single source.

**Architecture**:
```
Raw Top-K -> Fairness Re-ranker -> Diverse Top-K -> API
                  |
          Fairness constraints:
          - Max 3 items per category
          - Min 2 categories represented
          - Geographic diversity requirement
```

**Re-ranking algorithm**:
```python
def fair_top_k(candidates, k, constraints):
    """
    MMR-style (Maximal Marginal Relevance) diversification.
    """
    selected = []
    remaining = list(candidates)
    
    while len(selected) < k and remaining:
        best_item = None
        best_score = -inf
        
        for item in remaining:
            if violates_constraints(selected + [item], constraints):
                continue
            
            relevance = item.count / max_count  # Normalized popularity
            diversity = min_distance(item, selected)  # Category distance
            
            # Lambda controls relevance vs diversity tradeoff
            score = lambda_ * relevance + (1 - lambda_) * diversity
            
            if score > best_score:
                best_score = score
                best_item = item
        
        if best_item:
            selected.append(best_item)
            remaining.remove(best_item)
        else:
            break  # No valid items remaining
    
    return selected
```

**Use cases**:
- News aggregation: Prevent single-source domination
- App store rankings: Ensure indie developers get visibility
- Search suggestions: Diverse query completions across topics
- Content moderation: Prevent harmful content from dominating trending

## Follow-up Questions with Detailed Answers

### How to handle high cardinality (billions of unique items)?

When the number of unique items reaches billions (e.g., unique URLs, unique search queries, unique product combinations), traditional exact counting becomes infeasible. A HashMap storing 1 billion entries with 8-byte keys and 8-byte counts requires 16 GB of RAM per counting node, and this grows linearly with cardinality.

The solution is a multi-tier approach. First, use Count-Min Sketch for frequency estimation -- it uses fixed memory (e.g., 2 MB) regardless of cardinality. Second, maintain a Space-Saving data structure of size 10*K to track candidate top-K items. The CMS tells you approximate counts; Space-Saving tells you which items are likely in the top-K. Third, for items that enter the Space-Saving set, promote them to exact counting in a smaller HashMap (only tracking ~1000 items exactly at any time).

For the long tail (items with count < threshold), apply aggressive filtering. Use a Bloom filter to detect "first occurrence" items and only start counting after an item appears N times. This eliminates 90%+ of unique items from the counting pipeline since most items in a Zipf distribution appear only once or twice.

### How to detect manipulation/gaming of rankings?

Manipulation detection requires multiple signals analyzed together. Single-signal detection (e.g., just rate limiting) is easily circumvented by sophisticated attackers who distribute their activity across time and accounts.

Implement a layered defense. Layer 1: Rate limiting and unique-user counting using HyperLogLog -- if an item's count is high but unique user count is low, it's likely bot-driven. Layer 2: Behavioral analysis -- legitimate engagement follows patterns (session duration, navigation path, time-of-day distribution). Bot traffic often shows uniform timing, no session context, and geographic clustering. Layer 3: Statistical anomaly detection -- compare an item's growth curve against similar items. Legitimate viral content follows a characteristic S-curve; manipulated content shows step-function jumps. Layer 4: Network analysis -- identify coordinated accounts using shared IPs, device fingerprints, or behavioral similarity.

When manipulation is detected, don't simply remove the item (this reveals your detection to attackers). Instead, apply a "shadow penalty" that reduces the item's effective count without visible feedback. Log all suspected manipulation for offline analysis and model improvement. Consider implementing a "confidence score" alongside counts -- items with high counts but low confidence are flagged for human review before appearing in public top-K results.

### How to merge top-K from multiple data centers?

Cross-datacenter top-K merging is fundamentally a distributed aggregation problem with the constraint that you can't ship all raw data between regions (bandwidth cost and latency).

The naive approach -- each region sends its local top-K to a central merger -- has a critical flaw: an item ranked #101 in three regions might be global #1, but it never appears in any region's top-100 list. The solution is to over-fetch: each region sends top-K*M items (where M is the number of regions) to ensure global top-K items are captured. With K=100 and M=5 regions, each region sends 500 items -- still very manageable.

For Count-Min Sketch, merging is trivial: element-wise addition of the sketch matrices. Each region periodically (every 30 seconds) sends its CMS delta (changes since last sync) to other regions. The merged CMS gives global frequency estimates. For the actual top-K set, use a gossip protocol: each region broadcasts its local top-500 with counts every 30 seconds. A global merger process combines these lists, queries the merged CMS for global counts, and produces the authoritative global top-K. Conflict resolution uses "sum of regional counts" as the ground truth. This approach adds 30-60 seconds of latency to global results while keeping regional results immediate.

### How to handle schema evolution in events?

Event schema evolution is inevitable as the product grows. New dimensions get added, existing fields change type, and deprecated fields need removal -- all while the streaming pipeline runs continuously.

Implement schema evolution using Apache Avro with a Schema Registry (Confluent Schema Registry or AWS Glue). All events are serialized with a schema ID header, allowing the consumer to deserialize any version. Define compatibility rules: BACKWARD (new schema can read old data) for consumers, FORWARD (old schema can read new data) for producers. This allows rolling deployments without downtime.

For the counting pipeline specifically, handle schema changes gracefully. When a new dimension is added, the Flink job detects the new field and creates a new counting operator for it -- existing windows continue unaffected. When a field is renamed, maintain a mapping table (old_name -> new_name) in the schema registry metadata. When a field is removed, stop counting it but retain historical data in ClickHouse for backward-compatible queries. Use a "schema version" field in your ClickHouse tables to enable version-aware queries. Test schema changes in a shadow pipeline (consuming the same Kafka topic) before deploying to production.

### How to provide exactly-once counting?

Exactly-once semantics in a distributed streaming system requires coordination between the source (Kafka), processor (Flink), and sink (Redis/ClickHouse). The challenge is that any component can fail at any point, potentially causing duplicates or data loss.

Flink provides exactly-once through its checkpoint mechanism: it periodically snapshots all operator state and Kafka consumer offsets atomically. On failure, it restores from the last checkpoint and replays from the saved Kafka offsets. This gives exactly-once within Flink. For the sink, use Flink's two-phase commit protocol with transactional sinks. For Redis, implement idempotent writes: instead of INCREMENT operations (which aren't idempotent), use SET-IF-GREATER or versioned writes where each update carries a sequence number. For ClickHouse, use ReplicatedMergeTree with deduplication based on a unique insert ID.

However, for top-K specifically, consider whether exactly-once is worth the cost. The CMS already introduces approximation error of epsilon*N. If epsilon=0.001 and N=1M events/window, the error bound is 1000 counts. A few duplicate counts (from at-least-once) add maybe 10-100 extra counts -- well within the existing error bound. Recommendation: Use at-least-once for the streaming path (simpler, faster, cheaper) and rely on the hourly batch reconciliation for exact correction.

### How to support ad-hoc top-K queries on historical data?

Ad-hoc queries like "what were the top-10 search terms in France last Tuesday between 2-4 PM for mobile users?" can't be pre-computed because the dimension combinations are infinite.

Store raw events in ClickHouse with a well-designed schema optimized for this access pattern. Partition by date, order by (dimension1, dimension2, timestamp) for the most common query patterns. Use ClickHouse's columnar storage and vectorized execution to scan billions of rows in seconds. For a typical query scanning 1 hour of data (360M events), ClickHouse can return top-K in 2-5 seconds using parallel execution across shards.

For faster ad-hoc queries, maintain pre-aggregated rollups at multiple granularities: per-minute counts by (item, dimension1, dimension2). This reduces the scan from 360M raw events to 60 x unique_items aggregated rows. With materialized views in ClickHouse, these rollups are maintained automatically as data arrives. For extremely common dimension combinations, create dedicated materialized views that maintain running top-K -- these serve in milliseconds. The tradeoff is storage: each materialized view adds 10-20% storage overhead, so limit pre-materialization to the top 20 most-queried combinations (identified from query logs).

## Edge Cases with Detailed Solutions

### Sudden Viral Spikes

**Problem**: A single item goes from 0 to 1M events/sec in minutes (breaking news, viral meme, celebrity tweet).

**Solution**:
```
1. Detection: Monitor per-item rate. Alert if any item exceeds 10x its 
   historical average within 5 minutes.

2. Hot-key mitigation: Automatically split the hot key across 16 sub-partitions.
   Each Flink operator counts locally, merge every second.

3. Sampling: If item rate > 100K/sec, switch to 10% sampling for that item.
   Multiply by 10 for display. Accuracy: +/-3% at this volume.

4. Circuit breaker: If single item consumes >50% of cluster resources,
   cap its counting rate and log overflow for batch reconciliation.

5. Auto-scaling: Trigger immediate scale-up of Flink TaskManagers.
   Target: new capacity online within 90 seconds.
```

### Count Overflow and Numeric Limits

**Problem**: A popular item accumulates billions of counts, exceeding 32-bit integer limits.

**Solution**:
```
- Use 64-bit integers for all counters (max: 9.2 x 10^18)
- For CMS: Use 32-bit counters per cell (max 4.2B per cell)
  - If any cell approaches overflow, halve all counters (divide by 2)
  - This maintains relative ordering while preventing overflow
- For Redis ZINCRBY: Redis uses double-precision float (53-bit integer precision)
  - Safe up to 9 x 10^15 without precision loss
  - For higher counts, use string-encoded big integers
- Monitor: Alert when any counter exceeds 2^31 (50% of 32-bit range)
```

### Time Zone and Daylight Saving Transitions

**Problem**: "Top-K today" means different things in different time zones. DST transitions create 23-hour or 25-hour days.

**Solution**:
```
- Store all events in UTC internally
- Compute windows in UTC
- Apply timezone conversion only at the API/display layer
- For "daily" top-K: Compute per-UTC-hour, aggregate at query time
  based on user's timezone
- DST handling: Use IANA timezone database, compute day boundaries
  correctly (a "day" in US/Eastern on spring-forward is 23 hours)
- Cache invalidation: Daily top-K cache keys include timezone offset
  Key: "topk:daily:2024-03-10:America/New_York" (23-hour day)
```

### Tie Breaking at Rank Boundaries

**Problem**: Items at positions K and K+1 have identical counts. Which one makes the top-K?

**Solution**:
```
Primary sort: Count (descending)
Secondary sort: First-seen timestamp (earlier = higher rank)
Tertiary sort: Item ID (lexicographic, for determinism)

# This ensures:
# 1. Stable rankings (same input always produces same output)
# 2. Incumbency advantage (existing top-K items stay unless clearly displaced)
# 3. Deterministic across distributed nodes (same sort on all replicas)

# Implementation in Redis:
# Score = count * 1_000_000_000 + (MAX_TIMESTAMP - first_seen_timestamp)
# This encodes both count and timestamp in a single score value
```

### Backfill After Extended Outage

**Problem**: The streaming pipeline was down for 2 hours. How to backfill the gap without disrupting current processing?

**Solution**:
```
1. Kafka retention ensures no data loss (72-hour retention)
2. Deploy a separate "backfill" Flink job reading from the gap period
3. Backfill job writes to a separate Redis namespace ("topk:backfill:*")
4. Merge service combines backfill results with live results
5. Once backfill catches up, atomically swap namespaces
6. Delete backfill namespace

# Key: Never mix backfill processing with live processing
# Reason: Backfill processes old data fast (no waiting), which would
# distort windowed counts if mixed with real-time data
```

These variations and follow-ups demonstrate the breadth of top-K analysis applications and the depth of engineering challenges involved in building production systems.
