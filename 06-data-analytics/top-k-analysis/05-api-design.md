# Top-K Analysis System - API Design

## API Architecture Overview

```
┌─────────────────────────────────────────────────────────┐
│                    API Gateway                            │
│  (Rate Limiting, Auth, Routing, TLS Termination)        │
└────────┬──────────────┬──────────────┬──────────────────┘
         │              │              │
    ┌────▼────┐   ┌─────▼─────┐  ┌────▼────┐
    │  REST   │   │ WebSocket │  │  gRPC   │
    │  API    │   │   API     │  │  API    │
    │(Public) │   │(Streaming)│  │(Internal│
    └─────────┘   └───────────┘  └─────────┘
```

## RESTful API

### Get Top-K Items

```http
GET /api/v1/topk
```

#### Request Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| dimension | string | yes | - | Ranking dimension (url, hashtag, product, search) |
| window | string | yes | - | Time window (1min, 5min, 1hour, 1day, 1week) |
| k | integer | no | 100 | Number of top items to return (1-10000) |
| region | string | no | global | Geographic region filter |
| offset | integer | no | 0 | Pagination offset for large K values |
| include_metadata | boolean | no | false | Include item metadata in response |

#### Response Schema

```json
{
  "status": "success",
  "data": {
    "dimension": "url",
    "window": "1hour",
    "region": "global",
    "k": 100,
    "total_events": 152340000,
    "snapshot_time": "2026-01-08T10:30:00Z",
    "freshness_ms": 1200,
    "items": [
      {
        "rank": 1,
        "item_id": "/home",
        "count": 15234,
        "unique_users": 12890,
        "previous_rank": 1,
        "rank_change": 0,
        "velocity": 1.02,
        "percentage": 0.01,
        "metadata": {
          "category": "landing_page",
          "title": "Homepage"
        }
      },
      {
        "rank": 2,
        "item_id": "/products",
        "count": 12341,
        "unique_users": 10234,
        "previous_rank": 3,
        "rank_change": 1,
        "velocity": 1.45,
        "percentage": 0.008
      }
    ],
    "pagination": {
      "offset": 0,
      "limit": 100,
      "has_more": false
    }
  },
  "meta": {
    "request_id": "req_abc123",
    "processing_time_ms": 12,
    "cache_hit": true,
    "accuracy_estimate": 0.97
  }
}
```

### Get Trending Items

```http
GET /api/v1/trending
```

#### Request Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| dimension | string | yes | - | Ranking dimension |
| window | string | no | 1hour | Comparison window |
| threshold | float | no | 2.0 | Minimum growth rate to qualify as trending |
| limit | integer | no | 50 | Maximum trending items to return |
| region | string | no | global | Geographic region |
| category | string | no | - | Filter by item category |

#### Response Schema

```json
{
  "status": "success",
  "data": {
    "dimension": "hashtag",
    "window": "1hour",
    "region": "global",
    "threshold": 2.0,
    "trending_items": [
      {
        "rank": 1,
        "item_id": "#AI",
        "current_count": 52340,
        "baseline_count": 15230,
        "growth_rate": 3.44,
        "trending_since": "2026-01-08T09:15:00Z",
        "duration_minutes": 75,
        "peak_rate": 4.12,
        "category": "technology",
        "related_items": ["#MachineLearning", "#GPT", "#LLM"]
      },
      {
        "rank": 2,
        "item_id": "#SuperBowl",
        "current_count": 234500,
        "baseline_count": 89000,
        "growth_rate": 2.63,
        "trending_since": "2026-01-08T10:00:00Z",
        "duration_minutes": 30,
        "peak_rate": 3.01,
        "category": "sports"
      }
    ],
    "total_trending": 47
  }
}
```

### Get Item Details

```http
GET /api/v1/items/{item_id}/stats
```

#### Response Schema

