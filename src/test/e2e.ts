import assert from 'node:assert/strict';
import 'dotenv/config';
import { runSecurityTestSuite } from './suite.ts';
import { dbRepository } from '../db/repository.ts';
import { paymentQueue } from '../server/queue/payment-queue.ts';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';

async function check(name: string, fn: () => Promise<void>) {
  const started = Date.now();
  try {
    await fn();
    console.log(`PASS [${Date.now() - started}ms]: ${name}`);
    return true;
  } catch (err: any) {
    console.error(`FAIL [${Date.now() - started}ms]: ${name} -> ${err?.message || err}`);
    return false;
  }
}

async function runE2E() {
  const outcomes: boolean[] = [];

  // 1. Embedded cryptographic & ledger security test suite
  outcomes.push(
    await check('Security Test Suite (Ledger, Crypto, RBAC, SSRF, Fraud, Dual Auth)', async () => {
      const report = await runSecurityTestSuite();
      assert.equal(report.allPassed, true, `Failed security assertions: ${report.results.filter((r) => r.status === 'FAILED').map((r) => r.name).join(', ')}`);
      assert.ok(report.totalTests >= 10);
    })
  );

  // 2. Cloud SQL PostgreSQL hydration verification (when configured)
  outcomes.push(
    await check('Cloud SQL PostgreSQL Repository Hydration', async () => {
      if (!process.env.SQL_HOST && !process.env.DATABASE_URL) {
        return;
      }
      const state = await dbRepository.loadAllState();
      assert.ok(state !== null, 'loadAllState returned null despite SQL_HOST configuration');
      assert.ok(Array.isArray(state.businesses), 'businesses table array missing');
      assert.ok(Array.isArray(state.transactions), 'transactions table array missing');
    })
  );

  // Check if live HTTP server is reachable on port 3000 before HTTP integration checks
  let serverUp = false;
  try {
    const ping = await fetch(`${BASE_URL}/healthz`);
    serverUp = ping.ok;
  } catch {
    serverUp = false;
  }

  if (!serverUp) {
    console.error(`FAIL: Server not reachable at ${BASE_URL}/healthz`);
    outcomes.push(false);
  } else {
    // 3. Health, readiness & live provider gateway capabilities
    outcomes.push(
      await check('Health, Readiness & Live Gateway Capabilities', async () => {
        const [hz, rz, gw] = await Promise.all([
          fetch(`${BASE_URL}/healthz`),
          fetch(`${BASE_URL}/readyz`),
          fetch(`${BASE_URL}/api/gateway/status`),
        ]);
        assert.equal(hz.status, 200);
        assert.equal(rz.status, 200);
        assert.equal(gw.status, 200);
        const gwJson: any = await gw.json();
        assert.equal(typeof gwJson.transfersSupported, 'boolean');
        assert.equal(typeof gwJson.refundsSupported, 'boolean');
      })
    );

    // 4. Strict server-side RBAC on protected endpoints
    outcomes.push(
      await check('Unauthenticated Protected Routes Blocked (401)', async () => {
        const res = await fetch(`${BASE_URL}/api/businesses`);
        assert.equal(res.status, 401);
        const kycRes = await fetch(`${BASE_URL}/api/business/ETZ-GH-8F29K7X4/kyc`);
        assert.equal(kycRes.status, 401);
      })
    );

    // 5. End-to-End Customer Checkout Initialization -> Process -> Receipt Masking
    outcomes.push(
      await check('Checkout Initialize -> Process -> Masked Public Receipt', async () => {
        const initRes = await fetch(`${BASE_URL}/api/checkout/initialize`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': `e2e_chk_${Date.now()}`,
          },
          body: JSON.stringify({
            businessId: 'ETZ-GH-8F29K7X4',
            amount: 3500,
            currency: 'GHS',
            channel: 'mtn_momo',
            environment: 'test',
            customerName: 'E2E Test Shopper',
            customerPhone: '0244998877',
            customerEmail: 'e2e.shopper@example.gh',
          }),
        });
        assert.equal(initRes.status, 200);
        const initJson: any = await initRes.json();
        const txRef = initJson.transaction?.reference || initJson.reference;
        assert.ok(txRef, 'Missing checkout reference');

        const procRes = await fetch(`${BASE_URL}/api/checkout/process`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reference: txRef, simulateFailure: false }),
        });
        assert.equal(procRes.status, 200);
        const procJson: any = await procRes.json();
        assert.equal(procJson.status, 'success');
        assert.equal(procJson.transaction.status, 'SUCCESSFUL');
        assert.equal(procJson.transaction.businessMomoNumber, undefined);

        const statusRes = await fetch(`${BASE_URL}/api/checkout/status/${encodeURIComponent(txRef)}`);
        assert.equal(statusRes.status, 200);
        const statusJson: any = await statusRes.json();
        assert.equal(statusJson.status, 'SUCCESSFUL');
        assert.equal(statusJson.businessMomoNumber, undefined);
      })
    );

    // 6. Developer Registration -> Webhook SSRF Rejection -> /v1/checkout Idempotency & Password Reset Request
    outcomes.push(
      await check('Developer Lifecycle, Webhook SSRF Block, /v1/checkout Idempotency & Recovery', async () => {
        const uniq = Date.now();
        const devEmail = `e2e.dev.${uniq}@example.gh`;
        const regRes = await fetch(`${BASE_URL}/api/developer/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'E2E Dev User',
            email: devEmail,
            phone: '0244776655',
            password: 'StrongDevPassword123',
            appName: 'E2E Commerce App',
            integrationType: 'e_commerce',
          }),
        });
        assert.equal(regRes.status, 201);
        const regJson: any = await regRes.json();
        assert.ok(regJson.token, 'Expected bearer session token on developer register');
        assert.ok(regJson.rawSecretKey, 'Expected initial API secret key on developer register');
        const devId = regJson.developer.id;
        const devToken = regJson.token;
        const apiSecret = regJson.rawSecretKey;

        // SSRF internal URL webhook must be rejected (400)
        const ssrfWhRes = await fetch(`${BASE_URL}/api/developer/${encodeURIComponent(devId)}/webhooks`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${devToken}`,
          },
          body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data', events: ['transaction.successful'] }),
        });
        assert.equal(ssrfWhRes.status, 400);

        // Authenticated /v1/checkout creation + idempotency conflict (409)
        const idemKey = `e2e_v1_${uniq}`;
        const v1First = await fetch(`${BASE_URL}/v1/checkout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiSecret}`,
            'Idempotency-Key': idemKey,
          },
          body: JSON.stringify({
            amount: 5000,
            currency: 'GHS',
            customer: { email: 'buyer@example.gh', phone: '0244000111' },
          }),
        });
        assert.equal(v1First.status, 201);

        const v1Conflict = await fetch(`${BASE_URL}/v1/checkout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiSecret}`,
            'Idempotency-Key': idemKey,
          },
          body: JSON.stringify({
            amount: 7500,
            currency: 'GHS',
            customer: { email: 'buyer@example.gh', phone: '0244000111' },
          }),
        });
        assert.equal(v1Conflict.status, 409);

        // Password reset request returns masked destination without leaking plaintext OTP
        const resetRes = await fetch(`${BASE_URL}/api/auth/password-reset/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountType: 'developer', identifier: devEmail }),
        });
        assert.equal(resetRes.status, 200);
        const resetJson: any = await resetRes.json();
        assert.equal(resetJson.status, 'sent');
        assert.equal(resetJson.otp, undefined);

        // Cross-tenant denial: developer token reading flagship merchant business record or another developer's keys -> 403
        const crossBizRes = await fetch(`${BASE_URL}/api/business/ETZ-GH-8F29K7X4`, {
          headers: { Authorization: `Bearer ${devToken}` },
        });
        assert.equal(crossBizRes.status, 403);
        const crossKeysRes = await fetch(`${BASE_URL}/api/developer/other_dev_id_123/keys`, {
          headers: { Authorization: `Bearer ${devToken}` },
        });
        assert.equal(crossKeysRes.status, 403);

        // New developer's linked merchant is pending KYC -> LIVE checkout initialization MUST be blocked (403)
        const linkedBizId = regJson.developer.linkedBusinessId;
        assert.ok(linkedBizId, 'Expected linkedBusinessId on new developer');
        const unverifiedLiveRes = await fetch(`${BASE_URL}/api/checkout/initialize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            businessId: linkedBizId,
            amount: 5000,
            currency: 'GHS',
            channel: 'mtn_momo',
            environment: 'live',
            customerName: 'Unverified Live Probe',
            customerPhone: '0244000111',
          }),
        });
        assert.equal(unverifiedLiveRes.status, 403);
      })
    );

    // 7. HTTP Security Headers (Strict CSP), CORS Allowlist & Header Spoof Immunity
    outcomes.push(
      await check('Strict CSP Header, CORS Origin Rejection & Header Spoofing Immunity', async () => {
        const rootRes = await fetch(`${BASE_URL}/`);
        assert.equal(rootRes.status, 200);
        const csp = rootRes.headers.get('content-security-policy') || '';
        assert.ok(csp.includes("default-src 'self'"), 'Missing default-src self in CSP');
        const scriptSrcMatch = csp.match(/script-src[^;]*/);
        assert.ok(scriptSrcMatch && !scriptSrcMatch[0].includes("'unsafe-inline'"), `CSP script-src must not permit 'unsafe-inline': ${csp}`);

        const evilOriginRes = await fetch(`${BASE_URL}/api/settings`, {
          headers: { Origin: 'https://evil.example' },
        });
        assert.equal(evilOriginRes.status, 403);

        const spoofRes = await fetch(`${BASE_URL}/api/settings`, {
          headers: { 'X-Forwarded-Host': 'evil.example' },
        });
        assert.equal(spoofRes.status, 200);
        assert.equal(spoofRes.headers.get('access-control-allow-origin'), null);
      })
    );

    // 8. Admin Bootstrap Token Enforcement & Fail-Closed Paystack Webhook Signature Validation
    outcomes.push(
      await check('Admin Bootstrap Token Enforcement & Webhook Signature Rejections', async () => {
        const bootRes = await fetch(`${BASE_URL}/api/admin/bootstrap`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'rogue-admin@evil.example',
            password: 'StrongPassword99!',
            name: 'Rogue Admin',
          }),
        });
        assert.equal(bootRes.status, 403);

        const sampleWebhook = JSON.stringify({
          event: 'charge.success',
          data: { reference: 'ETX-FAKE-REF', amount: 50000, currency: 'GHS' },
        });

        const noSigRes = await fetch(`${BASE_URL}/api/paystack/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: sampleWebhook,
        });
        assert.equal(noSigRes.status, 401);

        const forgedSigRes = await fetch(`${BASE_URL}/api/paystack/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-paystack-signature': 'deadbeef0123456789abcdef',
          },
          body: sampleWebhook,
        });
        assert.equal(forgedSigRes.status, 401);
      })
    );
  }

  paymentQueue.stopWorker();
  const failed = outcomes.filter((o) => !o).length;
  console.log(`\nE2E Summary: ${outcomes.length - failed}/${outcomes.length} checks passed.`);
  process.exit(failed > 0 ? 1 : 0);
}

runE2E().catch((err) => {
  console.error('Fatal E2E runner error:', err);
  paymentQueue.stopWorker();
  process.exit(1);
});
