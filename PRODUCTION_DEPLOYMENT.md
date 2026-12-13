# EasyTranz Production Deployment & Orchestration Guide

## 1. Production Architecture Overview

EasyTranz is deployed via multi-stage containerization orchestrated behind an Nginx load balancer paired with Redis for distributed rate counters and PostgreSQL 15+ for durable ACID transaction storage.

---

## 2. Production Environment Variables (`.env.production`)

```bash
# Core Application Settings
NODE_ENV=production
PORT=3000
APP_URL=https://pay.easytranz.com

# Distributed Redis Cluster
REDIS_URL=redis://:SECURE_REDIS_PASSWORD@redis-cluster.internal:6379

# PostgreSQL Database Connection
DATABASE_URL=postgresql://easytranz_admin:SECURE_DB_PASSWORD@postgres-primary.internal:5432/easytranz?sslmode=verify-full

# Cryptographic Master Secret (Min 64 hex characters)
EASYTRANZ_MASTER_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef

# Telco & Banking Clearing Integrations
MTN_MOMO_API_USER=prod_mtn_user_uuid
MTN_MOMO_API_KEY=prod_mtn_subscription_key
MTN_MOMO_ENVIRONMENT=production
TELECEL_CASH_MERCHANT_ID=prod_telecel_id
GHIPSS_INSTANT_PAY_CLIENT_ID=prod_ghipss_clearing_id

# SMS Gateway (Ghana Telco GSM Network)
SMS_GATEWAY_PROVIDER=hubtel
SMS_API_CLIENT_ID=prod_sms_client_id
SMS_API_CLIENT_SECRET=prod_sms_client_secret
SMS_SENDER_ID=EasyTranz

# Meta WhatsApp Business Platform
WHATSAPP_API_TOKEN=prod_whatsapp_system_user_token
WHATSAPP_PHONE_NUMBER_ID=109284729102938
WHATSAPP_BUSINESS_ACCOUNT_ID=849201928401928
WHATSAPP_WEBHOOK_VERIFY_TOKEN=prod_webhook_verification_secret
```

---

## 3. Deployment Runbook

```bash
# 1. Pull latest production release and build containers
docker-compose -f docker-compose.yml build

# 2. Run database migrations and verify invariants
docker-compose -f docker-compose.yml run --rm app-1 node -e "import('./src/test/suite.ts').then(m => m.runAllSecurityTests())"

# 3. Spin up cluster with zero-downtime rolling update
docker-compose -f docker-compose.yml up -d --scale app-1=1 --scale app-2=1

# 4. Verify container liveness and readiness probes
curl -f http://localhost/healthz
curl -f http://localhost/readyz

# 5. Execute in-process load benchmark
curl -X POST http://localhost/api/security/run-load-test
```

---

## 4. Production Rollback Strategy

If `/readyz` fails or error rates exceed 0.5%:
1. Nginx immediately reroutes traffic to the previous green container release.
2. The failing pod is isolated for log analysis without deleting transaction logs.
3. Database transactions remain protected by immutable double-entry constraints.
