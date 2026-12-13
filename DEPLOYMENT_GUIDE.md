# EasyTranz Production Deployment & Infrastructure Guide

## 1. Environment Topology & Prerequisites

### 1.1 Minimum System Requirements
- **Runtime**: Node.js 20.x LTS or higher
- **Database**: PostgreSQL 15+ (with SSL enabled and synchronous WAL replication)
- **Memory**: 4GB RAM minimum (8GB recommended for production clusters)
- **CPU**: 2 vCPU minimum
- **Disk**: NVMe SSD with automated snapshot support

---

## 2. Secrets Management & Environment Configuration

All production secrets must be provisioned via a dedicated secret manager (AWS Secrets Manager, HashiCorp Vault, or Google Cloud Secret Manager). **Never check plain secrets into source repositories.**

### 2.1 Essential Configuration (`.env.production`)

```bash
# Application Environment
NODE_ENV=production
PORT=3000
APP_URL=https://pay.easytranz.com

# Core Cryptographic Keys (Must be 32+ bytes hex)
EASYTRANZ_MASTER_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
JWT_SIGNING_SECRET=d8e4f1a2b9c7e6f3a1d4c7e8f9b2a1c3d5e7f8a9b1c2d3e4f5a6b7c8d9e0f1a2
SESSION_SECRET=b7c8d9e0f1a2d8e4f1a2b9c7e6f3a1d4c7e8f9b2a1c3d5e7f8a9b1c2d3e4f5a6

# Database Connection (TLS Required)
DATABASE_URL=postgresql://easytranz_admin:SECURE_PASSWORD@db.production.internal:5432/easytranz?sslmode=verify-full

# Redis Cache & Rate Limiting
REDIS_URL=rediss://default:CACHE_PASSWORD@redis.production.internal:6379

# Telco & Banking Clearing Integrations (Production Endpoints)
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

# Admin Security & Dual Authorization Threshold
DUAL_AUTH_SETTLEMENT_THRESHOLD_PESEWAS=1000000 # GH₵10,000.00
```

---

## 3. Automated Build & Verification Pipeline

Run the pre-deployment pipeline to enforce TypeScript compilation, zero linter warnings, and 100% security invariant tests:

```bash
# 1. Install production dependencies
npm ci

# 2. Compile TypeScript & bundle Vite frontend
npm run build

# 3. Execute linting & static analysis
npm run lint

# 4. Run automated security test suite (Ledger, Crypto, Idempotency, Fraud, Lockout)
node -e "import('./src/test/suite.ts').then(m => m.runAllSecurityTests())"
```

---

## 4. Zero-Downtime Rolling Deployment (Docker / PM2)

### 4.1 Production Dockerfile
```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/src/server ./src/server
USER node
EXPOSE 3000
CMD ["npm", "start"]
```

### 4.2 PM2 Ecosystem (`ecosystem.config.cjs`)
```javascript
module.exports = {
  apps: [{
    name: 'easytranz-core',
    script: 'server.ts',
    interpreter: 'tsx',
    instances: 'max',
    exec_mode: 'cluster',
    env_production: {
      NODE_ENV: 'production',
      PORT: 3000
    }
  }]
};
```

---

## 5. Health Probes & Monitoring

EasyTranz exposes standardized operational probes:
- `GET /healthz`: Returns HTTP 200 if the Node event loop and memory limits are normal.
- `GET /readyz`: Verifies database connectivity, ledger integrity, and Redis responsiveness.
- `GET /metrics`: Exports Prometheus-compatible counters for transaction throughput, latencies, rate-limit rejections, and fraud holds.
