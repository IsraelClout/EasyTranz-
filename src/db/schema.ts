import { pgTable, text, integer, timestamp, boolean, doublePrecision } from 'drizzle-orm/pg-core';

export const businesses = pgTable('businesses', {
  id: text('id').primaryKey(),
  businessId: text('business_id').notNull().unique(),
  ownerName: text('owner_name').notNull(),
  receiverName: text('receiver_name').notNull(),
  email: text('email').notNull().unique(),
  companyName: text('company_name').notNull(),
  businessType: text('business_type').notNull(),
  category: text('category').notNull(),
  momoNumber: text('momo_number').notNull(),
  network: text('network').notNull(),
  country: text('country').notNull().default('Ghana'),
  region: text('region').notNull(),
  city: text('city').notNull(),
  address: text('address').notNull(),
  description: text('description').notNull(),
  verificationStatus: text('verification_status').notNull().default('pending'),
  isLiveEnabled: boolean('is_live_enabled').notNull().default(false),
  totalVolume: integer('total_volume').notNull().default(0),
  availableBalance: integer('available_balance').notNull().default(0),
  pendingBalance: integer('pending_balance').notNull().default(0),
  qrToken: text('qr_token').notNull().unique(),
  qrUrl: text('qr_url').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const businessQrCodes = pgTable('business_qr_codes', {
  id: text('id').primaryKey(),
  businessId: text('business_id').notNull().references(() => businesses.id),
  qrToken: text('qr_token').notNull().unique(),
  publicUrl: text('public_url').notNull(),
  totalScans: integer('total_scans').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const transactions = pgTable('transactions', {
  id: text('id').primaryKey(),
  reference: text('reference').notNull().unique(),
  businessId: text('business_id').notNull(),
  companyName: text('company_name').notNull(),
  receiverName: text('receiver_name').notNull(),
  amount: integer('amount').notNull(), // stored in pesewas
  currency: text('currency').notNull().default('GHS'),
  channel: text('channel').notNull(),
  customerName: text('customer_name'),
  customerEmail: text('customer_email'),
  customerPhone: text('customer_phone'),
  status: text('status').notNull().default('CREATED'),
  environment: text('environment').notNull().default('test'),
  provider: text('provider').notNull().default('ghana_momo_simulator'),
  providerReference: text('provider_reference'),
  riskScore: doublePrecision('risk_score'),
  riskAnalysis: text('risk_analysis'), // JSON encoded
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const developerAccounts = pgTable('developer_accounts', {
  id: text('id').primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  organization: text('organization'),
  appName: text('app_name').notNull(),
  websiteUrl: text('website_url'),
  integrationType: text('integration_type').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const apiKeys = pgTable('api_keys', {
  id: text('id').primaryKey(),
  developerId: text('developer_id').notNull().references(() => developerAccounts.id),
  name: text('name').notNull(),
  prefix: text('prefix').notNull(),
  maskedKey: text('masked_key').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  environment: text('environment').notNull().default('test'),
  status: text('status').notNull().default('active'),
  lastUsedAt: timestamp('last_used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const webhookEndpoints = pgTable('webhook_endpoints', {
  id: text('id').primaryKey(),
  developerId: text('developer_id'),
  businessId: text('business_id'),
  url: text('url').notNull(),
  secret: text('secret').notNull(),
  events: text('events').notNull(), // JSON string array
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const webhookDeliveries = pgTable('webhook_deliveries', {
  id: text('id').primaryKey(),
  endpointId: text('endpoint_id').notNull().references(() => webhookEndpoints.id),
  eventId: text('event_id').notNull(),
  eventType: text('event_type').notNull(),
  payload: text('payload').notNull(),
  responseStatus: integer('response_status').notNull(),
  responseBody: text('response_body').notNull(),
  attempts: integer('attempts').notNull().default(1),
  deliveredAt: timestamp('delivered_at').defaultNow().notNull(),
  signature: text('signature').notNull(),
});

export const settlements = pgTable('settlements', {
  id: text('id').primaryKey(),
  businessId: text('business_id').notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').notNull().default('GHS'),
  destinationAccount: text('destination_account').notNull(),
  destinationType: text('destination_type').notNull().default('momo'),
  status: text('status').notNull().default('pending'),
  processedAt: timestamp('processed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const refunds = pgTable('refunds', {
  id: text('id').primaryKey(),
  transactionId: text('transaction_id').notNull(),
  transactionReference: text('transaction_reference').notNull(),
  businessId: text('business_id').notNull(),
  amount: integer('amount').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('requested'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorType: text('actor_type').notNull(),
  actorId: text('actor_id').notNull(),
  action: text('action').notNull(),
  details: text('details').notNull(),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
