# EasyTranz Disaster Recovery & Business Continuity Plan

## 1. Objectives & Metrics

EasyTranz maintains mission-critical uptime for national and regional financial clearing.

| Metric | Target | Rationale |
| :--- | :--- | :--- |
| **Recovery Point Objective (RPO)** | **0 Seconds (Zero Data Loss)** | Financial ledger entries and balanced journal rows must never be lost. Synchronous replication ensures committed transactions are persisted across multiple physical zones. |
| **Recovery Time Objective (RTO)** | **< 15 Minutes** | Full gateway availability restored in secondary availability zone with automatic DNS failover. |
| **Data Retention Window** | **7 Years** | Mandatory retention period for all financial accounting entries, audit trails, and KYC verification records under Bank of Ghana guidelines. |

---

## 2. Infrastructure Resilience Architecture

```
                    ┌─────────────────────────┐
                    │  Cloudflare Anycast DNS │
                    └────────────┬────────────┘
                                 │ Health Checks
                   ┌─────────────┴─────────────┐
                   ▼                           ▼
        ┌──────────────────────┐    ┌──────────────────────┐
        │ Primary Region (AZ1) │    │ Secondary Standby(AZ2│
        │ - Express Node Cluster│   │ - Express Warm Nodes │
        │ - Primary PostgreSQL │    │ - Read Replica DB    │
        └──────────┬───────────┘    └──────────▲───────────┘
                   │                           │
                   └────── Synchronous WAL ────┘
                           Replication
```

---

## 3. Backup Strategy & Cryptographic Storage

1. **Continuous Write-Ahead Logging (WAL)**:
   - Every database mutation writes to synchronous WAL before returning acknowledgment to application callers.
   - WAL archives are streamed in real time to immutable S3-compatible Object Storage with Object Lock (WORM: Write Once, Read Many).

2. **Snapshot Cadence**:
   - Hourly incremental transaction log snapshots.
   - Daily full database image dumps with SHA-256 checksum verification.
   - Monthly offsite cold storage export with multi-signature GPG encryption.

3. **Backup Encryption**:
   - All backup bundles are encrypted at rest using AES-256 with distinct disaster recovery keys held in HSMs (Hardware Security Modules).

---

## 4. Disaster Recovery Scenarios & Execution Runbooks

### Scenario A: Primary Database Node Hardware Crash
1. Automated health check detects loss of primary heartbeat (3 failed probes at 5-second intervals).
2. Standby replica is promoted to primary within 30 seconds via Patroni / RDS Multi-AZ failover.
3. Node connection pool switches automatically via virtual IP or DNS CNAME.
4. System verifies ledger balance continuity:
   $$\text{Debit Total} - \text{Credit Total} = 0$$

### Scenario B: Complete Cloud Provider Datacenter Loss
1. Trigger Anycast DNS traffic reroute to secondary region.
2. Spin up warm application containers with production Docker images.
3. Mount replicated database volume or promote cross-region replica.
4. Execute test suite: `npm test` / `/api/admin/run-security-tests`.
5. Release traffic incrementally to verify provider webhook ingestion.

---

## 5. Testing & Drill Cadence

- **Quarterly Disaster Simulation**: Unannounced failover of primary database to standby during low-traffic maintenance window (Sundays 02:00 UTC).
- **Ledger Replay Verification**: Monthly test restoring 30-day backup snapshot onto an isolated staging environment and replaying cryptographic hash chain verification.
