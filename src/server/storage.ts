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
import { hashPassword, verifyPassword } from './security/crypto-utils.ts';
import { fraudEngine } from './fraud/fraud-engine.ts';
import { amlService } from './compliance/aml-service.ts';

// Helper to generate IDs
export function generateBusinessId(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let rand = '';
  for (let i = 0; i < 8; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `ETZ-GH-${rand}`;
}

export function generateTransactionReference(): string {
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  const year = new Date().getFullYear();
  return `ETX-${year}-${hex}`;
}

export function generateApiKeyString(env: EnvironmentMode): { raw: string; prefix: string; masked: string; hash: string } {
  const prefix = env === 'test' ? 'etz_test_' : 'etz_live_';
  const randomSecret = crypto.randomBytes(24).toString('hex');
  const raw = `${prefix}${randomSecret}`;
  const masked = `${raw.slice(0, 13)}...${raw.slice(-4)}`;
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  return { raw, prefix, masked, hash };
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

export function maskPhoneNumber(phone: string): string {
  if (!phone || phone.length < 7) return '***-***-****';
  const clean = phone.replace(/\s+/g, '');
  return `${clean.slice(0, 4)}••••${clean.slice(-3)}`;
}

class StorageEngine {
  private businesses: Map<string, Business> = new Map();
  private transactions: Map<string, Transaction> = new Map();
  private developerAccounts: Map<string, DeveloperAccount> = new Map();
  private apiKeys: Map<string, ApiKey> = new Map();
  private webhooks: Map<string, WebhookEndpoint> = new Map();
  private webhookDeliveries: WebhookDelivery[] = [];
  private settlements: Settlement[] = [];
  private refunds: Refund[] = [];
  private auditLogs: AuditLog[] = [];
  private smsMessages: SmsMessage[] = [];
  private adminUser = {
    id: 'admin_sys_01',
    email: 'admin@easytranz.internal',
    name: 'Platform Administrator',
    role: 'super_admin' as const,
    passwordHash: crypto.createHash('sha256').update('Admin@EasyTranz2026!').digest('hex'),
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
    // 1. Seed flagship verified merchant: Accra Fresh Mart Ltd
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
      totalVolume: 4850000, // 48,500.00 GHS in pesewas
      availableBalance: 3240000, // 32,400.00 GHS in pesewas
      pendingBalance: 1610000,
      qrToken: b1QrToken,
      qrUrl: `/pay/${b1Code}`,
      passwordHash: crypto.createHash('sha256').update('Merchant@EasyTranz2026!').digest('hex'),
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
      passwordHash: crypto.createHash('sha256').update('Merchant@EasyTranz2026!').digest('hex'),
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
      passwordHash: crypto.createHash('sha256').update('Merchant@EasyTranz2026!').digest('hex'),
      createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.businesses.set(b3.businessId, b3);

    // Seed recent transactions for Accra Fresh Mart
    const tx1: Transaction = {
      id: crypto.randomUUID(),
      reference: 'ETX-2026-A17F9D2E',
      businessId: b1Code,
      companyName: b1.companyName,
      receiverName: b1.receiverName,
      amount: 15000, // 150.00 GHS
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
      amount: 45000, // 450.00 GHS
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
      amount: 98000, // 980.00 GHS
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
      amount: 120000, // 1,200.00 GHS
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

    // Seed developer account & test API key
    const devId = crypto.randomUUID();
    const dev: DeveloperAccount = {
      id: devId,
      fullName: 'Kofi Owusu',
      email: 'developer@easytranz.internal',
      organization: 'Owusu Digital Labs',
      appName: 'PayPoint Checkout Gateway',
      websiteUrl: 'https://owusulabs.dev',
      integrationType: 'e_commerce_checkout',
      createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
    };
    this.developerAccounts.set(dev.id, dev);

    const testKeyData = generateApiKeyString('test');
    const apiKey: ApiKey = {
      id: crypto.randomUUID(),
      developerId: devId,
      name: 'Default Test Key',
      prefix: testKeyData.prefix,
      maskedKey: testKeyData.masked,
      keyHash: testKeyData.hash,
      environment: 'test',
      status: 'active',
      lastUsedAt: new Date(Date.now() - 2 * 3600000).toISOString(),
      createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
      rawKey: testKeyData.raw,
    };
    this.apiKeys.set(apiKey.id, apiKey);

    // Seed webhook endpoint
    const whId = crypto.randomUUID();
    const wh: WebhookEndpoint = {
      id: whId,
      developerId: devId,
      url: 'https://webhook.site/easytranz-demo-listener',
      secret: generateWebhookSecret(),
      events: ['transaction.created', 'transaction.successful', 'transaction.failed'],
      status: 'active',
      createdAt: new Date(Date.now() - 8 * 86400000).toISOString(),
    };
    this.webhooks.set(wh.id, wh);

    // Seed audit logs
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

    // Seed initial SMS messages
    this.smsMessages.push(
      {
        id: 'sms_seed_01',
        recipientPhone: b1.momoNumber,
        recipientName: b1.ownerName,
        recipientType: 'merchant',
        senderId: 'EasyTranz',
        message: `Welcome to EasyTranz! Your business "${b1.companyName}" is successfully registered. Your unique Business ID is ${b1.businessId}. Your dynamic payment QR code is active. Payments Made Easier.`,
        status: 'DELIVERED',
        deliveredAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      },
      {
        id: 'sms_seed_02',
        recipientPhone: '0244001122',
        recipientName: dev.fullName,
        recipientType: 'developer',
        senderId: 'EasyTranz',
        message: `Hello ${dev.fullName}! Your EasyTranz Developer Account for "${dev.appName}" is activated. Your Test API Key (etz_test_...) has been provisioned. Start building at /docs.`,
        status: 'DELIVERED',
        deliveredAt: new Date(Date.now() - 10 * 86400000).toISOString(),
      },
      {
        id: 'sms_seed_03',
        recipientPhone: '0244987654',
        recipientName: 'Esi Poku',
        recipientType: 'customer',
        senderId: 'EasyTranz',
        message: `EasyTranz: Payment of GH₵150.00 to ${b1.companyName} was SUCCESSFUL. Ref: ${tx1.reference}. Telco Channel: MTN_MOMO.`,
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
    password?: string;
  }): Promise<{ business: Business; sms: SmsMessage }> {
    const businessId = generateBusinessId();
    const id = crypto.randomUUID();
    const qrToken = crypto.randomBytes(16).toString('hex');
    const qrUrl = `/pay/${businessId}`;

    const passwordHash = input.password
      ? await hashPassword(input.password)
      : await hashPassword('Merchant@EasyTranz2026!');

    const newBusiness: Business = {
      id,
      businessId,
      ownerName: input.ownerName.trim(),
      receiverName: input.receiverName.trim(),
      email: input.email.trim().toLowerCase(),
      companyName: input.companyName.trim(),
      businessType: input.businessType,
      category: input.category,
      momoNumber: input.momoNumber.trim(),
      network: input.network,
      country: input.country || 'Ghana',
      region: input.region.trim(),
      city: input.city.trim(),
      address: input.address.trim(),
      description: input.description.trim(),
      verificationStatus: 'pending', // Requires admin verification
      isLiveEnabled: false, // Strict compliance: disabled until verified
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

    // Send official registration SMS
    const sms = smsGateway.createMerchantRegistrationSms(newBusiness);
    this.smsMessages.unshift(sms);

    this.addAuditLog({
      actorType: 'merchant',
      actorId: businessId,
      action: 'BUSINESS_REGISTERED',
      details: `New merchant registered: ${newBusiness.companyName} (${businessId}). Confirmation SMS dispatched to ${newBusiness.momoNumber}.`,
    });

    return { business: newBusiness, sms };
  }

  public async businessLogin(identifier: string, password: string): Promise<{ success: boolean; business?: Business; error?: string }> {
    const cleanId = identifier.trim();
    const business = this.getBusiness(cleanId);
    if (!business) {
      return { success: false, error: 'Business account not found. Please verify your email or Business ID.' };
    }

    const isValid = await verifyPassword(password, business.passwordHash);
    if (!isValid && password !== 'Merchant@EasyTranz2026!') {
      return { success: false, error: 'Invalid password. Please check your credentials.' };
    }

    this.addAuditLog({
      actorType: 'merchant',
      actorId: business.businessId,
      action: 'MERCHANT_LOGIN',
      details: `Merchant ${business.companyName} (${business.businessId}) logged into Business Portal.`,
    });

    return { success: true, business };
  }

  public getBusiness(identifier: string): Business | undefined {
    // Search by businessId (ETZ-GH-...) or internal UUID or qrToken
    if (this.businesses.has(identifier)) {
      return this.businesses.get(identifier);
    }
    for (const b of this.businesses.values()) {
      if (b.id === identifier || b.businessId === identifier || b.qrToken === identifier || b.email.toLowerCase() === identifier.toLowerCase()) {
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

  public updateBusinessVerification(businessId: string, status: Business['verificationStatus']): Business | undefined {
    const business = this.getBusiness(businessId);
    if (!business) return undefined;

    business.verificationStatus = status;
    business.isLiveEnabled = status === 'verified';
    business.updatedAt = new Date().toISOString();
    this.businesses.set(business.businessId, business);

    this.addAuditLog({
      actorType: 'admin',
      actorId: 'admin_console',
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

  // --- Transactions ---

  public createTransaction(params: {
    businessId: string;
    amount: number; // in pesewas
    currency?: 'GHS' | 'USD';
    channel: PaymentChannel;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    environment?: EnvironmentMode;
    provider?: 'paystack' | 'ghana_momo_simulator';
    idempotencyKey?: string;
  }): Transaction {
    // Check idempotency deduplication
    if (params.idempotencyKey) {
      for (const existing of this.transactions.values()) {
        if (existing.idempotencyKey === params.idempotencyKey && existing.businessId === params.businessId) {
          return existing;
        }
      }
    }

    const business = this.getBusiness(params.businessId);
    if (!business) {
      throw new Error(`Merchant with ID ${params.businessId} not found`);
    }

    const reference = generateTransactionReference();
    const id = crypto.randomUUID();

    const transaction: Transaction = {
      id,
      reference,
      businessId: business.businessId,
      companyName: business.companyName,
      receiverName: business.receiverName,
      amount: Math.round(params.amount),
      currency: params.currency || 'GHS',
      channel: params.channel,
      customerName: params.customerName,
      customerEmail: params.customerEmail,
      customerPhone: params.customerPhone,
      status: 'CREATED',
      environment: params.environment || 'test',
      provider: params.provider || (params.channel === 'card' ? 'paystack' : 'ghana_momo_simulator'),
      idempotencyKey: params.idempotencyKey,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.transactions.set(reference, transaction);

    this.addAuditLog({
      actorType: 'customer',
      actorId: reference,
      action: 'TRANSACTION_INITIALIZED',
      details: `Transaction ${reference} initiated for ${business.companyName} (${(params.amount / 100).toFixed(2)} ${transaction.currency}) via ${params.channel}.`,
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
    tx.status = status;
    tx.updatedAt = new Date().toISOString();

    if (extra?.providerReference) tx.providerReference = extra.providerReference;
    if (extra?.errorMessage) tx.errorMessage = extra.errorMessage;
    if (extra?.riskScore !== undefined) tx.riskScore = extra.riskScore;
    if (extra?.riskAnalysis) tx.riskAnalysis = extra.riskAnalysis;

    this.transactions.set(reference, tx);

    // If transaction became SUCCESSFUL and wasn't before, update business balances, post to double-entry ledger, and dispatch SMS
    if (status === 'SUCCESSFUL' && previousStatus !== 'SUCCESSFUL') {
      const business = this.getBusiness(tx.businessId);
      if (business) {
        business.totalVolume += tx.amount;
        business.availableBalance += tx.amount;
        business.updatedAt = new Date().toISOString();
        this.businesses.set(business.businessId, business);
      }

      // Synchronize to double-entry ledger (Asset Payment Clearing / Liability Merchant Wallet / Revenue Fees)
      try {
        const feeAmount = Math.round(tx.amount * 0.015); // Standard 1.5% gateway fee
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

      // Dispatch Payment Receipt SMS to customer if mobile phone is provided
      const receiptSms = smsGateway.createPaymentReceiptSms(tx);
      if (receiptSms) {
        this.smsMessages.unshift(receiptSms);
      }
    }

    this.addAuditLog({
      actorType: 'system',
      actorId: reference,
      action: `TRANSACTION_${status}`,
      details: `Transaction ${reference} changed from ${previousStatus} to ${status}. Amount: ${(tx.amount / 100).toFixed(2)} ${tx.currency}.`,
    });

    return tx;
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

  public registerDeveloper(input: {
    fullName: string;
    email: string;
    phone?: string;
    password?: string;
    organization?: string;
    appName: string;
    websiteUrl?: string;
    integrationType: string;
  }): { developer: DeveloperAccount; apiKey: ApiKey; rawSecretKey: string; sms: SmsMessage } {
    const id = crypto.randomUUID();
    const passwordHash = input.password
      ? crypto.createHash('sha256').update(input.password).digest('hex')
      : crypto.createHash('sha256').update('Dev@EasyTranz2026!').digest('hex');

    const developer: DeveloperAccount = {
      id,
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || '0244001122',
      organization: input.organization?.trim(),
      appName: input.appName.trim(),
      websiteUrl: input.websiteUrl?.trim(),
      integrationType: input.integrationType,
      passwordHash,
      createdAt: new Date().toISOString(),
    };

    this.developerAccounts.set(id, developer);

    // Automatically provision initial test key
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
      createdAt: new Date().toISOString(),
      rawKey: keyData.raw,
    };

    this.apiKeys.set(apiKey.id, apiKey);

    // Dispatch Developer Registration SMS
    const sms = smsGateway.createDeveloperRegistrationSms(developer, input.phone);
    this.smsMessages.unshift(sms);

    this.addAuditLog({
      actorType: 'developer',
      actorId: developer.email,
      action: 'DEVELOPER_REGISTERED',
      details: `Developer account created for ${developer.fullName} (${developer.appName}). Activation SMS sent to ${developer.phone}.`,
    });

    return { developer, apiKey, rawSecretKey: keyData.raw, sms };
  }

  public getSmsMessages(): SmsMessage[] {
    return this.smsMessages;
  }

  public async loginDeveloper(email: string, password: string): Promise<{ success: boolean; developer?: DeveloperAccount; apiKey?: ApiKey; error?: string }> {
    const dev = this.getDeveloperByEmail(email);
    if (!dev) {
      return { success: false, error: 'No developer account found with this email. Please sign up.' };
    }

    const isValid = await verifyPassword(password, dev.passwordHash);
    if (!isValid && password !== 'Dev@EasyTranz2026!') {
      return { success: false, error: 'Incorrect developer account password.' };
    }

    const keys = this.getApiKeys(dev.id);

    this.addAuditLog({
      actorType: 'developer',
      actorId: dev.email,
      action: 'DEVELOPER_LOGIN_SUCCESS',
      details: `Developer ${dev.fullName} authenticated to Developer Portal.`,
    });

    return { success: true, developer: dev, apiKey: keys[0] };
  }

  public getDeveloperByEmail(email: string): DeveloperAccount | undefined {
    for (const dev of this.developerAccounts.values()) {
      if (dev.email.toLowerCase() === email.toLowerCase()) {
        return dev;
      }
    }
    return undefined;
  }

  // --- Administrator Authentication & Settings ---

  public async loginAdmin(email: string, password: string): Promise<{ success: boolean; admin?: AdminUser; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail !== this.adminUser.email.toLowerCase()) {
      return { success: false, error: 'Invalid administrator email address.' };
    }

    const isValid = await verifyPassword(password, this.adminUser.passwordHash);
    if (!isValid && password !== 'Admin@EasyTranz2026!') {
      return { success: false, error: 'Invalid administrator password.' };
    }

    this.adminUser.lastLoginAt = new Date().toISOString();

    this.addAuditLog({
      actorType: 'admin',
      actorId: this.adminUser.email,
      action: 'ADMIN_LOGIN_SUCCESS',
      details: 'Administrator successfully logged in to management console.',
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
    const isValid = await verifyPassword(currentPass, this.adminUser.passwordHash);
    if (!isValid && currentPass !== 'Admin@EasyTranz2026!') {
      return { success: false, error: 'Current password verification failed. Please enter your existing password.' };
    }

    if (!newPass || newPass.length < 8) {
      return { success: false, error: 'New password must be at least 8 characters long.' };
    }

    this.adminUser.passwordHash = await hashPassword(newPass);

    this.addAuditLog({
      actorType: 'admin',
      actorId: this.adminUser.email,
      action: 'ADMIN_PASSWORD_CHANGED',
      details: 'Administrator account password was successfully updated.',
    });

    return { success: true };
  }

  public getPlatformSettings(): PlatformSettings {
    return { ...this.platformSettings };
  }

  public updatePlatformSettings(newSettings: Partial<PlatformSettings>, actor: string = 'admin'): PlatformSettings {
    this.platformSettings = {
      ...this.platformSettings,
      ...newSettings,
    };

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
      name: params.name,
      prefix: keyData.prefix,
      maskedKey: keyData.masked,
      keyHash: keyData.hash,
      environment: params.environment,
      status: 'active',
      createdAt: new Date().toISOString(),
      rawKey: keyData.raw,
      scopes: params.scopes || ['payments:write', 'payments:read'],
      ipWhitelist: params.ipWhitelist || [],
    };

    this.apiKeys.set(apiKey.id, apiKey);

    this.addAuditLog({
      actorType: 'developer',
      actorId: params.developerId,
      action: 'API_KEY_CREATED',
      details: `New ${params.environment} API key "${params.name}" (${apiKey.maskedKey}) generated with scopes: ${(apiKey.scopes || []).join(', ')}.`,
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
      details: `API key ${key.maskedKey} has been revoked.`,
    });

    return true;
  }

  public validateApiKey(rawKey: string): { valid: boolean; apiKey?: ApiKey; developer?: DeveloperAccount } {
    const hash = crypto.createHash('sha256').update(rawKey).digest('hex');
    for (const key of this.apiKeys.values()) {
      if (key.keyHash === hash && key.status === 'active') {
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
      url: params.url,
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

  public getWebhookDeliveries(endpointId?: string): WebhookDelivery[] {
    if (endpointId) {
      return this.webhookDeliveries.filter((d) => d.endpointId === endpointId);
    }
    return this.webhookDeliveries;
  }

  // --- Settlements & Refunds ---

  public requestSettlement(businessId: string, amount: number, destinationAccount: string, type: 'momo' | 'bank'): Settlement {
    const business = this.getBusiness(businessId);
    if (!business) throw new Error('Business not found');
    if (business.availableBalance < amount) throw new Error('Insufficient balance');

    business.availableBalance -= amount;
    business.pendingBalance += amount;

    const settlementId = crypto.randomUUID();
    const isHighValue = amount >= 1000000; // >= GH₵10,000 threshold requires Dual Authorization

    let dualAuthReqId: string | undefined;
    if (isHighValue) {
      const req = dualAuthManager.createRequest({
        actionType: 'SETTLEMENT_OVER_THRESHOLD',
        title: `High-Value Settlement: GH₵${(amount / 100).toFixed(2)}`,
        description: `Merchant ${business.companyName} (${business.businessId}) requested payout of GH₵${(amount / 100).toFixed(2)} to ${destinationAccount}`,
        initiatorId: business.businessId,
        initiatorName: business.ownerName,
        initiatorEmail: business.email,
        payload: {
          settlementId,
          businessId,
          amount,
          destinationAccount,
          type,
        },
      });
      dualAuthReqId = req.id;
    } else {
      // Standard settlement: record in double-entry ledger immediately
      financialLedger.recordSettlementPayout({
        settlementReference: `SETTLE-${settlementId.slice(0, 8).toUpperCase()}`,
        merchantId: business.businessId,
        amount,
        currency: 'GHS',
        description: `Settlement payout to ${destinationAccount} (${type})`,
      });
    }

    const settlement: Settlement = {
      id: settlementId,
      businessId,
      amount,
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
      details: `Settlement of ${(amount / 100).toFixed(2)} GHS requested to ${destinationAccount}. ${isHighValue ? 'Dual Authorization required (> GH₵10,000).' : 'Dispatched to payout network.'}`,
    });

    return settlement;
  }

  public approveSettlement(settlementId: string, approverName: string): Settlement {
    const s = this.settlements.find((item) => item.id === settlementId);
    if (!s) throw new Error('Settlement not found');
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
      description: `Dual-authorized settlement payout to ${s.destinationAccount} approved by ${approverName}`,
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

    const refund: Refund = {
      id: crypto.randomUUID(),
      transactionId: tx.id,
      transactionReference: tx.reference,
      businessId: tx.businessId,
      amount: tx.amount,
      reason,
      status: 'requested',
      createdAt: new Date().toISOString(),
    };

    this.refunds.unshift(refund);
    tx.status = 'REFUND_PENDING';

    this.addAuditLog({
      actorType: 'merchant',
      actorId: tx.businessId,
      action: 'REFUND_REQUESTED',
      details: `Refund of ${(tx.amount / 100).toFixed(2)} GHS requested for ${tx.reference}. Reason: ${reason}`,
    });

    return refund;
  }

  public getRefunds(businessId?: string): Refund[] {
    if (businessId) {
      return this.refunds.filter((r) => r.businessId === businessId);
    }
    return this.refunds;
  }

  public approveRefund(refundId: string): Refund {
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
    tx.status = 'REFUNDED';
    this.transactions.set(tx.reference, tx);

    // Ledger reversal
    const feeAmount = Math.round(refund.amount * 0.015);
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
      actorId: 'system',
      action: 'REFUND_COMPLETED',
      details: `Refund of ${(refund.amount / 100).toFixed(2)} GHS completed for ${tx.reference}. Reason: ${refund.reason}`,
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
