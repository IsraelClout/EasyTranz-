# EasyTranz Official WhatsApp Business Platform Integration

## 1. Compliance & Architecture

EasyTranz integrates with the official **Meta WhatsApp Business Platform** via the Meta Cloud API and authorized Business Solution Providers (BSPs). The integration adheres strictly to Meta's Commercial & Business Policies.

---

## 2. Customer Opt-In & Consent Management

1. **Explicit Opt-In**: Customers opt in during checkout or via their merchant dashboard profile by toggling WhatsApp Transaction Notifications.
2. **Opt-Out Handling**: Sending `STOP`, `CANCEL`, or `UNSUBSCRIBE` immediately revokes WhatsApp notification permissions and triggers SMS fallback for critical security alerts.

---

## 3. Highly Structured Message (HSM) Templates

All outgoing business-initiated WhatsApp messages use pre-approved HSM templates:

### 3.1 Payment Receipt (`UTILITY` Category)
```json
{
  "messaging_product": "whatsapp",
  "to": "+233244123456",
  "type": "template",
  "template": {
    "name": "payment_receipt_instant",
    "language": { "code": "en_US" },
    "components": [
      {
        "type": "body",
        "parameters": [
          { "type": "text", "text": "Kojo Antwi" },
          { "type": "text", "text": "50.00" },
          { "type": "text", "text": "Accra Fresh Mart Ltd" },
          { "type": "text", "text": "ETX-2026-8A9F1B2C" }
        ]
      }
    ]
  }
}
```

---

## 4. Webhook Event Handling & Delivery Status

EasyTranz listens for Meta webhooks to track real-time delivery:
- `sent`: Message dispatched from Meta servers.
- `delivered`: Message received on user's handset.
- `read`: Message opened by customer.
- `failed`: Automatic circuit-breaker fallback to SMS triggered.
