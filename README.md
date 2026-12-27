Read on the web: [learnsystemdesign.in](https://learnsystemdesign.in/)

# Learn System Design

A free, static study guide for system design interviews: 40 problems (10 sections each), 7 fundamentals guides, and 14 interactive animations. Served with GitHub Pages; no build step on the server.

## Layout

```
/                     index.html, 404.html, about/contact/privacy/terms pages
/problems/            category-*.html, and /problems/<slug>/NN-<section>.html for each problem
/fundamentals/        fundamentals guides
/animations/          interactive concept animations
/css, /js, /images    shared assets
ads.txt, robots.txt, sitemap.xml, CNAME
```

`problem.html`, `category.html` and `problems-list.html` are redirect stubs for old URLs. They point to the matching pages under `/problems/`.

## Categories

1. Social Feeds and Content Platforms: Twitter, Instagram, Facebook News Feed, Reddit, YouTube/Netflix
2. Messaging and Real-time Collaboration: Messenger, Live Comments, Video Conferencing, Team Collaboration, Google Docs
3. E-commerce, Payments and Logistics: E-commerce, Shopify, Payments, Digital Wallet, Food Delivery
4. Core Infrastructure and Storage: Key-Value Store, Web Cache, Distributed File System, CDN, Load Balancer
5. Events, Queues and Rate Limiting: Rate Limiter, Messaging System, Distributed Counter, Task Scheduler, Webhooks
6. Data, Analytics and Logging: Web Analytics, Monitoring, Log Analysis, Ad Click Aggregation, Top-K
7. IDs, Consistency and Coordination: Unique IDs, Distributed Locking, Resource Allocation, Tracing, Batch Auditing
8. Advanced Systems: Uber, Ticketmaster, Google Search, Stock Trading, Container Orchestration

Each problem has 10 sections: problem statement, scale and constraints, architecture, database design, API design, scaling, trade-offs, variations, security and privacy, and interview tips.