```json
{
  "status": "success",
  "data": {
    "item_id": "/home",
    "dimension": "url",
    "current_stats": {
      "1min": {"count": 254, "rank": 1, "unique_users": 230},
      "5min": {"count": 1230, "rank": 1, "unique_users": 1100},
      "1hour": {"count": 15234, "rank": 1, "unique_users": 12890},
      "1day": {"count": 345000, "rank": 1, "unique_users": 298000},
      "1week": {"count": 2340000, "rank": 1, "unique_users": 1890000}
    },
    "velocity": {
      "current_rate_per_min": 254,
      "avg_rate_per_min": 240,
      "growth_rate": 1.06,
      "is_trending": false
    },
    "history": {
      "last_24h_hourly": [
        {"hour": "2026-01-08T00:00:00Z", "count": 12000},
        {"hour": "2026-01-08T01:00:00Z", "count": 8500}
      ]
    }
  }
}
```

### Compare Top-K Across Time Periods

```http
GET /api/v1/topk/compare
```

#### Request Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| dimension | string | yes | Ranking dimension |
| window | string | yes | Window size |
| period1_start | datetime | yes | Start of first period (ISO 8601) |
| period2_start | datetime | yes | Start of second period (ISO 8601) |
| k | integer | no | Number of items to compare |

#### Response Schema

```json
{
  "status": "success",
  "data": {
    "dimension": "url",
    "window": "1day",
    "period1": {
      "start": "2026-01-07T00:00:00Z",
      "end": "2026-01-08T00:00:00Z"
    },
    "period2": {
      "start": "2026-01-08T00:00:00Z",
      "end": "2026-01-09T00:00:00Z"
    },
    "comparison": [
      {
        "item_id": "/home",
        "period1_rank": 1,
        "period1_count": 340000,
        "period2_rank": 1,
        "period2_count": 345000,
        "count_change": 5000,
        "count_change_pct": 1.47
      },
      {
        "item_id": "/new-feature",
        "period1_rank": null,
        "period1_count": 0,
        "period2_rank": 3,
        "period2_count": 125000,
        "count_change": 125000,
        "count_change_pct": null,
        "label": "new_entry"
      }
    ],
    "summary": {
      "new_entries": 5,
      "dropped_entries": 3,
      "rank_improvements": 12,
      "rank_declines": 8
    }
  }
}
```

### Historical Top-K Query

```http
GET /api/v1/topk/history
```

#### Request Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| dimension | string | yes | Ranking dimension |
| window | string | yes | Window size |
| start_time | datetime | yes | Start of historical range |
| end_time | datetime | yes | End of historical range |
| granularity | string | no | Snapshot granularity (minute, hour, day) |
| k | integer | no | Top K items per snapshot |
| cursor | string | no | Pagination cursor |
| page_size | integer | no | Results per page (max 1000) |

#### Response Schema

```json
{
  "status": "success",
  "data": {
    "dimension": "url",
    "window": "1hour",
    "granularity": "hour",
    "snapshots": [
      {
        "timestamp": "2026-01-08T09:00:00Z",
        "items": [
          {"rank": 1, "item_id": "/home", "count": 14500},
          {"rank": 2, "item_id": "/products", "count": 11200}
        ]
      },
      {
        "timestamp": "2026-01-08T10:00:00Z",
        "items": [
          {"rank": 1, "item_id": "/home", "count": 15234},
          {"rank": 2, "item_id": "/products", "count": 12341}
        ]
      }
    ],
    "pagination": {
      "cursor": "eyJ0IjoiMjAyNi0wMS0wOFQxMTowMDowMFoifQ==",
      "has_more": true,
      "total_snapshots": 24
    }
  }
}
```

## WebSocket API for Real-time Streaming

### Connection

```
wss://api.topk.example.com/ws/v1/stream
```

### Subscribe to Top-K Updates

