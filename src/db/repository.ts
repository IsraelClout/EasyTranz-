import crypto from 'crypto';
import { eq, ne, and, desc } from 'drizzle-orm';
import { db, pool, isDatabaseConfigured, redactConnectionString } from './index.ts';
import {
  merchants,
  transactions,
  developerAccounts,
  apiKeys,
  webhookEndpoints,
  webhookDeliveries,
  webhookReplayEvents,
  settlements,
  refunds,
  ledgerEntries,
  auditLogs,
  portalSessions,
  mfaEnrollments,
  mfaChallenges,
  notificationPreferences,
  adminCredentials,
  adminBootstrapTokens,
  platformSettingsTable,
  smsMessages,
  kycRecords,
  fraudCases,
  dualAuthRequests,
} from './schema.ts';
import {
  Business,
  Transaction,
  DeveloperAccount,
  ApiKey,
  WebhookEndpoint,
  WebhookDelivery,
  Settlement,
  Refund,
  AuditLog,
  AdminUser,
  PlatformSettings,
  SmsMessage,
  AuthSession,
  EnvironmentMode,
  TransactionStatus,
} from '../types/index.ts';
import { encryptField, decryptField, safeStringEqual } from '../server/security/crypto-utils.ts';
import type { JournalEntry } from '../server/ledger/ledger.ts';
import type { MfaEnrollment, PendingLoginChallenge } from '../server/security/mfa-service.ts';
import type { NotificationPreferences } from '../server/notifications/unified-notifier.ts';
import type { KycRecord } from '../server/compliance/aml-service.ts';
import type { FraudCase } from '../server/fraud/fraud-engine.ts';
import type { PendingAuthorizationRequest } from '../server/security/dual-authorization.ts';

export function isCloudSqlConfigured(): boolean {
  return isDatabaseConfigured();
}

function safeFire(label: string, fn: () => Promise<any>): void {
  if (!isCloudSqlConfigured()) return;
  fn().catch((err) => {
    console.error(`[CloudSQL Repo Error:${label}]`, redactConnectionString(err?.message || String(err)));
  });
}

export interface PersistedSessionRecord extends AuthSession {
  tokenHash: string;
}

export interface PersistedAdminRecord extends AdminUser {
  passwordHash: string;
  passwordClaimed: boolean;
  mustEnrollMfa: boolean;
}

export interface HydratedSystemState {
  businesses: Business[];
  transactions: Transaction[];
  developers: DeveloperAccount[];
  apiKeys: ApiKey[];
  webhookEndpoints: WebhookEndpoint[];
  webhookDeliveries: WebhookDelivery[];
  settlements: (Settlement & { providerTransferCode?: string })[];
  refunds: (Refund & { providerRefundId?: string })[];
  ledgerEntries: JournalEntry[];
  auditLogs: AuditLog[];
  smsMessages: (SmsMessage & { externalId?: string })[];
  sessions: PersistedSessionRecord[];
  mfaEnrollments: MfaEnrollment[];
  notificationPreferences: NotificationPreferences[];
  adminAccounts: PersistedAdminRecord[];
  platformSettings: PlatformSettings | null;
  kycRecords: KycRecord[];
  fraudCases: FraudCase[];
  dualAuthRequests: PendingAuthorizationRequest[];
}

function isTransientDbError(err: any): boolean {
  const code = String(err?.code || err?.cause?.code || '');
  const msg = String(err?.message || err?.cause?.message || '').toLowerCase();
  return (
    code === 'EPIPE' ||
    code === 'ECONNRESET' ||
    code === '57P01' ||
    msg.includes('epipe') ||
    msg.includes('connection terminated') ||
    msg.includes('econnreset')
  );
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      if (!isTransientDbError(err) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 250 * attempt));
    }
  }
  throw lastErr;
}

class CloudSqlRepository {
  private initialized = false;

