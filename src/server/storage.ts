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
import { financialLedger } from './ledger/ledger.ts';
import { dualAuthManager } from './security/dual-authorization.ts';
import {
  hashPassword,
  verifyPassword,
  hashApiKey,
  safeStringEqual,
  validatePasswordStrength,
  maskSensitiveValue,
} from './security/crypto-utils.ts';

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

// Cryptographically random Business ID generator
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

// --- Safe Output Sanitizers (Never leak password hashes, raw API keys, or internal secrets) ---

export function toSafeBusiness(business: Business): Omit<Business, 'passwordHash'> {
  const { passwordHash: _omit, ...safe } = business;
  return safe;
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
  private adminUser = {
    id: 'admin_sys_01',
    email: 'admin@easytranz.internal',
    name: 'Platform Administrator',
    role: 'super_admin' as const,
    passwordHash: '', // Empty until claimed via first-run setup or verified against ADMIN_PASSCODE env var
    passwordClaimed: false,
    lastLoginAt: new Date().toISOString(),
  };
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
    this.seedInitialData();
  }

  private seedInitialData() {
    // 1. Seed flagship verified merchant: Accra Fresh Mart Ltd (storefront checkout enabled; portal login requires user-registered password)
    const b1Id = crypto.randomUUID();
    const b1Code = 'ETZ-GH-8F29K7X4';
    const b1QrToken = crypto.randomBytes(16).toString('hex');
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
      totalVolume: 4850000,
      availableBalance: 3240000,
      pendingBalance: 1610000,
      qrToken: b1QrToken,
      qrUrl: `/pay/${b1Code}`,
      passwordHash: '',
      createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.businesses.set(b1.businessId, b1);

    // 2. Seed second verified merchant: Kumasi Hardware & Electricals
    const b2Id = crypto.randomUUID();
    const b2Code = 'ETZ-GH-5N32P9Q1';
    const b2QrToken = crypto.randomBytes(16).toString('hex');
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
      totalVolume: 8920000,
      availableBalance: 6100000,
      pendingBalance: 2820000,
      qrToken: b2QrToken,
      qrUrl: `/pay/${b2Code}`,
      passwordHash: '',
      createdAt: new Date(Date.now() - 45 * 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.businesses.set(b2.businessId, b2);

    // 3. Seed pending merchant: TechNova Solutions GH
    const b3Id = crypto.randomUUID();
    const b3Code = 'ETZ-GH-3W71L4V8';
    const b3QrToken = crypto.randomBytes(16).toString('hex');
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
      totalVolume: 0,
      availableBalance: 0,
      pendingBalance: 0,
      qrToken: b3QrToken,
      qrUrl: `/pay/${b3Code}`,
      passwordHash: '',
      createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.businesses.set(b3.businessId, b3);

    // Seed sample transactions
    const tx1: Transaction = {
      id: crypto.randomUUID(),
      reference: 'ETX-2026-A17F9D2E',
      businessId: b1Code,
      companyName: b1.companyName,
      receiverName: b1.receiverName,
      amount: 15000,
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

    const tx3: Transaction = {
      id: crypto.randomUUID(),
      reference: 'ETX-2026-3C9A0027',
      businessId: b1Code,
      companyName: b1.companyName,
      receiverName: b1.receiverName,
      amount: 98000,
      currency: 'GHS',
      channel: 'card',
      customerName: 'David Osei',
      customerEmail: 'david.osei@ghana-invest.com',
      status: 'SUCCESSFUL',
      environment: 'test',
      provider: 'paystack',
      providerReference: 'pstk_test_tr_8392104',
      riskScore: 0.12,
      riskAnalysis: {
        recommendation: 'APPROVE',
        confidence: 0.92,
        reasons: ['3D-Secure 2.0 authorized card', 'Billing zip matched GH'],
      },
      createdAt: new Date(Date.now() - 12 * 3600000).toISOString(),
      updatedAt: new Date(Date.now() - 12 * 3600000 + 120000).toISOString(),
    };

    const tx4: Transaction = {
      id: crypto.randomUUID(),
      reference: 'ETX-2026-7E19D834',
      businessId: b1Code,
      companyName: b1.companyName,
      receiverName: b1.receiverName,
      amount: 120000,
      currency: 'GHS',
      channel: 'mtn_momo',
      customerName: 'Unknown Customer',
      customerPhone: '0240998877',
      status: 'FAILED',
      errorMessage: 'User cancelled USSD prompt or timeout exceeded',
      environment: 'test',
      provider: 'ghana_momo_simulator',
      riskScore: 0.42,
      riskAnalysis: {
        recommendation: 'FLAG',
        confidence: 0.81,
        reasons: ['High amount for first-time customer', 'USSD session timed out after 90 seconds'],
      },
      createdAt: new Date(Date.now() - 1 * 86400000).toISOString(),
      updatedAt: new Date(Date.now() - 1 * 86400000 + 95000).toISOString(),
    };

    this.transactions.set(tx1.reference, tx1);
    this.transactions.set(tx2.reference, tx2);
    this.transactions.set(tx3.reference, tx3);
    this.transactions.set(tx4.reference, tx4);

    // Seed developer account (strictly tenant-linked, no hardcoded password backdoor)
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

    this.auditLogs.push(
      {
        id: crypto.randomUUID(),
        actorType: 'admin',
        actorId: 'admin_sys_01',
        action: 'BUSINESS_VERIFICATION_APPROVED',
        details: `Merchant ${b1.companyName} (${b1.businessId}) KYC documents approved and live mode granted.`,
        ipAddress: '102.176.65.12',
        createdAt: new Date(Date.now() - 25 * 86400000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        actorType: 'merchant',
        actorId: b1.businessId,
        action: 'QR_CREDENTIAL_DOWNLOADED',
        details: 'High-resolution dynamic payment QR downloaded in SVG format.',
        ipAddress: '154.160.22.4',
        createdAt: new Date(Date.now() - 20 * 86400000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        actorType: 'customer',
        actorId: 'customer_checkout',
        action: 'PAYMENT_COMPLETED',
        details: `Successful MTN MoMo payment of 150.00 GHS for reference ${tx1.reference}.`,
        ipAddress: '197.251.134.89',
        createdAt: tx1.updatedAt,
      }
    );

    this.smsMessages.push(
      {
        id: 'sms_seed_01',
        recipientPhone: maskPhoneNumber(b1.momoNumber),
        recipientName: b1.ownerName,
        recipientType: 'merchant',
        senderId: 'EasyTranz',
        message: `Welcome to EasyTranz! Your business "${b1.companyName}" is successfully registered. Your unique Business ID is ${b1.businessId}.`,
        status: 'DELIVERED',
        deliveredAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      },
      {
        id: 'sms_seed_03',
        recipientPhone: maskPhoneNumber('0244987654'),
        recipientName: 'Esi Poku',
        recipientType: 'customer',
        senderId: 'EasyTranz',
        message: `EasyTranz: Payment of GH₵150.00 to ${b1.companyName} was SUCCESSFUL. Ref: ${tx1.reference}.`,
        status: 'DELIVERED',
        deliveredAt: tx1.updatedAt,
      }
    );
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

    const sms = smsGateway.createMerchantRegistrationSms(newBusiness);
    this.smsMessages.unshift(sms);

    this.addAuditLog({
      actorType: 'merchant',
      actorId: businessId,
      action: 'BUSINESS_REGISTERED',
      details: `New merchant registered: ${newBusiness.companyName} (${businessId}).`,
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

  public updateBusinessVerification(
    businessId: string,
    status: Business['verificationStatus'],
    adminActorId = 'admin_console'
  ): Business | undefined {
    const business = this.getBusiness(businessId);
    if (!business) return undefined;

    business.verificationStatus = status;
    business.isLiveEnabled = status === 'verified';
    business.updatedAt = new Date().toISOString();
    this.businesses.set(business.businessId, business);

    this.addAuditLog({
      actorType: 'admin',
      actorId: adminActorId,
      action: `BUSINESS_STATUS_${status.toUpperCase()}`,
      details: `Merchant ${business.companyName} (${business.businessId}) status changed to ${status}. Live enabled: ${business.isLiveEnabled}.`,
    });

    return business;
  }

  public rotateQrCode(businessId: string): Business | undefined {
    const business = this.getBusiness(businessId);
    if (!business) return undefined;

    business.qrToken = crypto.randomBytes(16).toString('hex');
    business.updatedAt = new Date().toISOString();
    this.businesses.set(business.businessId, business);

    this.addAuditLog({
      actorType: 'merchant',
      actorId: business.businessId,
      action: 'QR_CREDENTIAL_ROTATED',
      details: `Dynamic QR code credential regenerated for merchant ${business.companyName}.`,
    });

    return business;
  }

  // --- Transactions & Strict Finite State Machine ---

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
    const env = params.environment || 'test';
    const business = this.getBusiness(params.businessId);
    if (!business) {
      throw new Error(`Merchant with ID ${params.businessId} not found`);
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

    const reference = generateTransactionReference();
    const id = crypto.randomUUID();

    const transaction: Transaction = {
      id,
      reference,
      businessId: business.businessId,
      companyName: business.companyName,
      receiverName: business.receiverName,
      amount: roundedAmount,
      currency,
      channel: params.channel,
      customerName: params.customerName?.trim(),
      customerEmail: params.customerEmail?.trim(),
      customerPhone: params.customerPhone?.trim(),
      status: 'CREATED',
      environment: env,
      provider: params.provider || (params.channel === 'card' ? 'paystack' : 'ghana_momo_simulator'),
      idempotencyKey: params.idempotencyKey,
      idempotencyHash: payloadHash,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.transactions.set(reference, transaction);

    this.addAuditLog({
      actorType: 'customer',
      actorId: reference,
      action: 'TRANSACTION_INITIALIZED',
      details: `Transaction ${reference} initiated for ${business.companyName} (${(roundedAmount / 100).toFixed(2)} ${currency}) via ${params.channel}.`,
    });

    return transaction;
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

    // Idempotent no-op if already in target status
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

    // Atomic credit + double-entry ledger post ONLY on first entry into SUCCESSFUL
    if (status === 'SUCCESSFUL' && previousStatus !== 'SUCCESSFUL') {
      const business = this.getBusiness(tx.businessId);
      if (business) {
        business.totalVolume += tx.amount;
        business.availableBalance += tx.amount;
        business.updatedAt = new Date().toISOString();
        this.businesses.set(business.businessId, business);
      }

      try {
        const feePct = (this.platformSettings.platformFeePercent || 1.5) / 100;
        const capPesewas = Math.round((this.platformSettings.feeCapGHS || 25) * 100);
        const feeAmount = Math.min(Math.round(tx.amount * feePct), capPesewas);
        financialLedger.recordPaymentCollection({
          reference: tx.reference,
          merchantId: tx.businessId,
          grossAmount: tx.amount,
          feeAmount,
          currency: (tx.currency as 'GHS' | 'USD') || 'GHS',
          description: `Payment collection for ${tx.reference}`,
        });
      } catch (ledgerErr) {
        console.error('Ledger posting error for transaction:', tx.reference, ledgerErr);
      }

      const receiptSms = smsGateway.createPaymentReceiptSms(tx);
      if (receiptSms) {
        this.smsMessages.unshift(receiptSms);
      }
    }

    this.addAuditLog({
      actorType: 'system',
      actorId: reference,
      action: `TRANSACTION_${status}`,
      details: `Transaction ${reference} transitioned ${previousStatus} -> ${status}. Amount: ${(tx.amount / 100).toFixed(2)} ${tx.currency}.`,
    });

    return tx;
  }

  public markWebhookEventProcessed(eventKey: string): boolean {
    if (this.processedWebhookEvents.has(eventKey)) {
      return false; // Duplicate replay detected
    }
    this.processedWebhookEvents.add(eventKey);
    if (this.processedWebhookEvents.size > 10000) {
      const first = this.processedWebhookEvents.values().next().value;
      if (first) this.processedWebhookEvents.delete(first);
    }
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

    // Create a dedicated tenant-isolated sandbox/merchant entity for this developer app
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

    // Provision initial test API key (rawSecretKey returned ONLY here, never persisted in plaintext!)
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

    const sms = smsGateway.createDeveloperRegistrationSms(developer, input.phone);
    this.smsMessages.unshift(sms);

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

  // --- Administrator Authentication, First-Run Claim & Settings ---

  public isAdminBootstrapRequired(): boolean {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      return false; // Configured externally via server secrets
    }
    return !this.adminUser.passwordClaimed && !this.adminUser.passwordHash;
  }

  public async claimAdminAccount(email: string, password: string, name?: string): Promise<{ success: boolean; admin?: AdminUser; error?: string }> {
    if (!this.isAdminBootstrapRequired()) {
      return { success: false, error: 'Administrator account is already claimed or configured via server environment.' };
    }

    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please provide a valid administrator email address.' };
    }

    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      return { success: false, error: strength.reason || 'Password does not meet complexity requirements.' };
    }

    this.adminUser.email = cleanEmail;
    if (name && name.trim()) {
      this.adminUser.name = name.trim();
    }
    this.adminUser.passwordHash = await hashPassword(password);
    this.adminUser.passwordClaimed = true;
    this.adminUser.lastLoginAt = new Date().toISOString();

    this.addAuditLog({
      actorType: 'admin',
      actorId: this.adminUser.email,
      action: 'ADMIN_ACCOUNT_CLAIMED',
      details: `First-run administrator access claimed by ${this.adminUser.email}.`,
    });

    return {
      success: true,
      admin: {
        id: this.adminUser.id,
        email: this.adminUser.email,
        name: this.adminUser.name,
        role: this.adminUser.role,
        lastLoginAt: this.adminUser.lastLoginAt,
      },
    };
  }

  public async loginAdmin(email: string, password: string): Promise<{ success: boolean; admin?: AdminUser; error?: string }> {
    if (this.isAdminBootstrapRequired()) {
      return { success: false, error: 'Administrator setup required. Claim admin credentials first.' };
    }

    const cleanEmail = (email || '').trim().toLowerCase();
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();

    let isValid = false;
    if (envPasscode) {
      // Env-configured ADMIN_PASSCODE always works (with default or claimed email)
      const emailOk = cleanEmail === this.adminUser.email.toLowerCase() || cleanEmail === 'admin@easytranz.internal';
      isValid = emailOk && safeStringEqual(password, envPasscode);
    }

    if (!isValid && cleanEmail === this.adminUser.email.toLowerCase() && this.adminUser.passwordHash) {
      isValid = await verifyPassword(password, this.adminUser.passwordHash);
    }

    if (!isValid) {
      return { success: false, error: 'Invalid administrator credentials.' };
    }

    this.adminUser.lastLoginAt = new Date().toISOString();

    this.addAuditLog({
      actorType: 'admin',
      actorId: this.adminUser.email,
      action: 'ADMIN_LOGIN_SUCCESS',
      details: 'Administrator authenticated to management console.',
    });

    return {
      success: true,
      admin: {
        id: this.adminUser.id,
        email: this.adminUser.email,
        name: this.adminUser.name,
        role: this.adminUser.role,
        lastLoginAt: this.adminUser.lastLoginAt,
      },
    };
  }

  public async changeAdminPassword(currentPass: string, newPass: string): Promise<{ success: boolean; error?: string }> {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const matchesEnv = Boolean(envPasscode && safeStringEqual(currentPass, envPasscode));
    const matchesHash = this.adminUser.passwordHash ? await verifyPassword(currentPass, this.adminUser.passwordHash) : false;

    if (!matchesEnv && !matchesHash) {
      return { success: false, error: 'Current password verification failed.' };
    }

    const strength = validatePasswordStrength(newPass);
    if (!strength.valid) {
      return { success: false, error: strength.reason || 'New password does not meet strength requirements.' };
    }

    this.adminUser.passwordHash = await hashPassword(newPass);
    this.adminUser.passwordClaimed = true;

    this.addAuditLog({
      actorType: 'admin',
      actorId: this.adminUser.email,
      action: 'ADMIN_PASSWORD_CHANGED',
      details: 'Administrator account password rotated.',
    });

    return { success: true };
  }

  public getPlatformSettings(): PlatformSettings {
    return { ...this.platformSettings };
  }

  public updatePlatformSettings(newSettings: Partial<PlatformSettings>, actor: string): PlatformSettings {
    // Allowlisted updates with range clamping (prevents mass assignment / prototype pollution)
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

    this.addAuditLog({
      actorType: 'developer',
      actorId: params.developerId,
      action: 'API_KEY_CREATED',
      details: `New ${params.environment} API key "${apiKey.name}" (${apiKey.maskedKey}) generated with scopes: ${(apiKey.scopes || []).join(', ')}.`,
    });

    return { apiKey, rawSecretKey: keyData.raw };
  }

  public revokeApiKey(keyId: string): boolean {
    const key = this.apiKeys.get(keyId);
    if (!key) return false;
    key.status = 'revoked';
    this.apiKeys.set(keyId, key);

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
        key.lastUsedAt = new Date().toISOString();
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

  // --- Settlements & Refunds ---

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
    if (business.availableBalance < roundedAmount) throw new Error('Insufficient balance');

    business.availableBalance -= roundedAmount;
    business.pendingBalance += roundedAmount;

    const settlementId = crypto.randomUUID();
    const isHighValue = roundedAmount >= 1000000;

    let dualAuthReqId: string | undefined;
    if (isHighValue) {
      const req = dualAuthManager.createRequest({
        actionType: 'SETTLEMENT_OVER_THRESHOLD',
        title: `High-Value Settlement: GH₵${(roundedAmount / 100).toFixed(2)}`,
        description: `Merchant ${business.companyName} (${business.businessId}) requested payout of GH₵${(roundedAmount / 100).toFixed(2)} to ${maskSensitiveValue(destinationAccount, 4, 3)}`,
        initiatorId: initiatorActorId || business.businessId,
        initiatorName: business.ownerName,
        initiatorEmail: business.email,
        payload: {
          settlementId,
          businessId,
          amount: roundedAmount,
          destinationAccount,
          type,
        },
      });
      dualAuthReqId = req.id;
    } else {
      financialLedger.recordSettlementPayout({
        settlementReference: `SETTLE-${settlementId.slice(0, 8).toUpperCase()}`,
        merchantId: business.businessId,
        amount: roundedAmount,
        currency: 'GHS',
        description: `Settlement payout (${type})`,
      });
    }

    const settlement: Settlement = {
      id: settlementId,
      businessId,
      amount: roundedAmount,
      currency: 'GHS',
      destinationAccount,
      destinationType: type,
      status: isHighValue ? 'pending' : 'processed',
      requiresDualAuth: isHighValue,
      dualAuthRequestId: dualAuthReqId,
      processedAt: isHighValue ? undefined : new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    this.settlements.unshift(settlement);

    this.addAuditLog({
      actorType: 'merchant',
      actorId: businessId,
      action: isHighValue ? 'SETTLEMENT_REQUIRES_DUAL_AUTH' : 'SETTLEMENT_PROCESSED',
      details: `Settlement of ${(roundedAmount / 100).toFixed(2)} GHS requested (${type}). ${isHighValue ? 'Dual Authorization required (>= GH₵10,000).' : 'Dispatched to payout network.'}`,
    });

    return settlement;
  }

  public approveSettlement(settlementId: string, approverName: string): Settlement {
    const s = this.settlements.find((item) => item.id === settlementId);
    if (!s) throw new Error('Settlement not found');
    if (s.status === 'processed') throw new Error('Settlement already processed');
    s.status = 'processed';
    s.approverName = approverName;
    s.processedAt = new Date().toISOString();

    const business = this.getBusiness(s.businessId);
    if (business) {
      business.pendingBalance = Math.max(0, business.pendingBalance - s.amount);
    }

    financialLedger.recordSettlementPayout({
      settlementReference: `SETTLE-${s.id.slice(0, 8).toUpperCase()}`,
      merchantId: s.businessId,
      amount: s.amount,
      currency: 'GHS',
      description: `Dual-authorized settlement payout approved by ${approverName}`,
    });

    this.addAuditLog({
      actorType: 'admin',
      actorId: approverName,
      action: 'SETTLEMENT_DUAL_APPROVED',
      details: `Settlement ${s.id} for GH₵${(s.amount / 100).toFixed(2)} approved and recorded in ledger.`,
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
    this.updateTransactionStatus(tx.reference, 'REFUND_PENDING');

    this.addAuditLog({
      actorType: 'merchant',
      actorId: tx.businessId,
      action: 'REFUND_REQUESTED',
      details: `Refund of ${(tx.amount / 100).toFixed(2)} GHS requested for ${tx.reference}.`,
    });

    return refund;
  }

  public getRefunds(businessId?: string): Refund[] {
    if (businessId) {
      return this.refunds.filter((r) => r.businessId === businessId);
    }
    return this.refunds;
  }

  public approveRefund(refundId: string, adminActorId = 'admin_console'): Refund {
    const refund = this.refunds.find((r) => r.id === refundId);
    if (!refund) throw new Error('Refund not found');
    if (refund.status === 'processed') throw new Error('Refund already processed');

    const tx = this.getTransaction(refund.transactionReference);
    if (!tx) throw new Error('Original transaction not found');

    const business = this.getBusiness(tx.businessId);
    if (business) {
      business.availableBalance = Math.max(0, business.availableBalance - refund.amount);
      business.totalVolume = Math.max(0, business.totalVolume - refund.amount);
      this.businesses.set(business.businessId, business);
    }

    refund.status = 'processed';
    this.updateTransactionStatus(tx.reference, 'REFUNDED');

    const feePct = (this.platformSettings.platformFeePercent || 1.5) / 100;
    const capPesewas = Math.round((this.platformSettings.feeCapGHS || 25) * 100);
    const feeAmount = Math.min(Math.round(refund.amount * feePct), capPesewas);
    try {
      financialLedger.recordRefundReversal({
        originalEntryId: tx.reference,
        refundReference: `REF-${refund.id.slice(0, 8).toUpperCase()}`,
        merchantId: tx.businessId,
        grossAmount: refund.amount,
        feeAmount,
        currency: (tx.currency as 'GHS' | 'USD') || 'GHS',
        reason: refund.reason,
      });
    } catch (err) {
      console.error('Ledger refund reversal error:', err);
    }

    this.addAuditLog({
      actorType: 'admin',
      actorId: adminActorId,
      action: 'REFUND_COMPLETED',
      details: `Refund of ${(refund.amount / 100).toFixed(2)} GHS completed for ${tx.reference}.`,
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
  }

  public getAuditLogs(actorId?: string): AuditLog[] {
    if (actorId) {
      return this.auditLogs.filter((l) => l.actorId === actorId);
    }
    return this.auditLogs;
  }

  public getPlatformStats() {
    const allTxs = Array.from(this.transactions.values());
    const successfulTxs = allTxs.filter((t) => t.status === 'SUCCESSFUL');
    const totalVolume = successfulTxs.reduce((acc, curr) => acc + curr.amount, 0);

    return {
      totalBusinesses: this.businesses.size,
      verifiedBusinesses: Array.from(this.businesses.values()).filter((b) => b.verificationStatus === 'verified').length,
      pendingBusinesses: Array.from(this.businesses.values()).filter((b) => b.verificationStatus === 'pending').length,
      totalDevelopers: this.developerAccounts.size,
      totalTransactions: allTxs.length,
      successfulTransactions: successfulTxs.length,
      failedTransactions: allTxs.filter((t) => t.status === 'FAILED').length,
      pendingTransactions: allTxs.filter((t) => t.status === 'PENDING' || t.status === 'PROCESSING').length,
      totalVolumePesewas: totalVolume,
      totalVolumeGHS: (totalVolume / 100).toFixed(2),
    };
  }

  public getAdminStats() {
    return this.getPlatformStats();
  }
}

export const storage = new StorageEngine();