```json
// Client -> Server: Subscribe
{
  "action": "subscribe",
  "subscription_id": "sub_001",
  "params": {
    "dimension": "url",
    "window": "1hour",
    "region": "global",
    "k": 10,
    "update_interval_ms": 1000,
    "include_deltas_only": true
  }
}

// Server -> Client: Subscription confirmed
{
  "type": "subscription_confirmed",
  "subscription_id": "sub_001",
  "message": "Subscribed to topk:url:1hour:global"
}

// Server -> Client: Initial snapshot
{
  "type": "snapshot",
  "subscription_id": "sub_001",
  "timestamp": "2026-01-08T10:30:00Z",
  "data": {
    "items": [
      {"rank": 1, "item_id": "/home", "count": 15234},
      {"rank": 2, "item_id": "/products", "count": 12341}
    ]
  }
}

// Server -> Client: Delta update (only changes)
{
  "type": "delta",
  "subscription_id": "sub_001",
  "timestamp": "2026-01-08T10:30:01Z",
  "data": {
    "changes": [
      {
        "item_id": "/products",
        "old_rank": 2,
        "new_rank": 2,
        "old_count": 12341,
        "new_count": 12387,
        "change_type": "count_update"
      },
      {
        "item_id": "/new-page",
        "old_rank": null,
        "new_rank": 8,
        "new_count": 5432,
        "change_type": "entered"
      },
      {
        "item_id": "/old-page",
        "old_rank": 10,
        "new_rank": null,
        "change_type": "exited"
      }
    ]
  }
}
```

### Subscribe to Trending Alerts

```json
// Client -> Server: Subscribe to trending
{
  "action": "subscribe_trending",
  "subscription_id": "sub_002",
  "params": {
    "dimension": "hashtag",
    "min_growth_rate": 2.0,
    "regions": ["us", "eu"],
    "categories": ["technology", "sports"]
  }
}

// Server -> Client: Trending alert
{
  "type": "trending_alert",
  "subscription_id": "sub_002",
  "timestamp": "2026-01-08T10:31:00Z",
  "data": {
    "item_id": "#BreakingNews",
    "growth_rate": 5.67,
    "current_count": 45000,
    "baseline_count": 7940,
    "region": "us",
    "category": "news"
  }
}
```

### Unsubscribe and Connection Management

```json
// Client -> Server: Unsubscribe
{
  "action": "unsubscribe",
  "subscription_id": "sub_001"
}

// Client -> Server: Ping (keepalive)
{
  "action": "ping",
  "timestamp": 1704729600000
}

// Server -> Client: Pong
{
  "type": "pong",
  "timestamp": 1704729600001,
  "server_time": 1704729600001
}

// Server -> Client: Error
{
  "type": "error",
  "code": "RATE_LIMITED",
  "message": "Maximum 10 subscriptions per connection",
  "subscription_id": "sub_011"
}
```

## gRPC API for Internal Service Communication

### Proto Definition

```protobuf
syntax = "proto3";
package topk.v1;

service TopKService {
  // Real-time top-K query
  rpc GetTopK(GetTopKRequest) returns (GetTopKResponse);

  // Streaming top-K updates (server-side streaming)
  rpc StreamTopK(StreamTopKRequest) returns (stream TopKUpdate);

  // Batch ingest events
  rpc IngestEvents(stream IngestEventRequest) returns (IngestResponse);

  // Get item count estimate
  rpc GetItemCount(GetItemCountRequest) returns (GetItemCountResponse);

  // Internal: merge partial top-K from partitions
  rpc MergePartialTopK(MergeRequest) returns (MergeResponse);
}

message GetTopKRequest {
  string dimension = 1;
  string window = 2;
  int32 k = 3;
  string region = 4;
  bool include_metadata = 5;
}

message GetTopKResponse {
  repeated TopKItem items = 1;
  int64 total_events = 2;
  google.protobuf.Timestamp snapshot_time = 3;
  int32 freshness_ms = 4;
}

message TopKItem {
  int32 rank = 1;
  string item_id = 2;
  int64 count = 3;
  int64 unique_users = 4;
  int32 previous_rank = 5;
  float velocity = 6;
  map<string, string> metadata = 7;
}

message StreamTopKRequest {
  string dimension = 1;
  string window = 2;
  int32 k = 3;
  string region = 4;
  int32 update_interval_ms = 5;
}

message TopKUpdate {
  google.protobuf.Timestamp timestamp = 1;
  repeated TopKChange changes = 2;
}

message TopKChange {
  string item_id = 1;
  int32 old_rank = 2;
  int32 new_rank = 3;
  int64 new_count = 4;
  ChangeType change_type = 5;

  enum ChangeType {
    COUNT_UPDATE = 0;
    RANK_CHANGE = 1;
    ENTERED = 2;
    EXITED = 3;
  }
}

message IngestEventRequest {
  string event_id = 1;
  string dimension = 2;
  string item_id = 3;
  int64 timestamp_ms = 4;
  int64 count = 5;
  string source = 6;
  map<string, string> metadata = 7;
}

message IngestResponse {
  int64 events_accepted = 1;
  int64 events_rejected = 2;
  repeated string errors = 3;
}
```