  /**
   * Ensures PostgreSQL partial/unique indexes exist on transactions (F-01, F-03)
   * safely without requiring DDL ownership when runtime role is least-privilege.
   */
  public async initialize(): Promise<void> {
    if (this.initialized || !isCloudSqlConfigured()) return;
    try {
      const idxRes = await withTransientRetry(() =>
        pool.query<{ indexname: string; indexdef: string }>(
          `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'transactions'`
        )
      );
      const hasProvUnique = idxRes.rows.some(
        (r) =>
          (r.indexname === 'tx_provider_ref_idx' || r.indexname === 'tx_provider_reference_uniq') &&
          r.indexdef.toUpperCase().includes('UNIQUE INDEX')
      );
      const hasIdemUnique = idxRes.rows.some(
        (r) =>
          (r.indexname === 'tx_business_idempotency_idx' || r.indexname === 'tx_business_idempotency_uniq') &&
          r.indexdef.toUpperCase().includes('UNIQUE INDEX')
      );

      if (!hasProvUnique) {
        await pool.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS tx_provider_reference_uniq ON transactions (provider_reference) WHERE provider_reference IS NOT NULL;`
        );
      }
      if (!hasIdemUnique) {
        await pool.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS tx_business_idempotency_uniq ON transactions (business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;`
        );
      }
      this.initialized = true;
    } catch (err: any) {
      const code = String(err?.code || err?.cause?.code || '');
      if (code === '42501') {
        // Least-privilege runtime DB user does not own DDL tables (indexes managed via schema migration)
        this.initialized = true;
        return;
      }
      console.error('[CloudSQL Initialize Index Warning]', redactConnectionString(err?.message || String(err)));
      if (process.env.NODE_ENV === 'production') {
        throw err;
      }
    }
  }

  public async persistBusiness(b: Business): Promise<void> {
    if (!isCloudSqlConfigured()) return;
    const liveAvail = Math.round(b.liveAvailableBalance ?? b.availableBalance ?? 0);
    const livePend = Math.round(b.livePendingBalance ?? b.pendingBalance ?? 0);
    const liveVol = Math.round(b.liveTotalVolume ?? b.totalVolume ?? 0);
    const testAvail = Math.round(b.testAvailableBalance ?? 0);
    const testPend = Math.round(b.testPendingBalance ?? 0);
    const testVol = Math.round(b.testTotalVolume ?? 0);

    await db
      .insert(merchants)
      .values({
        externalId: b.id,
        businessId: b.businessId,
        ownerName: b.ownerName,
        receiverName: b.receiverName,
        companyName: b.companyName,
        businessType: b.businessType,
        email: b.email,
        momoNumber: b.momoNumber,
        network: b.network,
        category: b.category,
        country: b.country || 'Ghana',
        region: b.region,
        city: b.city,
        address: b.address,
        description: b.description,
        verificationStatus: b.verificationStatus,
        isLiveEnabled: b.isLiveEnabled,
        payoutEnabled: Boolean(b.payoutEnabled),
        kycTier: b.kycTier || 1,
        approvedBy: b.approvedBy || null,
        approvedAt: b.approvedAt || null,
        liveEnabledBy: b.liveEnabledBy || null,
        liveEnabledAt: b.liveEnabledAt || null,
        testAvailableBalance: testAvail,
        testPendingBalance: testPend,
        testTotalVolume: testVol,
        liveAvailableBalance: liveAvail,
        livePendingBalance: livePend,
        liveTotalVolume: liveVol,
        availableBalance: liveAvail,
        pendingBalance: livePend,
        totalVolume: liveVol,
        qrToken: b.qrToken,
        qrUrl: b.qrUrl,
        passwordHash: b.passwordHash || '',
        createdAt: b.createdAt ? new Date(b.createdAt) : new Date(),
        updatedAt: b.updatedAt ? new Date(b.updatedAt) : new Date(),
      })
      .onConflictDoUpdate({
        target: merchants.businessId,
        set: {
          ownerName: b.ownerName,
          receiverName: b.receiverName,
          companyName: b.companyName,
          businessType: b.businessType,
          email: b.email,
          momoNumber: b.momoNumber,
          network: b.network,
          category: b.category,
          country: b.country || 'Ghana',
          region: b.region,
          city: b.city,
          address: b.address,
          description: b.description,
          verificationStatus: b.verificationStatus,
          isLiveEnabled: b.isLiveEnabled,
          payoutEnabled: Boolean(b.payoutEnabled),
          kycTier: b.kycTier || 1,
          approvedBy: b.approvedBy || null,
          approvedAt: b.approvedAt || null,
          liveEnabledBy: b.liveEnabledBy || null,
          liveEnabledAt: b.liveEnabledAt || null,
          testAvailableBalance: testAvail,
          testPendingBalance: testPend,
          testTotalVolume: testVol,
          liveAvailableBalance: liveAvail,
          livePendingBalance: livePend,
          liveTotalVolume: liveVol,
          availableBalance: liveAvail,
          pendingBalance: livePend,
          totalVolume: liveVol,
          qrToken: b.qrToken,
          qrUrl: b.qrUrl,
          passwordHash: b.passwordHash || '',
          updatedAt: new Date(),
        },
      });
  }

  public queuePersistBusiness(b: Business): void {
    safeFire('persistBusiness', () => this.persistBusiness(b));
  }

  public async persistTransaction(tx: Transaction): Promise<void> {
    if (!isCloudSqlConfigured()) return;
    const riskScoreInt =
      typeof tx.riskScore === 'number' && Number.isFinite(tx.riskScore)
        ? Math.round(tx.riskScore * 100)
        : null;

    await db
      .insert(transactions)
      .values({
        externalId: tx.id,
        reference: tx.reference,
        businessId: tx.businessId,
        companyName: tx.companyName,
        receiverName: tx.receiverName,
        amount: Math.round(tx.amount),
        feeAmount: Math.round(tx.feeAmount || 0),
        netAmount: Math.round(tx.netAmount ?? tx.amount),
        currency: tx.currency,
        channel: tx.channel,
        status: tx.status,
        environment: tx.environment,
        provider: tx.provider,
        customerName: tx.customerName || null,
        customerPhone: tx.customerPhone || null,
        customerEmail: tx.customerEmail || null,
        providerReference: tx.providerReference || null,
        idempotencyKey: tx.idempotencyKey || null,
        idempotencyHash: tx.idempotencyHash || null,
        errorMessage: tx.errorMessage || null,
        riskScore: riskScoreInt,
        riskAnalysisJson: tx.riskAnalysis ? JSON.stringify(tx.riskAnalysis) : null,
        createdAt: tx.createdAt ? new Date(tx.createdAt) : new Date(),
        updatedAt: tx.updatedAt ? new Date(tx.updatedAt) : new Date(),
      })
      .onConflictDoUpdate({
        target: transactions.reference,
        set: {
          status: tx.status,
          feeAmount: Math.round(tx.feeAmount || 0),
          netAmount: Math.round(tx.netAmount ?? tx.amount),
          providerReference: tx.providerReference || null,
          errorMessage: tx.errorMessage || null,
          riskScore: riskScoreInt,
          riskAnalysisJson: tx.riskAnalysis ? JSON.stringify(tx.riskAnalysis) : null,
          updatedAt: new Date(),
        },
      });
  }

  public queuePersistTransaction(tx: Transaction): void {
    safeFire('persistTransaction', () => this.persistTransaction(tx));
  }

  /**
   * Atomic PostgreSQL settlement of a transaction + wallet credit (strictly test_* OR live_*) + ledger entry (F-01, F-03).
   * Uses SELECT ... FOR UPDATE row locking to eliminate double-credit race conditions.
   */
  public async completeTransactionAtomic(params: {
    tx: Transaction;
    previousStatus: TransactionStatus;
    feeAmount: number;
    netAmount: number;
    ledgerEntry?: JournalEntry;
  }): Promise<{ alreadyProcessed: boolean }> {
    if (!isCloudSqlConfigured()) {
      return { alreadyProcessed: false };
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const txRes = await client.query(
        `SELECT id, status, environment, business_id, amount FROM transactions WHERE reference = $1 FOR UPDATE`,
        [params.tx.reference]
      );

      if (txRes.rows.length === 0) {
        // Insert first if transaction hadn't flushed asynchronously yet
        await client.query(
          `INSERT INTO transactions (
            external_id, reference, business_id, company_name, receiver_name,
            amount, fee_amount, net_amount, currency, channel, status, environment,
            provider, customer_name, customer_phone, customer_email, provider_reference,
            idempotency_key, idempotency_hash, error_message, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,NOW(),NOW())`,
          [
            params.tx.id,
            params.tx.reference,
            params.tx.businessId,
            params.tx.companyName,
            params.tx.receiverName,
            Math.round(params.tx.amount),
            Math.round(params.feeAmount),
            Math.round(params.netAmount),
            params.tx.currency,
            params.tx.channel,
            params.tx.status,
            params.tx.environment,
            params.tx.provider,
            params.tx.customerName || null,
            params.tx.customerPhone || null,
            params.tx.customerEmail || null,
            params.tx.providerReference || null,
            params.tx.idempotencyKey || null,
            params.tx.idempotencyHash || null,
            params.tx.errorMessage || null,
          ]
        );
      } else {
        const dbRow = txRes.rows[0];
        if (dbRow.status === 'SUCCESSFUL' && params.tx.status === 'SUCCESSFUL') {
          await client.query('COMMIT');
          return { alreadyProcessed: true };
        }

        await client.query(
          `UPDATE transactions
           SET status = $1,
               fee_amount = $2,
               net_amount = $3,
               provider_reference = COALESCE($4, provider_reference),
               error_message = COALESCE($5, error_message),
               updated_at = NOW()
           WHERE reference = $6`,
          [
            params.tx.status,
            Math.round(params.feeAmount),
            Math.round(params.netAmount),
            params.tx.providerReference || null,
            params.tx.errorMessage || null,
            params.tx.reference,
          ]
        );
      }

      if (params.tx.status === 'SUCCESSFUL' && params.previousStatus !== 'SUCCESSFUL') {
        const mRes = await client.query(
          `SELECT business_id, verification_status, is_live_enabled FROM merchants WHERE business_id = $1 FOR UPDATE`,
          [params.tx.businessId]
        );
        if (mRes.rows.length > 0) {
          const mRow = mRes.rows[0];
          const creditNet = Math.round(params.netAmount);
          const grossVol = Math.round(params.tx.amount);

          if (params.tx.environment === 'live') {
            if (mRow.verification_status !== 'verified' || !mRow.is_live_enabled) {
              throw new Error('Live balance credit rejected: merchant is not verified for live mode.');
            }
            await client.query(
              `UPDATE merchants
               SET live_available_balance = live_available_balance + $1,
                   live_total_volume = live_total_volume + $2,
                   available_balance = live_available_balance + $1,
                   total_volume = live_total_volume + $2,
                   updated_at = NOW()
               WHERE business_id = $3`,
              [creditNet, grossVol, params.tx.businessId]
            );
          } else {
            // Test sandbox payment MUST NEVER modify live_available_balance or available_balance
            await client.query(
              `UPDATE merchants
               SET test_available_balance = test_available_balance + $1,
                   test_total_volume = test_total_volume + $2,
                   updated_at = NOW()
               WHERE business_id = $3`,
              [creditNet, grossVol, params.tx.businessId]
            );
          }
        }

        if (params.ledgerEntry) {
          const e = params.ledgerEntry;
          await client.query(
            `INSERT INTO ledger_entries (
              id, reference, environment, entry_type, description, currency,
              lines_json, posted_at, reversed_by_entry_id, reversal_of_entry_id, hash, previous_hash
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
            ON CONFLICT (id) DO NOTHING`,
            [
              e.id,
              e.reference,
              e.environment,
              e.entryType,
              e.description,
              e.currency,
              JSON.stringify(e.lines),
              e.postedAt,
              e.reversedByEntryId || null,
              e.reversalOfEntryId || null,
              e.hash,
              e.previousHash,
            ]
          );
        }
      }

      await client.query('COMMIT');
      return { alreadyProcessed: false };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Atomic PostgreSQL Settlement Request (F-01, F-03):
   * Locks merchant row FOR UPDATE, verifies live verification + payout flags + live balance,
   * debits live_available_balance and inserts settlement row atomically.
   */
  public async createSettlementAtomic(params: {
    settlement: Settlement;
    ledgerEntry?: JournalEntry;
  }): Promise<void> {
    if (!isCloudSqlConfigured()) return;
    const s = params.settlement;
    if (s.environment !== 'live') {
      throw new Error('Settlements are strictly restricted to LIVE wallet funds.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (s.idempotencyKey) {
        const dup = await client.query(`SELECT id FROM settlements WHERE idempotency_key = $1`, [s.idempotencyKey]);
        if (dup.rows.length > 0) {
          await client.query('COMMIT');
          return;
        }
      }

      const mRes = await client.query(
        `SELECT live_available_balance, verification_status, is_live_enabled, payout_enabled
         FROM merchants WHERE business_id = $1 FOR UPDATE`,
        [s.businessId]
      );
      if (mRes.rows.length === 0) {
        throw new Error('Business not found in database.');
      }
      const m = mRes.rows[0];
      if (m.verification_status !== 'verified' || !m.is_live_enabled || !m.payout_enabled) {
        throw new Error('Merchant is not approved for live real-money payouts.');
      }
      if (Number(m.live_available_balance) < s.amount) {
        throw new Error('Insufficient live wallet balance.');
      }

      await client.query(
        `UPDATE merchants
         SET live_available_balance = live_available_balance - $1,
             live_pending_balance = live_pending_balance + $1,
             available_balance = live_available_balance - $1,
             pending_balance = live_pending_balance + $1,
             updated_at = NOW()
         WHERE business_id = $2`,
        [s.amount, s.businessId]
      );

      await client.query(
        `INSERT INTO settlements (
          id, business_id, amount, currency, environment, destination_account, destination_type,
          status, idempotency_key, provider_transfer_code, requires_dual_auth, dual_auth_request_id,
          approver_name, processed_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          s.id,
          s.businessId,
          Math.round(s.amount),
          s.currency,
          s.environment,
          s.destinationAccount,
          s.destinationType,
          s.status,
          s.idempotencyKey || null,
          s.providerTransferCode || null,
          Boolean(s.requiresDualAuth),
          s.dualAuthRequestId || null,
          s.approverName || null,
          s.processedAt ? new Date(s.processedAt) : null,
          s.createdAt ? new Date(s.createdAt) : new Date(),
        ]
      );

      if (params.ledgerEntry) {
        const e = params.ledgerEntry;
        await client.query(
          `INSERT INTO ledger_entries (
            id, reference, environment, entry_type, description, currency,
            lines_json, posted_at, reversed_by_entry_id, reversal_of_entry_id, hash, previous_hash
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
          ON CONFLICT (id) DO NOTHING`,
          [
            e.id,
            e.reference,
            e.environment,
            e.entryType,
            e.description,
            e.currency,
            JSON.stringify(e.lines),
            e.postedAt,
            e.reversedByEntryId || null,
            e.reversalOfEntryId || null,
            e.hash,
            e.previousHash,
          ]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Durable Webhook Replay Protection (F-03):
   * Atomically claims an eventKey inside PostgreSQL so webhook replays fail even across restarts/multiple instances.
   */
  public async consumeWebhookEventAtomic(eventKey: string, provider: string, reference?: string): Promise<boolean> {
    if (!isCloudSqlConfigured()) return true;
    const res = await pool.query(
      `INSERT INTO webhook_replay_events (event_key, provider, reference, received_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (event_key) DO NOTHING
       RETURNING event_key`,
      [eventKey, provider, reference || null]
    );
    return res.rows.length > 0;
  }

  /**
   * Atomic Single-Use Admin Bootstrap Claim (F-02):
   * Validates single-use token (DB table OR server ADMIN_BOOTSTRAP_TOKEN) and inserts first admin inside a DB transaction.
   */
  public async claimAdminBootstrapAtomic(params: {
    admin: PersistedAdminRecord;
    bootstrapToken?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const token = (params.bootstrapToken || '').trim();
    if (!token) {
      return { ok: false, error: 'A valid bootstrap token is required to claim administrator access.' };
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    if (!isCloudSqlConfigured()) {
      const envToken = process.env.ADMIN_BOOTSTRAP_TOKEN?.trim();
      if (!envToken || !safeStringEqual(token, envToken)) {
        return { ok: false, error: 'Invalid administrator bootstrap token.' };
      }
      return { ok: true };
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingAdmins = await client.query(`SELECT id FROM admin_credentials WHERE password_claimed = true LIMIT 1`);
      if (existingAdmins.rows.length > 0) {
        await client.query('ROLLBACK');
        return { ok: false, error: 'Administrator account has already been provisioned.' };
      }

      // Check single-use DB token row first
      const tokenRowRes = await client.query(
        `SELECT id, used, expires_at FROM admin_bootstrap_tokens WHERE token_hash = $1 FOR UPDATE`,
        [tokenHash]
      );

      if (tokenRowRes.rows.length > 0) {
        const row = tokenRowRes.rows[0];
        if (row.used) {
          await client.query('ROLLBACK');
          return { ok: false, error: 'Bootstrap token has already been used.' };
        }
        if (row.expires_at && Date.now() > new Date(row.expires_at).getTime()) {
          await client.query('ROLLBACK');
          return { ok: false, error: 'Bootstrap token has expired.' };
        }
        await client.query(
          `UPDATE admin_bootstrap_tokens SET used = true, used_by_admin_id = $1, used_at = $2 WHERE id = $3`,
          [params.admin.id, new Date().toISOString(), row.id]
        );
      } else {
        // Fallback: check configured ADMIN_BOOTSTRAP_TOKEN and record single-use marker
        const envToken = process.env.ADMIN_BOOTSTRAP_TOKEN?.trim();
        if (!envToken || !safeStringEqual(token, envToken)) {
          await client.query('ROLLBACK');
          return { ok: false, error: 'Invalid administrator bootstrap token.' };
        }
        await client.query(
          `INSERT INTO admin_bootstrap_tokens (id, token_hash, used, used_by_admin_id, used_at)
           VALUES ($1, $2, true, $3, $4)`,
          [`boot_${crypto.randomBytes(8).toString('hex')}`, tokenHash, params.admin.id, new Date().toISOString()]
        );
      }

      await client.query(
        `INSERT INTO admin_credentials (id, email, name, role, password_hash, password_claimed, must_enroll_mfa, last_login_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
         ON CONFLICT (email) DO UPDATE SET
           name = EXCLUDED.name,
           role = EXCLUDED.role,
           password_hash = EXCLUDED.password_hash,
           password_claimed = EXCLUDED.password_claimed,
           must_enroll_mfa = EXCLUDED.must_enroll_mfa,
           updated_at = NOW()`,
        [
          params.admin.id,
          params.admin.email,
          params.admin.name,
          params.admin.role,
          params.admin.passwordHash,
          true,
          params.admin.mustEnrollMfa,
          params.admin.lastLoginAt || new Date().toISOString(),
        ]
      );

      await client.query('COMMIT');
      return { ok: true };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  public async persistDeveloper(dev: DeveloperAccount): Promise<void> {
    if (!isCloudSqlConfigured()) return;
    await db
      .insert(developerAccounts)
      .values({
        id: dev.id,
        fullName: dev.fullName,
        email: dev.email.toLowerCase(),
        phone: dev.phone || null,
        organization: dev.organization || null,
        appName: dev.appName,
        websiteUrl: dev.websiteUrl || null,
        integrationType: dev.integrationType,
        linkedBusinessId: dev.linkedBusinessId || null,
        passwordHash: dev.passwordHash || '',
        createdAt: dev.createdAt ? new Date(dev.createdAt) : new Date(),
      })
      .onConflictDoUpdate({
        target: developerAccounts.id,
        set: {
          fullName: dev.fullName,
          phone: dev.phone || null,
          organization: dev.organization || null,
          appName: dev.appName,
          websiteUrl: dev.websiteUrl || null,
          integrationType: dev.integrationType,
          linkedBusinessId: dev.linkedBusinessId || null,
          passwordHash: dev.passwordHash || '',
        },
      });
  }

  public queuePersistDeveloper(dev: DeveloperAccount): void {
    safeFire('persistDeveloper', () => this.persistDeveloper(dev));
  }

  public async persistApiKey(key: ApiKey): Promise<void> {
    if (!isCloudSqlConfigured()) return;
    await db
      .insert(apiKeys)
      .values({
        id: key.id,
        developerId: key.developerId,
        name: key.name,
        prefix: key.prefix,
        maskedKey: key.maskedKey,
        keyHash: key.keyHash,
        environment: key.environment,
        status: key.status,
        scopesJson: JSON.stringify(key.scopes || ['payments:write', 'payments:read']),
        ipWhitelistJson: key.ipWhitelist ? JSON.stringify(key.ipWhitelist) : null,
        lastUsedAt: key.lastUsedAt ? new Date(key.lastUsedAt) : null,
        createdAt: key.createdAt ? new Date(key.createdAt) : new Date(),
      })
      .onConflictDoUpdate({
        target: apiKeys.id,
        set: {
          status: key.status,
          lastUsedAt: key.lastUsedAt ? new Date(key.lastUsedAt) : null,
        },
      });
  }

  public queuePersistApiKey(key: ApiKey): void {
    safeFire('persistApiKey', () => this.persistApiKey(key));
  }

  public async persistWebhookEndpoint(ep: WebhookEndpoint): Promise<void> {
    if (!isCloudSqlConfigured()) return;
    await db
      .insert(webhookEndpoints)
      .values({
        id: ep.id,
        developerId: ep.developerId || ep.businessId || 'unknown',
        url: ep.url,
        secretEncrypted: encryptField(ep.secret),
        eventsJson: JSON.stringify(ep.events || []),
        active: ep.status === 'active',
        createdAt: ep.createdAt ? new Date(ep.createdAt) : new Date(),
      })
      .onConflictDoUpdate({
        target: webhookEndpoints.id,
        set: {
          url: ep.url,
          eventsJson: JSON.stringify(ep.events || []),
          active: ep.status === 'active',
        },
      });
  }

  public queuePersistWebhookEndpoint(ep: WebhookEndpoint): void {
    safeFire('persistWebhookEndpoint', () => this.persistWebhookEndpoint(ep));
  }

  public queuePersistWebhookDelivery(delivery: WebhookDelivery): void {
    safeFire('persistWebhookDelivery', async () => {
      await db
        .insert(webhookDeliveries)
        .values({
          id: delivery.id,
          endpointId: delivery.endpointId,
          eventId: delivery.eventId,
          eventType: delivery.eventType,
          payloadJson: JSON.stringify(delivery.payload || {}),
          responseStatus: delivery.responseStatus,
          responseBody: (delivery.responseBody || '').slice(0, 1000),
          attempts: delivery.attempts,
          signature: delivery.signature,
          deliveredAt: delivery.deliveredAt ? new Date(delivery.deliveredAt) : new Date(),
        })
        .onConflictDoNothing();
    });
  }

  public queuePersistSettlement(s: Settlement & { providerTransferCode?: string }): void {
    safeFire('persistSettlement', async () => {
      await db
        .insert(settlements)
        .values({
          id: s.id,
          businessId: s.businessId,
          amount: Math.round(s.amount),
          currency: s.currency || 'GHS',
          environment: s.environment || 'live',
          destinationAccount: s.destinationAccount,
          destinationType: s.destinationType,
          status: s.status,
          idempotencyKey: s.idempotencyKey || null,
          providerTransferCode: s.providerTransferCode || null,
          requiresDualAuth: Boolean(s.requiresDualAuth),
          dualAuthRequestId: s.dualAuthRequestId || null,
          approverName: s.approverName || null,
          processedAt: s.processedAt ? new Date(s.processedAt) : null,
          createdAt: s.createdAt ? new Date(s.createdAt) : new Date(),
        })
        .onConflictDoUpdate({
          target: settlements.id,
          set: {
            status: s.status,
            providerTransferCode: s.providerTransferCode || null,
            approverName: s.approverName || null,
            processedAt: s.processedAt ? new Date(s.processedAt) : null,
          },
        });
    });
  }

  public queuePersistRefund(r: Refund & { providerRefundId?: string }): void {
    safeFire('persistRefund', async () => {
      await db
        .insert(refunds)
        .values({
          id: r.id,
          transactionId: r.transactionId,
          transactionReference: r.transactionReference,
          businessId: r.businessId,
          amount: Math.round(r.amount),
          reason: r.reason,
          status: r.status,
          providerRefundId: r.providerRefundId || null,
          createdAt: r.createdAt ? new Date(r.createdAt) : new Date(),
        })
        .onConflictDoUpdate({
          target: refunds.id,
          set: {
            status: r.status,
            providerRefundId: r.providerRefundId || null,
          },
        });
    });
  }

  public queuePersistLedgerEntry(entry: JournalEntry): void {
    safeFire('persistLedgerEntry', async () => {
      await db
        .insert(ledgerEntries)
        .values({
          id: entry.id,
          reference: entry.reference,
          environment: entry.environment || 'test',
          entryType: entry.entryType,
          description: entry.description,
          currency: entry.currency,
          linesJson: JSON.stringify(entry.lines),
          postedAt: entry.postedAt,
          reversedByEntryId: entry.reversedByEntryId || null,
          reversalOfEntryId: entry.reversalOfEntryId || null,
          hash: entry.hash,
          previousHash: entry.previousHash,
        })
        .onConflictDoUpdate({
          target: ledgerEntries.id,
          set: {
            reversedByEntryId: entry.reversedByEntryId || null,
          },
        });
    });
  }

  public queuePersistAuditLog(log: AuditLog): void {
    safeFire('persistAuditLog', async () => {
      await db
        .insert(auditLogs)
        .values({
          id: log.id,
          actorType: log.actorType,
          actorId: log.actorId,
          action: log.action,
          details: log.details,
          ipAddress: log.ipAddress || null,
          createdAt: log.createdAt ? new Date(log.createdAt) : new Date(),
        })
        .onConflictDoNothing();
    });
  }

  public queuePersistSmsMessage(sms: SmsMessage & { externalId?: string }): void {
    safeFire('persistSmsMessage', async () => {
      await db
        .insert(smsMessages)
        .values({
          id: sms.id,
          recipientPhone: sms.recipientPhone,
          recipientName: sms.recipientName,
          recipientType: sms.recipientType,
          senderId: sms.senderId,
          message: sms.message,
          status: sms.status,
          externalId: sms.externalId || null,
          deliveredAt: sms.deliveredAt ? new Date(sms.deliveredAt) : new Date(),
        })
        .onConflictDoNothing();
    });
  }

  public queuePersistSession(record: PersistedSessionRecord): void {
    safeFire('persistSession', async () => {
      await db
        .insert(portalSessions)
        .values({
          sessionId: record.sessionId,
          userId: record.userId,
          userType: record.userType,
          email: record.email,
          ipAddress: record.ipAddress,
          userAgent: record.userAgent,
          deviceName: record.deviceName,
          mfaVerified: record.mfaVerified,
          tokenHash: record.tokenHash,
          revoked: record.revoked,
          createdAt: record.createdAt,
          lastActivityAt: record.lastActivityAt,
          expiresAt: record.expiresAt,
        })
        .onConflictDoUpdate({
          target: portalSessions.sessionId,
          set: {
            mfaVerified: record.mfaVerified,
            revoked: record.revoked,
            lastActivityAt: record.lastActivityAt,
          },
        });
    });
  }

  public async getSessionByTokenHash(tokenHash: string): Promise<PersistedSessionRecord | null> {
    if (!isCloudSqlConfigured()) return null;
    try {
      const rows = await db
        .select()
        .from(portalSessions)
        .where(eq(portalSessions.tokenHash, tokenHash))
        .limit(1);
      if (rows.length === 0) return null;
      const s = rows[0];
      return {
        sessionId: s.sessionId,
        userId: s.userId,
        userType: s.userType as AuthSession['userType'],
        email: s.email,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        deviceName: s.deviceName,
        mfaVerified: Boolean(s.mfaVerified),
        tokenHash: s.tokenHash,
        revoked: Boolean(s.revoked),
        createdAt: s.createdAt,
        lastActivityAt: s.lastActivityAt,
        expiresAt: s.expiresAt,
      };
    } catch {
      return null;
    }
  }

  public queueRevokeSessionById(sessionId: string): void {
    safeFire('revokeSessionById', async () => {
      await db.update(portalSessions).set({ revoked: true }).where(eq(portalSessions.sessionId, sessionId));
    });
  }

  public queueRevokeAllSessions(userId: string, exceptSessionId?: string): void {
    safeFire('revokeAllSessions', async () => {
      if (exceptSessionId) {
        await db
          .update(portalSessions)
          .set({ revoked: true })
          .where(and(eq(portalSessions.userId, userId), ne(portalSessions.sessionId, exceptSessionId)));
      } else {
        await db.update(portalSessions).set({ revoked: true }).where(eq(portalSessions.userId, userId));
      }
    });
  }

  public queuePersistMfaEnrollment(enrollment: MfaEnrollment): void {
    safeFire('persistMfaEnrollment', async () => {
      await db
        .insert(mfaEnrollments)
        .values({
          userId: enrollment.userId,
          userType: enrollment.userType,
          totpSecretEncrypted: encryptField(enrollment.totpSecret),
          mfaEnabled: enrollment.mfaEnabled,
          backupCodeHashesJson: JSON.stringify(enrollment.backupCodeHashes || []),
          enrolledAt: enrollment.enrolledAt || null,
          lastTotpStep: enrollment.lastTotpStep ?? null,
          failedAttempts: enrollment.failedAttempts ?? 0,
          lockedUntil: enrollment.lockedUntil || null,
        })
        .onConflictDoUpdate({
          target: mfaEnrollments.userId,
          set: {
            userType: enrollment.userType,
            totpSecretEncrypted: encryptField(enrollment.totpSecret),
            mfaEnabled: enrollment.mfaEnabled,
            backupCodeHashesJson: JSON.stringify(enrollment.backupCodeHashes || []),
            enrolledAt: enrollment.enrolledAt || null,
            lastTotpStep: enrollment.lastTotpStep ?? null,
            failedAttempts: enrollment.failedAttempts ?? 0,
            lockedUntil: enrollment.lockedUntil || null,
          },
        });
    });
  }

  public async getMfaEnrollment(userId: string): Promise<MfaEnrollment | null> {
    if (!isCloudSqlConfigured()) return null;
    try {
      const rows = await db.select().from(mfaEnrollments).where(eq(mfaEnrollments.userId, userId)).limit(1);
      if (rows.length === 0) return null;
      const m = rows[0];
      return {
        userId: m.userId,
        userType: m.userType as MfaEnrollment['userType'],
        totpSecret: decryptField(m.totpSecretEncrypted),
        mfaEnabled: Boolean(m.mfaEnabled),
        backupCodeHashes: JSON.parse(m.backupCodeHashesJson || '[]'),
        enrolledAt: m.enrolledAt || undefined,
        lastTotpStep: m.lastTotpStep ?? null,
        failedAttempts: m.failedAttempts ?? 0,
        lockedUntil: m.lockedUntil || null,
      };
    } catch {
      return null;
    }
  }

  public queueDeleteMfaEnrollment(userId: string): void {
    safeFire('deleteMfaEnrollment', async () => {
      await db.delete(mfaEnrollments).where(eq(mfaEnrollments.userId, userId));
    });
  }

  public async persistMfaChallenge(challenge: PendingLoginChallenge): Promise<void> {
    if (!isCloudSqlConfigured()) return;
    await db
      .insert(mfaChallenges)
      .values({
        challengeId: challenge.challengeId,
        userId: challenge.userId,
        userType: challenge.userType,
        email: challenge.email,
        failedAttempts: challenge.failedAttempts,
        expiresAt: challenge.expiresAt,
        consumed: challenge.consumed,
      })
      .onConflictDoUpdate({
        target: mfaChallenges.challengeId,
        set: {
          failedAttempts: challenge.failedAttempts,
          consumed: challenge.consumed,
        },
      });
  }

  public async getMfaChallenge(challengeId: string): Promise<PendingLoginChallenge | null> {
    if (!isCloudSqlConfigured()) return null;
    const rows = await db
      .select()
      .from(mfaChallenges)
      .where(eq(mfaChallenges.challengeId, challengeId))
      .limit(1);
    if (rows.length === 0) return null;
    const c = rows[0];
    return {
      challengeId: c.challengeId,
      userId: c.userId,
      userType: c.userType as PendingLoginChallenge['userType'],
      email: c.email,
      failedAttempts: c.failedAttempts,
      expiresAt: c.expiresAt,
      consumed: Boolean(c.consumed),
    };
  }

  public queuePersistNotificationPreferences(prefs: NotificationPreferences): void {
    safeFire('persistNotificationPreferences', async () => {
      await db
        .insert(notificationPreferences)
        .values({
          userId: prefs.userId,
          whatsappOptIn: prefs.whatsappOptIn,
          smsOptIn: prefs.smsOptIn,
          emailOptIn: prefs.emailOptIn,
          receiptsChannel: prefs.receiptsChannel,
          securityAlertsChannel: prefs.securityAlertsChannel,
          dailySummaryOptIn: prefs.dailySummaryOptIn,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: notificationPreferences.userId,
          set: {
            whatsappOptIn: prefs.whatsappOptIn,
            smsOptIn: prefs.smsOptIn,
            emailOptIn: prefs.emailOptIn,
            receiptsChannel: prefs.receiptsChannel,
            securityAlertsChannel: prefs.securityAlertsChannel,
            dailySummaryOptIn: prefs.dailySummaryOptIn,
            updatedAt: new Date(),
          },
        });
    });
  }

  public queuePersistAdminCredentials(admin: PersistedAdminRecord): void {
    safeFire('persistAdminCredentials', async () => {
      await db
        .insert(adminCredentials)
        .values({
          id: admin.id,
          email: admin.email.toLowerCase(),
          name: admin.name,
          role: admin.role,
          passwordHash: admin.passwordHash,
          passwordClaimed: admin.passwordClaimed,
          mustEnrollMfa: admin.mustEnrollMfa,
          lastLoginAt: admin.lastLoginAt || new Date().toISOString(),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: adminCredentials.id,
          set: {
            email: admin.email.toLowerCase(),
            name: admin.name,
            role: admin.role,
            passwordHash: admin.passwordHash,
            passwordClaimed: admin.passwordClaimed,
            mustEnrollMfa: admin.mustEnrollMfa,
            lastLoginAt: admin.lastLoginAt || new Date().toISOString(),
            updatedAt: new Date(),
          },
        });
    });
  }

  public queuePersistPlatformSettings(settings: PlatformSettings): void {
    safeFire('persistPlatformSettings', async () => {
      await db
        .insert(platformSettingsTable)
        .values({
          id: 'default',
          settingsJson: JSON.stringify(settings),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: platformSettingsTable.id,
          set: {
            settingsJson: JSON.stringify(settings),
            updatedAt: new Date(),
          },
        });
    });
  }

  public queuePersistKycRecord(record: KycRecord): void {
    safeFire('persistKycRecord', async () => {
      await db
        .insert(kycRecords)
        .values({
          id: record.id,
          merchantId: record.merchantId,
          companyName: record.companyName,
          tier: record.tier,
          documentType: record.documentType,
          documentEncrypted: record.encryptedDocumentNumber,
          documentMasked: record.documentMasked,
          tinNumber: record.tinNumber || null,
          status: record.status,
          reviewedBy: record.reviewedBy || null,
          reviewedAt: record.verifiedAt || null,
          rejectionReason: record.rejectionReason || null,
          submittedAt: record.submittedAt,
        })
        .onConflictDoUpdate({
          target: kycRecords.merchantId,
          set: {
            tier: record.tier,
            documentType: record.documentType,
            documentEncrypted: record.encryptedDocumentNumber,
            documentMasked: record.documentMasked,
            tinNumber: record.tinNumber || null,
            status: record.status,
            reviewedBy: record.reviewedBy || null,
            reviewedAt: record.verifiedAt || null,
            rejectionReason: record.rejectionReason || null,
          },
        });
    });
  }

  public queuePersistFraudCase(c: FraudCase): void {
    safeFire('persistFraudCase', async () => {
      await db
        .insert(fraudCases)
        .values({
          id: c.id,
          transactionReference: c.transactionReference,
          merchantId: c.merchantId,
          amount: Math.round(c.amount),
          currency: c.currency,
          riskScore: Math.round(c.riskScore),
          riskLevel: c.riskLevel,
          reasonsJson: JSON.stringify(c.reasons || []),
          status: c.status,
          reviewerId: c.reviewerId || null,
          reviewerName: c.reviewerName || null,
          reviewerNotes: c.reviewerNotes || null,
          createdAt: c.createdAt,
          resolvedAt: c.resolvedAt || null,
        })
        .onConflictDoUpdate({
          target: fraudCases.id,
          set: {
            status: c.status,
            reviewerId: c.reviewerId || null,
            reviewerName: c.reviewerName || null,
            reviewerNotes: c.reviewerNotes || null,
            resolvedAt: c.resolvedAt || null,
          },
        });
    });
  }

  public queuePersistDualAuthRequest(r: PendingAuthorizationRequest): void {
    safeFire('persistDualAuthRequest', async () => {
      await db
        .insert(dualAuthRequests)
        .values({
          id: r.id,
          actionType: r.actionType,
          title: r.title,
          description: r.description,
          payloadJson: JSON.stringify(r.payload || {}),
          initiatorId: r.initiatorId,
          initiatorName: r.initiatorName,
          approverId: r.approverId || null,
          approverName: r.approverName || null,
          status: r.status,
          rejectionReason: r.rejectionReason || null,
          createdAt: r.createdAt,
          resolvedAt: r.resolvedAt || null,
        })
        .onConflictDoUpdate({
          target: dualAuthRequests.id,
          set: {
            approverId: r.approverId || null,
            approverName: r.approverName || null,
            status: r.status,
            rejectionReason: r.rejectionReason || null,
            resolvedAt: r.resolvedAt || null,
          },
        });
    });
  }

  public async loadAllState(): Promise<HydratedSystemState | null> {
    if (!isCloudSqlConfigured()) return null;

    await this.initialize();

    const [
      merchantRows,
      txRows,
      devRows,
      keyRows,
      epRows,
      deliveryRows,
      settlementRows,
      refundRows,
      ledgerRows,
      auditRows,
      smsRows,
      sessionRows,
      mfaRows,
      notifPrefRows,
      adminRows,
      settingsRows,
      kycRows,
      fraudRows,
      dualAuthRows,
    ] = await withTransientRetry(() =>
      Promise.all([
        db.select().from(merchants),
        db.select().from(transactions),
        db.select().from(developerAccounts),
        db.select().from(apiKeys),
        db.select().from(webhookEndpoints),
        db.select().from(webhookDeliveries).orderBy(desc(webhookDeliveries.deliveredAt)).limit(100),
        db.select().from(settlements).orderBy(desc(settlements.createdAt)),
        db.select().from(refunds).orderBy(desc(refunds.createdAt)),
        db.select().from(ledgerEntries),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(500),
        db.select().from(smsMessages).orderBy(desc(smsMessages.deliveredAt)).limit(200),
        db.select().from(portalSessions),
        db.select().from(mfaEnrollments),
        db.select().from(notificationPreferences),
        db.select().from(adminCredentials),
        db.select().from(platformSettingsTable).limit(1),
        db.select().from(kycRecords),
        db.select().from(fraudCases),
        db.select().from(dualAuthRequests),
      ])
    );

    const parsedBusinesses: Business[] = merchantRows.map((m) => {
      const liveAvail = m.liveAvailableBalance ?? m.availableBalance ?? 0;
      const livePend = m.livePendingBalance ?? m.pendingBalance ?? 0;
      const liveVol = m.liveTotalVolume ?? m.totalVolume ?? 0;
      return {
        id: m.externalId || String(m.id),
        businessId: m.businessId,
        ownerName: m.ownerName,
        receiverName: m.receiverName || m.companyName,
        email: m.email,
        companyName: m.companyName,
        businessType: (m.businessType as Business['businessType']) || 'limited_liability',
        category: (m.category as Business['category']) || 'retail',
        momoNumber: m.momoNumber || '',
        network: (m.network as Business['network']) || 'MTN',
        country: m.country || 'Ghana',
        region: m.region || 'Greater Accra',
        city: m.city || 'Accra',
        address: m.address || '',
        description: m.description || '',
        verificationStatus: (m.verificationStatus as Business['verificationStatus']) || 'pending',
        isLiveEnabled: Boolean(m.isLiveEnabled),
        payoutEnabled: Boolean(m.payoutEnabled),
        kycTier: ((m.kycTier as 1 | 2 | 3) || 1),
        approvedBy: m.approvedBy || undefined,
        approvedAt: m.approvedAt || undefined,
        liveEnabledBy: m.liveEnabledBy || undefined,
        liveEnabledAt: m.liveEnabledAt || undefined,
        liveAvailableBalance: liveAvail,
        livePendingBalance: livePend,
        liveTotalVolume: liveVol,
        testAvailableBalance: m.testAvailableBalance ?? 0,
        testPendingBalance: m.testPendingBalance ?? 0,
        testTotalVolume: m.testTotalVolume ?? 0,
        totalVolume: liveVol,
        availableBalance: liveAvail,
        pendingBalance: livePend,
        qrToken: m.qrToken || '',
        qrUrl: m.qrUrl || `/pay/${m.businessId}`,
        passwordHash: m.passwordHash || '',
        createdAt: (m.createdAt || new Date()).toISOString(),
        updatedAt: (m.updatedAt || new Date()).toISOString(),
      };
    });

    const parsedTransactions: Transaction[] = txRows.map((t) => {
      let riskAnalysis: Transaction['riskAnalysis'];
      if (t.riskAnalysisJson) {
        try {
          riskAnalysis = JSON.parse(t.riskAnalysisJson);
        } catch {
          riskAnalysis = undefined;
        }
      }
      return {
        id: t.externalId || String(t.id),
        reference: t.reference,
        businessId: t.businessId,
        companyName: t.companyName,
        receiverName: t.receiverName || t.companyName,
        amount: t.amount,
        feeAmount: t.feeAmount ?? 0,
        netAmount: t.netAmount ?? t.amount,
        currency: t.currency === 'USD' ? 'USD' : 'GHS',
        channel: (t.channel as Transaction['channel']) || 'mtn_momo',
        customerName: t.customerName || undefined,
        customerPhone: t.customerPhone || undefined,
        customerEmail: t.customerEmail || undefined,
        status: (t.status as Transaction['status']) || 'PENDING',
        environment: t.environment === 'live' ? 'live' : 'test',
        provider: t.provider === 'paystack' ? 'paystack' : 'ghana_momo_simulator',
        providerReference: t.providerReference || undefined,
        idempotencyKey: t.idempotencyKey || undefined,
        idempotencyHash: t.idempotencyHash || undefined,
        errorMessage: t.errorMessage || undefined,
        riskScore: typeof t.riskScore === 'number' ? t.riskScore / 100 : undefined,
        riskAnalysis,
        createdAt: (t.createdAt || new Date()).toISOString(),
        updatedAt: (t.updatedAt || new Date()).toISOString(),
      };
    });

    const parsedDevelopers: DeveloperAccount[] = devRows.map((d) => ({
      id: d.id,
      fullName: d.fullName,
      email: d.email,
      phone: d.phone || undefined,
      organization: d.organization || undefined,
      appName: d.appName,
      websiteUrl: d.websiteUrl || undefined,
      integrationType: d.integrationType,
      linkedBusinessId: d.linkedBusinessId || undefined,
      passwordHash: d.passwordHash,
      createdAt: (d.createdAt || new Date()).toISOString(),
    }));

    const parsedApiKeys: ApiKey[] = keyRows.map((k) => {
      let scopes: string[] = ['payments:write', 'payments:read'];
      let ipWhitelist: string[] = [];
      try {
        scopes = JSON.parse(k.scopesJson);
      } catch {
        // default scopes
      }
      if (k.ipWhitelistJson) {
        try {
          ipWhitelist = JSON.parse(k.ipWhitelistJson);
        } catch {
          ipWhitelist = [];
        }
      }
      return {
        id: k.id,
        developerId: k.developerId,
        name: k.name,
        prefix: k.prefix,
        maskedKey: k.maskedKey,
        keyHash: k.keyHash,
        environment: k.environment === 'live' ? 'live' : 'test',
        status: k.status === 'revoked' ? 'revoked' : 'active',
        scopes,
        ipWhitelist,
        lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : undefined,
        createdAt: (k.createdAt || new Date()).toISOString(),
      };
    });

    const parsedWebhooks: WebhookEndpoint[] = [];
    for (const ep of epRows) {
      let secret = '';
      try {
        secret = decryptField(ep.secretEncrypted);
      } catch {
        continue;
      }
      let events: string[] = ['transaction.successful'];
      try {
        events = JSON.parse(ep.eventsJson);
      } catch {
        // default events
      }
      parsedWebhooks.push({
        id: ep.id,
        developerId: ep.developerId,
        url: ep.url,
        secret,
        events,
        status: ep.active ? 'active' : 'disabled',
        createdAt: (ep.createdAt || new Date()).toISOString(),
      });
    }

    const parsedDeliveries: WebhookDelivery[] = deliveryRows.map((d) => {
      let payload: any = {};
      try {
        payload = JSON.parse(d.payloadJson);
      } catch {
        payload = {};
      }
      return {
        id: d.id,
        endpointId: d.endpointId,
        eventId: d.eventId,
        eventType: d.eventType,
        payload,
        responseStatus: d.responseStatus,
        responseBody: d.responseBody || '',
        attempts: d.attempts,
        signature: d.signature,
        deliveredAt: (d.deliveredAt || new Date()).toISOString(),
      };
    });

    const parsedSettlements: (Settlement & { providerTransferCode?: string })[] = settlementRows.map((s) => ({
      id: s.id,
      businessId: s.businessId,
      amount: s.amount,
      currency: 'GHS',
      environment: (s.environment === 'test' ? 'test' : 'live') as EnvironmentMode,
      destinationAccount: s.destinationAccount,
      destinationType: s.destinationType === 'bank' ? 'bank' : 'momo',
      status: (s.status as Settlement['status']) || 'pending',
      idempotencyKey: s.idempotencyKey || undefined,
      providerTransferCode: s.providerTransferCode || undefined,
      requiresDualAuth: Boolean(s.requiresDualAuth),
      dualAuthRequestId: s.dualAuthRequestId || undefined,
      approverName: s.approverName || undefined,
      processedAt: s.processedAt ? s.processedAt.toISOString() : undefined,
      createdAt: (s.createdAt || new Date()).toISOString(),
    }));

    const parsedRefunds: (Refund & { providerRefundId?: string })[] = refundRows.map((r) => ({
      id: r.id,
      transactionId: r.transactionId,
      transactionReference: r.transactionReference,
      businessId: r.businessId,
      amount: r.amount,
      reason: r.reason,
      status: (r.status as Refund['status']) || 'requested',
      providerRefundId: r.providerRefundId || undefined,
      createdAt: (r.createdAt || new Date()).toISOString(),
    }));

    const parsedLedger: JournalEntry[] = ledgerRows
      .map((l) => {
        let lines = [];
        try {
          lines = JSON.parse(l.linesJson);
        } catch {
          lines = [];
        }
        return {
          id: l.id,
          reference: l.reference,
          environment: (l.environment === 'live' ? 'live' : 'test') as EnvironmentMode,
          entryType: l.entryType as JournalEntry['entryType'],
          description: l.description,
          currency: (l.currency === 'USD' ? 'USD' : 'GHS') as 'GHS' | 'USD',
          lines,
          postedAt: l.postedAt,
          reversedByEntryId: l.reversedByEntryId || undefined,
          reversalOfEntryId: l.reversalOfEntryId || undefined,
          hash: l.hash,
          previousHash: l.previousHash,
        };
      })
      .sort((a, b) => new Date(a.postedAt).getTime() - new Date(b.postedAt).getTime());

    const parsedAudits: AuditLog[] = auditRows.map((a) => ({
      id: a.id,
      actorType: a.actorType as AuditLog['actorType'],
      actorId: a.actorId,
      action: a.action,
      details: a.details,
      ipAddress: a.ipAddress || undefined,
      createdAt: (a.createdAt || new Date()).toISOString(),
    }));

    const parsedSms: (SmsMessage & { externalId?: string })[] = smsRows.map((s) => ({
      id: s.id,
      recipientPhone: s.recipientPhone,
      recipientName: s.recipientName,
      recipientType: s.recipientType as SmsMessage['recipientType'],
      senderId: s.senderId,
      message: s.message,
      status: s.status === 'SENT' ? 'SENT' : 'DELIVERED',
      externalId: s.externalId || undefined,
      deliveredAt: (s.deliveredAt || new Date()).toISOString(),
    }));

    const now = Date.now();
    const parsedSessions: PersistedSessionRecord[] = sessionRows
      .filter((s) => !s.revoked && new Date(s.expiresAt).getTime() > now)
      .map((s) => ({
        sessionId: s.sessionId,
        userId: s.userId,
        userType: s.userType as AuthSession['userType'],
        email: s.email,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        deviceName: s.deviceName,
        mfaVerified: Boolean(s.mfaVerified),
        tokenHash: s.tokenHash,
        revoked: Boolean(s.revoked),
        createdAt: s.createdAt,
        lastActivityAt: s.lastActivityAt,
        expiresAt: s.expiresAt,
      }));

    const parsedMfa: MfaEnrollment[] = [];
    for (const m of mfaRows) {
      let totpSecret = '';
      try {
        totpSecret = decryptField(m.totpSecretEncrypted);
      } catch {
        continue;
      }
      let backupCodeHashes: string[] = [];
      try {
        backupCodeHashes = JSON.parse(m.backupCodeHashesJson);
      } catch {
        backupCodeHashes = [];
      }
      parsedMfa.push({
        userId: m.userId,
        userType: m.userType as MfaEnrollment['userType'],
        totpSecret,
        mfaEnabled: Boolean(m.mfaEnabled),
        backupCodeHashes,
        enrolledAt: m.enrolledAt || undefined,
        lastTotpStep: m.lastTotpStep ?? null,
        failedAttempts: m.failedAttempts ?? 0,
        lockedUntil: m.lockedUntil || null,
      });
    }

    const parsedNotifPrefs: NotificationPreferences[] = notifPrefRows.map((p) => ({
      userId: p.userId,
      whatsappOptIn: Boolean(p.whatsappOptIn),
      smsOptIn: Boolean(p.smsOptIn),
      emailOptIn: Boolean(p.emailOptIn),
      receiptsChannel: (p.receiptsChannel as NotificationPreferences['receiptsChannel']) || 'SMS',
      securityAlertsChannel: (p.securityAlertsChannel as NotificationPreferences['securityAlertsChannel']) || 'SMS',
      dailySummaryOptIn: Boolean(p.dailySummaryOptIn),
    }));

    const parsedAdmins: PersistedAdminRecord[] = adminRows.map((a) => ({
      id: a.id,
      email: a.email,
      name: a.name,
      role: (a.role as AdminUser['role']) || 'super_admin',
      passwordHash: a.passwordHash,
      passwordClaimed: Boolean(a.passwordClaimed),
      mustEnrollMfa: Boolean(a.mustEnrollMfa),
      lastLoginAt: a.lastLoginAt || undefined,
    }));

    let parsedSettings: PlatformSettings | null = null;
    if (settingsRows.length > 0) {
      try {
        parsedSettings = JSON.parse(settingsRows[0].settingsJson);
      } catch {
        parsedSettings = null;
      }
    }

    const parsedKyc: KycRecord[] = kycRows.map((k) => ({
      id: k.id,
      merchantId: k.merchantId,
      companyName: k.companyName,
      tier: ((k.tier as 1 | 2 | 3) || 1),
      documentType: (k.documentType as KycRecord['documentType']) || 'GHANA_CARD',
      encryptedDocumentNumber: k.documentEncrypted,
      documentMasked: k.documentMasked,
      tinNumber: k.tinNumber || undefined,
      status: (k.status as KycRecord['status']) || 'KYC_PENDING',
      reviewedBy: k.reviewedBy || undefined,
      verifiedAt: k.reviewedAt || undefined,
      rejectionReason: k.rejectionReason || undefined,
      submittedAt: k.submittedAt,
      updatedAt: k.reviewedAt || k.submittedAt,
    }));

    const parsedFraud: FraudCase[] = fraudRows.map((f) => {
      let reasons: string[] = [];
      try {
        reasons = JSON.parse(f.reasonsJson);
      } catch {
        reasons = [];
      }
      return {
        id: f.id,
        transactionReference: f.transactionReference,
        merchantId: f.merchantId,
        amount: f.amount,
        currency: f.currency,
        riskScore: f.riskScore,
        riskLevel: (f.riskLevel as FraudCase['riskLevel']) || 'MEDIUM',
        reasons,
        status: (f.status as FraudCase['status']) || 'PENDING_REVIEW',
        reviewerId: f.reviewerId || undefined,
        reviewerName: f.reviewerName || undefined,
        reviewerNotes: f.reviewerNotes || undefined,
        createdAt: f.createdAt,
        resolvedAt: f.resolvedAt || undefined,
      };
    });

    const parsedDualAuth: PendingAuthorizationRequest[] = dualAuthRows.map((d) => {
      let payload: Record<string, any> = {};
      try {
        payload = JSON.parse(d.payloadJson);
      } catch {
        payload = {};
      }
      return {
        id: d.id,
        actionType: d.actionType as PendingAuthorizationRequest['actionType'],
        title: d.title,
        description: d.description,
        initiatorId: d.initiatorId,
        initiatorName: d.initiatorName,
        initiatorEmail: '',
        payload,
        status: (d.status as PendingAuthorizationRequest['status']) || 'PENDING',
        approverId: d.approverId || undefined,
        approverName: d.approverName || undefined,
        rejectionReason: d.rejectionReason || undefined,
        createdAt: d.createdAt,
        resolvedAt: d.resolvedAt || undefined,
        expiresAt: new Date(new Date(d.createdAt).getTime() + 24 * 3600000).toISOString(),
      };
    });

    return {
      businesses: parsedBusinesses,
      transactions: parsedTransactions,
      developers: parsedDevelopers,
      apiKeys: parsedApiKeys,
      webhookEndpoints: parsedWebhooks,
      webhookDeliveries: parsedDeliveries,
      settlements: parsedSettlements,
      refunds: parsedRefunds,
      ledgerEntries: parsedLedger,
      auditLogs: parsedAudits,
      smsMessages: parsedSms,
      sessions: parsedSessions,
      mfaEnrollments: parsedMfa,
      notificationPreferences: parsedNotifPrefs,
      adminAccounts: parsedAdmins,
      platformSettings: parsedSettings,
      kycRecords: parsedKyc,
      fraudCases: parsedFraud,
      dualAuthRequests: parsedDualAuth,
    };
  }
}

export const dbRepository = new CloudSqlRepository();
