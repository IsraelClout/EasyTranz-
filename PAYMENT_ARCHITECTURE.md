# EasyTranz Payment Processing & Double-Entry Ledger Architecture

## 1. Architectural Principles

EasyTranz decouples payment gateway interaction from ledger accounting to eliminate race conditions, double spending, and ghost balance inflation. The system adheres to three non-negotiable core invariants:

1. **Zero Direct Balance Edits**: Merchant balances are purely mathematical projections derived from immutable journal entries. No database query directly mutates `merchant.balance`.
2. **Double-Entry Balance Constraint**: Every monetary movement generates balanced debit and credit entries such that:
   $$\sum \text{Debits} \equiv \sum \text{Credits}$$
3. **No Unverified Fulfillment**: Customer orders and merchant ledger credits are executed **only** upon cryptographic server-to-server webhook verification or direct provider API polling—never on client redirects.

---

## 2. Payment Lifecycle & State Machine

```
              ┌───────────────┐
              │    CREATED    │
              └───────┬───────┘
                      │ Customer selects payment channel
                      ▼
              ┌───────────────┐
              │    PENDING    │
              └───────┬───────┘
                      │ Provider transaction initiated (STK push / OTP / 3DS)
                      ▼
              ┌───────────────┐
              │  PROCESSING   │
              └───────┬───────┘
                      │
        ┌─────────────┼─────────────┐
        │             │             │
 Provider Timeout     │     Webhook / Polling
 or Expired           │     Confirmed Success
        ▼             ▼             ▼
  ┌───────────┐ ┌───────────┐ ┌───────────┐
  │  EXPIRED  │ │  FAILED   │ │SUCCESSFUL │
  └───────────┘ └───────────┘ └─────┬─────┘
                                    │
                             Dispute / Refund
                                    ▼
                              ┌───────────┐
                              │ REVERSED  │
                              └───────────┘
```

### State Machine Transition Rules:
- **`CREATED`**: Transaction entity initialized with unique `id`, `idempotencyKey`, and `reference`.
- **`PENDING`**: Customer has chosen channel (MTN MoMo, Telecel Cash, AT Money, Card).
- **`PROCESSING`**: Prompt dispatched to customer's mobile device or 3D Secure session rendered.
- **`SUCCESSFUL`**: Terminal state reached only after verified provider confirmation. Automatically triggers Double-Entry Ledger journal posting.
- **`FAILED` / `EXPIRED`**: Terminal error states. No ledger entries created.
- **`REVERSED`**: Occurs when an authorized refund or chargeback reversal is posted to the ledger offsetting previous entries.

---

## 3. Double-Entry Accounting Ledger

### 3.1 Standard Chart of Accounts (COA)

| Code | Account Name | Type | Normal Balance | Description |
| :--- | :--- | :--- | :--- | :--- |
| **`1000`** | Operating Settlement Account | Asset | Debit | Liquid bank deposits holding customer funds |
| **`1100`** | MoMo Clearing Float | Asset | Debit | In-transit funds collected via MTN/Telecel/AT telcos |
| **`2000`** | Merchant Payables | Liability | Credit | Fiduciary liability owed to merchants for withdrawal |
| **`2100`** | Rolling Reserve Buffer | Liability | Credit | Merchant funds withheld against chargebacks/fraud |
| **`3000`** | Regulatory Capital Reserve | Equity | Credit | Retained operational reserves |
| **`4000`** | Processing Fee Revenue | Revenue | Credit | Gateway commission earned per successful transaction |

---

### 3.2 Journal Entry Workflows

#### Scenario A: Successful Customer Payment of GH₵100.00 (Fee 1.5% = GH₵1.50)
When a customer pays GH₵100.00 (10,000 pesewas) via MTN Mobile Money:
- **Debit `1100`** (MoMo Float): `+10,000` pesewas (Asset increases)
- **Credit `2000`** (Merchant Payable): `+9,850` pesewas (Liability to merchant increases)
- **Credit `4000`** (Fee Revenue): `+150` pesewas (Gateway revenue recognized)

$$\sum \text{Debits} (10,000) = \sum \text{Credits} (9,850 + 150 = 10,000)$$

#### Scenario B: Non-Destructive Refund of GH₵100.00
Rather than deleting or modifying the original transaction:
- **Debit `2000`** (Merchant Payable): `-9,850` pesewas (Merchant liability decreases)
- **Debit `4000`** (Fee Revenue): `-150` pesewas (Gateway fee refunded)
- **Credit `1100`** (MoMo Float): `-10,000` pesewas (Funds returned to customer)

$$\sum \text{Debits} (9,850 + 150 = 10,000) = \sum \text{Credits} (10,000)$$

#### Scenario C: Merchant Payout / Settlement of GH₵5,000.00
- **Debit `2000`** (Merchant Payable): `500,000` pesewas (Liability fulfilled)
- **Credit `1000`** (Operating Bank Account): `500,000` pesewas (Bank funds wire dispatched)

---

## 4. Balance Derivation Formula

The merchant balance query executes the following deterministic query over the journal:

$$\text{Available Balance} = \sum_{\substack{\text{entry} \in \text{Journal} \\\ \text{account} = 2000 \\\ \text{merchant} = M}} (\text{CreditAmount} - \text{DebitAmount}) - \text{PendingHolds}$$

This ensures that even in the event of partial hardware failure or database restore, balances are mathematically guaranteed to reconcile with every historical transaction.
