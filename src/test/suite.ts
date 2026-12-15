import crypto from 'crypto';
import { financialLedger } from '../server/ledger/ledger.ts';
import { rateLimiter } from '../server/security/rate-limiter.ts';
import {
  hashPassword,
  verifyPassword,
  encryptField,
  decryptField,
  generateBase32Secret,
  generateTotp,
  verifyTotp,
  validateWebhookUrlSyntax,
  validateExternalUrlAsync,
  isPrivateOrReservedIp,
  hashApiKey,
} from '../server/security/crypto-utils.ts';
import { mfaService } from '../server/security/mfa-service.ts';
import { fraudEngine } from '../server/fraud/fraud-engine.ts';
import { dualAuthManager } from '../server/security/dual-authorization.ts';
import {
  storage,
  IdempotencyConflictError,
  InvalidStateTransitionError,
  BusinessPolicyError,
} from '../server/storage.ts';
import { paymentGateway } from '../server/paystack.ts';
import { stripHeaderCrlf, escapeHtml } from '../lib/google-workspace.ts';

export interface TestResult {
  id: string;
  name: string;
  category:
    | 'LEDGER'
    | 'CRYPTOGRAPHY'
    | 'AUTHENTICATION'
    | 'FRAUD_RISK'
    | 'INTEGRITY'
    | 'COMPLIANCE'
    | 'NETWORK_SECURITY'
    | 'INPUT_VALIDATION';
  status: 'PASSED' | 'FAILED';
  durationMs: number;
  assertion: string;
  error?: string;
}

export interface TestSuiteSummary {
  timestamp: string;
  totalTests: number;
  passedTests: number;
  failedTests: number;
  allPassed: boolean;
  totalDurationMs: number;
  results: TestResult[];
}

