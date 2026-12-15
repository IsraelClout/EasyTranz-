# Security Summary

**Reviewed Files**: 23
**Issues Resolved**: 16

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Hardcoded Portal Credentials & Backdoor OTPs | `src/server/storage.ts`, `src/server/security/mfa-service.ts`, `src/components/BusinessPortal.tsx`, `src/components/DeveloperPortal.tsx`, `src/components/AdminDashboard.tsx` | `src/server/storage.ts:985`, `src/server/security/mfa-service.ts:144` | Pre-seeded merchant, developer, and admin accounts shared hardcoded passwords, a static `123456` OTP bypass existed in test mode, and portal UIs embedded one-click demo credential autofill buttons. | Critical | Fixed | Replaced all hardcoded credentials with CSPRNG-salted Scrypt password hashes, implemented atomic first-run admin credential claim (`/api/admin/bootstrap`), removed all static OTP bypasses, hashed OTPs/backup codes, and removed demo password autofill buttons from the frontend. |
| Missing Backend Authentication & Cross-Tenant Isolation | `server.ts`, `src/server/security/session-manager.ts` | `server.ts:168`, `server.ts:207`, `src/server/security/session-manager.ts:97` | Privileged admin, merchant, ledger, compliance, fraud, and developer endpoints did not enforce session tokens or tenant ownership checks, allowing unauthenticated reads and cross-merchant manipulation. | Critical | Fixed | Implemented server-side opaque Bearer sessions (`requirePortalSession`), hashed session tokens in memory, added strict role gates and `isOwnerOrAdmin` checks across all merchant/developer/admin endpoints, and bound developer API keys to `linkedBusinessId`. |
| Fail-Open Paystack Webhook Signature Validation | `src/server/paystack.ts`, `server.ts` | `src/server/paystack.ts:197`, `server.ts:1740` | Webhook requests without a valid HMAC signature or without a configured webhook secret could be processed in test/non-production mode and lacked replay/amount checks. | Critical | Fixed | Made `verifyWebhookSignature` strictly fail-closed across all environments, enforced HTTP `401` rejection on invalid/missing signatures, added event replay deduplication, and enforced amount/currency equality checks before settling transactions. |
| Hardcoded Master Encryption Key & Fail-Open Decryption | `src/server/security/crypto-utils.ts` | `src/server/security/crypto-utils.ts:9`, `src/server/security/crypto-utils.ts:53` | AES-256-GCM used a hardcoded fallback key and swallowed decryption errors, silently returning corrupted strings when authentication tags were tampered with. | Critical | Fixed | Required `FIELD_ENCRYPTION_KEY` and `API_KEY_PEPPER` in production (ephemeral CSPRNG keys in local dev only) and made `decryptField` fail-closed by throwing on malformed payloads or invalid GCM authentication tags. |
| API Keys Stored & Logged in Plaintext | `src/server/storage.ts`, `src/server/security/crypto-utils.ts` | `src/server/storage.ts:917`, `src/server/security/crypto-utils.ts:87` | Secret API keys were stored directly with plain prefix lookups and returned repeatedly in list responses. | High | Fixed | Hashed secret keys using keyed HMAC-SHA256 (`API_KEY_PEPPER`), returned raw secret keys only once upon creation, stripped hashes from DTOs, and enforced API key scopes and IP whitelists on `/v1/*`. |
| Unvalidated Webhook Targets (SSRF Risk) | `src/server/webhooks.ts`, `src/server/security/crypto-utils.ts`, `server.ts` | `src/server/webhooks.ts:38`, `src/server/security/crypto-utils.ts:340` | Developer-supplied webhook URLs could point to internal services, loopback addresses, or cloud instance metadata IPs without validation. | High | Fixed | Added syntactic and async DNS-resolving SSRF filters rejecting loopback, private CIDRs, link-local metadata IPs (`169.254.169.254`), embedded credentials, and HTTP redirects (`redirect: 'manual'`), plus timestamped webhook signatures. |
| Unrestricted Payment State Transitions & Idempotency Conflicts | `src/server/storage.ts`, `server.ts` | `src/server/storage.ts:45`, `src/server/storage.ts:628`, `server.ts:340` | Terminal transactions could be overwritten or double-credited, idempotency keys did not bind to amount/channel, and duplicate refunds could be issued. | High | Fixed | Enforced a finite state machine (`ALLOWED_TX_TRANSITIONS`), hashed idempotency parameters returning `409 Conflict` on mismatched reuse, added duplicate refund guards, and enforced positive integer payout bounds. |
| Sensitive PII & Hashes Exposed in Public APIs | `src/server/storage.ts`, `server.ts` | `server.ts:283` | Checkout lookup and portal endpoints returned full internal records including `passwordHash`, settlement MoMo numbers, and `qrToken`. | High | Fixed | Added dedicated DTO sanitizers (`toPublicCheckoutInfo`, `toPublicTransactionReceipt`, `toSafeBusiness`, `toSafeDeveloper`, `toSafeApiKey`, `toSafeWebhook`) across all responses. |
| Client-Side Persistent Auth Tokens (`localStorage` / `sessionStorage`) | `src/App.tsx`, `src/components/BusinessPortal.tsx`, `src/components/BusinessRegistrationModal.tsx`, `src/components/DeveloperPortal.tsx`, `src/components/AdminDashboard.tsx` | `src/App.tsx:22` | Portal user records and session tokens were persisted in browser `localStorage`/`sessionStorage`, increasing exposure on shared browsers or XSS. | Medium | Fixed | Migrated session state exclusively to in-memory React state, cleared legacy `easytranz_business_session` entries on load, and added `POST /api/auth/logout` revocation. |
| Email Header CRLF & HTML Injection in Gmail Receipts | `src/lib/google-workspace.ts` | `src/lib/google-workspace.ts:185`, `src/lib/google-workspace.ts:199` | Receipt email headers (`To`, `Subject`) and HTML templates interpolated merchant names, amounts, and references directly into RFC 2822 messages. | Medium | Fixed | Added `stripHeaderCrlf` on header values and `escapeHtml` encoding on all dynamic HTML template fields. |
| Unsafe Redirect URL Sink in Checkout | `src/components/CustomerCheckout.tsx`, `src/lib/google-workspace.ts` | `src/components/CustomerCheckout.tsx:179`, `src/lib/google-workspace.ts:358` | Payment authorization URLs and Google Form responder URLs were assigned directly to anchor links without scheme checks. | Medium | Fixed | Enforced strict `https://` or relative single-slash `/` validation before storing or rendering navigation URLs. |
| Separation of Duties Disabled Outside Production | `src/server/security/dual-authorization.ts` | `src/server/security/dual-authorization.ts:101` | High-value dual-authorization approvals allowed an admin to approve their own request whenever `NODE_ENV !== 'production'`. | Medium | Fixed | Removed the environment condition so initiator self-approval is blocked unconditionally. |
| Permissive CORS, Missing CSP & Security Headers | `server.ts` | `server.ts:32`, `server.ts:91` | Wildcard CORS allowed arbitrary cross-origin API access and strict security headers (`Content-Security-Policy`, `X-Frame-Options`, `Cache-Control: no-store`) were absent. | Medium | Fixed | Configured strict origin checking for `/api/*`, disabled `X-Powered-By`, added `trust proxy`, 512KB payload limits, CSP (`object-src 'none'`, `frame-ancestors 'self'`), HSTS, `X-Frame-Options: SAMEORIGIN`, and `no-store` caching on API responses. |
| Rate Limiting Policy Key Mismatch | `server.ts`, `src/server/security/distributed-rate-limiter.ts` | `server.ts:127`, `src/server/security/distributed-rate-limiter.ts:154` | Middleware invoked policy names (`WEBHOOK_DELIVERY`, `AUTH_ATTEMPTS`, `CHECKOUT_INIT`, `API_MERCHANT`) that did not exist in the rate limiter policy map, causing socket closure on `POST` routes. | High | Fixed | Defined all matching rate-limiter policies in `DistributedRateLimiter`, added a safe default fallback policy, and wrapped async middleware calls in `try/catch` forwarding errors to Express. |
| Unpredictable Randomness Replaced Across Payment & OTP Flows | `src/server/storage.ts`, `src/server/paystack.ts`, `src/server/sms.ts`, `src/server/security/mfa-service.ts` | `src/server/security/mfa-service.ts:149` | `Math.random()` was used to generate receipt numbers, simulated provider references, and MFA codes. | Low | Fixed | Replaced `Math.random()` in security-sensitive and payment reference generators with Node `crypto.randomInt()` / `crypto.randomBytes()`. |
| Transitive Development Package Advisory | `package.json`, `bun.lock` | `package.json` | `bun audit` reported one moderate advisory on transitive dev-tooling `esbuild@0.18.20` inside `drizzle-kit` (development build dependency, not shipped in production browser bundle). | Low | Needs Follow-Up | Documented in audit review; upgrading `drizzle-kit` when compatible with schema tooling can resolve this dev-only advisory. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Environment Secrets & Keys | `.env.example`, `src/server/security/crypto-utils.ts` | Encryption keys (`FIELD_ENCRYPTION_KEY`), API key peppers (`API_KEY_PEPPER`), `ADMIN_PASSCODE`, and `PAYSTACK_*` live strictly on the server and are never exposed to client code. |
| Access Control & Tenant Isolation | `server.ts`, `src/server/security/session-manager.ts` | Bearer session validation, step-up MFA challenge enforcement, role separation (`merchant`, `developer`, `admin`), and tenant ownership checks guard every private API route. |
| Double-Entry Financial Integrity | `src/server/ledger/ledger.ts`, `src/server/storage.ts` | Atomic balance adjustments, finite state machine transition locks, SHA-256 hash-chained ledger entries, and double-entry debits/credits balance invariants protect financial records. |

