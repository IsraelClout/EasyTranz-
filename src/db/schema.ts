import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, serial, text, timestamp, uniqueIndex, index } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  photoUrl: text('photo_url'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const merchants = pgTable('merchants', {
  id: serial('id').primaryKey(),
  externalId: text('external_id'),
  businessId: text('business_id').notNull().unique(),
  ownerName: text('owner_name').notNull(),
  receiverName: text('receiver_name'),
  companyName: text('company_name').notNull(),
  businessType: text('business_type').default('limited_liability'),
  email: text('email').notNull(),
  momoNumber: text('momo_number'),
  network: text('network'),
  category: text('category'),
  country: text('country').default('Ghana'),
  region: text('region').default('Greater Accra'),
  city: text('city'),
  address: text('address'),
  description: text('description'),
  // F-14: Secure-by-default unverified merchant defaults
  verificationStatus: text('verification_status').notNull().default('pending'),
  isLiveEnabled: boolean('is_live_enabled').notNull().default(false),
  payoutEnabled: boolean('payout_enabled').notNull().default(false),
  kycTier: integer('kyc_tier').notNull().default(1),
  approvedBy: text('approved_by'),
  approvedAt: text('approved_at'),
  liveEnabledBy: text('live_enabled_by'),
  liveEnabledAt: text('live_enabled_at'),
  // F-01: Strictly segregated TEST and LIVE ledger wallet balances (pesewas)
  testAvailableBalance: integer('test_available_balance').notNull().default(0),
  testPendingBalance: integer('test_pending_balance').notNull().default(0),
  testTotalVolume: integer('test_total_volume').notNull().default(0),
  liveAvailableBalance: integer('live_available_balance').notNull().default(0),
  livePendingBalance: integer('live_pending_balance').notNull().default(0),
  liveTotalVolume: integer('live_total_volume').notNull().default(0),
  // Legacy columns maintained strictly as live mirrors
  availableBalance: integer('available_balance').notNull().default(0),
  pendingBalance: integer('pending_balance').notNull().default(0),
  totalVolume: integer('total_volume').notNull().default(0),
  qrToken: text('qr_token'),
  qrUrl: text('qr_url'),
  passwordHash: text('password_hash'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const transactions = pgTable(
  'transactions',
  {
    id: serial('id').primaryKey(),
    externalId: text('external_id'),
    reference: text('reference').notNull().unique(),
    businessId: text('business_id').notNull(),
    companyName: text('company_name').notNull(),
    receiverName: text('receiver_name'),
    amount: integer('amount').notNull(), // pesewas
    feeAmount: integer('fee_amount').notNull().default(0),
    netAmount: integer('net_amount').notNull().default(0),
    currency: text('currency').notNull().default('GHS'),
    channel: text('channel').notNull(),
    status: text('status').notNull().default('PENDING'),
    environment: text('environment').notNull().default('test'),
    provider: text('provider'),
    customerName: text('customer_name'),
    customerPhone: text('customer_phone'),
    customerEmail: text('customer_email'),
    providerReference: text('provider_reference'),
    idempotencyKey: text('idempotency_key'),
    idempotencyHash: text('idempotency_hash'),
    errorMessage: text('error_message'),
    riskScore: integer('risk_score'),
    riskAnalysisJson: text('risk_analysis_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('tx_business_idempotency_idx').on(table.businessId, table.idempotencyKey),
    uniqueIndex('tx_provider_ref_idx').on(table.providerReference),
    index('tx_business_env_idx').on(table.businessId, table.environment),
  ]
);

export const developerAccounts = pgTable('developer_accounts', {
  id: text('id').primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  phone: text('phone'),
  organization: text('organization'),
  appName: text('app_name').notNull(),
  websiteUrl: text('website_url'),
  integrationType: text('integration_type').notNull(),
  linkedBusinessId: text('linked_business_id'),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const apiKeys = pgTable('api_keys', {
  id: text('id').primaryKey(),
  developerId: text('developer_id').notNull(),
  name: text('name').notNull(),
  prefix: text('prefix').notNull(),
  maskedKey: text('masked_key').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  environment: text('environment').notNull().default('test'),
  status: text('status').notNull().default('active'),
  scopesJson: text('scopes_json').notNull(),
  ipWhitelistJson: text('ip_whitelist_json'),
  lastUsedAt: timestamp('last_used_at'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const webhookEndpoints = pgTable('webhook_endpoints', {
  id: text('id').primaryKey(),
  developerId: text('developer_id').notNull(),
  url: text('url').notNull(),
  secretEncrypted: text('secret_encrypted').notNull(),
  eventsJson: text('events_json').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
});

export const webhookDeliveries = pgTable('webhook_deliveries', {
  id: text('id').primaryKey(),
  endpointId: text('endpoint_id').notNull(),
  eventId: text('event_id').notNull(),
  eventType: text('event_type').notNull(),
  payloadJson: text('payload_json').notNull(),
  responseStatus: integer('response_status').notNull(),
  responseBody: text('response_body'),
  attempts: integer('attempts').notNull().default(1),
  signature: text('signature').notNull(),
  deliveredAt: timestamp('delivered_at').defaultNow(),
});

export const webhookReplayEvents = pgTable('webhook_replay_events', {
  eventKey: text('event_key').primaryKey(),
  provider: text('provider').notNull(),
  reference: text('reference'),
  receivedAt: timestamp('received_at').defaultNow(),
});

export const settlements = pgTable(
  'settlements',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id').notNull(),
    amount: integer('amount').notNull(), // pesewas
    currency: text('currency').notNull().default('GHS'),
    environment: text('environment').notNull().default('live'),
    destinationAccount: text('destination_account').notNull(),
    destinationType: text('destination_type').notNull(),
    status: text('status').notNull().default('pending'),
    idempotencyKey: text('idempotency_key').unique(),
    providerTransferCode: text('provider_transfer_code'),
    requiresDualAuth: boolean('requires_dual_auth').default(false),
    dualAuthRequestId: text('dual_auth_request_id'),
    approverName: text('approver_name'),
    processedAt: timestamp('processed_at'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [index('settlement_business_env_idx').on(table.businessId, table.environment)]
);

export const refunds = pgTable('refunds', {
  id: text('id').primaryKey(),
  transactionId: text('transaction_id').notNull(),
  transactionReference: text('transaction_reference').notNull(),
  businessId: text('business_id').notNull(),
  amount: integer('amount').notNull(), // pesewas
  reason: text('reason').notNull(),
  status: text('status').notNull().default('requested'),
  providerRefundId: text('provider_refund_id'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: text('id').primaryKey(),
    reference: text('reference').notNull(),
    environment: text('environment').notNull().default('test'),
    entryType: text('entry_type').notNull(),
    description: text('description').notNull(),
    currency: text('currency').notNull().default('GHS'),
    linesJson: text('lines_json').notNull(),
    postedAt: text('posted_at').notNull(),
    reversedByEntryId: text('reversed_by_entry_id'),
    reversalOfEntryId: text('reversal_of_entry_id'),
    hash: text('hash').notNull(),
    previousHash: text('previous_hash').notNull(),
  },
  (table) => [index('ledger_env_posted_idx').on(table.environment, table.postedAt)]
);

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorType: text('actor_type').notNull(),
  actorId: text('actor_id').notNull(),
  action: text('action').notNull(),
  details: text('details').notNull(),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const portalSessions = pgTable('portal_sessions', {
  sessionId: text('session_id').primaryKey(),
  userId: text('user_id').notNull(),
  userType: text('user_type').notNull(),
  email: text('email').notNull(),
  ipAddress: text('ip_address').notNull(),
  userAgent: text('user_agent').notNull(),
  deviceName: text('device_name').notNull(),
  mfaVerified: boolean('mfa_verified').notNull().default(false),
  tokenHash: text('token_hash').notNull().unique(),
  revoked: boolean('revoked').notNull().default(false),
  createdAt: text('created_at').notNull(),
  lastActivityAt: text('last_activity_at').notNull(),
  expiresAt: text('expires_at').notNull(),
});

export const mfaEnrollments = pgTable('mfa_enrollments', {
  userId: text('user_id').primaryKey(),
  userType: text('user_type').notNull(),
  totpSecretEncrypted: text('totp_secret_encrypted').notNull(),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  backupCodeHashesJson: text('backup_code_hashes_json').notNull(),
  enrolledAt: text('enrolled_at'),
  lastTotpStep: integer('last_totp_step'),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: text('locked_until'),
});

export const mfaChallenges = pgTable('mfa_challenges', {
  challengeId: text('challenge_id').primaryKey(),
  userId: text('user_id').notNull(),
  userType: text('user_type').notNull(),
  email: text('email').notNull(),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  expiresAt: text('expires_at').notNull(),
  consumed: boolean('consumed').notNull().default(false),
});

export const notificationPreferences = pgTable('notification_preferences', {
  userId: text('user_id').primaryKey(),
  whatsappOptIn: boolean('whatsapp_opt_in').notNull().default(true),
  smsOptIn: boolean('sms_opt_in').notNull().default(true),
  emailOptIn: boolean('email_opt_in').notNull().default(true),
  receiptsChannel: text('receipts_channel').notNull().default('SMS'),
  securityAlertsChannel: text('security_alerts_channel').notNull().default('SMS'),
  dailySummaryOptIn: boolean('daily_summary_opt_in').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const adminCredentials = pgTable('admin_credentials', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  role: text('role').notNull().default('super_admin'),
  passwordHash: text('password_hash').notNull(),
  passwordClaimed: boolean('password_claimed').notNull().default(false),
  mustEnrollMfa: boolean('must_enroll_mfa').notNull().default(true),
  lastLoginAt: text('last_login_at'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const adminBootstrapTokens = pgTable('admin_bootstrap_tokens', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  used: boolean('used').notNull().default(false),
  usedByAdminId: text('used_by_admin_id'),
  expiresAt: text('expires_at'),
  usedAt: text('used_at'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const platformSettingsTable = pgTable('platform_settings', {
  id: text('id').primaryKey(),
  settingsJson: text('settings_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const smsMessages = pgTable('sms_messages', {
  id: text('id').primaryKey(),
  recipientPhone: text('recipient_phone').notNull(),
  recipientName: text('recipient_name').notNull(),
  recipientType: text('recipient_type').notNull(),
  senderId: text('sender_id').notNull().default('EasyTranz'),
  message: text('message').notNull(),
  status: text('status').notNull().default('DELIVERED'),
  externalId: text('external_id'),
  deliveredAt: timestamp('delivered_at').defaultNow(),
});

export const kycRecords = pgTable('kyc_records', {
  id: text('id').primaryKey(),
  merchantId: text('merchant_id').notNull().unique(),
  companyName: text('company_name').notNull(),
  tier: integer('tier').notNull().default(1),
  documentType: text('document_type').notNull(),
  documentEncrypted: text('document_encrypted').notNull(),
  documentMasked: text('document_masked').notNull(),
  tinNumber: text('tin_number'),
  status: text('status').notNull().default('KYC_PENDING'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: text('reviewed_at'),
  rejectionReason: text('rejection_reason'),
  submittedAt: text('submitted_at').notNull(),
});

export const fraudCases = pgTable('fraud_cases', {
  id: text('id').primaryKey(),
  transactionReference: text('transaction_reference').notNull(),
  merchantId: text('merchant_id').notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').notNull().default('GHS'),
  riskScore: integer('risk_score').notNull(),
  riskLevel: text('risk_level').notNull(),
  reasonsJson: text('reasons_json').notNull(),
  status: text('status').notNull().default('PENDING_REVIEW'),
  reviewerId: text('reviewer_id'),
  reviewerName: text('reviewer_name'),
  reviewerNotes: text('reviewer_notes'),
  createdAt: text('created_at').notNull(),
  resolvedAt: text('resolved_at'),
});

export const dualAuthRequests = pgTable('dual_auth_requests', {
  id: text('id').primaryKey(),
  actionType: text('action_type').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  payloadJson: text('payload_json').notNull(),
  initiatorId: text('initiator_id').notNull(),
  initiatorName: text('initiator_name').notNull(),
  approverId: text('approver_id'),
  approverName: text('approver_name'),
  status: text('status').notNull().default('PENDING'),
  rejectionReason: text('rejection_reason'),
  createdAt: text('created_at').notNull(),
  resolvedAt: text('resolved_at'),
});

export const revokedFirebaseTokens = pgTable('revoked_firebase_tokens', {
  uid: text('uid').primaryKey(),
  revokedAfterMs: text('revoked_after_ms').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const workspaceDocuments = pgTable(
  'workspace_documents',
  {
    id: serial('id').primaryKey(),
    ownerUid: text('owner_uid'),
    userEmail: text('user_email').notNull(),
    service: text('service').notNull(), // 'docs' | 'drive' | 'gmail' | 'forms'
    title: text('title').notNull(),
    externalId: text('external_id'),
    url: text('url'),
    details: text('details'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [index('workspace_docs_owner_uid_idx').on(table.ownerUid)]
);

export const usersRelations = relations(users, ({ many }) => ({
  documents: many(workspaceDocuments),
}));