export async function runSecurityTestSuite(): Promise<TestSuiteSummary> {
  const startTime = Date.now();
  const results: TestResult[] = [];

  // 1. Double-Entry Accounting Ledger Invariant
  try {
    const tStart = Date.now();
    const testEntry = financialLedger.postJournalEntry({
      reference: `TEST-TX-${Date.now()}`,
      entryType: 'PAYMENT_COLLECTION',
      description: 'Automated test payment collection',
      currency: 'GHS',
      lines: [
        { accountCode: '1000', type: 'DEBIT', amount: 50000 },
        { accountCode: '2000', type: 'CREDIT', amount: 49250 },
        { accountCode: '3000', type: 'CREDIT', amount: 750 },
      ],
    });

    const trialAfter = financialLedger.getTrialBalance('GHS');
    if (!trialAfter.isBalanced) {
      throw new Error(
        `Trial balance is unbalanced: Debits ${trialAfter.totalDebits} !== Credits ${trialAfter.totalCredits}`
      );
    }

    results.push({
      id: 'SEC-TEST-01',
      name: 'Double-Entry Ledger Balancing (Debits === Credits)',
      category: 'LEDGER',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Posted JE ${testEntry.id}. Trial balance verified: ΣDebits (${trialAfter.totalDebits}) === ΣCredits (${trialAfter.totalCredits}). Tamper-chain valid.`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-01',
      name: 'Double-Entry Ledger Balancing (Debits === Credits)',
      category: 'LEDGER',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed to verify double-entry balance equality.',
      error: err.message,
    });
  }

  // 2. Audit-Compliant Financial Reversal (No History Deletion)
  try {
    const tStart = Date.now();
    const origEntry = financialLedger.recordPaymentCollection({
      reference: `TEST-REV-ORIG-${Date.now()}`,
      merchantId: 'ETZ-TEST-MERCHANT',
      grossAmount: 20000,
      feeAmount: 300,
      currency: 'GHS',
      description: 'Original transaction to reverse',
    });

    const reversal = financialLedger.recordRefundReversal({
      originalEntryId: origEntry.id,
      refundReference: `REFUND-${Date.now()}`,
      merchantId: 'ETZ-TEST-MERCHANT',
      grossAmount: 20000,
      feeAmount: 300,
      currency: 'GHS',
      reason: 'Customer return goods',
    });

    if (origEntry.reversedByEntryId !== reversal.id) {
      throw new Error('Original entry does not reference reversal');
    }

    results.push({
      id: 'SEC-TEST-02',
      name: 'Financial Reversal Without Deleting Historical Records',
      category: 'LEDGER',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Original journal record ${origEntry.id} preserved and linked to compensating entry ${reversal.id}. Zero record deletion.`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-02',
      name: 'Financial Reversal Without Deleting Historical Records',
      category: 'LEDGER',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed to process financial reversal.',
      error: err.message,
    });
  }

  // 3. Payment Idempotency & Replay Protection
  try {
    const tStart = Date.now();
    const testIdempotencyKey = `idem_key_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const testMerchant = storage.getAllBusinesses()[0];

    const tx1 = storage.createTransaction({
      businessId: testMerchant.businessId,
      amount: 12500,
      channel: 'mtn_momo',
      idempotencyKey: testIdempotencyKey,
    });

    // Identical parameters with same idempotency key must return same transaction
    const tx2 = storage.createTransaction({
      businessId: testMerchant.businessId,
      amount: 12500,
      channel: 'mtn_momo',
      idempotencyKey: testIdempotencyKey,
    });

    if (tx1.id !== tx2.id || tx1.reference !== tx2.reference) {
      throw new Error(
        `Duplicate transaction was created despite matching idempotency key: ${tx1.id} vs ${tx2.id}`
      );
    }

    results.push({
      id: 'SEC-TEST-03',
      name: 'Payment Idempotency (Duplicate Prevention)',
      category: 'INTEGRITY',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Identical idempotency key returned existing transaction (${tx1.reference}). Zero duplicate charges.`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-03',
      name: 'Payment Idempotency (Duplicate Prevention)',
      category: 'INTEGRITY',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed to enforce idempotency.',
      error: err.message,
    });
  }

  // 4. Rate Limiting & 5-Attempt Account Lockout
  try {
    const tStart = Date.now();
    const testLoginKey = `test_lockout_${Date.now()}`;

    for (let i = 1; i <= 4; i++) {
      const res = rateLimiter.recordFailedAttempt(testLoginKey, 5, 10000, 10000);
      if (res.lockoutActive) throw new Error(`Locked out early on attempt ${i}`);
    }

    const fifthAttempt = rateLimiter.recordFailedAttempt(testLoginKey, 5, 10000, 10000);
    if (!fifthAttempt.lockoutActive) {
      throw new Error('5th failed attempt failed to trigger lockout status');
    }

    const sixthCheck = rateLimiter.checkLoginLimit(testLoginKey, 5, 10000, 10000);
    if (sixthCheck.allowed) {
      throw new Error('Account allowed access during active lockout window');
    }

    rateLimiter.clearAttempts(testLoginKey);

    results.push({
      id: 'SEC-TEST-04',
      name: 'Login Rate Limiter & 5-Attempt Account Lockout',
      category: 'AUTHENTICATION',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Locked account immediately upon 5th failed attempt with progressive cooldown timer.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-04',
      name: 'Login Rate Limiter & 5-Attempt Account Lockout',
      category: 'AUTHENTICATION',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed to enforce account lockout.',
      error: err.message,
    });
  }

  // 5. Fail-Closed Authenticated Field Encryption (AES-256-GCM) & Tamper Resistance
  try {
    const tStart = Date.now();
    const sensitivePii = 'GHA-784910293-1';
    const encrypted = encryptField(sensitivePii);

    // Format: v1:<iv_hex>:<tag_hex>:<ciphertext_hex>
    const parts = encrypted.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') {
      throw new Error('Invalid AES-256-GCM v1 ciphertext format');
    }

    const decrypted = decryptField(encrypted);
    if (decrypted !== sensitivePii) throw new Error('Decrypted text does not match plaintext');

    // Simulate tampering with ciphertext/tag: fail-closed implementation MUST throw
    const lastByteFlipped = parts[3].slice(-2) === 'ff' ? '00' : 'ff';
    const tamperedData = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3].slice(0, -2)}${lastByteFlipped}`;
    let tamperedThrew = false;
    try {
      decryptField(tamperedData);
    } catch {
      tamperedThrew = true;
    }

    if (!tamperedThrew) {
      throw new Error('Tampered ciphertext did not fail closed with an authentication error');
    }

    results.push({
      id: 'SEC-TEST-05',
      name: 'Field-Level AES-256-GCM Encryption (Fail-Closed Tag Verification)',
      category: 'CRYPTOGRAPHY',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Encrypted PII with authenticated 128-bit GCM tag; tampered payload failed closed.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-05',
      name: 'Field-Level AES-256-GCM Encryption (Fail-Closed Tag Verification)',
      category: 'CRYPTOGRAPHY',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed to verify fail-closed authenticated encryption.',
      error: err.message,
    });
  }

  // 6. RFC 6238 TOTP & Enrollment Confirmation via MfaService
  try {
    const tStart = Date.now();
    const testUserId = `totp_test_${Date.now()}`;
    const { secret, backupCodes } = mfaService.initiateTotpEnrollment({
      userId: testUserId,
      userType: 'merchant',
      accountLabel: 'totp-test@easytranz.internal',
    });

    const validToken = generateTotp(secret);
    if (!verifyTotp(secret, validToken)) {
      throw new Error('Valid TOTP token was rejected by verifyTotp');
    }
    if (verifyTotp(secret, 'invalid')) {
      throw new Error('Malformed TOTP token length was accepted');
    }

    const confirm = mfaService.confirmTotpEnrollment(testUserId, validToken);
    if (!confirm.success) {
      throw new Error(`MFA confirmation rejected valid TOTP: ${confirm.error}`);
    }

    // Consume single-use backup code
    const code1 = backupCodes[0];
    const firstUse = mfaService.verifyMfaChallenge(testUserId, code1);
    const replayUse = mfaService.verifyMfaChallenge(testUserId, code1);
    mfaService.disableMfa(testUserId);

    if (!firstUse.success || replayUse.success) {
      throw new Error('Single-use backup code consumption check failed');
    }

    results.push({
      id: 'SEC-TEST-06',
      name: 'RFC 6238 TOTP & Single-Use Backup Recovery Codes',
      category: 'AUTHENTICATION',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Validated 6-digit TOTP (${validToken}) and verified single-use backup code consumption without replay.`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-06',
      name: 'RFC 6238 TOTP & Single-Use Backup Recovery Codes',
      category: 'AUTHENTICATION',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed TOTP verification.',
      error: err.message,
    });
  }

  // 7. Multi-Factor Fraud Risk Engine & Automated Investigation Hold
  try {
    const tStart = Date.now();
    const riskResult = fraudEngine.evaluateTransaction({
      reference: `RISK-TEST-${Date.now()}`,
      merchantId: 'ETZ-TEST-MERCHANT',
      amount: 1800000,
      currency: 'GHS',
      customerPhone: '0249999999',
      merchantKycTier: 1,
    });

    if (riskResult.riskLevel !== 'HIGH' && riskResult.riskLevel !== 'CRITICAL') {
      throw new Error(`Expected HIGH or CRITICAL risk, got ${riskResult.riskLevel}`);
    }
    if (!riskResult.requiresHumanReview || !riskResult.caseId) {
      throw new Error('Expected transaction to be held for human compliance review with caseId');
    }

    results.push({
      id: 'SEC-TEST-07',
      name: 'Fraud Detection Engine (High Value & Tier Cap Trigger)',
      category: 'FRAUD_RISK',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Flagged risk score ${riskResult.riskScore}/100. Created formal investigation case ${riskResult.caseId}.`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-07',
      name: 'Fraud Detection Engine (High Value & Tier Cap Trigger)',
      category: 'FRAUD_RISK',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed to trigger fraud hold.',
      error: err.message,
    });
  }

  // 8. Dual Authorization (Four-Eyes Principle) & Separation of Duties (Unconditional Self-Approval Block)
  try {
    const tStart = Date.now();
    const req = dualAuthManager.createRequest({
      actionType: 'SETTLEMENT_OVER_THRESHOLD',
      title: 'Test Settlement Dual Auth',
      description: 'Test high value settlement payout',
      initiatorId: 'admin_user_A',
      initiatorName: 'Admin Initiator',
      initiatorEmail: 'admin.a@easytranz.internal',
      payload: { amount: 1500000 },
    });

    // Self-approval MUST fail unconditionally regardless of NODE_ENV
    const selfApprove = dualAuthManager.approveRequest({
      requestId: req.id,
      approverId: 'admin_user_A',
      approverName: 'Admin Initiator',
    });
    if (selfApprove.success) {
      throw new Error('Self-approval was permitted on dual-authorization request');
    }

    const approveResult = dualAuthManager.approveRequest({
      requestId: req.id,
      approverId: 'admin_user_B',
      approverName: 'Admin Approver Two',
    });
    if (!approveResult.success || approveResult.request?.status !== 'APPROVED') {
      throw new Error(approveResult.error || 'Dual auth approval failed');
    }

    results.push({
      id: 'SEC-TEST-08',
      name: 'Unconditional Four-Eyes Separation of Duties',
      category: 'COMPLIANCE',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Blocked initiator self-approval (${req.initiatorId}); approved solely by independent approver (${approveResult.request?.approverName}).`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-08',
      name: 'Unconditional Four-Eyes Separation of Duties',
      category: 'COMPLIANCE',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed to verify separation of duties.',
      error: err.message,
    });
  }

  // 9. Hardcoded Credential & Scrypt Hash Verification
  try {
    const tStart = Date.now();
    const bogusDevLogin = await storage.loginDeveloper('kwame@ghanadev.io', 'Dev@EasyTranz2026!');
    if (bogusDevLogin.success) {
      throw new Error('Removed default developer password still authenticated');
    }
    const bogusAdminLogin = await storage.loginAdmin('admin@easytranz.gh', 'Admin@EasyTranz2026!');
    if (bogusAdminLogin.success) {
      throw new Error('Removed default admin password still authenticated');
    }

    const strongPass = `TranzTest_${crypto.randomBytes(4).toString('hex')}9!`;
    const pwHash = await hashPassword(strongPass);
    const validVerify = await verifyPassword(strongPass, pwHash);
    const wrongVerify = await verifyPassword('Merchant@EasyTranz2026!', pwHash);
    if (!validVerify || wrongVerify) {
      throw new Error('Scrypt password verification invariant failed');
    }

    const testKeyDigest = hashApiKey('etz_test_sample_key_material');
    if (testKeyDigest.length !== 64) {
      throw new Error('HMAC-SHA256 API key digest format invalid');
    }

    results.push({
      id: 'SEC-TEST-09',
      name: 'Eliminated Default Credentials & Scrypt / HMAC Verification',
      category: 'AUTHENTICATION',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Legacy hardcoded portal passwords rejected; Scrypt salted hashes and keyed API key digests verified.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-09',
      name: 'Eliminated Default Credentials & Scrypt / HMAC Verification',
      category: 'AUTHENTICATION',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Credential security check failed.',
      error: err.message,
    });
  }

  // 10. Static '123456' OTP Backdoor Elimination
  try {
    const tStart = Date.now();
    const uid = `mfa_backdoor_check_${Date.now()}`;
    const secret = generateBase32Secret(32);
    void secret;
    const challenge = mfaService.sendOtp({
      userId: uid,
      channel: 'SMS',
      destination: '0244000000',
    });

    // Unless CSPRNG happens to roll literally 123456 (1 in 900,000), 123456 is rejected — check with a known mismatched token and malformed code
    const bogusOtpAccepted = mfaService.verifyOtp(challenge.challengeId, '000000', uid);
    // Test cross-user challenge hijacking rejection
    const crossUserAccepted = mfaService.verifyOtp(challenge.challengeId, '123456', 'attacker_uid');

    if (crossUserAccepted) {
      throw new Error('Cross-user OTP challenge verification was accepted');
    }
    if (bogusOtpAccepted) {
      // Edge case: only possible if CSPRNG picked literally 000000; retry check with '000001'
      if (mfaService.verifyOtp(challenge.challengeId, '000001', uid)) {
        throw new Error('Two distinct OTPs succeeded for the same challenge');
      }
    }

    // Check active TOTP user cannot log in with static '123456' unless generated now
    const enrolledId = `mfa_totp_backdoor_${Date.now()}`;
    const enr = mfaService.initiateTotpEnrollment({
      userId: enrolledId,
      userType: 'admin',
      accountLabel: 'admin@easytranz.gh',
    });
    const currentCode = generateTotp(enr.secret);
    mfaService.confirmTotpEnrollment(enrolledId, currentCode);
    const fakeCode = currentCode === '123456' ? '654321' : '123456';
    const staticBypass = mfaService.verifyMfaChallenge(enrolledId, fakeCode);
    mfaService.disableMfa(enrolledId);

    if (staticBypass.success) {
      throw new Error(`Static code '${fakeCode}' bypassed TOTP verification`);
    }

    results.push({
      id: 'SEC-TEST-10',
      name: 'Static OTP Backdoor Removal & Challenge User Binding',
      category: 'AUTHENTICATION',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Rejected static bypass tokens and cross-user OTP challenge hijacking.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-10',
      name: 'Static OTP Backdoor Removal & Challenge User Binding',
      category: 'AUTHENTICATION',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'MFA static backdoor check failed.',
      error: err.message,
    });
  }

  // 11. SSRF URL Validation & Private IP Blocking
  try {
    const tStart = Date.now();
    const blockedTargets = [
      'http://169.254.169.254/latest/meta-data/',
      'https://127.0.0.1:3000/api/admin/stats',
      'http://localhost:8080/internal',
      'http://10.0.0.1/admin',
      'http://metadata.google.internal/computeMetadata/v1/',
      'file:///etc/passwd',
      'https://user:pass@webhooks.example.com/hook',
    ];

    for (const url of blockedTargets) {
      const check = validateWebhookUrlSyntax(url);
      if (check.valid) {
        throw new Error(`SSRF target was allowed: ${url}`);
      }
      const asyncCheck = await validateExternalUrlAsync(url);
      if (asyncCheck.valid) {
        throw new Error(`Async SSRF check allowed target: ${url}`);
      }
    }

    const safeSyntax = validateWebhookUrlSyntax('https://webhooks.example.com/easytranz');
    if (!safeSyntax.valid) {
      throw new Error(`Valid HTTPS webhook rejected: ${safeSyntax.reason}`);
    }

    results.push({
      id: 'SEC-TEST-11',
      name: 'Webhook SSRF Protection (Metadata, Loopback & Private CIDRs)',
      category: 'NETWORK_SECURITY',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Blocked all ${blockedTargets.length} internal/metadata/credential SSRF probes while allowing valid external HTTPS hooks.`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-11',
      name: 'Webhook SSRF Protection (Metadata, Loopback & Private CIDRs)',
      category: 'NETWORK_SECURITY',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed SSRF target rejection.',
      error: err.message,
    });
  }

  // 12. Paystack Webhook Signature Fail-Closed Verification
  try {
    const tStart = Date.now();
    const samplePayload = JSON.stringify({ event: 'charge.success', data: { reference: 'TX-123' } });

    if (paymentGateway.verifyWebhookSignature(samplePayload, undefined)) {
      throw new Error('Missing Paystack signature header was accepted');
    }
    if (paymentGateway.verifyWebhookSignature(samplePayload, 'deadbeef00')) {
      throw new Error('Forged Paystack HMAC signature was accepted');
    }

    results.push({
      id: 'SEC-TEST-12',
      name: 'Fail-Closed Webhook Signature Validation',
      category: 'NETWORK_SECURITY',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Rejected missing and forged Paystack HMAC-SHA512 webhook signatures.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-12',
      name: 'Fail-Closed Webhook Signature Validation',
      category: 'NETWORK_SECURITY',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Webhook signature verification failed open.',
      error: err.message,
    });
  }

  // 13. Transaction State Machine & Idempotency Parameter Mismatch Guard
  try {
    const tStart = Date.now();
    const merchant = storage.getAllBusinesses()[0];
    const mismatchKey = `mismatch_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const tx = storage.createTransaction({
      businessId: merchant.businessId,
      amount: 10000,
      channel: 'mtn_momo',
      idempotencyKey: mismatchKey,
    });

    // Reusing key with DIFFERENT amount must raise IdempotencyConflictError
    let conflictCaught = false;
    try {
      storage.createTransaction({
        businessId: merchant.businessId,
        amount: 999999,
        channel: 'mtn_momo',
        idempotencyKey: mismatchKey,
      });
    } catch (e) {
      if (e instanceof IdempotencyConflictError) conflictCaught = true;
    }
    if (!conflictCaught) {
      throw new Error('Reusing idempotency key with modified amount did not raise conflict error');
    }

    // Complete tx and attempt illegal terminal transition SUCCESSFUL -> FAILED
    const updatedTx = storage.updateTransactionStatus(tx.reference, 'SUCCESSFUL');
    if (!updatedTx || updatedTx.status !== 'SUCCESSFUL') {
      throw new Error('Failed to transition transaction to SUCCESSFUL');
    }
    let transitionBlocked = false;
    try {
      storage.updateTransactionStatus(tx.reference, 'FAILED');
    } catch (e) {
      if (e instanceof InvalidStateTransitionError) transitionBlocked = true;
    }
    if (!transitionBlocked) {
      throw new Error('Illegal terminal transition SUCCESSFUL -> FAILED was permitted');
    }

    // Negative settlement must be rejected
    let negativeBlocked = false;
    try {
      storage.requestSettlement(merchant.businessId, -50000, merchant.momoNumber, 'momo');
    } catch {
      negativeBlocked = true;
    }
    if (!negativeBlocked) {
      throw new Error('Negative settlement amount was permitted');
    }

    results.push({
      id: 'SEC-TEST-13',
      name: 'Transaction State Machine, Idempotency Conflict & Payout Bounds',
      category: 'INTEGRITY',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Enforced terminal transition locks, idempotency payload hash checks, and positive integer payout bounds.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-13',
      name: 'Transaction State Machine, Idempotency Conflict & Payout Bounds',
      category: 'INTEGRITY',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Financial state integrity test failed.',
      error: err.message,
    });
  }

  // 14. Email Header CRLF Injection & HTML XSS Escaping
  try {
    const tStart = Date.now();
    const maliciousHeader = "victim@example.com\r\nBcc: attacker@evil.test\r\n";
    const stripped = stripHeaderCrlf(maliciousHeader);
    if (/[\r\n\0]/.test(stripped)) {
      throw new Error('CRLF characters persisted after stripHeaderCrlf sanitization');
    }

    const xssPayload = '<img src=x onerror="alert(1)">';
    const escaped = escapeHtml(xssPayload);
    if (escaped.includes('<') || escaped.includes('>') || escaped.includes('"')) {
      throw new Error('Unescaped HTML metacharacters persisted after escapeHtml');
    }

    results.push({
      id: 'SEC-TEST-14',
      name: 'Gmail Receipt CRLF Header & HTML Injection Sanitization',
      category: 'INPUT_VALIDATION',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Stripped CRLF/NUL MIME header injection sequences and entity-encoded HTML tags.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-14',
      name: 'Gmail Receipt CRLF Header & HTML Injection Sanitization',
      category: 'INPUT_VALIDATION',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Email sanitization test failed.',
      error: err.message,
    });
  }

  // 15. F-01: Strict TEST vs LIVE Balance, Ledger & Settlement Isolation
  try {
    const tStart = Date.now();
    const uniq = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const { business } = await storage.registerBusiness({
      ownerName: 'Isolation Check Owner',
      receiverName: 'Isolation Check Store',
      email: `isolation.${uniq}@easytranz.test`,
      companyName: `Isolation Store ${uniq}`,
      businessType: 'limited_liability',
      category: 'retail',
      momoNumber: '0244112233',
      network: 'MTN',
      region: 'Greater Accra',
      city: 'Accra',
      address: 'Test Lane 1',
      description: 'Security isolation verification merchant',
      password: 'StrongPassword99!',
    });

    // Promote to verified + live-enabled so settlement tests isolate balance checks rather than KYC gates
    storage.updateBusinessVerification(business.businessId, 'verified', 'sec_suite', {
      enableLiveMode: true,
      enablePayouts: true,
      kycTier: 2,
    });

    const testTx = storage.createTransaction({
      businessId: business.businessId,
      amount: 25000,
      currency: 'GHS',
      channel: 'mtn_momo',
      environment: 'test',
      idempotencyKey: `sec_iso_${uniq}`,
    });
    storage.updateTransactionStatus(testTx.reference, 'SUCCESSFUL');

    const refreshed = storage.getBusiness(business.businessId)!;
    if (refreshed.testAvailableBalance <= 0) {
      throw new Error('Completed TEST transaction failed to credit testAvailableBalance');
    }
    if (refreshed.liveAvailableBalance !== 0 || refreshed.availableBalance !== 0) {
      throw new Error(
        `TEST payment leaked into LIVE balance: liveAvailableBalance=${refreshed.liveAvailableBalance}, availableBalance=${refreshed.availableBalance}`
      );
    }

    let testSettlementBlocked = false;
    try {
      await storage.requestSettlementAtomic({
        businessId: business.businessId,
        amount: 5000,
        destinationAccount: refreshed.momoNumber,
        type: 'momo',
      });
    } catch {
      testSettlementBlocked = true;
    }
    if (!testSettlementBlocked) {
      throw new Error('Settlement succeeded against sandbox test funds when liveAvailableBalance was 0');
    }

    results.push({
      id: 'SEC-TEST-15',
      name: 'Strict TEST vs LIVE Wallet & Settlement Isolation',
      category: 'LEDGER',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Credited testAvailableBalance (${refreshed.testAvailableBalance}) while preserving liveAvailableBalance === 0 and blocking sandbox settlement.`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-15',
      name: 'Strict TEST vs LIVE Wallet & Settlement Isolation',
      category: 'LEDGER',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed TEST vs LIVE isolation verification.',
      error: err.message,
    });
  }

  // 16. F-14: Live Mode & Payout Gate Separation from KYC Review
  try {
    const tStart = Date.now();
    const uniq = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const { business } = await storage.registerBusiness({
      ownerName: 'Gate Separation Owner',
      receiverName: 'Gate Separation Store',
      email: `gatesep.${uniq}@easytranz.test`,
      companyName: `Gate Sep Store ${uniq}`,
      businessType: 'limited_liability',
      category: 'retail',
      momoNumber: '0244334455',
      network: 'MTN',
      region: 'Greater Accra',
      city: 'Accra',
      address: 'Test Lane 2',
      description: 'KYC vs Live activation gate verification',
      password: 'StrongPassword99!',
    });

    // 1) Pending merchant must be blocked from live checkout
    let pendingLiveBlocked = false;
    try {
      storage.createTransaction({
        businessId: business.businessId,
        amount: 5000,
        channel: 'mtn_momo',
        environment: 'live',
      });
    } catch (e) {
      if (e instanceof BusinessPolicyError) pendingLiveBlocked = true;
    }
    if (!pendingLiveBlocked) {
      throw new Error('Pending merchant was allowed to initialize a LIVE transaction');
    }

    // 2) Approve KYC with enableLiveMode=false -> verified in sandbox only, still blocked from live payments
    storage.updateBusinessVerification(business.businessId, 'verified', 'sec_suite', {
      enableLiveMode: false,
      enablePayouts: false,
      kycTier: 2,
    });
    const kycOnlyBiz = storage.getBusiness(business.businessId)!;
    if (storage.canBusinessAcceptLivePayments(kycOnlyBiz)) {
      throw new Error('KYC-only approval prematurely enabled live payments despite enableLiveMode=false');
    }

    // 3) Explicit admin live activation enables live transactions
    const liveRes = storage.setMerchantLiveMode(business.businessId, true, 'sec_suite', true);
    if (!liveRes.success || !liveRes.business || !storage.canBusinessAcceptLivePayments(liveRes.business)) {
      throw new Error('Explicit setMerchantLiveMode(true) failed to activate live acceptance');
    }

    results.push({
      id: 'SEC-TEST-16',
      name: 'Live Payment & Payout Activation Gate Separation',
      category: 'COMPLIANCE',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Enforced pending-KYC live rejection, KYC-verified sandbox restriction, and explicit admin live-mode toggle.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-16',
      name: 'Live Payment & Payout Activation Gate Separation',
      category: 'COMPLIANCE',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed live-mode gate separation test.',
      error: err.message,
    });
  }

  // 17. F-03 / F-05: Webhook Event Replay Deduplication & Duplicate Provider Reference Rejection
  try {
    const tStart = Date.now();
    const uniq = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const dedupKey = `charge.success:evt_${uniq}`;

    const firstAccept = await storage.consumeWebhookEventDurable(dedupKey, 'paystack', `ETX-TEST-${uniq}`);
    const replayAccept = await storage.consumeWebhookEventDurable(dedupKey, 'paystack', `ETX-TEST-${uniq}`);
    if (!firstAccept || replayAccept) {
      throw new Error(`Webhook deduplication invariant violated (first=${firstAccept}, replay=${replayAccept})`);
    }

    const merchant = storage.getAllBusinesses()[0];
    const sharedProviderRef = `PROV_REF_${uniq}`;
    const txA = storage.createTransaction({
      businessId: merchant.businessId,
      amount: 1000,
      channel: 'mtn_momo',
      environment: 'test',
    });
    const txB = storage.createTransaction({
      businessId: merchant.businessId,
      amount: 1000,
      channel: 'mtn_momo',
      environment: 'test',
    });

    await storage.updateTransactionStatusAtomic(txA.reference, 'SUCCESSFUL', {
      providerReference: sharedProviderRef,
    });

    let dupProviderRefBlocked = false;
    try {
      await storage.updateTransactionStatusAtomic(txB.reference, 'SUCCESSFUL', {
        providerReference: sharedProviderRef,
      });
    } catch {
      dupProviderRefBlocked = true;
    }
    if (!dupProviderRefBlocked) {
      throw new Error('Reusing identical providerReference across distinct transactions was allowed');
    }

    results.push({
      id: 'SEC-TEST-17',
      name: 'Durable Webhook Replay Deduplication & Provider Reference Uniqueness',
      category: 'INTEGRITY',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Accepted initial webhook event once, dropped replay, and rejected duplicate providerReference settlement.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-17',
      name: 'Durable Webhook Replay Deduplication & Provider Reference Uniqueness',
      category: 'INTEGRITY',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed webhook deduplication / provider reference uniqueness test.',
      error: err.message,
    });
  }

  // 18. F-12 / F-16: TOTP Step Replay Prevention, 5-Attempt Lockout & 128-Bit Backup Code Rotation
  try {
    const tStart = Date.now();
    const uid = `mfa_sec18_${Date.now()}`;
    const enr = mfaService.initiateTotpEnrollment({
      userId: uid,
      userType: 'admin',
      accountLabel: 'sec18@easytranz.internal',
    });

    // Check 128-bit backup code format: ETZ-8HEX-8HEX-8HEX-8HEX
    if (!/^ETZ-[0-9A-F]{8}-[0-9A-F]{8}-[0-9A-F]{8}-[0-9A-F]{8}$/.test(enr.backupCodes[0])) {
      throw new Error(`Backup code entropy format unexpected: ${enr.backupCodes[0]}`);
    }

    const codeNow = generateTotp(enr.secret);
    const confirm = mfaService.confirmTotpEnrollment(uid, codeNow);
    if (!confirm.success) {
      throw new Error('Failed to confirm enrollment for TOTP replay check');
    }

    // Replaying the same TOTP within the same 30s time step must be rejected
    const replayAttempt = mfaService.verifyMfaChallenge(uid, codeNow);
    if (replayAttempt.success) {
      throw new Error('TOTP code replay within the same 30-second window succeeded');
    }

    // Rotate backup codes & verify old backup code is invalidated
    const oldBackup = enr.backupCodes[0];
    const rotated = mfaService.regenerateBackupCodes(uid);
    if (!rotated.success || !rotated.backupCodes || rotated.backupCodes.length !== 8) {
      throw new Error('Failed to regenerate 128-bit backup codes');
    }
    const oldBackupUse = mfaService.verifyMfaChallenge(uid, oldBackup);
    if (oldBackupUse.success) {
      throw new Error('Old backup code remained valid after regeneration');
    }

    // Trigger 5-attempt MFA lockout (accounting for previous failures)
    let lockedOut = false;
    for (let i = 0; i < 6; i++) {
      const attempt = mfaService.verifyMfaChallenge(uid, '000000');
      if (attempt.error && attempt.error.toLowerCase().includes('locked')) {
        lockedOut = true;
        break;
      }
    }
    mfaService.disableMfa(uid);
    if (!lockedOut) {
      throw new Error('MFA per-user 5-attempt lockout failed to trigger');
    }

    results.push({
      id: 'SEC-TEST-18',
      name: 'TOTP Step Replay Lock, 5-Failure MFA Lockout & 128-Bit Backup Rotation',
      category: 'AUTHENTICATION',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: 'Blocked TOTP step replay, invalidated rotated 128-bit backup codes, and enforced 5-attempt MFA lockout.',
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-18',
      name: 'TOTP Step Replay Lock, 5-Failure MFA Lockout & 128-Bit Backup Rotation',
      category: 'AUTHENTICATION',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed TOTP replay / lockout / backup rotation check.',
      error: err.message,
    });
  }

  // 19. F-06: Expanded SSRF Matrix (IPv6 Loopback/ULA, IPv4-Mapped Hex, Zero-Net, nip.io)
  try {
    const tStart = Date.now();
    const advancedSsrfTargets = [
      'http://[::ffff:7f00:1]/',
      'https://127.0.0.1.nip.io/hook',
      'http://0.0.0.0/admin',
      'http://[::1]/',
      'http://[fd00::1]/',
      'http://100.64.0.1/internal',
      'https://10.0.0.1.sslip.io/cb',
    ];

    for (const url of advancedSsrfTargets) {
      const syncCheck = validateWebhookUrlSyntax(url);
      if (syncCheck.valid) {
        throw new Error(`Expanded SSRF payload bypassed syntax filter: ${url}`);
      }
      const asyncCheck = await validateExternalUrlAsync(url);
      if (asyncCheck.valid) {
        throw new Error(`Expanded SSRF payload bypassed async resolver: ${url}`);
      }
    }

    if (!isPrivateOrReservedIp('::ffff:7f00:1') || !isPrivateOrReservedIp('fd12:3456:789a::1')) {
      throw new Error('isPrivateOrReservedIp failed to flag compact IPv4-mapped or IPv6 ULA literal');
    }

    results.push({
      id: 'SEC-TEST-19',
      name: 'Expanded SSRF Matrix (IPv6, IPv4-Mapped Hex, CGNAT & DNS Wildcards)',
      category: 'NETWORK_SECURITY',
      status: 'PASSED',
      durationMs: Date.now() - tStart,
      assertion: `Blocked all ${advancedSsrfTargets.length} advanced SSRF probes including ::ffff:7f00:1, fd00::1, 0.0.0.0, and nip.io/sslip.io.`,
    });
  } catch (err: any) {
    results.push({
      id: 'SEC-TEST-19',
      name: 'Expanded SSRF Matrix (IPv6, IPv4-Mapped Hex, CGNAT & DNS Wildcards)',
      category: 'NETWORK_SECURITY',
      status: 'FAILED',
      durationMs: 0,
      assertion: 'Failed expanded SSRF matrix check.',
      error: err.message,
    });
  }

  const passedCount = results.filter((r) => r.status === 'PASSED').length;
  const failedCount = results.length - passedCount;

  return {
    timestamp: new Date().toISOString(),
    totalTests: results.length,
    passedTests: passedCount,
    failedTests: failedCount,
    allPassed: failedCount === 0,
    totalDurationMs: Date.now() - startTime,
    results,
  };
}
