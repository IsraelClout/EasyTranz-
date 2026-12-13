# EasyTranz Security Incident Response & Forensics Plan

## 1. Incident Severity Matrix

| Severity | Definition | Examples | Response SLA | Executive Escalation |
| :--- | :--- | :--- | :--- | :--- |
| **SEV-0 (Critical)** | Active financial loss, compromise of master keys, ledger integrity failure, or unauthorized system access. | - Broken ledger hash chain<br>- Data breach involving PII/cards<br>- Rogue settlement executed | **Immediate (< 15 mins)** | CEO, CTO, Head of Compliance, Legal Counsel |
| **SEV-1 (High)** | Degradation of critical payment rail or authentication outage across multiple merchants. | - Total MTN/Telecel MoMo failure<br>- MFA SMS service failure<br>- Large-scale DDoS attack | **< 30 mins** | VP Engineering, Product Lead |
| **SEV-2 (Medium)** | Intermittent failures or isolated merchant fraud anomalies. | - Velocity rule triggered on single merchant<br>- Webhook delivery retry backlog | **< 2 hours** | On-Call Lead Engineer |
| **SEV-3 (Low)** | Non-blocking visual anomaly or non-critical administrative query defect. | - Styling bug in merchant portal<br>- Minor export formatting issue | **< 24 hours** | Sprint Backlog |

---

## 2. Five-Phase Response Workflow

```
┌────────────────┐      ┌────────────────┐      ┌────────────────┐
│  1. Detection  │ ───► │ 2. Containment │ ───► │ 3. Eradication │
└────────────────┘      └────────────────┘      └────────────────┘
                                                        │
                        ┌────────────────┐              ▼
                        │ 5. Post-Mortem │ ◄─── ┌────────────────┐
                        └────────────────┘      │  4. Recovery   │
                                                └────────────────┘
```

### Phase 1: Detection & Triage
- Automated triggers: Rate limiter alerts, fraud score spikes (> 85), trial balance ledger inequality, failed login bursts (> 20 in 1 min).
- Triage: On-call engineer verifies alert validity and designates Incident Commander (IC).

### Phase 2: Containment (Circuit Breakers)
- **Merchant Account Freeze**:
  ```bash
  # Execute emergency freeze via administrative CLI
  curl -X POST https://api.easytranz.com/api/admin/merchants/{merchant_id}/freeze \
    -H "Authorization: Bearer $ADMIN_STEP_UP_TOKEN"
  ```
- **Kill-Switch Payment Gateway Channels**:
  Temporarily disable specific downstream rails (e.g. Card Gateway or MTN direct) while leaving unaffected rails operational.
- **Revoke Sessions & Keys**:
  Invalidate all active sessions for targeted accounts via `sessionManager.revokeAllUserSessions(userId)`.

### Phase 3: Eradication
- Identify and isolate malicious IP ranges at Cloudflare / AWS WAF edge.
- Patch vulnerable endpoint or cryptographic implementation.
- Rotate compromised master secrets or partner bank credentials.

### Phase 4: Recovery & Ledger Reconciliation
- Validate ledger trial balance:
  $$\sum \text{DebitBalances} \equiv \sum \text{CreditBalances}$$
- Run automated security test suite (`GET /api/admin/run-security-tests`) to verify that all 8 core invariants hold.
- Restore normal traffic incrementally (canary deployment: 10% -> 50% -> 100%).

### Phase 5: Post-Mortem & Forensic Report
- Document root cause analysis (5 Whys methodology).
- Formulate permanent preventive architectural safeguards within 7 business days.

---

## 3. Regulatory Notification Timelines

Under the Bank of Ghana Payment Systems and Services Act (Act 987) and Data Protection Act (Act 843):

1. **Bank of Ghana (FinTech & Innovation Office)**:
   - Mandatory written notification within **24 hours** of confirming any significant security incident, cyber compromise, or unauthorized ledger mutation.
2. **Data Protection Commission (Ghana DPC)**:
   - Mandatory report within **72 hours** if customer PII or encrypted cardholder records are accessed without authorization.
3. **Affected Merchants & Consumers**:
   - Clear, plain-language notification detailing nature of incident and protective steps within **24 hours** of containment.