## Batch Ingestion API

### Bulk Event Upload

```http
POST /api/v1/events/batch
Content-Type: application/json

{
  "events": [
    {
      "dimension": "url",
      "item_id": "/home",
      "timestamp": 1704729600000,
      "count": 1,
      "source": "web",
      "metadata": {"user_agent": "Chrome/120"}
    },
    {
      "dimension": "url",
      "item_id": "/products",
      "timestamp": 1704729600100,
      "count": 1,
      "source": "mobile"
    }
  ],
  "options": {
    "deduplication": true,
    "async": true
  }
}
```

#### Response

```json
{
  "status": "accepted",
  "data": {
    "batch_id": "batch_abc123",
    "events_received": 2,
    "events_accepted": 2,
    "events_rejected": 0,
    "estimated_processing_time_ms": 500
  }
}
```

### CSV/Parquet File Upload

```http
POST /api/v1/events/upload
Content-Type: multipart/form-data

file: events_20260108.parquet
dimension: url
timestamp_column: ts
item_id_column: page_url
count_column: views
```

#### Response

```json
{
  "status": "accepted",
  "data": {
    "upload_id": "upload_xyz789",
    "file_size_bytes": 52428800,
    "estimated_rows": 1000000,
    "status_url": "/api/v1/events/upload/upload_xyz789/status"
  }
}
```

## Admin API

### Configure Dimensions

```http
POST /api/v1/admin/dimensions
Authorization: Bearer <admin_token>

{
  "name": "product_category",
  "display_name": "Product Category",
  "description": "Track top products by category",
  "windows": ["1hour", "1day", "1week"],
  "k_values": [10, 100, 1000],
  "regions": ["global", "us", "eu", "apac"],
  "deduplication": {
    "enabled": true,
    "field": "user_id",
    "window": "1hour"
  },
  "retention": {
    "real_time_hours": 168,
    "historical_days": 365
  }
}
```

### Configure Alert Rules

```http
POST /api/v1/admin/alerts/rules
Authorization: Bearer <admin_token>

{
  "name": "new_trending_hashtag",
  "description": "Alert when a hashtag starts trending",
  "dimension": "hashtag",
  "conditions": [
    {"type": "growth_rate", "operator": "gte", "value": 3.0},
    {"type": "current_count", "operator": "gte", "value": 1000},
    {"type": "duration_minutes", "operator": "gte", "value": 5}
  ],
  "logic": "AND",
  "actions": [
    {
      "type": "webhook",
      "url": "https://hooks.slack.com/services/xxx",
      "payload_template": "New trending: {{item_id}} (growth: {{growth_rate}}x)"
    },
    {
      "type": "email",
      "recipients": ["analytics-team@company.com"]
    }
  ],
  "cooldown_minutes": 60,
  "enabled": true
}
```

### System Health and Metrics

```http
GET /api/v1/admin/health

Response:
{
  "status": "healthy",
  "components": {
    "kafka": {"status": "healthy", "lag_seconds": 2},
    "flink": {"status": "healthy", "backpressure_pct": 1.2},
    "redis": {"status": "healthy", "memory_used_pct": 62},
    "clickhouse": {"status": "healthy", "query_latency_p95_ms": 45}
  },
  "metrics": {
    "events_per_second": 1023000,
    "queries_per_second": 52000,
    "active_websockets": 8500,
    "active_dimensions": 47,
    "active_alert_rules": 234
  }
}
```