---

## PoC Verification

### Unauthenticated Admin & Portal Access Blocked
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Sign-In & Role Check |
| Impact | Critical |
| Affected File | `server.ts:168`, `server.ts:1330` |
| Test Scenario | `GET /api/admin/stats`, `GET /api/businesses`, `GET /api/compliance/kyc-records`, `GET /api/ledger/trial-balance`, and `GET /api/developer/dev_01/keys` without an `Authorization: Bearer` header |

#### How It Was Fixed
Added `requirePortalSession` middleware validating opaque SHA-256-hashed session tokens and role permissions (`admin`, `merchant`, `developer`) before invoking route handlers.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `GET` arrives at `/api/admin/stats` (and sibling protected routes) | Enters `requirePortalSession(['admin'])` |
| 2 | `server.ts:170-175` checks `req.headers.authorization` for `Bearer <token>` | Header missing |
| 3 | Handler immediately short-circuits before storage/ledger access | **HTTP 401 `Authentication Required`** |

#### Conclusion
**Fix Verified** - Live HTTP verification against `http://localhost:3000` confirmed `HTTP 401` responses across all unauthenticated admin, merchant, developer, ledger, and compliance endpoints.

---

### Webhook SSRF Blocking
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery (SSRF) |
| Impact | High |
| Affected File | `server.ts`, `src/server/security/crypto-utils.ts:340`, `src/server/webhooks.ts:38` |
| Test Scenario | Authenticated developer submits `POST /api/developer/:id/webhooks` with `"url": "http://169.254.169.254/latest/meta-data/"` |

