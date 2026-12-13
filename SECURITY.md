# EasyTranz Security Architecture & Threat Model

## 1. Executive Summary

EasyTranz is architected under zero-trust principles and defensive-in-depth security engineering to meet the exacting standards of Bank of Ghana Payment Systems and Services Act (Act 987), PCI-DSS Level 1 specifications, and the Data Protection Act, 2012 (Act 843). Every layer—from edge routing and HTTP transport to state storage and double-entry ledger accounting—is designed to withstand malicious attacks, prevent insider fraud, and guarantee financial consistency.

---

## 2. Threat Modeling & Attack Surface

EasyTranz mitigates primary threat vectors using dedicated architectural layers:

| Threat Vector | Mitigation Strategy | Implementation |
| :--- | :--- | :--- |
| **Credential Stuffing & Brute Force** | Multi-tiered sliding window rate limiting + progressive lockout | 5 failed attempts locks IP/Account for 15 minutes (`src/server/security/rate-limiter.ts`). Passwords hashed with salted `scrypt`. |
| **Session Hijacking & Fixation** | Cryptographic token rotation + Device Fingerprinting | Session tokens rotated on auth level changes. Idle expiration (2h) and absolute expiration (24h) enforced with User-Agent/IP binding (`src/server/security/session-manager.ts`). |
| **Replay & Idempotency Attacks** | Client-generated UUIDv4 Idempotency Keys | `x-idempotency-key` validated server-side. Cached responses returned for identical payloads; conflicting concurrent requests locked atomically (`server.ts`, `storage.ts`). |
| **Tampering & Balance Manipulation** | Immutable Double-Entry Ledger | Merchant available balances are strictly calculated from verified ledger credits minus debits (`src/server/ledger/ledger.ts`). Direct balance modification is prohibited. |
| **PII & Cardholder Data Leakage** | AES-256-GCM Authenticated Field Encryption | National ID numbers, bank account numbers, and sensitive KYC documents are encrypted at rest with unique 96-bit IVs and 128-bit authentication tags (`crypto-utils.ts`). |
| **Insider Collusion / Rogue Admin** | Four-Eyes Dual Authorization Rule | Payouts, settlements > GH₵10,000, and fee changes require two distinct administrators (Initiator ≠ Approver) (`dual-authorization.ts`). |
| **Webhook Spoofing** | HMAC-SHA256 Signatures with Timestamp Window | Webhook payloads are hashed with merchant endpoint secrets. Merchants verify signatures with a 5-minute replay tolerance window (`x-easytranz-signature`). |

---

## 3. Cryptographic Standards & Key Management

### 3.1 Password Storage
- **Algorithm**: `scrypt` (N=16384, r=8, p=1, keylen=64) via Node.js native `crypto.scrypt`.
- **Salt**: 16 bytes cryptographically secure random bytes generated via `randomBytes(16)`.
- **Verification**: Evaluated with `crypto.timingSafeEqual` to prevent timing attacks.

### 3.2 Data at Rest Encryption
- **Cipher**: `aes-256-gcm` (Authenticated Encryption with Associated Data).
- **IV / Nonce**: 12 bytes (`randomBytes(12)`) per field, never reused.
- **Tag**: 16 bytes authentication tag generated on encryption and verified on decryption.
- **Key Hierarchy**: Master key derived from `EASYTRANZ_MASTER_KEY` environment secret; per-tenant subkeys derived via HKDF-SHA256.

### 3.3 Multi-Factor Authentication (MFA)
- **Algorithm**: RFC 6238 TOTP (Time-based One-Time Password) over HMAC-SHA1.
- **Parameters**: 6-digit codes, 30-second time step, Base32 secret formatting.
- **Drift Tolerance**: ±1 time step (±30 seconds) to accommodate network clock drift.
- **Replay Prevention**: Verified tokens are stored in cache with 60-second TTL to prevent code reuse.
- **Recovery**: 8 single-use 10-character backup codes hashed with SHA-256 at rest.

---

## 4. Session & Identity Lifecycle

```
[ Unauthenticated Client ]
        │
        ├── 1. POST /api/business/login or /api/admin/login
        │      (Passes Rate Limiter: max 5 attempts/15min)
        ▼
[ Authentication Verification ]
        │
        ├── Invalid Credentials ──> Increment lockout counter ──> Return 401
        │
        └── Valid Credentials
                │
                ├── MFA Enabled?
                │      ├── YES ──> Issue Temporary Session (5-min TTL, scope: mfa_pending)
                │      │           Prompt for TOTP / SMS OTP
                │      │           POST /api/security/mfa/verify
                │      └── NO  ──> Proceed (Warning: MFA mandatory for Admins)
                ▼
[ Session Generation & Rotation ]
        ├── Generate cryptographically random 64-char hex session token
        ├── Bind to Client IP + SHA-256(User-Agent) Device Fingerprint
        ├── Store in Session Store (Idle TTL: 2h, Absolute TTL: 24h)
        ├── Transmit via secure HTTP headers / authenticated session state
        ▼
[ Continuous Session Authorization ]
        ├── Match IP & User-Agent on every protected endpoint
        ├── Enforce Step-Up Authentication for sensitive actions (settlements, API key generation)
        └── Session Revocation: user-initiated "Sign out all devices" terminates all active sessions
```

---

## 5. Network & HTTP Transport Security

Every HTTP response from EasyTranz includes the following enterprise security headers:

```http
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN
X-XSS-Protection: 1; mode=block
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(self)
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https:;
```

---

## 6. Vulnerability Disclosure & Bug Bounty

Security researchers and audit partners are invited to report potential vulnerabilities responsibly:
- **Email**: `security@easytranz.com`
- **PGP Fingerprint**: `4A8E 9B21 3F10 889C 7721  E280 148B D33A 90FE B10C`
- **SLA**: Initial response within 4 hours; critical mitigation patch within 24 hours.