## Rate Limiting Strategy

### Tier-based Limits

```yaml
rate_limits:
  free_tier:
    queries_per_minute: 60
    events_per_second: 100
    websocket_connections: 2
    max_k: 100
    historical_range_days: 7

  standard_tier:
    queries_per_minute: 600
    events_per_second: 10000
    websocket_connections: 10
    max_k: 1000
    historical_range_days: 90

  enterprise_tier:
    queries_per_minute: 6000
    events_per_second: 100000
    websocket_connections: 100
    max_k: 10000
    historical_range_days: 365

  internal_tier:
    queries_per_minute: unlimited
    events_per_second: unlimited
    websocket_connections: 1000
    max_k: 10000
    historical_range_days: unlimited
```

### Rate Limit Headers

```http
HTTP/1.1 200 OK
X-RateLimit-Limit: 600
X-RateLimit-Remaining: 542
X-RateLimit-Reset: 1704729660
X-RateLimit-Policy: standard_tier

# When rate limited:
HTTP/1.1 429 Too Many Requests
Retry-After: 30
X-RateLimit-Limit: 600
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1704729660
```

## Authentication and Authorization

### Authentication Methods

```http
# API Key (for server-to-server)
GET /api/v1/topk?dimension=url&window=1hour
X-API-Key: tk_live_abc123def456

# Bearer Token (OAuth 2.0 / JWT)
GET /api/v1/topk?dimension=url&window=1hour
Authorization: Bearer eyJhbGciOiJSUzI1NiIs...

# WebSocket authentication
wss://api.topk.example.com/ws/v1/stream?token=eyJhbGci...
```

### Authorization Scopes

```yaml
scopes:
  topk:read        # Query top-K results
  topk:stream      # WebSocket streaming
  events:write     # Ingest events
  events:batch     # Batch upload
  admin:read       # View configuration
  admin:write      # Modify configuration
  alerts:manage    # Create/modify alert rules
  historical:read  # Query historical data
```

## Error Handling and Status Codes

### Standard Error Response

```json
{
  "status": "error",
  "error": {
    "code": "INVALID_DIMENSION",
    "message": "Dimension 'unknown_dim' is not configured",
    "details": {
      "available_dimensions": ["url", "hashtag", "product", "search"],
      "documentation": "https://docs.topk.example.com/dimensions"
    },
    "request_id": "req_abc123",
    "timestamp": "2026-01-08T10:30:00Z"
  }
}
```

### Status Codes

| Code | Meaning | When Used |
|------|---------|-----------|
| 200 | Success | Successful query |
| 202 | Accepted | Async event ingestion accepted |
| 400 | Bad Request | Invalid parameters, malformed request |
| 401 | Unauthorized | Missing or invalid authentication |
| 403 | Forbidden | Insufficient permissions/scope |
| 404 | Not Found | Dimension or item not found |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Internal Error | Server-side failure |
| 503 | Service Unavailable | System overloaded, try later |
| 504 | Gateway Timeout | Upstream timeout (ClickHouse slow query) |

### Error Codes

```
INVALID_DIMENSION      - Dimension not configured
INVALID_WINDOW         - Window size not supported
INVALID_K_VALUE        - K exceeds maximum for tier
INVALID_TIME_RANGE     - Historical range exceeds retention
RATE_LIMITED           - Too many requests
QUOTA_EXCEEDED         - Monthly quota exhausted
DIMENSION_DISABLED     - Dimension temporarily disabled
DATA_NOT_AVAILABLE     - Data not yet available for time range
STALE_DATA             - Results may be stale (degraded mode)
BATCH_TOO_LARGE        - Batch exceeds maximum size (10,000 events)
```

## Pagination for Historical Queries

### Cursor-based Pagination