#### How It Was Fixed
Webhook registration and outbound delivery validate URL syntax and resolve hostnames via DNS (`validateExternalUrlAsync`), rejecting loopback, private CIDRs, link-local metadata endpoints (`169.254.169.254`), and embedded credentials, while blocking automatic HTTP redirects.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Registered test developer receives valid Bearer token and calls `POST /api/developer/:id/webhooks` with `http://169.254.169.254/latest/meta-data/` | Passes auth & ownership check |
| 2 | `validateExternalUrlAsync` calls `validateWebhookUrlSyntax` and `isPrivateOrReservedIp('169.254.169.254')` (`crypto-utils.ts:287`) | Link-local `169.254.0.0/16` matched |
| 3 | Request rejected prior to saving endpoint or making outbound HTTP requests | **HTTP 400 `Invalid Webhook URL`** |

#### Conclusion
**Fix Verified** - Live HTTP test and unit test `SEC-TEST-11` verified that cloud metadata, localhost, loopback, private IP ranges, and `file://` URLs are rejected before storage or outbound fetch.

---

### Fail-Closed Payment Provider Webhook Signature
#### Summary
| Field | Value |
|---|---|
| Issue Type | Forged Webhook Payment Confirmation |
| Impact | Critical |
| Affected File | `server.ts:1740`, `src/server/paystack.ts:197` |
| Test Scenario | `POST /api/paystack/webhook` with missing `x-paystack-signature` and forged signature `"deadbeef"` |

#### How It Was Fixed
`verifyWebhookSignature` strictly returns `false` whenever `webhookSecret` or the signature header is missing or does not match a constant-time HMAC-SHA512 digest, returning `HTTP 401`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/paystack/webhook` passes rate limiting (`WEBHOOK_DELIVERY`) and reaches `server.ts:1732` | Reads `x-paystack-signature` and raw request buffer |
| 2 | `paymentGateway.verifyWebhookSignature(rawBody, signature)` (`src/server/paystack.ts:198`) checks secret and HMAC-SHA512 | Missing/forged signature returns `false` |
| 3 | Handler returns immediately without touching transaction state or balances | **HTTP 401 `Invalid or missing webhook signature`** |

#### Conclusion
**Fix Verified** - Both missing and forged webhook signatures returned `HTTP 401` on the live server and passed unit test `SEC-TEST-12`.

---

### Cross-Tenant API Key Abuse & Idempotency Tampering
#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Tenant Isolation & Payment Parameter Mismatch |
| Impact | High |
| Affected File | `server.ts:340`, `server.ts:1040`, `src/server/storage.ts:628` |
| Test Scenario | (1) Reusing an `Idempotency-Key` with a higher `amount` on `/api/checkout/initialize`; (2) Calling `POST /v1/checkout` with another merchant's `business_id` |

#### How It Was Fixed
Idempotency keys are bound to a SHA-256 digest of `{businessId, amount, currency, channel, environment}` (returning `409` on mismatch), and `/v1/*` API keys bind to the developer's `linkedBusinessId`, returning `403` on cross-merchant targeting.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Repeated `Idempotency-Key` with `amount: 999900` hits `storage.createTransaction` | Compares payload digest against `existing.idempotencyHash` |
| 2 | Digest differs -> throws `IdempotencyConflictError`; `/v1/checkout` detects `requestedBiz !== apiKeyMerchant` | Caught by endpoint guard |
| 3 | Both forged operations are blocked cleanly | **HTTP 409 Conflict** & **HTTP 403 Forbidden** |

#### Conclusion
**Fix Verified** - Verified over live HTTP requests (`409` and `403`) and in automated test `SEC-TEST-13` (alongside all 14/14 passing security suite checks).
