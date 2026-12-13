# EasyTranz Multi-Dimensional Distributed Rate Limiting

## 1. Multi-Dimensional Enforcement

EasyTranz protects payment endpoints, merchant dashboards, and developer APIs using a distributed hybrid **Token Bucket** and **Sliding Window** rate-limiting engine (`src/server/security/distributed-rate-limiter.ts`).

---

## 2. Policy Matrix

| Action / Policy | Dimension | Burst Capacity (Tokens) | Sustained Rate | Progressive Action on Breach |
| :--- | :--- | :--- | :--- | :--- |
| **Merchant Login** | `IP` + `Account` | 5 | 5 req / 15 min | HTTP 429; 15-minute temporary lockout after 5 failures |
| **Registration** | `IP` | 5 | 5 req / 10 min | HTTP 429 (Retry-After: 600s) |
| **OTP Generation** | `Phone` / `User` | 3 | 3 req / 5 min | Progressive delay + lock |
| **Payment Initiation** | `IP` + `Merchant` | 30 | 30 req / min | Prevents customer double-click and script flooding |
| **Developer API** | `API_KEY` | 150 | 300 req / min | Edge throttling with RFC 6585 headers |
| **Webhooks** | `IP` | 300 | 600 req / min | High-volume burst buffer |
| **Settlements** | `Merchant` | 5 | 5 req / 10 min | Dual-auth queue routing |

---

## 3. RFC 6585 Standard HTTP Headers

Every rate-limited response includes standardized headers:

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/json
Retry-After: 48
X-RateLimit-Limit: 30
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1773305432

{
  "error": "Too Many Requests",
  "message": "Rate limit exceeded. Please wait 48 seconds before retrying.",
  "retryAfterSec": 48,
  "dimension": "IP"
}
```

---

## 4. Shared IP Address Protection (Anti-False-Positive)

To avoid penalizing legitimate customers sharing corporate or telecom NAT IP addresses (e.g., MTN Ghana mobile NAT gateways):
1. Payment initiation limits are evaluated across both `IP` **and** `merchantId`.
2. Login failures trigger lockout only when targeting a single specific identifier (`login:biz:email`), preserving access for other accounts sharing the same public proxy.