```http
# First request
GET /api/v1/topk/history?dimension=url&window=1hour&start_time=2026-01-01&end_time=2026-01-08&page_size=100

# Response includes cursor
{
  "data": { ... },
  "pagination": {
    "cursor": "eyJ0IjoiMjAyNi0wMS0wMVQwNDowMDowMFoiLCJvIjoxMDB9",
    "has_more": true,
    "total_results": 168,
    "page_size": 100
  }
}

# Next page
GET /api/v1/topk/history?dimension=url&window=1hour&start_time=2026-01-01&end_time=2026-01-08&page_size=100&cursor=eyJ0IjoiMjAyNi0wMS0wMVQwNDowMDowMFoiLCJvIjoxMDB9
```

## SDK Examples

### Python SDK

```python
from topk_client import TopKClient

# Initialize client
client = TopKClient(
    api_key="tk_live_abc123def456",
    base_url="https://api.topk.example.com",
    timeout=5.0
)

# Query top-K
result = client.get_top_k(
    dimension="url",
    window="1hour",
    k=10,
    region="us"
)
for item in result.items:
    print(f"#{item.rank}: {item.item_id} ({item.count} hits)")

# Ingest events
client.track_event(
    dimension="url",
    item_id="/home",
    metadata={"source": "web"}
)

# Batch ingest
events = [
    {"dimension": "url", "item_id": "/home", "count": 1},
    {"dimension": "url", "item_id": "/products", "count": 1},
]
client.track_batch(events)

# Streaming updates via WebSocket
async def on_update(update):
    for change in update.changes:
        print(f"{change.item_id}: rank {change.old_rank} -> {change.new_rank}")

subscription = await client.stream_top_k(
    dimension="url",
    window="1hour",
    k=10,
    callback=on_update
)
```

### Java SDK

```java
import com.topk.client.TopKClient;
import com.topk.client.model.*;

// Initialize client
TopKClient client = TopKClient.builder()
    .apiKey("tk_live_abc123def456")
    .baseUrl("https://api.topk.example.com")
    .timeout(Duration.ofSeconds(5))
    .build();

// Query top-K
TopKResponse response = client.getTopK(GetTopKRequest.builder()
    .dimension("url")
    .window("1hour")
    .k(10)
    .region("us")
    .build());

for (TopKItem item : response.getItems()) {
    System.out.printf("#%d: %s (%d hits)%n",
        item.getRank(), item.getItemId(), item.getCount());
}

// Ingest event
client.trackEvent(TrackEventRequest.builder()
    .dimension("url")
    .itemId("/home")
    .metadata(Map.of("source", "web"))
    .build());

// Streaming updates
client.streamTopK(StreamRequest.builder()
    .dimension("url")
    .window("1hour")
    .k(10)
    .build(),
    update -> {
        for (TopKChange change : update.getChanges()) {
            log.info("{}: rank {} -> {}",
                change.getItemId(), change.getOldRank(), change.getNewRank());
        }
    });
```

## API Versioning Strategy

### URL-based Versioning

```
/api/v1/topk    - Current stable version
/api/v2/topk    - Next version (beta)
/api/v1-beta/   - Pre-release features
```

### Version Lifecycle

```yaml
versioning:
  v1:
    status: stable
    released: "2025-06-01"
    sunset: null
    breaking_changes: none

  v2:
    status: beta
    released: "2026-01-01"
    sunset: null
    breaking_changes:
      - "Response envelope changed"
      - "Pagination uses cursor instead of offset"
      - "Timestamps are Unix milliseconds instead of ISO 8601"

deprecation_policy:
  notice_period: 6 months
  sunset_header: "Sunset: Sat, 01 Jul 2027 00:00:00 GMT"
  migration_guide: "https://docs.topk.example.com/migration/v1-to-v2"
```

### Deprecation Headers

```http
# Response for deprecated endpoint
HTTP/1.1 200 OK
Deprecation: true
Sunset: Sat, 01 Jul 2027 00:00:00 GMT
Link: <https://docs.topk.example.com/migration/v1-to-v2>; rel="successor-version"
```

This API design provides comprehensive access to the Top-K analysis system through multiple protocols optimized for different use cases: REST for standard queries, WebSocket for real-time streaming, gRPC for high-performance internal communication, and batch APIs for bulk data ingestion.
