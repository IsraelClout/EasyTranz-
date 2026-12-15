import crypto from 'crypto';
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
  TransactionStatus,
  EnvironmentMode,
  PaymentChannel,
  AdminUser,
  PlatformSettings,
  SmsMessage,
} from '../types/index.ts';
import { smsGateway } from './sms.ts';
import { financialLedger, type JournalEntry } from './ledger/ledger.ts';
import { dualAuthManager } from './security/dual-authorization.ts';
import {
  hashPassword,
  verifyPassword,
  hashApiKey,
  safeStringEqual,
  validatePasswordStrength,
  maskSensitiveValue,
} from './security/crypto-utils.ts';
import { dbRepository, HydratedSystemState, PersistedAdminRecord, isCloudSqlConfigured } from '../db/repository.ts';
import { mfaService } from './security/mfa-service.ts';

export class IdempotencyConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IdempotencyConflictError';
  }
}

export class InvalidStateTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidStateTransitionError';
  }
}

export class BusinessPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BusinessPolicyError';
  }
}

const ALLOWED_TX_TRANSITIONS: Record<TransactionStatus, TransactionStatus[]> = {
  CREATED: ['PENDING', 'PROCESSING', 'SUCCESSFUL', 'FAILED', 'CANCELLED', 'EXPIRED'],
  PENDING: ['PROCESSING', 'SUCCESSFUL', 'FAILED', 'CANCELLED', 'EXPIRED'],
  PROCESSING: ['SUCCESSFUL', 'FAILED', 'CANCELLED', 'EXPIRED'],
  SUCCESSFUL: ['REFUND_PENDING', 'REFUNDED', 'REVERSED'],
  FAILED: [],
  CANCELLED: [],
  EXPIRED: [],
  REFUND_PENDING: ['REFUNDED', 'SUCCESSFUL'],
  REFUNDED: [],
  REVERSED: [],
};

