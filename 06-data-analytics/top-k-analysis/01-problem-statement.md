# Top-K Analysis System - Problem Statement

## Overview

Design a system that identifies the most popular items (top-K) in real-time from a high-volume stream of events. The system must process billions of events per day, maintain multiple time windows simultaneously, support multiple ranking dimensions, and serve results with sub-100ms latency. Examples include trending topics on Twitter, most viewed videos on YouTube, top search queries on Google, best-selling products on Amazon, and gaming leaderboards.

The core challenge is maintaining accurate rankings over massive, continuously arriving data streams while using bounded memory and providing low-latency query responses.

## Functional Requirements

### Real-time Top-K

- **Streaming Top-K Computation**: Continuously compute the top K items from an unbounded event stream
- **Configurable K Values**: Support K from 10 to 10,000 depending on use case
- **Sub-second Updates**: Reflect new events in top-K results within 1 second
- **Approximate Counting**: Use probabilistic data structures (Count-Min Sketch, Space-Saving) for memory-efficient counting
- **Exact Counting for Small K**: Provide exact counts when K < 100 and cardinality is manageable
- **Multi-dimensional Ranking**: Rank by count, velocity (rate of change), weighted score, or custom metrics

### Historical Analysis

- **Time-series Top-K**: Query top-K at any historical point in time
- **Snapshot Storage**: Persist top-K snapshots at configurable intervals (every minute, hour, day)
- **Comparative Analysis**: Compare top-K lists across different time periods
- **Aggregation Queries**: Aggregate top-K across multiple windows (e.g., top items this week vs last week)
- **Drill-down**: From top-K summary to detailed event-level data
- **Export**: Export historical top-K data for offline analysis

### Trending Detection

- **Velocity-based Trending**: Detect items with rapidly increasing frequency
- **Anomaly Detection**: Identify items that deviate significantly from their baseline
- **Burst Detection**: Detect sudden spikes in item frequency
- **Decay Functions**: Apply time-decay to favor recent activity over historical
- **Trend Duration**: Track how long an item has been trending
- **Category-aware Trending**: Detect trends within specific categories or segments

### Alerting

- **Threshold Alerts**: Notify when an item enters or exits top-K
- **Velocity Alerts**: Notify when an item's growth rate exceeds threshold
- **Anomaly Alerts**: Notify on unusual patterns (sudden drops, unexpected entries)
- **Custom Alert Rules**: User-defined conditions combining multiple signals
- **Alert Channels**: Support webhook, email, Slack, PagerDuty integrations
- **Alert Suppression**: Deduplicate and suppress noisy alerts

## Use Cases

### Twitter Trending Topics

- Track hashtag frequency across 500K+ tweets/second
- Compute trending topics per country, city, and globally
- Detect emerging trends within 2-5 minutes of onset
- Apply personalization based on user interests
- Filter out spam and manipulation attempts

### YouTube Most Viewed

- Track video view counts across 500K+ views/second
- Maintain leaderboards per category (Music, Gaming, News)
- Compute "trending" based on view velocity, not just total views
- Handle viral videos that spike from 0 to millions in hours
- Regional trending (different trends per country)

### Google Trending Searches

- Process billions of search queries per day
- Detect breakout searches (unusual volume increase)
- Categorize trends (Entertainment, Sports, News, Technology)
- Real-time updates every 5 minutes
- Filter out evergreen queries (weather, news) from trending

### E-commerce Best Sellers

- Track product sales velocity across millions of SKUs
- Compute best sellers per category, sub-category, and overall
- Factor in revenue, units sold, and conversion rate
- Handle seasonal spikes (Black Friday, Prime Day)
- Update hourly for merchandising decisions

### Gaming Leaderboards

- Maintain real-time player rankings across millions of players
- Support multiple leaderboard types (daily, weekly, all-time)
- Handle score updates at 100K+ events/second
- Provide rank queries ("What's my rank?") in O(log N)
- Support tied scores with secondary sort criteria

### Content Recommendation

- Track most-engaged content (likes, shares, comments, time spent)
- Compute "hot" content using weighted engagement scores
- Segment by content type, topic, and audience
- Feed into recommendation engines as popularity signal
- Decay older content to surface fresh material

## Non-Functional Requirements

### Latency Targets

| Operation | Target | Percentile |
|-----------|--------|------------|
| Event ingestion | <10ms | p99 |
| Top-K query (real-time) | <50ms | p95 |
| Top-K query (real-time) | <100ms | p99 |
| Historical top-K query | <200ms | p95 |
| Trending detection | <5 seconds | p95 |
| Alert delivery | <30 seconds | p95 |

### Throughput

- **Ingestion**: 1 million events/second sustained, 5 million peak
- **Queries**: 50,000 top-K queries/second
- **Concurrent Windows**: 50+ active time windows
- **Concurrent Dimensions**: 100+ ranking dimensions
- **Alert Evaluation**: 10,000 alert rules evaluated per second

### Accuracy Guarantees

- **Top-10 Accuracy**: >99% (items in true top-10 appear in computed top-10)
- **Top-100 Accuracy**: >95%
- **Top-1000 Accuracy**: >90%
- **Count Error Bound**: Within 0.1% of true count for top items
- **Ranking Stability**: No spurious rank changes due to approximation errors
- **Trending Precision**: >90% precision (detected trends are real trends)
- **Trending Recall**: >80% recall (real trends are detected)

### Memory Constraints

- **Per-dimension Memory**: <100 MB for Count-Min Sketch
- **Per-window Memory**: <10 MB for Space-Saving structure
- **Total Working Memory**: <50 GB across all dimensions and windows
- **State Checkpointing**: <5 minutes for full state snapshot
- **Recovery Time**: <30 seconds to restore from checkpoint

## Scale Estimates

