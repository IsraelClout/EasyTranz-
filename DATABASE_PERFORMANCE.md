# EasyTranz High-Volume Database Performance & Tuning

## 1. Relational & Ledger Performance Strategy

Financial databases cannot sacrifice consistency for speed. EasyTranz optimizes read/write workloads through specialized schema partitioning, connection pooling, and deterministic indexing.

---

## 2. Indexing & Query Acceleration

### 2.1 Essential Composite Indexes
```sql
-- Fast merchant transaction history & pagination
CREATE INDEX idx_transactions_merchant_created_desc 
ON transactions (merchant_id, created_at DESC);

-- O(1) Idempotency lookup
CREATE UNIQUE INDEX idx_transactions_idempotency_key 
ON transactions (idempotency_key);

-- Public checkout lookup by reference
CREATE UNIQUE INDEX idx_transactions_reference 
ON transactions (reference);

-- Ledger balance calculation index
CREATE INDEX idx_ledger_entries_account_merchant 
ON ledger_entries (account_number, merchant_id);
```

### 2.2 Avoiding Full-Table Scans on Balance Lookups
Instead of scanning the entire ledger history, balances are indexed by `account_number = '2000'` and `merchant_id`. In high-volume production, daily closing balance snapshots are posted as milestone balancing journals to bound active query windows to the current fiscal period.

---

## 3. Connection Pooling & Resource Caps

| Parameter | Recommended Production Value | Rationale |
| :--- | :--- | :--- |
| `max_connections` | 150 (Primary) / 300 (Pooler) | Governed via PgBouncer in transaction pooling mode |
| `shared_buffers` | 25% of System RAM | Standard PostgreSQL working cache allocation |
| `work_mem` | 16 MB | Prevents disk spills during sorting and aggregation |
| `statement_timeout` | 15,000 ms (15s) | Hard ceiling protecting database against runaway queries |
| `idle_in_transaction_session_timeout` | 10,000 ms (10s) | Prevents abandoned connection locks |

---

## 4. Archival & Non-Destructive Partitioning

Under Bank of Ghana Act 987, financial transaction history must be preserved for seven (7) years.
1. **Range Partitioning**: `transactions` and `journal_transactions` are partitioned by year and quarter (`transactions_2026_q1`, `transactions_2026_q2`).
2. **Cold Storage Offload**: Transactions older than 365 days are replicated to read-only cold replica tables and compressed S3 WORM storage with zero data deletion.