export function generateBusinessId(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let rand = '';
  for (let i = 0; i < 8; i++) {
    rand += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return `ETZ-GH-${rand}`;
}

export function generateTransactionReference(): string {
  const hex = crypto.randomBytes(6).toString('hex').toUpperCase();
  const year = new Date().getFullYear();
  return `ETX-${year}-${hex}`;
}

export function generateApiKeyString(env: EnvironmentMode): { raw: string; prefix: string; masked: string; hash: string } {
  const prefix = env === 'test' ? 'etz_test_' : 'etz_live_';
  const randomSecret = crypto.randomBytes(24).toString('hex');
  const raw = `${prefix}${randomSecret}`;
  const masked = `${raw.slice(0, 13)}...${raw.slice(-4)}`;
  const hash = hashApiKey(raw);
  return { raw, prefix, masked, hash };
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

export function maskPhoneNumber(phone: string): string {
  return maskSensitiveValue((phone || '').replace(/\s+/g, ''), 4, 3);
}

export function toSafeBusiness(business: Business): Omit<Business, 'passwordHash'> {
  const { passwordHash: _omit, ...safe } = business;
  return {
    ...safe,
    liveAvailableBalance: business.liveAvailableBalance ?? 0,
    livePendingBalance: business.livePendingBalance ?? 0,
    liveTotalVolume: business.liveTotalVolume ?? 0,
    testAvailableBalance: business.testAvailableBalance ?? 0,
    testPendingBalance: business.testPendingBalance ?? 0,
    testTotalVolume: business.testTotalVolume ?? 0,
    // Compatibility fields mirror strictly LIVE balances only (F-01)
    availableBalance: business.liveAvailableBalance ?? 0,
    pendingBalance: business.livePendingBalance ?? 0,
    totalVolume: business.liveTotalVolume ?? 0,
  };
}

export function toPublicCheckoutInfo(business: Business) {
  return {
    businessId: business.businessId,
    companyName: business.companyName,
    receiverName: business.receiverName,
    category: business.category,
    network: business.network,
    verificationStatus: business.verificationStatus,
    isLiveEnabled: business.isLiveEnabled,
    payoutEnabled: Boolean(business.payoutEnabled),
    qrUrl: business.qrUrl,
  };
}

export function toPublicTransactionReceipt(tx: Transaction) {
  return {
    id: tx.id,
    reference: tx.reference,
    businessId: tx.businessId,
    companyName: tx.companyName,
    receiverName: tx.receiverName,
    amount: tx.amount,
    feeAmount: tx.feeAmount,
    netAmount: tx.netAmount,
    currency: tx.currency,
    channel: tx.channel,
    status: tx.status,
    environment: tx.environment,
    providerReference: tx.providerReference,
    customerPhone: tx.customerPhone ? maskPhoneNumber(tx.customerPhone) : undefined,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt,
  };
}

export function toSafeDeveloper(dev: DeveloperAccount): Omit<DeveloperAccount, 'passwordHash'> {
  const { passwordHash: _omit, ...safe } = dev;
  return safe;
}

export function toSafeApiKey(key: ApiKey): Omit<ApiKey, 'keyHash' | 'rawKey'> {
  const { keyHash: _h, rawKey: _r, ...safe } = key;
  return safe;
}

export function toSafeWebhook(endpoint: WebhookEndpoint, revealSecret = false): WebhookEndpoint {
  if (revealSecret) return { ...endpoint };
  return {
    ...endpoint,
    secret: maskSensitiveValue(endpoint.secret, 8, 4),
  };
}

class StorageEngine {
  private businesses: Map<string, Business> = new Map();
  private transactions: Map<string, Transaction> = new Map();
  private developerAccounts: Map<string, DeveloperAccount> = new Map();
  private apiKeys: Map<string, ApiKey> = new Map();
  private webhooks: Map<string, WebhookEndpoint> = new Map();
  private webhookDeliveries: WebhookDelivery[] = [];
  private processedWebhookEvents: Set<string> = new Set();
  private settlements: Settlement[] = [];
  private refunds: Refund[] = [];
  private auditLogs: AuditLog[] = [];
  private smsMessages: SmsMessage[] = [];
  private adminAccounts: Map<string, PersistedAdminRecord> = new Map();
  private platformSettings: PlatformSettings = {
    maintenanceMode: false,
    momoPromptSimulatorEnabled: true,
    paystackLiveFallbackEnabled: true,
    aiFraudRiskScoringEnabled: true,
    autoKycVerification: false,
    platformFeePercent: 1.5,
    feeCapGHS: 25.0,
    maxSingleTxLimitGHS: 20000.0,
    supportedCurrencies: ['GHS', 'USD'],
  };

  constructor() {
    if (process.env.NODE_ENV !== 'production') {
      this.seedDevelopmentData();
    }
  }

  private seedDevelopmentData() {
    // 1. Flagship sandbox-verified merchant (zero real-money live balances; sandbox test balances isolated in test_*)
    const b1Id = crypto.randomUUID();
    const b1Code = 'ETZ-GH-8F29K7X4';
    const b1: Business = {
      id: b1Id,
      businessId: b1Code,
      ownerName: 'Kwame Asante',
      receiverName: 'Kwame Asante / Accra Fresh Mart',
      email: 'asante@accrafresh.gh',
      companyName: 'Accra Fresh Mart Ltd',
      businessType: 'limited_liability',
      category: 'supermarket',
      momoNumber: '0244123456',
      network: 'MTN',
      country: 'Ghana',
      region: 'Greater Accra',
      city: 'Accra',
      address: 'Osu Oxford Street, Plot 42',
      description: 'Premium organic grocery, bakery, and beverage retailer in Osu.',
      verificationStatus: 'verified',
      isLiveEnabled: true,
      payoutEnabled: true,
      kycTier: 3,
      liveTotalVolume: 0,
      liveAvailableBalance: 0,
      livePendingBalance: 0,
      testTotalVolume: 4850000,
      testAvailableBalance: 3240000,
      testPendingBalance: 0,
      totalVolume: 0,
      availableBalance: 0,
      pendingBalance: 0,
      qrToken: crypto.randomBytes(16).toString('hex'),
      qrUrl: `/pay/${b1Code}`,
      passwordHash: '',
      createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.businesses.set(b1.businessId, b1);

    // 2. Second dev merchant
    const b2Id = crypto.randomUUID();
    const b2Code = 'ETZ-GH-5N32P9Q1';
    const b2: Business = {
      id: b2Id,
      businessId: b2Code,
      ownerName: 'Akosua Mensah',
      receiverName: 'Akosua Mensah / Kumasi Electricals',
      email: 'akosua@kumasielectric.com',
      companyName: 'Kumasi Hardware & Electricals',
      businessType: 'registered_business',
      category: 'retail',
      momoNumber: '0501987654',
      network: 'Telecel',
      country: 'Ghana',
      region: 'Ashanti',
      city: 'Kumasi',
      address: 'Adum Central Market Road',
      description: 'Wholesale distribution of electrical accessories, wiring, and tools.',
      verificationStatus: 'verified',
      isLiveEnabled: true,
      payoutEnabled: true,
      kycTier: 2,
      liveTotalVolume: 0,
      liveAvailableBalance: 0,
      livePendingBalance: 0,
      testTotalVolume: 8920000,
      testAvailableBalance: 6100000,
      testPendingBalance: 0,
      totalVolume: 0,
      availableBalance: 0,
      pendingBalance: 0,
      qrToken: crypto.randomBytes(16).toString('hex'),
      qrUrl: `/pay/${b2Code}`,
      passwordHash: '',
      createdAt: new Date(Date.now() - 45 * 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.businesses.set(b2.businessId, b2);

    // 3. Pending unverified merchant (no live checkout or payouts)
    const b3Id = crypto.randomUUID();
    const b3Code = 'ETZ-GH-3W71L4V8';
    const b3: Business = {
      id: b3Id,
      businessId: b3Code,
      ownerName: 'Ebenezer Boateng',
      receiverName: 'Ebenezer Boateng / TechNova',
      email: 'boateng@technovagh.com',
      companyName: 'TechNova Solutions GH',
      businessType: 'sole_proprietorship',
      category: 'services',
      momoNumber: '0277334455',
      network: 'AT',
      country: 'Ghana',
      region: 'Greater Accra',
      city: 'Tema',
      address: 'Community 1 Commercial Area',
      description: 'IT consulting, POS systems installation, and enterprise software.',
      verificationStatus: 'pending',
      isLiveEnabled: false,
      payoutEnabled: false,
      kycTier: 1,
      liveTotalVolume: 0,
      liveAvailableBalance: 0,
      livePendingBalance: 0,
      testTotalVolume: 0,
      testAvailableBalance: 0,
      testPendingBalance: 0,
      totalVolume: 0,
      availableBalance: 0,
      pendingBalance: 0,
      qrToken: crypto.randomBytes(16).toString('hex'),
      qrUrl: `/pay/${b3Code}`,
      passwordHash: '',
      createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.businesses.set(b3.businessId, b3);

    // Seed sample sandbox transactions (strictly environment='test')
    const tx1: Transaction = {
      id: crypto.randomUUID(),
      reference: 'ETX-2026-A17F9D2E',
      businessId: b1Code,
      companyName: b1.companyName,
      receiverName: b1.receiverName,
      amount: 15000,
      feeAmount: 225,
      netAmount: 14775,
      currency: 'GHS',
      channel: 'mtn_momo',
      customerName: 'Kojo Antwi',
      customerEmail: 'kojo.antwi@gmail.com',
      customerPhone: '0243889900',
      status: 'SUCCESSFUL',
      environment: 'test',
      provider: 'ghana_momo_simulator',
      providerReference: 'MOMO-SIM-902148',
      riskScore: 0.04,
      riskAnalysis: {
        recommendation: 'APPROVE',
        confidence: 0.98,
        reasons: ['Standard local phone number', 'Typical consumer transaction amount', 'Known merchant QR point'],
      },
      createdAt: new Date(Date.now() - 15 * 60000).toISOString(),
      updatedAt: new Date(Date.now() - 14 * 60000).toISOString(),
    };

    const tx2: Transaction = {
      id: crypto.randomUUID(),
      reference: 'ETX-2026-F44B8C11',
      businessId: b1Code,
      companyName: b1.companyName,
      receiverName: b1.receiverName,
      amount: 45000,
      feeAmount: 675,
      netAmount: 44325,
      currency: 'GHS',
      channel: 'telecel_cash',
      customerName: 'Abena Serwaa',
      customerEmail: 'abena.serwaa@outlook.com',
      customerPhone: '0502112233',
      status: 'SUCCESSFUL',
      environment: 'test',
      provider: 'ghana_momo_simulator',
      providerReference: 'TCASH-SIM-482019',
      riskScore: 0.08,
      riskAnalysis: {
        recommendation: 'APPROVE',
        confidence: 0.95,
        reasons: ['Normal retail basket value', 'Telecel Cash verified OTP session'],
      },
      createdAt: new Date(Date.now() - 4 * 3600000).toISOString(),
      updatedAt: new Date(Date.now() - 4 * 3600000 + 45000).toISOString(),
    };

    this.transactions.set(tx1.reference, tx1);
    this.transactions.set(tx2.reference, tx2);

    const devId = crypto.randomUUID();
    const dev: DeveloperAccount = {
      id: devId,
      fullName: 'Kofi Owusu',
      email: 'developer@easytranz.internal',
      organization: 'Owusu Digital Labs',
      appName: 'PayPoint Checkout Gateway',
      websiteUrl: 'https://owusulabs.dev',
      integrationType: 'e_commerce_checkout',
      linkedBusinessId: b1Code,
      passwordHash: '',
      createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
    };
    this.developerAccounts.set(dev.id, dev);
  }

  public computeFeePesewas(amountPesewas: number): number {
    const feePct = (this.platformSettings.platformFeePercent || 1.5) / 100;
    const capPesewas = Math.round((this.platformSettings.feeCapGHS || 25) * 100);
    return Math.min(Math.round(amountPesewas * feePct), capPesewas);
  }

  // --- Business Operations ---

  public async registerBusiness(input: {
    ownerName: string;
    receiverName: string;
    email: string;
    companyName: string;
    businessType: Business['businessType'];
    category: Business['category'];
    momoNumber: string;
    network: Business['network'];
    country?: string;
    region: string;
    city: string;
    address: string;
    description: string;
    password: string;
  }): Promise<{ business: Business; sms: SmsMessage }> {
    const cleanEmail = input.email.trim().toLowerCase();
    if (this.getBusiness(cleanEmail)) {
      throw new Error('An account with this email address already exists.');
    }

    const strength = validatePasswordStrength(input.password);
    if (!strength.valid) {
      throw new Error(strength.reason || 'Password does not meet security requirements.');
    }

    const businessId = generateBusinessId();
    const id = crypto.randomUUID();
    const qrToken = crypto.randomBytes(16).toString('hex');
    const qrUrl = `/pay/${businessId}`;
    const passwordHash = await hashPassword(input.password);

    const newBusiness: Business = {
      id,
      businessId,
      ownerName: input.ownerName.trim(),
      receiverName: (input.receiverName || input.companyName).trim(),
      email: cleanEmail,
      companyName: input.companyName.trim(),
      businessType: input.businessType,
      category: input.category,
      momoNumber: input.momoNumber.trim(),
      network: input.network,
      country: input.country || 'Ghana',
      region: input.region.trim(),
      city: input.city.trim(),
      address: input.address.trim(),
      description: (input.description || '').trim(),
      verificationStatus: 'pending',
      isLiveEnabled: false,
      payoutEnabled: false,
      kycTier: 1,
      liveTotalVolume: 0,
      liveAvailableBalance: 0,
      livePendingBalance: 0,
      testTotalVolume: 0,
      testAvailableBalance: 0,
      testPendingBalance: 0,
      totalVolume: 0,
      availableBalance: 0,
      pendingBalance: 0,
      qrToken,
      qrUrl,
      passwordHash,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.businesses.set(businessId, newBusiness);
    await dbRepository.persistBusiness(newBusiness).catch((e) => {
      if (process.env.NODE_ENV === 'production') throw e;
    });

    const sms = smsGateway.createMerchantRegistrationSms(newBusiness);
    this.smsMessages.unshift(sms);
    dbRepository.queuePersistSmsMessage(sms);

    this.addAuditLog({
      actorType: 'merchant',
      actorId: businessId,
      action: 'BUSINESS_REGISTERED',
      details: `New merchant registered: ${newBusiness.companyName} (${businessId}). Pending KYC verification.`,
    });

    return { business: newBusiness, sms };
  }

  public async businessLogin(identifier: string, password: string): Promise<{ success: boolean; business?: Business; error?: string }> {
    if (!identifier || !password) {
      return { success: false, error: 'Identifier and password are required.' };
    }
    const cleanId = identifier.trim();
    const business = this.getBusiness(cleanId);
    if (!business || !business.passwordHash) {
      return { success: false, error: 'Invalid business credentials.' };
    }

    const isValid = await verifyPassword(password, business.passwordHash);
    if (!isValid) {
      return { success: false, error: 'Invalid business credentials.' };
    }

    this.addAuditLog({
      actorType: 'merchant',
      actorId: business.businessId,
      action: 'MERCHANT_LOGIN',
      details: `Merchant ${business.companyName} (${business.businessId}) authenticated.`,
    });

    return { success: true, business };
  }

  public getBusiness(identifier: string): Business | undefined {
    if (!identifier) return undefined;
    if (this.businesses.has(identifier)) {
      return this.businesses.get(identifier);
    }
    const lower = identifier.toLowerCase();
    for (const b of this.businesses.values()) {
      if (b.id === identifier || b.businessId === identifier || b.qrToken === identifier || b.email.toLowerCase() === lower) {
        return b;
      }
    }
    return undefined;
  }

  public getAllBusinesses(): Business[] {
    return Array.from(this.businesses.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  public canBusinessAcceptLivePayments(business: Business): boolean {
    return business.verificationStatus === 'verified' && Boolean(business.isLiveEnabled);
  }

  public updateBusinessVerification(
    businessId: string,
    status: Business['verificationStatus'],
    adminActorId = 'admin_console',
    options?: { enableLiveMode?: boolean; enablePayouts?: boolean; kycTier?: 1 | 2 | 3 }
  ): Business | undefined {
    const business = this.getBusiness(businessId);
    if (!business) return undefined;

    const now = new Date().toISOString();
    business.verificationStatus = status;

    if (status === 'verified') {
      business.approvedBy = adminActorId;
      business.approvedAt = now;
      if (options?.kycTier) business.kycTier = options.kycTier;
      if (options?.enableLiveMode !== undefined) {
        business.isLiveEnabled = options.enableLiveMode;
        if (options.enableLiveMode) {
          business.liveEnabledBy = adminActorId;
          business.liveEnabledAt = now;
        }
      } else {
        // Explicit approval activates live checkout if not deferred
        business.isLiveEnabled = true;
        business.liveEnabledBy = adminActorId;
        business.liveEnabledAt = now;
      }
      business.payoutEnabled = options?.enablePayouts !== undefined ? options.enablePayouts : business.isLiveEnabled;
    } else {
      // Any non-verified status (pending, suspended, rejected) immediately revokes live processing & payouts (F-14)
      business.isLiveEnabled = false;
      business.payoutEnabled = false;
    }

    business.updatedAt = now;
    this.businesses.set(business.businessId, business);
    dbRepository.queuePersistBusiness(business);

    this.addAuditLog({
      actorType: 'admin',
      actorId: adminActorId,
      action: `BUSINESS_STATUS_${status.toUpperCase()}`,
      details: `Merchant ${business.companyName} (${business.businessId}) status=${status}, liveEnabled=${business.isLiveEnabled}, payoutEnabled=${business.payoutEnabled}.`,
    });

    return business;
  }

  public setMerchantLiveMode(
    businessId: string,
    enabled: boolean,
    adminActorId: string,
    payoutEnabled?: boolean
  ): { success: boolean; business?: Business; error?: string } {
    const business = this.getBusiness(businessId);
    if (!business) return { success: false, error: 'Business not found.' };
    if (enabled && business.verificationStatus !== 'verified') {
      return { success: false, error: 'Cannot enable LIVE mode until merchant KYC verification is approved.' };
    }
    const now = new Date().toISOString();
    business.isLiveEnabled = enabled;
    business.payoutEnabled = enabled ? (payoutEnabled ?? true) : false;
    if (enabled) {
      business.liveEnabledBy = adminActorId;
      business.liveEnabledAt = now;
    }
    business.updatedAt = now;
    this.businesses.set(business.businessId, business);
    dbRepository.queuePersistBusiness(business);

    this.addAuditLog({
      actorType: 'admin',
      actorId: adminActorId,
      action: enabled ? 'MERCHANT_LIVE_ENABLED' : 'MERCHANT_LIVE_DISABLED',
      details: `Merchant ${business.businessId} live mode set to ${enabled} (payoutEnabled=${business.payoutEnabled}).`,
    });

    return { success: true, business };
  }

  public rotateQrCode(businessId: string): Business | undefined {
    const business = this.getBusiness(businessId);
    if (!business) return undefined;

    business.qrToken = crypto.randomBytes(16).toString('hex');
    business.updatedAt = new Date().toISOString();
    this.businesses.set(business.businessId, business);
    dbRepository.queuePersistBusiness(business);

    this.addAuditLog({
      actorType: 'merchant',
      actorId: business.businessId,
      action: 'QR_CREDENTIAL_ROTATED',
      details: `Dynamic QR code credential regenerated for merchant ${business.companyName}.`,
    });

    return business;
  }

  public async resetMerchantPassword(identifier: string, newPassword: string): Promise<{ success: boolean; business?: Business; error?: string }> {
    const business = this.getBusiness(identifier);
    if (!business) {
      return { success: false, error: 'Merchant account not found.' };
    }
    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      return { success: false, error: strength.reason || 'Password does not meet security requirements.' };
    }
    business.passwordHash = await hashPassword(newPassword);
    business.updatedAt = new Date().toISOString();
    this.businesses.set(business.businessId, business);
    dbRepository.queuePersistBusiness(business);

    this.addAuditLog({
      actorType: 'merchant',
      actorId: business.businessId,
      action: 'MERCHANT_PASSWORD_RESET',
      details: `Merchant password reset completed for ${business.companyName} (${business.businessId}).`,
    });

    return { success: true, business };
  }

  // --- Transactions & Strict Environment-Isolated Finite State Machine ---

  private computeIdempotencyPayloadHash(params: {
    businessId: string;
    amount: number;
    currency: string;
    channel: string;
    environment: string;
  }): string {
    return crypto
      .createHash('sha256')
      .update(`${params.businessId}|${Math.round(params.amount)}|${params.currency}|${params.channel}|${params.environment}`)
      .digest('hex');
  }

  public createTransaction(params: {
    businessId: string;
    amount: number;
    currency?: 'GHS' | 'USD';
    channel: PaymentChannel;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    environment?: EnvironmentMode;
    provider?: 'paystack' | 'ghana_momo_simulator';
    idempotencyKey?: string;
  }): Transaction {
    const roundedAmount = Math.round(Number(params.amount));
    if (!Number.isFinite(roundedAmount) || roundedAmount < 50) {
      throw new Error('Transaction amount must be at least 50 pesewas (GH₵0.50).');
    }

    const currency = params.currency || 'GHS';
    const env: EnvironmentMode = params.environment === 'live' ? 'live' : 'test';
    const business = this.getBusiness(params.businessId);
    if (!business) {
      throw new Error(`Merchant with ID ${params.businessId} not found`);
    }

    if (business.verificationStatus === 'suspended' || business.verificationStatus === 'rejected') {
      throw new BusinessPolicyError('This merchant account is suspended or rejected and cannot process payments.');
    }

    if (env === 'live' && !this.canBusinessAcceptLivePayments(business)) {
      throw new BusinessPolicyError('Merchant account is pending KYC verification and cannot accept live real-money payments.');
    }

    const payloadHash = this.computeIdempotencyPayloadHash({
      businessId: business.businessId,
      amount: roundedAmount,
      currency,
      channel: params.channel,
      environment: env,
    });

    if (params.idempotencyKey) {
      for (const existing of this.transactions.values()) {
        if (existing.idempotencyKey === params.idempotencyKey && existing.businessId === business.businessId) {
          if (existing.idempotencyHash && existing.idempotencyHash !== payloadHash) {
            throw new IdempotencyConflictError(
              'Idempotency key was already used with different transaction parameters.'
            );
          }
          return existing;
        }
      }
    }

    const feeAmount = this.computeFeePesewas(roundedAmount);
    const netAmount = Math.max(0, roundedAmount - feeAmount);
    const reference = generateTransactionReference();
    const id = crypto.randomUUID();

    // Live transactions NEVER run on simulator provider (F-01)
    const provider: Transaction['provider'] =
      env === 'live' ? 'paystack' : (params.provider || (params.channel === 'card' ? 'paystack' : 'ghana_momo_simulator'));

    const transaction: Transaction = {
      id,
      reference,
      businessId: business.businessId,
      companyName: business.companyName,
      receiverName: business.receiverName,
      amount: roundedAmount,
      feeAmount,
      netAmount,
      currency,
      channel: params.channel,
      customerName: params.customerName?.trim(),
      customerEmail: params.customerEmail?.trim(),
      customerPhone: params.customerPhone?.trim(),
      status: 'CREATED',
      environment: env,
      provider,
      idempotencyKey: params.idempotencyKey,
      idempotencyHash: payloadHash,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.transactions.set(reference, transaction);
    dbRepository.queuePersistTransaction(transaction);

    this.addAuditLog({
      actorType: 'customer',
      actorId: reference,
      action: 'TRANSACTION_INITIALIZED',
      details: `[${env.toUpperCase()}] Transaction ${reference} initiated for ${business.companyName} (${(roundedAmount / 100).toFixed(2)} ${currency}) via ${params.channel}.`,
    });

    return transaction;
  }

  private applyTransactionBalanceAndLedger(
    tx: Transaction,
    previousStatus: TransactionStatus,
    skipQueuePersist = false
  ): { feeAmount: number; netAmount: number; ledgerEntry?: JournalEntry } {
    const feeAmount = tx.feeAmount ?? this.computeFeePesewas(tx.amount);
    const netAmount = tx.netAmount ?? Math.max(0, tx.amount - feeAmount);
    tx.feeAmount = feeAmount;
    tx.netAmount = netAmount;

    let ledgerEntry: JournalEntry | undefined;

    if (tx.status === 'SUCCESSFUL' && previousStatus !== 'SUCCESSFUL') {
      const business = this.getBusiness(tx.businessId);
      if (business) {
        if (tx.environment === 'live') {
          if (!this.canBusinessAcceptLivePayments(business)) {
            throw new BusinessPolicyError('Live transaction completion rejected: merchant is not verified for live mode.');
          }
          business.liveTotalVolume += tx.amount;
          business.liveAvailableBalance += netAmount;
          business.totalVolume = business.liveTotalVolume;
          business.availableBalance = business.liveAvailableBalance;
        } else {
          // Test sandbox transaction NEVER touches liveAvailableBalance / availableBalance (F-01)
          business.testTotalVolume += tx.amount;
          business.testAvailableBalance += netAmount;
        }
        business.updatedAt = new Date().toISOString();
        this.businesses.set(business.businessId, business);
        if (!skipQueuePersist) {
          dbRepository.queuePersistBusiness(business);
        }
      }

      try {
        ledgerEntry = financialLedger.recordPaymentCollection(
          {
            reference: tx.reference,
            merchantId: tx.businessId,
            grossAmount: tx.amount,
            feeAmount,
            currency: (tx.currency as 'GHS' | 'USD') || 'GHS',
            environment: tx.environment,
            description: `[${tx.environment.toUpperCase()}] Payment collection for ${tx.reference}`,
          },
          { skipQueuePersist }
        );
      } catch (ledgerErr) {
        console.error('Ledger posting error for transaction:', tx.reference, ledgerErr);
      }

      const receiptSms = smsGateway.createPaymentReceiptSms(tx);
      if (receiptSms) {
        this.smsMessages.unshift(receiptSms);
        dbRepository.queuePersistSmsMessage(receiptSms);
      }
    }

    return { feeAmount, netAmount, ledgerEntry };
  }

  public updateTransactionStatus(
    reference: string,
    status: TransactionStatus,
    extra?: {
      providerReference?: string;
      errorMessage?: string;
      riskScore?: number;
      riskAnalysis?: Transaction['riskAnalysis'];
    }
  ): Transaction | undefined {
    const tx = this.transactions.get(reference);
    if (!tx) return undefined;

    const previousStatus = tx.status;
    if (previousStatus === status) {
      return tx;
    }

    const allowedNext = ALLOWED_TX_TRANSITIONS[previousStatus] || [];
    if (!allowedNext.includes(status)) {
      throw new InvalidStateTransitionError(
        `Invalid transaction state transition from ${previousStatus} to ${status}`
      );
    }

    tx.status = status;
    tx.updatedAt = new Date().toISOString();

    if (extra?.providerReference) tx.providerReference = extra.providerReference;
    if (extra?.errorMessage) tx.errorMessage = extra.errorMessage;
    if (extra?.riskScore !== undefined) tx.riskScore = extra.riskScore;
    if (extra?.riskAnalysis) tx.riskAnalysis = extra.riskAnalysis;

    this.transactions.set(reference, tx);
    dbRepository.queuePersistTransaction(tx);

    this.applyTransactionBalanceAndLedger(tx, previousStatus, false);

    this.addAuditLog({
      actorType: 'system',
      actorId: reference,
      action: `TRANSACTION_${status}`,
      details: `[${tx.environment.toUpperCase()}] Transaction ${reference} transitioned ${previousStatus} -> ${status}. Amount: ${(tx.amount / 100).toFixed(2)} ${tx.currency}.`,
    });

    return tx;
  }

  /**
   * Authoritative async atomic status transition backed by PostgreSQL SELECT ... FOR UPDATE row locking (F-01, F-03).
   */
  public async updateTransactionStatusAtomic(
    reference: string,
    status: TransactionStatus,
    extra?: {
      providerReference?: string;
      errorMessage?: string;
      riskScore?: number;
      riskAnalysis?: Transaction['riskAnalysis'];
    }
  ): Promise<Transaction | undefined> {
    const tx = this.transactions.get(reference);
    if (!tx) return undefined;

    const previousStatus = tx.status;
    if (previousStatus === status) {
      return tx;
    }

    const allowedNext = ALLOWED_TX_TRANSITIONS[previousStatus] || [];
    if (!allowedNext.includes(status)) {
      throw new InvalidStateTransitionError(
        `Invalid transaction state transition from ${previousStatus} to ${status}`
      );
    }

    // Prevent duplicate providerReference reuse across transactions
    if (extra?.providerReference) {
      for (const existing of this.transactions.values()) {
        if (existing.reference !== reference && existing.providerReference === extra.providerReference) {
          throw new Error('Duplicate provider transaction reference rejected.');
        }
      }
    }

    tx.status = status;
    tx.updatedAt = new Date().toISOString();
    if (extra?.providerReference) tx.providerReference = extra.providerReference;
    if (extra?.errorMessage) tx.errorMessage = extra.errorMessage;
    if (extra?.riskScore !== undefined) tx.riskScore = extra.riskScore;
    if (extra?.riskAnalysis) tx.riskAnalysis = extra.riskAnalysis;

    const { feeAmount, netAmount, ledgerEntry } = this.applyTransactionBalanceAndLedger(tx, previousStatus, true);
    this.transactions.set(reference, tx);

    if (isCloudSqlConfigured()) {
      await dbRepository.completeTransactionAtomic({
        tx,
        previousStatus,
        feeAmount,
        netAmount,
        ledgerEntry,
      });
    }

    this.addAuditLog({
      actorType: 'system',
      actorId: reference,
      action: `TRANSACTION_${status}`,
      details: `[${tx.environment.toUpperCase()}] Transaction ${reference} committed atomically (${previousStatus} -> ${status}).`,
    });

    return tx;
  }

  public markWebhookEventProcessed(eventKey: string): boolean {
    if (this.processedWebhookEvents.has(eventKey)) {
      return false;
    }
    this.processedWebhookEvents.add(eventKey);
    if (this.processedWebhookEvents.size > 10000) {
      const first = this.processedWebhookEvents.values().next().value;
      if (first) this.processedWebhookEvents.delete(first);
    }
    return true;
  }

  public async consumeWebhookEventDurable(eventKey: string, provider: string, reference?: string): Promise<boolean> {
    if (this.processedWebhookEvents.has(eventKey)) {
      return false;
    }
    if (isCloudSqlConfigured()) {
      const fresh = await dbRepository.consumeWebhookEventAtomic(eventKey, provider, reference);
      if (!fresh) {
        this.processedWebhookEvents.add(eventKey);
        return false;
      }
    }
    this.processedWebhookEvents.add(eventKey);
    return true;
  }

  public getTransaction(reference: string): Transaction | undefined {
    return this.transactions.get(reference);
  }

  public getTransactions(filter?: {
    businessId?: string;
    status?: TransactionStatus;
    environment?: EnvironmentMode;
    limit?: number;
  }): Transaction[] {
    let list = Array.from(this.transactions.values());

    if (filter?.businessId) {
      list = list.filter((t) => t.businessId === filter.businessId);
    }
    if (filter?.status) {
      list = list.filter((t) => t.status === filter.status);
    }
    if (filter?.environment) {
      list = list.filter((t) => t.environment === filter.environment);
    }

    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    if (filter?.limit) {
      list = list.slice(0, filter.limit);
    }

    return list;
  }

  // --- Developer Accounts & API Keys ---

  public async registerDeveloper(input: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
    organization?: string;
    appName: string;
    websiteUrl?: string;
    integrationType: string;
  }): Promise<{ developer: DeveloperAccount; apiKey: ApiKey; rawSecretKey: string; sms: SmsMessage }> {
    const cleanEmail = input.email.trim().toLowerCase();
    if (this.getDeveloperByEmail(cleanEmail)) {
      throw new Error('A developer account with this email address already exists.');
    }

    const strength = validatePasswordStrength(input.password);
    if (!strength.valid) {
      throw new Error(strength.reason || 'Password does not meet security requirements.');
    }

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(input.password);

    const devBizId = generateBusinessId();
    const devBusiness: Business = {
      id: crypto.randomUUID(),
      businessId: devBizId,
      ownerName: input.fullName.trim(),
      receiverName: `${input.appName.trim()} Merchant Account`,
      email: cleanEmail,
      companyName: (input.organization || input.appName).trim(),
      businessType: 'registered_business',
      category: 'ecommerce',
      momoNumber: input.phone?.trim() || '0244001122',
      network: 'MTN',
      country: 'Ghana',
      region: 'Greater Accra',
      city: 'Accra',
      address: 'Developer Integrated Platform',
      description: `API Merchant account for ${input.appName.trim()}`,
      verificationStatus: 'pending',
      isLiveEnabled: false,
      payoutEnabled: false,
      kycTier: 1,
      liveTotalVolume: 0,
      liveAvailableBalance: 0,
      livePendingBalance: 0,
      testTotalVolume: 0,
      testAvailableBalance: 0,
      testPendingBalance: 0,
      totalVolume: 0,
      availableBalance: 0,
      pendingBalance: 0,
      qrToken: crypto.randomBytes(16).toString('hex'),
      qrUrl: `/pay/${devBizId}`,
      passwordHash,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.businesses.set(devBizId, devBusiness);
    dbRepository.queuePersistBusiness(devBusiness);

    const developer: DeveloperAccount = {
      id,
      fullName: input.fullName.trim(),
      email: cleanEmail,
      phone: input.phone?.trim() || '0244001122',
      organization: input.organization?.trim(),
      appName: input.appName.trim(),
      websiteUrl: input.websiteUrl?.trim(),
      integrationType: input.integrationType,
      linkedBusinessId: devBizId,
      passwordHash,
      createdAt: new Date().toISOString(),
    };

    this.developerAccounts.set(id, developer);
    dbRepository.queuePersistDeveloper(developer);

    const keyData = generateApiKeyString('test');
    const apiKey: ApiKey = {
      id: crypto.randomUUID(),
      developerId: id,
      name: 'Default Test Key',
      prefix: keyData.prefix,
      maskedKey: keyData.masked,
      keyHash: keyData.hash,
      environment: 'test',
      status: 'active',
      scopes: ['payments:write', 'payments:read', 'refunds:write'],
      createdAt: new Date().toISOString(),
    };

    this.apiKeys.set(apiKey.id, apiKey);
    dbRepository.queuePersistApiKey(apiKey);

    const sms = smsGateway.createDeveloperRegistrationSms(developer, input.phone);
    this.smsMessages.unshift(sms);
    dbRepository.queuePersistSmsMessage(sms);

    this.addAuditLog({
      actorType: 'developer',
      actorId: developer.email,
      action: 'DEVELOPER_REGISTERED',
      details: `Developer account created for ${developer.fullName} (${developer.appName}), bound to merchant ${devBizId}.`,
    });

    return { developer, apiKey, rawSecretKey: keyData.raw, sms };
  }

  public getSmsMessages(): SmsMessage[] {
    return this.smsMessages;
  }

  public async loginDeveloper(email: string, password: string): Promise<{ success: boolean; developer?: DeveloperAccount; error?: string }> {
    if (!email || !password) {
      return { success: false, error: 'Email and password are required.' };
    }
    const dev = this.getDeveloperByEmail(email);
    if (!dev || !dev.passwordHash) {
      return { success: false, error: 'Invalid developer email or password.' };
    }

    const isValid = await verifyPassword(password, dev.passwordHash);
    if (!isValid) {
      return { success: false, error: 'Invalid developer email or password.' };
    }

    this.addAuditLog({
      actorType: 'developer',
      actorId: dev.email,
      action: 'DEVELOPER_LOGIN_SUCCESS',
      details: `Developer ${dev.fullName} authenticated to Developer Portal.`,
    });

    return { success: true, developer: dev };
  }

  public getDeveloperByEmail(email: string): DeveloperAccount | undefined {
    for (const dev of this.developerAccounts.values()) {
      if (dev.email.toLowerCase() === email.trim().toLowerCase()) {
        return dev;
      }
    }
    return undefined;
  }

  public async resetDeveloperPassword(email: string, newPassword: string): Promise<{ success: boolean; developer?: DeveloperAccount; error?: string }> {
    const dev = this.getDeveloperByEmail(email);
    if (!dev) {
      return { success: false, error: 'Developer account not found.' };
    }
    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      return { success: false, error: strength.reason || 'Password does not meet security requirements.' };
    }
    const hash = await hashPassword(newPassword);
    dev.passwordHash = hash;
    this.developerAccounts.set(dev.id, dev);
    dbRepository.queuePersistDeveloper(dev);

    if (dev.linkedBusinessId) {
      const linked = this.getBusiness(dev.linkedBusinessId);
      if (linked) {
        linked.passwordHash = hash;
        linked.updatedAt = new Date().toISOString();
        this.businesses.set(linked.businessId, linked);
        dbRepository.queuePersistBusiness(linked);
      }
    }

    this.addAuditLog({
      actorType: 'developer',
      actorId: dev.email,
      action: 'DEVELOPER_PASSWORD_RESET',
      details: `Developer password reset completed for ${dev.email}.`,
    });

    return { success: true, developer: dev };
  }

  // --- Administrator Authentication, Secure Bootstrap & RBAC (F-02, F-08) ---

  public isAdminBootstrapRequired(): boolean {
    return this.adminAccounts.size === 0;
  }

  public getAdminByEmail(email: string): PersistedAdminRecord | undefined {
    return this.adminAccounts.get(email.trim().toLowerCase());
  }

  public getAdminById(adminId: string): PersistedAdminRecord | undefined {
    for (const admin of this.adminAccounts.values()) {
      if (admin.id === adminId) return admin;
    }
    return undefined;
  }

  public getAllAdmins(): AdminUser[] {
    return Array.from(this.adminAccounts.values()).map(({ passwordHash: _p, passwordClaimed: _c, ...pub }) => pub);
  }

  public async claimAdminAccount(
    email: string,
    password: string,
    name?: string,
    bootstrapToken?: string
  ): Promise<{ success: boolean; admin?: AdminUser; error?: string }> {
    if (!this.isAdminBootstrapRequired()) {
      return { success: false, error: 'Administrator account has already been claimed.' };
    }

    if (process.env.NODE_ENV === 'production' && !bootstrapToken?.trim()) {
      return {
        success: false,
        error: 'Production administrator bootstrap requires a valid ADMIN_BOOTSTRAP_TOKEN.',
      };
    }

    if (!bootstrapToken?.trim()) {
      return {
        success: false,
        error: 'Administrator bootstrap token is required to initialize the root admin.',
      };
    }

    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please provide a valid administrator email address.' };
    }

    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      return { success: false, error: strength.reason || 'Password does not meet complexity requirements.' };
    }

    const adminRecord: PersistedAdminRecord = {
      id: `admin_${crypto.randomBytes(8).toString('hex')}`,
      email: cleanEmail,
      name: (name && name.trim()) || 'Platform Super Administrator',
      role: 'super_admin',
      passwordHash: await hashPassword(password),
      passwordClaimed: true,
      mustEnrollMfa: true,
      lastLoginAt: new Date().toISOString(),
    };

    const claimResult = await dbRepository.claimAdminBootstrapAtomic({
      admin: adminRecord,
      bootstrapToken,
    });
    if (!claimResult.ok) {
      return { success: false, error: claimResult.error || 'Bootstrap claim failed.' };
    }

    this.adminAccounts.set(cleanEmail, adminRecord);

    this.addAuditLog({
      actorType: 'admin',
      actorId: adminRecord.email,
      action: 'ADMIN_ACCOUNT_CLAIMED',
      details: `First-run administrator claimed by ${adminRecord.email} using single-use bootstrap token.`,
    });

    const { passwordHash: _p, passwordClaimed: _c, ...publicAdmin } = adminRecord;
    return { success: true, admin: publicAdmin };
  }

  public async provisionAdditionalAdmin(params: {
    email: string;
    password: string;
    name: string;
    role: AdminUser['role'];
    createdByAdminId: string;
  }): Promise<{ success: boolean; admin?: AdminUser; error?: string }> {
    const cleanEmail = (params.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Valid admin email required.' };
    }
    if (this.adminAccounts.has(cleanEmail)) {
      return { success: false, error: 'An administrator with this email already exists.' };
    }
    const strength = validatePasswordStrength(params.password);
    if (!strength.valid) {
      return { success: false, error: strength.reason || 'Password too weak.' };
    }

    const record: PersistedAdminRecord = {
      id: `admin_${crypto.randomBytes(8).toString('hex')}`,
      email: cleanEmail,
      name: params.name.trim(),
      role: params.role || 'operations_admin',
      passwordHash: await hashPassword(params.password),
      passwordClaimed: true,
      mustEnrollMfa: true,
      lastLoginAt: new Date().toISOString(),
    };

    this.adminAccounts.set(cleanEmail, record);
    dbRepository.queuePersistAdminCredentials(record);

    this.addAuditLog({
      actorType: 'admin',
      actorId: params.createdByAdminId,
      action: 'ADMIN_USER_PROVISIONED',
      details: `New ${record.role} admin provisioned: ${record.email}.`,
    });

    const { passwordHash: _p, passwordClaimed: _c, ...pub } = record;
    return { success: true, admin: pub };
  }

  public async loginAdmin(email: string, password: string): Promise<{ success: boolean; admin?: AdminUser; error?: string }> {
    if (this.isAdminBootstrapRequired()) {
      return { success: false, error: 'Administrator setup required. Claim admin credentials first.' };
    }

    const cleanEmail = (email || '').trim().toLowerCase();
    const record = this.adminAccounts.get(cleanEmail);
    if (!record || !record.passwordHash) {
      return { success: false, error: 'Invalid administrator credentials.' };
    }

    const isValid = await verifyPassword(password, record.passwordHash);
    if (!isValid) {
      return { success: false, error: 'Invalid administrator credentials.' };
    }

    record.lastLoginAt = new Date().toISOString();
    record.mustEnrollMfa = !mfaService.isMfaEnabled(record.id);
    dbRepository.queuePersistAdminCredentials(record);

    this.addAuditLog({
      actorType: 'admin',
      actorId: record.email,
      action: 'ADMIN_LOGIN_SUCCESS',
      details: `Administrator ${record.email} (${record.role}) authenticated.`,
    });

    const { passwordHash: _p, passwordClaimed: _c, ...pub } = record;
    return { success: true, admin: pub };
  }

  public markAdminMfaEnrolled(adminId: string): void {
    const admin = this.getAdminById(adminId);
    if (!admin) return;
    admin.mustEnrollMfa = false;
    dbRepository.queuePersistAdminCredentials(admin);
  }

  public async changeAdminPassword(
    adminId: string,
    currentPass: string,
    newPass: string
  ): Promise<{ success: boolean; error?: string }> {
    const admin = this.getAdminById(adminId);
    if (!admin) {
      return { success: false, error: 'Administrator account not found.' };
    }

    const matchesHash = admin.passwordHash ? await verifyPassword(currentPass, admin.passwordHash) : false;
    if (!matchesHash) {
      return { success: false, error: 'Current password verification failed.' };
    }

    const strength = validatePasswordStrength(newPass);
    if (!strength.valid) {
      return { success: false, error: strength.reason || 'New password does not meet strength requirements.' };
    }

    admin.passwordHash = await hashPassword(newPass);
    admin.passwordClaimed = true;
    dbRepository.queuePersistAdminCredentials(admin);

    this.addAuditLog({
      actorType: 'admin',
      actorId: admin.email,
      action: 'ADMIN_PASSWORD_CHANGED',
      details: `Administrator password rotated for ${admin.email}.`,
    });

    return { success: true };
  }

  public getPlatformSettings(): PlatformSettings {
    return { ...this.platformSettings };
  }

  public updatePlatformSettings(newSettings: Partial<PlatformSettings>, actor: string): PlatformSettings {
    if (typeof newSettings.maintenanceMode === 'boolean') {
      this.platformSettings.maintenanceMode = newSettings.maintenanceMode;
    }
    if (typeof newSettings.momoPromptSimulatorEnabled === 'boolean') {
      this.platformSettings.momoPromptSimulatorEnabled = newSettings.momoPromptSimulatorEnabled;
    }
    if (typeof newSettings.paystackLiveFallbackEnabled === 'boolean') {
      this.platformSettings.paystackLiveFallbackEnabled = newSettings.paystackLiveFallbackEnabled;
    }
    if (typeof newSettings.aiFraudRiskScoringEnabled === 'boolean') {
      this.platformSettings.aiFraudRiskScoringEnabled = newSettings.aiFraudRiskScoringEnabled;
    }
    if (typeof newSettings.autoKycVerification === 'boolean') {
      this.platformSettings.autoKycVerification = newSettings.autoKycVerification;
    }
    if (typeof newSettings.platformFeePercent === 'number' && Number.isFinite(newSettings.platformFeePercent)) {
      this.platformSettings.platformFeePercent = Math.min(10, Math.max(0.1, newSettings.platformFeePercent));
    }
    if (typeof newSettings.feeCapGHS === 'number' && Number.isFinite(newSettings.feeCapGHS)) {
      this.platformSettings.feeCapGHS = Math.min(1000, Math.max(1, newSettings.feeCapGHS));
    }
    if (typeof newSettings.maxSingleTxLimitGHS === 'number' && Number.isFinite(newSettings.maxSingleTxLimitGHS)) {
      this.platformSettings.maxSingleTxLimitGHS = Math.min(500000, Math.max(100, newSettings.maxSingleTxLimitGHS));
    }

    dbRepository.queuePersistPlatformSettings(this.platformSettings);

    this.addAuditLog({
      actorType: 'admin',
      actorId: actor,
      action: 'PLATFORM_SETTINGS_UPDATED',
      details: `Platform features updated: Maintenance=${this.platformSettings.maintenanceMode}, AI Risk=${this.platformSettings.aiFraudRiskScoringEnabled}, Fee=${this.platformSettings.platformFeePercent}%, Cap=${this.platformSettings.feeCapGHS} GHS.`,
    });

    return { ...this.platformSettings };
  }

  public getDeveloper(id: string): DeveloperAccount | undefined {
    return this.developerAccounts.get(id);
  }

  public getApiKeys(developerId?: string): ApiKey[] {
    const keys = Array.from(this.apiKeys.values());
    if (developerId) {
      return keys.filter((k) => k.developerId === developerId);
    }
    return keys;
  }

  public getApiKeyById(keyId: string): ApiKey | undefined {
    return this.apiKeys.get(keyId);
  }

  public createApiKey(params: {
    developerId: string;
    name: string;
    environment: EnvironmentMode;
    scopes?: string[];
    ipWhitelist?: string[];
  }): { apiKey: ApiKey; rawSecretKey: string } {
    const developer = this.getDeveloper(params.developerId);
    if (params.environment === 'live' && developer?.linkedBusinessId) {
      const linkedBiz = this.getBusiness(developer.linkedBusinessId);
      if (!linkedBiz || !this.canBusinessAcceptLivePayments(linkedBiz)) {
        throw new BusinessPolicyError(
          'Live API keys cannot be generated until the linked merchant business is KYC verified and live-enabled.'
        );
      }
    }

    const keyData = generateApiKeyString(params.environment);
    const apiKey: ApiKey = {
      id: crypto.randomUUID(),
      developerId: params.developerId,
      name: params.name.trim(),
      prefix: keyData.prefix,
      maskedKey: keyData.masked,
      keyHash: keyData.hash,
      environment: params.environment,
      status: 'active',
      createdAt: new Date().toISOString(),
      scopes: params.scopes || ['payments:write', 'payments:read'],
      ipWhitelist: params.ipWhitelist || [],
    };

    this.apiKeys.set(apiKey.id, apiKey);
    dbRepository.queuePersistApiKey(apiKey);

    this.addAuditLog({
      actorType: 'developer',
      actorId: params.developerId,
      action: 'API_KEY_CREATED',
      details: `New ${params.environment} API key "${apiKey.name}" (${apiKey.maskedKey}) generated.`,
    });

    return { apiKey, rawSecretKey: keyData.raw };
  }

  public revokeApiKey(keyId: string): boolean {
    const key = this.apiKeys.get(keyId);
    if (!key) return false;
    key.status = 'revoked';
    this.apiKeys.set(keyId, key);
    dbRepository.queuePersistApiKey(key);

    this.addAuditLog({
      actorType: 'developer',
      actorId: key.developerId,
      action: 'API_KEY_REVOKED',
      details: `API key ${key.maskedKey} revoked.`,
    });

    return true;
  }

  public validateApiKey(rawKey: string): { valid: boolean; apiKey?: ApiKey; developer?: DeveloperAccount } {
    if (!rawKey || typeof rawKey !== 'string') return { valid: false };
    const candidateHash = hashApiKey(rawKey.trim());
    for (const key of this.apiKeys.values()) {
      if (key.status === 'active' && safeStringEqual(key.keyHash, candidateHash)) {
        const prevUsed = key.lastUsedAt ? new Date(key.lastUsedAt).getTime() : 0;
        key.lastUsedAt = new Date().toISOString();
        if (Date.now() - prevUsed > 60_000) {
          dbRepository.queuePersistApiKey(key);
        }
        const developer = this.developerAccounts.get(key.developerId);
        return { valid: true, apiKey: key, developer };
      }
    }
    return { valid: false };
  }

  // --- Webhooks ---

  public createWebhookEndpoint(params: {
    developerId?: string;
    businessId?: string;
    url: string;
    events: string[];
  }): WebhookEndpoint {
    const id = crypto.randomUUID();
    const endpoint: WebhookEndpoint = {
      id,
      developerId: params.developerId,
      businessId: params.businessId,
      url: params.url.trim(),
      secret: generateWebhookSecret(),
      events: params.events,
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    this.webhooks.set(id, endpoint);
    dbRepository.queuePersistWebhookEndpoint(endpoint);
    return endpoint;
  }

  public getWebhookEndpoints(ownerId?: string): WebhookEndpoint[] {
    const list = Array.from(this.webhooks.values());
    if (ownerId) {
      return list.filter((w) => w.developerId === ownerId || w.businessId === ownerId);
    }
    return list;
  }

  public recordWebhookDelivery(delivery: WebhookDelivery) {
    this.webhookDeliveries.unshift(delivery);
    if (this.webhookDeliveries.length > 100) {
      this.webhookDeliveries.pop();
    }
    dbRepository.queuePersistWebhookDelivery(delivery);
  }

  public getWebhookDeliveries(endpointId?: string, ownerId?: string): WebhookDelivery[] {
    let list = this.webhookDeliveries;
    if (ownerId) {
      const ownedEndpointIds = new Set(this.getWebhookEndpoints(ownerId).map((ep) => ep.id));
      list = list.filter((d) => ownedEndpointIds.has(d.endpointId));
    }
    if (endpointId) {
      list = list.filter((d) => d.endpointId === endpointId);
    }
    return list;
  }

  // --- Settlements (Strictly LIVE Balances Only) & Refunds ---

  public async requestSettlementAtomic(params: {
    businessId: string;
    amount: number;
    destinationAccount: string;
    type: 'momo' | 'bank';
    initiatorActorId?: string;
    idempotencyKey?: string;
    providerTransferCode?: string;
  }): Promise<Settlement> {
    const roundedAmount = Math.round(Number(params.amount));
    if (!Number.isFinite(roundedAmount) || !Number.isInteger(roundedAmount) || roundedAmount < 100) {
      throw new Error('Settlement amount must be a positive integer of at least 100 pesewas (GH₵1.00).');
    }

    if (params.type !== 'momo' && params.type !== 'bank') {
      throw new Error('Invalid payout destination type.');
    }

    if (params.idempotencyKey) {
      const existing = this.settlements.find(
        (s) => s.businessId === params.businessId && s.idempotencyKey === params.idempotencyKey
      );
      if (existing) return existing;
    }

    const business = this.getBusiness(params.businessId);
    if (!business) throw new Error('Business not found');

    if (business.verificationStatus !== 'verified' || !business.isLiveEnabled || !business.payoutEnabled) {
      throw new BusinessPolicyError('Live real-money payouts are restricted until merchant KYC verification and payout activation are complete.');
    }

    // Strictly evaluate against LIVE wallet balance — TEST sandbox balance is NEVER withdrawable (F-01)
    if (business.liveAvailableBalance < roundedAmount) {
      throw new Error('Insufficient live available balance. Test sandbox funds cannot be settled.');
    }

    const settlementId = crypto.randomUUID();
    const isHighValue = roundedAmount >= 1000000;

    let dualAuthReqId: string | undefined;
    let ledgerEntry: JournalEntry | undefined;

    if (isHighValue) {
      const req = dualAuthManager.createRequest({
        actionType: 'SETTLEMENT_OVER_THRESHOLD',
        title: `High-Value Settlement: GH₵${(roundedAmount / 100).toFixed(2)}`,
        description: `Merchant ${business.companyName} (${business.businessId}) requested payout of GH₵${(roundedAmount / 100).toFixed(2)} to ${maskSensitiveValue(params.destinationAccount, 4, 3)}`,
        initiatorId: params.initiatorActorId || business.businessId,
        initiatorName: business.ownerName,
        initiatorEmail: business.email,
        payload: {
          settlementId,
          businessId: params.businessId,
          amount: roundedAmount,
          destinationAccount: params.destinationAccount,
          type: params.type,
        },
      });
      dualAuthReqId = req.id;
    } else {
      ledgerEntry = financialLedger.recordSettlementPayout(
        {
          settlementReference: `SETTLE-${settlementId.slice(0, 8).toUpperCase()}`,
          merchantId: business.businessId,
          amount: roundedAmount,
          currency: 'GHS',
          environment: 'live',
          description: `[LIVE] Settlement payout (${params.type})`,
        },
        { skipQueuePersist: true }
      );
    }

    const settlement: Settlement = {
      id: settlementId,
      businessId: params.businessId,
      amount: roundedAmount,
      currency: 'GHS',
      environment: 'live',
      destinationAccount: params.destinationAccount,
      destinationType: params.type,
      status: isHighValue ? 'pending' : 'processed',
      idempotencyKey: params.idempotencyKey,
      providerTransferCode: params.providerTransferCode,
      requiresDualAuth: isHighValue,
      dualAuthRequestId: dualAuthReqId,
      processedAt: isHighValue ? undefined : new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    if (isCloudSqlConfigured()) {
      await dbRepository.createSettlementAtomic({ settlement, ledgerEntry });
    } else if (ledgerEntry) {
      dbRepository.queuePersistLedgerEntry(ledgerEntry);
    }

    business.liveAvailableBalance -= roundedAmount;
    business.livePendingBalance += roundedAmount;
    business.availableBalance = business.liveAvailableBalance;
    business.pendingBalance = business.livePendingBalance;
    this.businesses.set(business.businessId, business);

    this.settlements.unshift(settlement);

    this.addAuditLog({
      actorType: 'merchant',
      actorId: params.businessId,
      action: isHighValue ? 'SETTLEMENT_REQUIRES_DUAL_AUTH' : 'SETTLEMENT_PROCESSED',
      details: `[LIVE] Settlement of ${(roundedAmount / 100).toFixed(2)} GHS requested (${params.type}). ${isHighValue ? 'Dual Auth required (>= GH₵10,000).' : 'Dispatched to payout network.'}`,
    });

    return settlement;
  }

  public requestSettlement(
    businessId: string,
    amount: number,
    destinationAccount: string,
    type: 'momo' | 'bank',
    initiatorActorId?: string
  ): Settlement {
    const roundedAmount = Math.round(Number(amount));
    if (!Number.isFinite(roundedAmount) || !Number.isInteger(roundedAmount) || roundedAmount < 100) {
      throw new Error('Settlement amount must be a positive integer of at least 100 pesewas (GH₵1.00).');
    }
    if (type !== 'momo' && type !== 'bank') {
      throw new Error('Invalid payout destination type.');
    }
    const business = this.getBusiness(businessId);
    if (!business) throw new Error('Business not found');
    if (business.verificationStatus !== 'verified' || !business.isLiveEnabled || !business.payoutEnabled) {
      throw new BusinessPolicyError('Live real-money payouts are restricted until merchant KYC verification and payout activation are complete.');
    }
    if (business.liveAvailableBalance < roundedAmount) {
      throw new Error('Insufficient live balance');
    }

    business.liveAvailableBalance -= roundedAmount;
    business.livePendingBalance += roundedAmount;
    business.availableBalance = business.liveAvailableBalance;
    business.pendingBalance = business.livePendingBalance;
    dbRepository.queuePersistBusiness(business);

    const settlementId = crypto.randomUUID();
    const isHighValue = roundedAmount >= 1000000;

    let dualAuthReqId: string | undefined;
    if (isHighValue) {
      const req = dualAuthManager.createRequest({
        actionType: 'SETTLEMENT_OVER_THRESHOLD',
        title: `High-Value Settlement: GH₵${(roundedAmount / 100).toFixed(2)}`,
        description: `Merchant ${business.companyName} (${business.businessId}) requested payout of GH₵${(roundedAmount / 100).toFixed(2)}`,
        initiatorId: initiatorActorId || business.businessId,
        initiatorName: business.ownerName,
        initiatorEmail: business.email,
        payload: { settlementId, businessId, amount: roundedAmount, destinationAccount, type },
      });
      dualAuthReqId = req.id;
    } else {
      financialLedger.recordSettlementPayout({
        settlementReference: `SETTLE-${settlementId.slice(0, 8).toUpperCase()}`,
        merchantId: business.businessId,
        amount: roundedAmount,
        currency: 'GHS',
        environment: 'live',
        description: `[LIVE] Settlement payout (${type})`,
      });
    }

    const settlement: Settlement = {
      id: settlementId,
      businessId,
      amount: roundedAmount,
      currency: 'GHS',
      environment: 'live',
      destinationAccount,
      destinationType: type,
      status: isHighValue ? 'pending' : 'processed',
      requiresDualAuth: isHighValue,
      dualAuthRequestId: dualAuthReqId,
      processedAt: isHighValue ? undefined : new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    this.settlements.unshift(settlement);
    dbRepository.queuePersistSettlement(settlement);
    return settlement;
  }

  public approveSettlement(settlementId: string, approverName: string): Settlement {
    const s = this.settlements.find((item) => item.id === settlementId);
    if (!s) throw new Error('Settlement not found');
    if (s.status === 'processed') throw new Error('Settlement already processed');
    s.status = 'processed';
    s.approverName = approverName;
    s.processedAt = new Date().toISOString();
    dbRepository.queuePersistSettlement(s);

    const business = this.getBusiness(s.businessId);
    if (business) {
      business.livePendingBalance = Math.max(0, business.livePendingBalance - s.amount);
      business.pendingBalance = business.livePendingBalance;
      dbRepository.queuePersistBusiness(business);
    }

    financialLedger.recordSettlementPayout({
      settlementReference: `SETTLE-${s.id.slice(0, 8).toUpperCase()}`,
      merchantId: s.businessId,
      amount: s.amount,
      currency: 'GHS',
      environment: 'live',
      description: `Dual-authorized live settlement payout approved by ${approverName}`,
    });

    this.addAuditLog({
      actorType: 'admin',
      actorId: approverName,
      action: 'SETTLEMENT_DUAL_APPROVED',
      details: `[LIVE] Settlement ${s.id} for GH₵${(s.amount / 100).toFixed(2)} approved.`,
    });

    return s;
  }

  public getSettlements(businessId?: string): Settlement[] {
    if (businessId) {
      return this.settlements.filter((s) => s.businessId === businessId);
    }
    return this.settlements;
  }

  public requestRefund(transactionRef: string, reason: string): Refund {
    const tx = this.getTransaction(transactionRef);
    if (!tx) throw new Error('Transaction not found');
    if (tx.status !== 'SUCCESSFUL') throw new Error('Only successful transactions can be refunded');

    const alreadyPendingOrDone = this.refunds.some(
      (r) => r.transactionReference === tx.reference && r.status !== 'rejected'
    );
    if (alreadyPendingOrDone) {
      throw new Error('A refund for this transaction is already requested or processed.');
    }

    const cleanReason = (reason || '').trim().slice(0, 300);
    if (!cleanReason) {
      throw new Error('A refund reason is required.');
    }

    const refund: Refund = {
      id: crypto.randomUUID(),
      transactionId: tx.id,
      transactionReference: tx.reference,
      businessId: tx.businessId,
      amount: tx.amount,
      reason: cleanReason,
      status: 'requested',
      createdAt: new Date().toISOString(),
    };

    this.refunds.unshift(refund);
    dbRepository.queuePersistRefund(refund);
    this.updateTransactionStatus(tx.reference, 'REFUND_PENDING');

    this.addAuditLog({
      actorType: 'merchant',
      actorId: tx.businessId,
      action: 'REFUND_REQUESTED',
      details: `[${tx.environment.toUpperCase()}] Refund of ${(tx.amount / 100).toFixed(2)} GHS requested for ${tx.reference}.`,
    });

    return refund;
  }

  public getRefunds(businessId?: string): Refund[] {
    if (businessId) {
      return this.refunds.filter((r) => r.businessId === businessId);
    }
    return this.refunds;
  }

  public approveRefund(refundId: string, adminActorId = 'admin_console', providerRefundId?: string): Refund {
    const refund = this.refunds.find((r) => r.id === refundId);
    if (!refund) throw new Error('Refund not found');
    if (refund.status === 'processed') throw new Error('Refund already processed');

    const tx = this.getTransaction(refund.transactionReference);
    if (!tx) throw new Error('Original transaction not found');

    const feeAmount = tx.feeAmount ?? this.computeFeePesewas(refund.amount);
    const netAmount = Math.max(0, refund.amount - feeAmount);

    const business = this.getBusiness(tx.businessId);
    if (business) {
      if (tx.environment === 'live') {
        business.liveAvailableBalance = Math.max(0, business.liveAvailableBalance - netAmount);
        business.liveTotalVolume = Math.max(0, business.liveTotalVolume - refund.amount);
        business.availableBalance = business.liveAvailableBalance;
        business.totalVolume = business.liveTotalVolume;
      } else {
        business.testAvailableBalance = Math.max(0, business.testAvailableBalance - netAmount);
        business.testTotalVolume = Math.max(0, business.testTotalVolume - refund.amount);
      }
      this.businesses.set(business.businessId, business);
      dbRepository.queuePersistBusiness(business);
    }

    refund.status = 'processed';
    dbRepository.queuePersistRefund({ ...refund, providerRefundId });
    this.updateTransactionStatus(tx.reference, 'REFUNDED');

    try {
      financialLedger.recordRefundReversal({
        originalEntryId: tx.reference,
        refundReference: `REF-${refund.id.slice(0, 8).toUpperCase()}`,
        merchantId: tx.businessId,
        grossAmount: refund.amount,
        feeAmount,
        currency: (tx.currency as 'GHS' | 'USD') || 'GHS',
        environment: tx.environment,
        reason: refund.reason,
      });
    } catch (err) {
      console.error('Ledger refund reversal error:', err);
    }

    this.addAuditLog({
      actorType: 'admin',
      actorId: adminActorId,
      action: 'REFUND_COMPLETED',
      details: `[${tx.environment.toUpperCase()}] Refund of ${(refund.amount / 100).toFixed(2)} GHS completed for ${tx.reference}.`,
    });

    return refund;
  }

  // --- Audit Logs & Stats ---

  public addAuditLog(entry: Omit<AuditLog, 'id' | 'createdAt'>) {
    const log: AuditLog = {
      id: crypto.randomUUID(),
      ...entry,
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.unshift(log);
    if (this.auditLogs.length > 500) {
      this.auditLogs.pop();
    }
    dbRepository.queuePersistAuditLog(log);
  }

  public addSmsMessage(sms: SmsMessage & { externalId?: string }) {
    this.smsMessages.unshift(sms);
    if (this.smsMessages.length > 200) {
      this.smsMessages.pop();
    }
    dbRepository.queuePersistSmsMessage(sms);
  }

  public getAuditLogs(actorId?: string): AuditLog[] {
    if (actorId) {
      return this.auditLogs.filter((l) => l.actorId === actorId);
    }
    return this.auditLogs;
  }

  public getPlatformStats() {
    const allTxs = Array.from(this.transactions.values());
    const successfulLiveTxs = allTxs.filter((t) => t.status === 'SUCCESSFUL' && t.environment === 'live');
    const successfulTestTxs = allTxs.filter((t) => t.status === 'SUCCESSFUL' && t.environment === 'test');
    const liveVolume = successfulLiveTxs.reduce((acc, curr) => acc + curr.amount, 0);
    const testVolume = successfulTestTxs.reduce((acc, curr) => acc + curr.amount, 0);

    return {
      totalBusinesses: this.businesses.size,
      verifiedBusinesses: Array.from(this.businesses.values()).filter((b) => b.verificationStatus === 'verified').length,
      liveEnabledBusinesses: Array.from(this.businesses.values()).filter((b) => this.canBusinessAcceptLivePayments(b)).length,
      pendingBusinesses: Array.from(this.businesses.values()).filter((b) => b.verificationStatus === 'pending').length,
      totalDevelopers: this.developerAccounts.size,
      totalTransactions: allTxs.length,
      successfulTransactions: successfulLiveTxs.length + successfulTestTxs.length,
      successfulLiveTransactions: successfulLiveTxs.length,
      successfulTestTransactions: successfulTestTxs.length,
      failedTransactions: allTxs.filter((t) => t.status === 'FAILED').length,
      pendingTransactions: allTxs.filter((t) => t.status === 'PENDING' || t.status === 'PROCESSING').length,
      totalVolumePesewas: liveVolume,
      liveVolumePesewas: liveVolume,
      testVolumePesewas: testVolume,
      totalVolumeGHS: (liveVolume / 100).toFixed(2),
      testVolumeGHS: (testVolume / 100).toFixed(2),
    };
  }

  public getAdminStats() {
    return this.getPlatformStats();
  }

  public hydrateFromDbState(state: HydratedSystemState): void {
    if (state.businesses.length > 0) {
      this.businesses.clear();
      for (const b of state.businesses) {
        this.businesses.set(b.businessId, b);
      }
    } else if (process.env.NODE_ENV !== 'production') {
      for (const b of this.businesses.values()) {
        dbRepository.queuePersistBusiness(b);
      }
    }

    if (state.transactions.length > 0) {
      this.transactions.clear();
      for (const tx of state.transactions) {
        this.transactions.set(tx.reference, tx);
      }
    } else if (process.env.NODE_ENV !== 'production') {
      for (const tx of this.transactions.values()) {
        dbRepository.queuePersistTransaction(tx);
      }
    }

    if (state.developers.length > 0) {
      this.developerAccounts.clear();
      for (const d of state.developers) {
        this.developerAccounts.set(d.id, d);
      }
    } else if (process.env.NODE_ENV !== 'production') {
      for (const d of this.developerAccounts.values()) {
        dbRepository.queuePersistDeveloper(d);
      }
    }

    if (state.apiKeys.length > 0) {
      this.apiKeys.clear();
      for (const k of state.apiKeys) {
        this.apiKeys.set(k.id, k);
      }
    }

    if (state.webhookEndpoints.length > 0) {
      this.webhooks.clear();
      for (const ep of state.webhookEndpoints) {
        this.webhooks.set(ep.id, ep);
      }
    }

    if (state.webhookDeliveries.length > 0) {
      this.webhookDeliveries = state.webhookDeliveries;
    }

    if (state.settlements.length > 0) {
      this.settlements = state.settlements;
    }

    if (state.refunds.length > 0) {
      this.refunds = state.refunds;
    }

    if (state.auditLogs.length > 0) {
      this.auditLogs = state.auditLogs;
    } else if (process.env.NODE_ENV !== 'production') {
      for (const a of this.auditLogs) {
        dbRepository.queuePersistAuditLog(a);
      }
    }

    if (state.smsMessages.length > 0) {
      this.smsMessages = state.smsMessages;
    } else if (process.env.NODE_ENV !== 'production') {
      for (const s of this.smsMessages) {
        dbRepository.queuePersistSmsMessage(s);
      }
    }

    if (state.adminAccounts.length > 0) {
      this.adminAccounts.clear();
      for (const a of state.adminAccounts) {
        this.adminAccounts.set(a.email.toLowerCase(), a);
      }
    }

    if (state.platformSettings) {
      this.platformSettings = { ...this.platformSettings, ...state.platformSettings };
    } else {
      dbRepository.queuePersistPlatformSettings(this.platformSettings);
    }

    if (state.ledgerEntries.length > 0) {
      financialLedger.hydrateFromDb(state.ledgerEntries);
    } else if (process.env.NODE_ENV !== 'production') {
      for (const entry of financialLedger.getAllEntries()) {
        dbRepository.queuePersistLedgerEntry(entry);
      }
    }
  }
}

export const storage = new StorageEngine();