### Event Volume

```
Average Events/Second:     1,000,000
Peak Events/Second:        5,000,000 (5x during major events)
Daily Events:              86.4 billion
Monthly Events:            2.6 trillion
Event Size (avg):          150 bytes (item_id, timestamp, dimension, metadata)
Daily Raw Data:            12.96 TB
Monthly Raw Data:          388.8 TB
Compressed (5:1):          77.76 TB/month
```

### Unique Item Cardinality

```
Unique URLs:               10 billion (over lifetime)
Unique Hashtags:           500 million
Unique Products:           100 million
Unique Search Queries:     5 billion
Daily Active Items:        100 million (items seen at least once today)
Items in Top-K:            100-10,000 per list
```

### Storage Requirements

```
Real-time State (Redis):   50 GB
  - Sorted sets:           20 GB
  - Count-Min Sketches:    20 GB
  - Metadata:              10 GB

Historical Storage:        500 TB/year
  - Raw events (sampled):  200 TB/year
  - Aggregated counts:     100 TB/year
  - Top-K snapshots:       50 TB/year
  - Indexes:               150 TB/year

Cold Storage (S3):         2 PB (3-year retention)
```

### Bandwidth

```
Ingestion Bandwidth:       150 MB/s average, 750 MB/s peak
Query Response Bandwidth:  5 MB/s (50K queries × 100 bytes avg response)
Internal Replication:      450 MB/s (3x replication factor)
Cross-DC Sync:             50 MB/s
Total Network:             ~1.5 GB/s peak
```

## Edge Cases

### Hot Items (Zipf Distribution)

- **Problem**: A tiny fraction of items receive disproportionate traffic (power law)
- **Impact**: Top-1 item may have 100x the count of item #100
- **Challenge**: Counter overflow, memory hotspots, partition skew
- **Mitigation**: Separate tracking for known hot items, counter sharding

### Cold Start

- **Problem**: New items have no history, making trending detection unreliable
- **Impact**: Cannot distinguish "new and popular" from "new and normal"
- **Challenge**: Setting appropriate baselines for new items
- **Mitigation**: Category-based baselines, minimum observation period before trending

### Time Zone Handling

- **Problem**: "Today's top-K" means different things in different time zones
- **Impact**: Users in different regions see inconsistent results
- **Challenge**: Maintaining per-timezone windows multiplies state
- **Mitigation**: UTC-based windows with timezone-aware presentation layer

### Data Skew

- **Problem**: Certain dimensions have extreme cardinality differences
- **Impact**: Partition imbalance, some workers overloaded
- **Challenge**: Hash-based partitioning doesn't help with skewed keys
- **Mitigation**: Key-aware partitioning, local pre-aggregation, adaptive load balancing

### Late-arriving Events

- **Problem**: Events arrive after their time window has closed
- **Impact**: Top-K results may be inaccurate for recent windows
- **Challenge**: Balancing accuracy with latency
- **Mitigation**: Watermarking, allowed lateness configuration, result retraction

### Counter Overflow

- **Problem**: Extremely popular items exceed counter capacity
- **Impact**: Incorrect counts, ranking errors
- **Challenge**: 64-bit counters overflow at ~9.2 × 10^18
- **Mitigation**: Periodic counter reset with snapshot, hierarchical counters

### Manipulation and Spam

- **Problem**: Bad actors artificially inflate item counts
- **Impact**: Fake trends, polluted top-K results
- **Challenge**: Distinguishing organic from artificial traffic
- **Mitigation**: Rate limiting per source, anomaly detection, unique-user counting

## Success Metrics

### Accuracy Metrics

- **Precision@K**: Fraction of returned top-K items that are truly in top-K
- **Recall@K**: Fraction of true top-K items that appear in returned results
- **NDCG@K**: Normalized Discounted Cumulative Gain for ranking quality
- **Count Error**: Average relative error in reported counts
- **Trend Detection F1**: Harmonic mean of trending precision and recall

### Latency Metrics

- **p50 Query Latency**: <20ms
- **p95 Query Latency**: <50ms
- **p99 Query Latency**: <100ms
- **p99.9 Query Latency**: <500ms
- **Event-to-Result Latency**: <2 seconds (time from event to reflected in top-K)

### Cost Metrics

- **Cost per Billion Events Processed**: <$5.00
- **Cost per Million Queries Served**: <$0.10
- **Storage Cost per TB/month**: <$25 (hot), <$5 (warm), <$1 (cold)
- **Total Monthly Infrastructure Cost**: <$100,000 at full scale

### Operational Metrics

- **System Uptime**: >99.9% (< 8.76 hours downtime/year)
- **Mean Time to Recovery**: <5 minutes
- **State Recovery Time**: <30 seconds from checkpoint
- **Alert False Positive Rate**: <5%
- **Data Freshness SLA**: Results reflect events within 5 seconds

## Out of Scope

### Not Included in Initial Design

- **Machine Learning Models**: Complex ML-based trend prediction (use simple statistical methods)
- **Natural Language Processing**: Semantic grouping of similar items (e.g., merging hashtag variants)
- **User-level Personalization**: Per-user top-K recommendations (handled by recommendation system)
- **Content Moderation**: Filtering inappropriate content from trending (separate service)
- **A/B Testing Framework**: Testing different ranking algorithms
- **Multi-tenancy**: Serving multiple independent customers (single-tenant design)
- **Advertising Integration**: Promoted items in top-K results
- **Social Graph Analysis**: Influence-weighted counting
- **Full-text Search**: Searching within items (separate search system)
- **Data Governance**: PII handling, GDPR compliance for event data

This problem statement establishes the foundation for designing a high-throughput, low-latency top-K analysis system capable of processing millions of events per second while maintaining accurate rankings across multiple dimensions and time windows.
