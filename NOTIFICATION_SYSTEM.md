# EasyTranz Unified Multi-Channel Notification Engine

## 1. Architectural Overview

EasyTranz consolidates customer and merchant communication through a central notification router (`src/server/notifications/unified-notifier.ts`) managing SMS, WhatsApp Business, Email, and In-App delivery.

```
                      [ Domain Event Trigger ]
                      (Payment Successful, Payout, OTP)
                                   │
                                   ▼
                 [ Unified Notification Service ]
                                   │
                  ┌────────────────┴────────────────┐
                  ▼                                 ▼
         [ User Preferences ]             [ Channel Decider ]
         - WhatsApp opt-in?               - Preferred Channel
         - SMS fallback consent?          - Delivery Cost Check
                  │                                 │
                  └────────────────┬────────────────┘
                                   │
               ┌───────────────────┴───────────────────┐
               ▼                                       ▼
      [ WhatsApp Channel ]                     [ SMS Channel ]
      - Meta Cloud API                         - Hubtel / Twilio
      - HSM Approved Templates                 - Ghana GSM +233
               │                                       ▲
               │ (Delivery Failure / Opt-out)          │
               └──────────────── Fallback ─────────────┘
```

---

## 2. Delivery State Machine

Every notification transitions through explicit, immutable lifecycle states:

$$\text{QUEUED} \longrightarrow \text{PROCESSING} \longrightarrow \begin{cases} \text{SENT} \longrightarrow \text{DELIVERED} \\\ \text{FAILED} \longrightarrow \begin{cases} \text{RETRYING (Backoff)} \\\ \text{DEAD\_LETTER} \end{cases} \end{cases}$$

---

## 3. Automated WhatsApp-to-SMS Fallback

To maximize transaction receipt delivery in Ghana:
1. If a customer prefers WhatsApp, EasyTranz first transmits the approved HSM template via Meta Cloud API.
2. If the Meta API returns an error or circuit breaker trips, the engine triggers `fallbackTriggered: true` and automatically reroutes the receipt via GSM SMS to the customer's normalized Ghanaian MSISDN (`+233...`).
