# System Design Fundamentals

This section covers the prerequisite concepts you need before tackling any system design interview. These are the building blocks that every distributed system is built upon.

## Why Fundamentals Matter

In a system design interview, you're expected to make informed decisions about technology choices. Without understanding these fundamentals, your designs will lack depth and your tradeoff discussions will be superficial.

**Interviewers look for:**
- Understanding of WHY certain technologies exist
- Ability to reason about tradeoffs at the protocol/algorithm level
- Knowledge of real-world numbers (latency, throughput, storage)
- Awareness of failure modes and edge cases

## Problems in this Category

### 1. Networking Protocols (✅ Complete)
**Folder**: `networking-protocols/`
**Problem Statement**: TCP vs UDP, HTTP evolution (1.1 → 2 → 3/QUIC), WebSocket vs SSE vs Long Polling, DNS resolution, TLS handshake, gRPC and Protocol Buffers. Essential for understanding how services communicate.

### 2. Database Internals (✅ Complete)
**Folder**: `database-internals/`
**Problem Statement**: B-Tree vs LSM-Tree storage engines, Write-Ahead Logging, MVCC, transaction isolation levels, indexing strategies, connection pooling, and the SQL vs NoSQL decision framework. Critical for data layer design.

### 3. Caching Strategies (✅ Complete)
**Folder**: `caching-strategies/`
**Problem Statement**: Eviction policies (LRU, LFU, ARC, W-TinyLFU), invalidation strategies, cache stampede prevention, write patterns, multi-level caching, and distributed cache consistency. The number one tool for scaling reads.

### 4. Distributed Systems Theory (✅ Complete)
**Folder**: `distributed-systems-theory/`
**Problem Statement**: CAP and PACELC theorems, consistency models, consensus algorithms (Raft, Paxos), clock synchronization, failure models, FLP impossibility, and split-brain solutions. The theoretical foundation for all distributed design.

### 5. Data Structures for Scale (✅ Complete)
**Folder**: `data-structures-for-scale/`
**Problem Statement**: Bloom filters, Count-Min Sketch, HyperLogLog, consistent hashing, skip lists, Merkle trees, and tries. Probabilistic and specialized data structures that make large-scale systems possible.

### 6. Back-of-Envelope Estimation (✅ Complete)
**Folder**: `back-of-envelope-estimation/`
**Problem Statement**: Powers of 2, latency numbers, QPS estimation, storage and bandwidth and cost calculations, worked examples, and rules of thumb. The quantitative reasoning that grounds your designs in reality.

### 7. AI/ML System Design (✅ Complete)
**Folder**: `ai-ml-system-design/`
**Problem Statement**: LLM serving architecture, RAG pipelines, vector databases, embedding indexing, feature stores, model serving patterns, recommendation systems, and LLM cost optimization. Critical for 2025-2026 interviews.

## How to Use This Section

1. **Before your first mock interview** — Read through all topics at least once
2. **During preparation** — Deep-dive into areas where you feel weakest
3. **Before each interview** — Review the estimation section and latency numbers
4. **During the interview** — Reference these concepts when justifying design decisions

## Dependency Graph

```
Back-of-Envelope Estimation (use everywhere)
         │
         ▼
Networking Protocols ──► Distributed Systems Theory
         │                        │
         ▼                        ▼
Database Internals ◄──── Caching Strategies
         │                        │
         ▼                        ▼
Data Structures for Scale    AI/ML System Design
```

## Quick Reference: When Each Topic Comes Up

| Interview Question | Relevant Fundamentals |
|---|---|
| "Design a chat system" | Networking (WebSocket), Caching, DB Internals |
| "Design a search engine" | Data Structures (inverted index, tries), DB Internals |
| "Design a rate limiter" | Data Structures (sliding window), Estimation |
| "Design a distributed cache" | Caching, Distributed Theory, Consistent Hashing |
| "Design a recommendation system" | AI/ML, Caching, DB Internals |
| "Design a URL shortener" | Estimation, DB Internals, Caching |
| "Design a payment system" | Distributed Theory (consensus), DB (transactions) |
