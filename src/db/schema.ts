import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  displayName: text('display_name'),
  photoUrl: text('photo_url'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const merchants = pgTable('merchants', {
  id: serial('id').primaryKey(),
  businessId: text('business_id').notNull().unique(),
  ownerName: text('owner_name').notNull(),
  companyName: text('company_name').notNull(),
  email: text('email').notNull(),
  momoNumber: text('momo_number'),
  network: text('network'),
  category: text('category'),
  city: text('city'),
  verificationStatus: text('verification_status').notNull().default('verified'),
  isLiveEnabled: boolean('is_live_enabled').notNull().default(true),
  availableBalance: integer('available_balance').notNull().default(0), // in pesewas
  totalVolume: integer('total_volume').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
});

export const transactions = pgTable('transactions', {
  id: serial('id').primaryKey(),
  reference: text('reference').notNull().unique(),
  businessId: text('business_id').notNull(),
  companyName: text('company_name').notNull(),
  amount: integer('amount').notNull(), // pesewas
  currency: text('currency').notNull().default('GHS'),
  channel: text('channel').notNull(),
  status: text('status').notNull().default('PENDING'),
  environment: text('environment').notNull().default('test'),
  customerName: text('customer_name'),
  customerPhone: text('customer_phone'),
  customerEmail: text('customer_email'),
  providerReference: text('provider_reference'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const workspaceDocuments = pgTable('workspace_documents', {
  id: serial('id').primaryKey(),
  userEmail: text('user_email').notNull(),
  service: text('service').notNull(), // 'docs' | 'drive' | 'gmail' | 'forms'
  title: text('title').notNull(),
  externalId: text('external_id'), // Google Doc ID, Drive file ID, Form ID, or Gmail message ID
  url: text('url'),
  details: text('details'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  documents: many(workspaceDocuments),
}));
