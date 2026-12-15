export type VerificationStatus = 'pending' | 'verified' | 'rejected' | 'suspended';
export type EnvironmentMode = 'test' | 'live';
export type TransactionStatus =
  | 'CREATED'
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCESSFUL'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'REVERSED';

export type PaymentChannel = 'mtn_momo' | 'telecel_cash' | 'at_money' | 'card';

export interface Business {
  id: string;
  businessId: string; // e.g. ETZ-GH-8F29K7X4
  ownerName: string;
  receiverName: string;
  email: string;
  companyName: string;
  businessType: 'sole_proprietorship' | 'limited_liability' | 'partnership' | 'registered_business';
  category: 'retail' | 'supermarket' | 'ecommerce' | 'restaurant' | 'healthcare' | 'services' | 'other';
  momoNumber: string; // Stored securely/masked in public contexts
  network: 'MTN' | 'Telecel' | 'AT';
  country: string;
  region: string;
  city: string;
  address: string;
  description: string;
  verificationStatus: VerificationStatus;
  isLiveEnabled: boolean;
  payoutEnabled?: boolean;
  kycTier?: 1 | 2 | 3;
  approvedBy?: string;
  approvedAt?: string;
  liveEnabledBy?: string;
  liveEnabledAt?: string;
  // Strictly isolated LIVE balances (pesewas)
  liveTotalVolume: number;
  liveAvailableBalance: number;
  livePendingBalance: number;
  // Strictly isolated TEST sandbox balances (pesewas) - NEVER withdrawable or mixed with live funds
  testTotalVolume: number;
  testAvailableBalance: number;
  testPendingBalance: number;
  // Compatibility aliases strictly equal to live balances only
  totalVolume: number; // liveTotalVolume in pesewas
  availableBalance: number; // liveAvailableBalance in pesewas
  pendingBalance: number; // livePendingBalance in pesewas
  qrToken: string;
  qrUrl: string;
  passwordHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  reference: string; // e.g. ETX-2026-8A9F1B2C
  businessId: string; // ETZ-GH-...
  companyName: string;
  receiverName: string;
  amount: number; // in pesewas (100 pesewas = 1 GHS)
  feeAmount?: number; // in pesewas
  netAmount?: number; // in pesewas
  currency: 'GHS' | 'USD';
  channel: PaymentChannel;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  status: TransactionStatus;
  environment: EnvironmentMode;
  provider: 'paystack' | 'ghana_momo_simulator';
  providerReference?: string;
  riskScore?: number; // 0.0 - 1.0
  riskAnalysis?: {
    recommendation: 'APPROVE' | 'FLAG' | 'BLOCK';
    confidence: number;
    reasons: string[];
  };
  metadata?: Record<string, any>;
  errorMessage?: string;
  idempotencyKey?: string;
  idempotencyHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeveloperAccount {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  organization?: string;
  appName: string;
  websiteUrl?: string;
  integrationType: string;
  linkedBusinessId?: string;
  passwordHash?: string;
  createdAt: string;
}

export interface SmsMessage {
  id: string;
  recipientPhone: string;
  recipientName: string;
  recipientType: 'merchant' | 'developer' | 'customer';
  senderId: string; // e.g. "EasyTranz"
  message: string;
  status: 'SENT' | 'DELIVERED';
  deliveredAt: string;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: 'super_admin' | 'compliance_admin' | 'operations_admin' | 'support_admin';
  mustEnrollMfa?: boolean;
  lastLoginAt?: string;
}

export interface PlatformSettings {
  maintenanceMode: boolean;
  momoPromptSimulatorEnabled: boolean;
  paystackLiveFallbackEnabled: boolean;
  aiFraudRiskScoringEnabled: boolean;
  autoKycVerification: boolean;
  platformFeePercent: number; // e.g. 1.5
  feeCapGHS: number; // e.g. 25.00
  maxSingleTxLimitGHS: number; // e.g. 20000.00
  supportedCurrencies: string[];
}

export interface ApiKey {
  id: string;
  developerId: string;
  name: string;
  prefix: string; // 'etz_test_' or 'etz_live_'
  maskedKey: string;
  keyHash: string;
  environment: EnvironmentMode;
  status: 'active' | 'revoked';
  scopes?: string[];
  ipWhitelist?: string[];
  lastUsedAt?: string;
  createdAt: string;
  rawKey?: string; // Only present on initial creation
}

export interface WebhookEndpoint {
  id: string;
  developerId?: string;
  businessId?: string;
  url: string;
  secret: string;
  events: string[];
  status: 'active' | 'disabled';
  createdAt: string;
}

export interface WebhookDelivery {
  id: string;
  endpointId: string;
  eventId: string;
  eventType: string;
  payload: any;
  responseStatus: number;
  responseBody: string;
  attempts: number;
  deliveredAt: string;
  signature: string;
}

export interface Settlement {
  id: string;
  businessId: string;
  amount: number; // integer pesewas
  currency: 'GHS';
  environment: EnvironmentMode;
  destinationAccount: string;
  destinationType: 'momo' | 'bank';
  status: 'pending' | 'processed' | 'failed';
  idempotencyKey?: string;
  providerTransferCode?: string;
  requiresDualAuth?: boolean;
  dualAuthRequestId?: string;
  approverName?: string;
  processedAt?: string;
  createdAt: string;
}

export interface Refund {
  id: string;
  transactionId: string;
  transactionReference: string;
  businessId: string;
  amount: number;
  reason: string;
  status: 'requested' | 'approved' | 'processed' | 'rejected';
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorType: 'system' | 'merchant' | 'developer' | 'admin' | 'customer';
  actorId: string;
  action: string;
  details: string;
  ipAddress?: string;
  createdAt: string;
}

export interface CheckoutSessionInit {
  businessId: string;
  amount?: number;
  currency?: 'GHS' | 'USD';
  reference?: string;
  customer?: {
    email?: string;
    phone?: string;
    name?: string;
  };
  callbackUrl?: string;
}

export interface AuthSession {
  sessionId: string;
  userId: string;
  userType: 'merchant' | 'developer' | 'admin';
  email: string;
  ipAddress: string;
  userAgent: string;
  deviceName: string;
  mfaVerified: boolean;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  revoked: boolean;
}
