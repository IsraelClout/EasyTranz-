# EasyTranz Production Readiness Audit Checklist

This audit checklist validates all cryptographic, ledger, security, and operational controls prior to processing real monetary transactions.

---

## 1. Security & Cryptographic Controls

- [x] **Password Hashing**: Native `scrypt` hashing with 16-byte cryptographically secure random salts and `timingSafeEqual` comparison.
- [x] **Field Encryption**: Sensitive identity data (Ghana Card PIN, TIN, bank account numbers) encrypted at rest using AES-256-GCM with distinct 96-bit IVs and 128-bit authentication tags.
- [x] **MFA / TOTP**: RFC 6238-compliant TOTP generation and verification with Base32 secret encoding and ±30 second drift window.
- [x] **Backup Recovery Codes**: Single-use 10-character alphanumeric backup codes hashed at rest.
- [x] **Dual Authorization (Four-Eyes Principle)**: Mandated for settlements $\ge$ GH₵10,000 and sensitive parameter changes with strict Separation of Duties ($\text{Initiator} \neq \text{Approver}$).
- [x] **Brute-Force & Credential Stuffing Defense**: 5-attempt progressive 15-minute sliding window lockout per account and IP address.
- [x] **Session Security**: Session tokens bound to IP and User-Agent device fingerprint with 2-hour idle and 24-hour absolute expiration.

---

## 2. Double-Entry Accounting & Financial Ledger

- [x] **Strict Chart of Accounts**: Assets (`1000`, `1100`), Liabilities (`2000`, `2100`), Equity (`3000`), Revenue (`4000`).
- [x] **Zero Direct Balance Edits**: `merchant.balance` is never directly updated via SQL/ORM; available funds are calculated solely from journal entries.
- [x] **Double-Entry Balance Invariant**: All journal postings verify $\sum \text{Debits} \equiv \sum \text{Credits}$ before committing.
- [x] **Non-Destructive Reversals**: Refunds and disputes create balancing offset entries rather than mutating historical records.
- [x] **Cryptographic Hash Chaining**: Ledger entries are linked via SHA-256 hash chains for tamper detection.
- [x] **Trial Balance Verification**: Live audit query ensures the entire ledger balances to zero at all times.

---

## 3. Payment Processing & Developer API

- [x] **Server-Side Verification**: Balances are credited only upon verified server-to-server webhook confirmation or direct telco/bank polling.
- [x] **Idempotency Protection**: Mutating endpoints enforce `x-idempotency-key` with conflict locking to prevent duplicate billing.
- [x] **Webhook Signatures**: Outgoing webhooks signed via HMAC-SHA256 with timestamp headers and 5-minute replay prevention.
- [x] **Granular Scopes**: API keys enforce least-privilege permissions (`payments:write`, `payments:read`, `refunds:write`, `settlements:read`).
- [x] **Masked Key Storage**: Raw API secret keys are shown only once upon creation; only hashed tokens are stored.

---

## 4. Fraud Detection & Risk Management

- [x] **Velocity Burst Detection**: High-frequency transactions from single customer or IP trigger automated holds.
- [x] **KYC Tier Volume Caps**: Enforces Ghana daily transaction and monthly balance ceilings (Tier 1: GH₵2,000/day, Tier 2: GH₵10,000/day, Tier 3: Unlimited with corporate documentation).
- [x] **Automated Risk Scoring**: Heuristic scoring engine categorizes risk into Low (0-29), Medium (30-69), High (70-84), and Critical (85-100).
- [x] **Human Case Management**: Flagged transactions are routed to the compliance dashboard for manual review or release.

---

## 5. Compliance, AML & KYC

- [x] **Tiered Customer Due Diligence (CDD)**: Verified collection of Ghana Card, Phone MSISDN, and GRA TIN.
- [x] **PEP & Sanctions Screening**: Automated screening against international sanctions watchlists (OFAC, UN, EU) and local Politically Exposed Persons (PEP).
- [x] **Suspicious Activity Reporting (SAR)**: Formatted reporting export for submission to the Financial Intelligence Centre (FIC Ghana).
- [x] **Audit Logging**: Comprehensive logging of administrative actions, compliance reviews, and credential updates.

---

## 6. Regulatory & Institutional Onboarding Status

| Phase | Milestone | Status | Requirements |
| :--- | :--- | :--- | :--- |
| **Phase 1** | Security Architecture & Infrastructure | **COMPLETED** | Implementation of all 15 core fintech modules and invariant test suite. |
| **Phase 2** | Bank of Ghana Regulatory Sandbox Application | **IN PROGRESS** | Submission of technical documentation, SOC2/PCI-DSS readiness audit, and architecture review under Act 987. |
| **Phase 3** | Partner Bank Settlement Agreement | **IN PROGRESS** | Formal escrow and merchant operating settlement account pairing with licensed commercial bank. |
| **Phase 4** | Telco Direct Connection Accreditation | **PENDING** | Production whitelisting with MTN Mobile Money, Telecel Cash, and AT Money. |
| **Phase 5** | Public Real-Money Processing Launch | **GATED** | Requires signed clearance from Bank of Ghana and partner commercial bank. |
