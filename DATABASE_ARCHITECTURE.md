# EasyTranz Database Architecture & Immutable Ledger Design

## 1. Schema Topology

The EasyTranz data layer is partitioned into core relational entities, operational security tables, and an append-only cryptographic financial journal.

```
┌──────────────────┐       ┌──────────────────────┐       ┌──────────────────────┐
│  Merchants / Org │◄─────┤    Transactions      ├──┬───►│  JournalTransactions │
└─────────┬────────┘       │  - idempotencyKey    │  │    │  - balanced entries  │
          │                │  - providerRef       │  │    └──────────┬───────────┘
          │ 1:N            │  - status, amount    │  │               │ 1:N
          ▼                └──────────────────────┘  │               ▼
┌──────────────────┐                                 │    ┌──────────────────────┐
│   KYC Profiles   │                                 └───►│    LedgerEntries     │
│  - Encrypted ID  │                                      │  - Account 1000/2000 │
│  - AES-256-GCM   │                                      │  - Cryptographic Hash│
└──────────────────┘                                      └──────────────────────┘
```

---

## 2. Entity Schemas & Key Invariants

### 2.1 Ledger Journal & Entries (Append-Only)
```sql
CREATE TABLE journal_transactions (
    id VARCHAR(64) PRIMARY KEY,
    transaction_id VARCHAR(64) REFERENCES transactions(id),
    reference VARCHAR(64) UNIQUE NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(20) DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
    currency VARCHAR(3) DEFAULT 'GHS',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE ledger_entries (
    id VARCHAR(64) PRIMARY KEY,
    journal_id VARCHAR(64) REFERENCES journal_transactions(id) ON DELETE RESTRICT,
    account_number VARCHAR(10) NOT NULL,
    account_name VARCHAR(100) NOT NULL,
    direction VARCHAR(6) NOT NULL CHECK (direction IN ('debit', 'credit')),
    amount_pesewas BIGINT NOT NULL CHECK (amount_pesewas > 0),
    merchant_id VARCHAR(64),
    entry_hash VARCHAR(64) NOT NULL,
    prev_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Invariant: Ledger entries CANNOT be updated or deleted
CREATE RULE no_update_ledger AS ON UPDATE TO ledger_entries DO INSTEAD NOTHING;
CREATE RULE no_delete_ledger AS ON DELETE TO ledger_entries DO INSTEAD NOTHING;
```

### 2.2 Transactions (Idempotency Enforced)
```sql
CREATE TABLE transactions (
    id VARCHAR(64) PRIMARY KEY,
    merchant_id VARCHAR(64) NOT NULL REFERENCES merchants(id),
    idempotency_key VARCHAR(128) UNIQUE NOT NULL,
    reference VARCHAR(64) UNIQUE NOT NULL,
    amount_pesewas BIGINT NOT NULL CHECK (amount_pesewas > 0),
    currency VARCHAR(3) DEFAULT 'GHS',
    status VARCHAR(20) NOT NULL CHECK (status IN ('created', 'pending', 'processing', 'successful', 'failed', 'expired', 'reversed')),
    channel VARCHAR(30) NOT NULL, -- 'momo_mtn', 'momo_telecel', 'momo_at', 'card_visa', 'card_mastercard'
    customer_phone VARCHAR(20),
    customer_email VARCHAR(120),
    provider_reference VARCHAR(128),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_transactions_merchant_created ON transactions(merchant_id, created_at DESC);
CREATE INDEX idx_transactions_idempotency ON transactions(idempotency_key);
CREATE INDEX idx_transactions_reference ON transactions(reference);
```

---

## 3. Cryptographic Hash Chaining

To ensure tamper evidence comparable to financial blockchain audits, every `ledger_entry` is chained to its immediate predecessor:

$$\text{EntryHash}_n = \text{SHA256}(\text{EntryHash}_{n-1} \parallel \text{EntryID} \parallel \text{Timestamp} \parallel \text{Account} \parallel \text{Direction} \parallel \text{Amount})$$

Any manual row modification, silent deletion, or out-of-order insertion breaks the hash chain, immediately alerting the automated integrity auditor (`src/test/suite.ts`).

---

## 4. Field-Level Authenticated Encryption (AES-256-GCM)

Sensitive columns containing PII or regulatory identity data are encrypted before insertion:

| Table | Encrypted Column | Cleartext Example | Ciphertext Representation |
| :--- | :--- | :--- | :--- |
| `kyc_profiles` | `id_number` | `"GHA-721948192-4"` | `iv:authTag:ciphertext` |
| `kyc_profiles` | `tin_number` | `"P0019284728"` | `iv:authTag:ciphertext` |
| `merchants` | `bank_account_number` | `"0100293847201"` | `iv:authTag:ciphertext` |
| `merchants` | `mobile_money_number` | `"0244123456"` | `iv:authTag:ciphertext` |

Decryption is only executed in memory within ephemeral execution contexts of authorized compliance officers.

---

## 5. Multi-Tenant Isolation

Multi-tenant isolation is strictly enforced at application and database layers:
1. **Tenant ID Scoping**: Every query accessing merchant data mandates `WHERE merchant_id = :session_merchant_id`.
2. **Key Partitioning**: API keys are joined with `merchant_id` on authentication, preventing lateral tenant access.
3. **Audit Trail Logging**: All administrative reads of merchant data generate an immutable record in `audit_logs` capturing `admin_id`, `resource_type`, `action`, `ip_address`, and `timestamp`.
