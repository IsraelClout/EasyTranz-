# EasyTranz Scalability & High-Performance Architecture

## 1. System Topology & Horizontal Scaling

EasyTranz is engineered as a stateless, horizontally scalable payment infrastructure designed to scale from hundreds of transactions per day to over 10,000 concurrent payment requests.

```
                      [ Cloud Anycast / CDN Edge ]
                                   │
                                   ▼
                      [ Nginx Load Balancer ]
                      (Least-Connections, Keepalive)
                                   │
               ┌───────────────────┴───────────────────┐
               ▼                                       ▼
    [ App Cluster Node 1 ]                  [ App Cluster Node 2 ]
    - Express Core Engine                   - Express Core Engine
    - Asynchronous Queue                    - Asynchronous Queue
    - Token Bucket Limiter                  - Token Bucket Limiter
               │                                       │
               └───────────────────┬───────────────────┘
                                   │
         ┌─────────────────────────┼─────────────────────────┐
         ▼                         ▼                         ▼
[ Distributed Redis ]     [ PostgreSQL Primary ]   [ Background Workers ]
- Multi-dim rate counts   - Synchronous WAL        - Outbox event publisher
- Session cache           - Double-entry ledger    - Provider status poller
- Distributed locks       - AES-256-GCM data       - Dead-letter queue manager
```

---

## 2. Core Architectural Tenets

### 2.1 Decoupled Ingestion & Asynchronous Settlement
Payment creation (`POST /v1/checkout`, `POST /api/checkout/initialize`) processes authorization within milliseconds. Heavy downstream side-effects (ledger journal posting, SMS/WhatsApp receipt dispatch, webhook notifications) are captured in the **Transactional Outbox** and processed asynchronously by dedicated in-process workers.

### 2.2 Stateless App Instances
No application instance retains local session memory or mutable balances. Session tokens and rate-limiting buckets are managed via the shared distributed adapter interface, allowing nodes to be dynamically scaled up or terminated during auto-scaling events without dropping customer checkouts.

### 2.3 Financial Invariants Under Concurrency
- **Idempotency Keys**: Concurrent client requests with identical `x-idempotency-key` return the locked original transaction without executing a second charge.
- **Double-Entry Balance Math**: Available balance is calculated strictly from posted journal debits and credits:
  $$\text{Available Balance} = \sum \text{Credits} - \sum \text{Debits} - \text{Holds}$$

---

## 3. Worker Concurrency & Outbox Pattern

To prevent loss of financial notifications during crashes, EasyTranz uses the **Transactional Outbox Pattern**:
1. When a transaction succeeds, an `OutboxEvent` row is committed.
2. The `PaymentQueueService` enqueues an asynchronous `OUTBOX_DISPATCH` job.
3. If downstream messaging (WhatsApp or SMS) fails, the job retries with exponential backoff and jitter ($1\text{s}, 2\text{s}, 4\text{s}, 8\text{s}$).
4. After 5 failed attempts, the event is safely routed to the Dead Letter Queue (DLQ) for supervisor investigation without altering transaction success.
