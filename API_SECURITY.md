# EasyTranz Developer API Security Specification

## 1. Authentication & API Key Lifecycle

EasyTranz provides scoped, cryptographically strong API keys for programmatic integration.

### 1.1 Key Formats & Separation
- **Test Keys**: `sk_test_` prefix (64 hex characters, e.g. `sk_test_7f3a9e...`). Used in sandbox environments against mocked telco/card simulator endpoints.
- **Live Production Keys**: `sk_live_` prefix (64 hex characters, e.g. `sk_live_2b8c1d...`). Strictly gated behind approved business verification (Tier 2/3 KYC).
- **Public Keys**: `pk_live_...` / `pk_test_...` for client-side checkout embedding. Only authorized for initializing payment UI; cannot query balance or trigger settlements.

### 1.2 Storage & Transmission
- **Hashing**: Raw secret keys are displayed **only once** upon generation. The database stores only the salted `scrypt` hash and a masked preview (`sk_live_•••••••9a3b`).
- **Transport**: Transmitted via HTTP Authorization header:
  ```http
  Authorization: Bearer sk_live_your_api_secret_key_here
  ```
- **IP Whitelisting**: Keys can be locked to a CIDR range or fixed list of merchant server IP addresses. Requests from unlisted IPs receive `403 Forbidden (ip_not_whitelisted)`.

---

## 2. Granular Scopes & Permissions

Every API key is provisioned with least-privilege permission scopes:

| Scope | Allowed Operations | Typical Consumer |
| :--- | :--- | :--- |
| `payments:write` | Create checkout sessions, charge payment tokens | E-commerce backend |
| `payments:read` | Query transaction status, list payments | Order management system |
| `refunds:write` | Issue partial or full transaction refunds | Customer service portal |
| `settlements:read` | View bank settlement history & status | Accounting & ERP sync |
| `webhooks:manage` | Register, delete, or test webhook endpoints | Developer CI/CD pipeline |

---

## 3. Idempotency & Replay Protection

To prevent double-charging due to network retries, clients must provide an `x-idempotency-key` header on all mutating requests (`POST /v1/checkout`, `POST /v1/refunds`):

```http
POST /v1/checkout HTTP/1.1
Host: api.easytranz.com
Authorization: Bearer sk_live_...
x-idempotency-key: a91823bc-7841-4c12-88d4-f67b09c8e11a
Content-Type: application/json

{
  "amount": 2500,
  "currency": "GHS",
  "customerEmail": "customer@example.com"
}
```

### Server-Side Idempotency Workflow:
1. Check cache/database for existing `idempotencyKey` scoped to `merchantId`.
2. **If found and completed**: Return previously computed HTTP status code and response payload immediately.
3. **If found and currently in flight**: Return `409 Conflict` (`idempotency_conflict`) to prevent concurrent race conditions.
4. **If not found**: Lock key, execute atomic transaction, store response with 24-hour retention, and return result.

---

## 4. Webhook Security & HMAC-SHA256 Verification

EasyTranz notifies your systems of asynchronous payment events using signed HTTP POST webhooks.

### 4.1 Signature Headers
Each webhook payload arrives with the following security headers:
- `x-easytranz-signature`: Hex-encoded HMAC-SHA256 signature calculated over `${timestamp}.${raw_json_body}` using your webhook signing secret.
- `x-easytranz-timestamp`: Unix epoch millisecond timestamp of the dispatch.

### 4.2 Signature Verification Implementations

#### Node.js / Express:
```typescript
import crypto from 'crypto';

export function verifyEasyTranzWebhook(
  rawBody: string | Buffer,
  signatureHeader: string,
  secret: string,
  toleranceSeconds: number = 300
): boolean {
  // 1. Split header into timestamp and signature if bundled or retrieve separate headers
  const [timestamp, expectedSignature] = signatureHeader.split(',');
  const currentTime = Math.floor(Date.now() / 1000);

  // 2. Prevent replay attacks (> 5 minutes clock skew)
  if (Math.abs(currentTime - parseInt(timestamp, 10)) > toleranceSeconds) {
    throw new Error('Webhook timestamp outside allowed tolerance window.');
  }

  // 3. Compute expected HMAC
  const payloadToSign = `${timestamp}.${rawBody.toString('utf8')}`;
  const computedSignature = crypto
    .createHmac('sha256', secret)
    .update(payloadToSign)
    .digest('hex');

  // 4. Timing-safe comparison
  const computedBuffer = Buffer.from(computedSignature, 'hex');
  const expectedBuffer = Buffer.from(expectedSignature, 'hex');

  if (computedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuffer, expectedBuffer);
}
```

#### Python (Django / FastAPI / Flask):
```python
import hmac
import hashlib
import time

def verify_webhook(raw_body: bytes, signature_header: str, secret: str, tolerance: int = 300) -> bool:
    timestamp_str, received_sig = signature_header.split(',')
    timestamp = int(timestamp_str)
    
    # Replay protection
    if abs(time.time() - timestamp) > tolerance:
        return False
        
    payload = f"{timestamp}.".encode('utf-8') + raw_body
    expected_sig = hmac.new(secret.encode('utf-8'), payload, hashlib.sha256).hexdigest()
    
    return hmac.compare_digest(expected_sig, received_sig)
```

---

## 5. Rate Limits & Abuse Throttling

| Tier | Sustained Limit | Burst Capacity | Penalty on Breach |
| :--- | :--- | :--- | :--- |
| **Sandbox / Test** | 60 requests / min | 100 requests | `429 Too Many Requests` (Retry-After: 60s) |
| **Standard Merchant** | 300 requests / min | 500 requests | Progressive throttling with backoff |
| **Enterprise / FinTech Tier** | 2,400 requests / min | 5,000 requests | Dedicated edge gateway routing |

---

## 6. Secure Error Handling

All API errors return consistent JSON payloads without stack traces, database schema hints, or sensitive PII:

```json
{
  "error": {
    "code": "invalid_payment_method",
    "message": "The provided Mobile Money network is currently unavailable.",
    "docUrl": "https://docs.easytranz.com/errors/invalid_payment_method",
    "requestId": "req_84f9b201a"
  }
}
```
