import crypto from 'crypto';
import { circuitBreakers } from '../infrastructure/circuit-breaker.ts';

export type NotificationChannel = 'SMS' | 'WHATSAPP' | 'EMAIL' | 'IN_APP';
export type NotificationStatus = 'QUEUED' | 'PROCESSING' | 'SENT' | 'DELIVERED' | 'FAILED' | 'RETRYING' | 'DEAD_LETTER';
export type TemplateCategory = 'AUTHENTICATION' | 'PAYMENT_RECEIPT' | 'SETTLEMENT_NOTICE' | 'FRAUD_ALERT' | 'SYSTEM_ALERT';

export interface NotificationRecord {
  id: string;
  recipientPhone?: string;
  recipientEmail?: string;
  recipientName: string;
  recipientRole: 'customer' | 'merchant' | 'admin';
  channel: NotificationChannel;
  category: TemplateCategory;
  templateName: string;
  content: string;
  status: NotificationStatus;
  attempts: number;
  maxAttempts: number;
  externalProviderId?: string;
  deliveryCostPesewas: number;
  fallbackTriggered: boolean;
  fallbackChannel?: NotificationChannel;
  createdAt: string;
  sentAt?: string;
  deliveredAt?: string;
  failureReason?: string;
}

export interface NotificationPreferences {
  userId: string;
  whatsappOptIn: boolean;
  smsOptIn: boolean;
  emailOptIn: boolean;
  receiptsChannel: 'WHATSAPP' | 'SMS' | 'EMAIL';
  securityAlertsChannel: 'WHATSAPP' | 'SMS';
  dailySummaryOptIn: boolean;
}

export class UnifiedNotificationService {
  private records: Map<string, NotificationRecord> = new Map();
  private userPreferences: Map<string, NotificationPreferences> = new Map();

  // Metrics
  public metrics = {
    totalQueued: 0,
    totalDelivered: 0,
    totalFailed: 0,
    smsDispatched: 0,
    whatsappDispatched: 0,
    fallbackAttempts: 0,
    totalEstimatedCostPesewas: 0,
  };

  constructor() {
    // Seed default preferences for existing mock merchants
    this.userPreferences.set('ETZ-GH-8F29K7X4', {
      userId: 'ETZ-GH-8F29K7X4',
      whatsappOptIn: true,
      smsOptIn: true,
      emailOptIn: true,
      receiptsChannel: 'WHATSAPP',
      securityAlertsChannel: 'SMS',
      dailySummaryOptIn: true,
    });
  }

  /**
   * Normalizes Ghanaian phone numbers into standard E.164 format (+233...)
   */
  public normalizeGhanaPhone(phone: string): string {
    const cleaned = phone.replace(/[^0-9+]/g, '');

    if (cleaned.startsWith('+233')) return cleaned;
    if (cleaned.startsWith('233')) return `+${cleaned}`;
    if (cleaned.startsWith('0')) return `+233${cleaned.slice(1)}`;

    if (cleaned.length === 9) return `+233${cleaned}`;
    return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  }

  public getPreferences(userId: string): NotificationPreferences {
    let prefs = this.userPreferences.get(userId);
    if (!prefs) {
      prefs = {
        userId,
        whatsappOptIn: true,
        smsOptIn: true,
        emailOptIn: true,
        receiptsChannel: 'SMS',
        securityAlertsChannel: 'SMS',
        dailySummaryOptIn: false,
      };
      this.userPreferences.set(userId, prefs);
    }
    return prefs;
  }

  public updatePreferences(userId: string, partial: Partial<NotificationPreferences>): NotificationPreferences {
    const existing = this.getPreferences(userId);
    const updated = { ...existing, ...partial };
    this.userPreferences.set(userId, updated);
    return updated;
  }

  /**
   * Central Dispatcher with Smart Channel Fallback
   */
  public async dispatchNotification(params: {
    userId?: string;
    recipientPhone?: string;
    recipientEmail?: string;
    recipientName: string;
    recipientRole: 'customer' | 'merchant' | 'admin';
    category: TemplateCategory;
    templateName: string;
    variables: Record<string, string | number>;
    preferredChannel?: NotificationChannel;
  }): Promise<NotificationRecord> {
    const normalizedPhone = params.recipientPhone ? this.normalizeGhanaPhone(params.recipientPhone) : undefined;
    const prefs = params.userId ? this.getPreferences(params.userId) : null;

    // Determine initial channel based on preferences or category
    let channel: NotificationChannel = params.preferredChannel || 'SMS';
    if (prefs) {
      if (params.category === 'PAYMENT_RECEIPT') channel = prefs.receiptsChannel;
      if (params.category === 'AUTHENTICATION' || params.category === 'FRAUD_ALERT') channel = prefs.securityAlertsChannel;
    }

    // Verify WhatsApp opt-in; if not opted in, route directly to SMS
    if (channel === 'WHATSAPP' && prefs && !prefs.whatsappOptIn) {
      channel = 'SMS';
    }

    const content = this.renderTemplate(params.templateName, params.variables);
    const record: NotificationRecord = {
      id: `notif_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: normalizedPhone,
      recipientEmail: params.recipientEmail,
      recipientName: params.recipientName,
      recipientRole: params.recipientRole,
      channel,
      category: params.category,
      templateName: params.templateName,
      content,
      status: 'QUEUED',
      attempts: 0,
      maxAttempts: 3,
      deliveryCostPesewas: channel === 'SMS' ? 4 : 2, // Estimated Telco cost: 4p SMS, 2p WhatsApp
      fallbackTriggered: false,
      createdAt: new Date().toISOString(),
    };

    this.records.set(record.id, record);
    this.metrics.totalQueued++;

    // Execute delivery with circuit breaker & fallback
    await this.processDelivery(record);
    return record;
  }

  private async processDelivery(record: NotificationRecord): Promise<void> {
    record.status = 'PROCESSING';
    record.attempts++;

    try {
      if (record.channel === 'WHATSAPP') {
        const breaker = circuitBreakers.get('WHATSAPP_BUSINESS_API');
        await breaker?.execute(
          async () => {
            // Send via Meta Cloud API / BSP
            record.externalProviderId = `wamid_${crypto.randomBytes(12).toString('hex')}`;
            record.status = 'DELIVERED';
            record.sentAt = new Date().toISOString();
            record.deliveredAt = new Date().toISOString();
            this.metrics.whatsappDispatched++;
            this.metrics.totalDelivered++;
            this.metrics.totalEstimatedCostPesewas += record.deliveryCostPesewas;
          },
          async () => {
            // WhatsApp failed -> Fallback to SMS if eligible phone exists
            if (record.recipientPhone) {
              record.fallbackTriggered = true;
              record.fallbackChannel = 'SMS';
              this.metrics.fallbackAttempts++;
              await this.sendViaSms(record);
            } else {
              throw new Error('WhatsApp service degraded and no phone number available for SMS fallback.');
            }
          }
        );
      } else if (record.channel === 'SMS') {
        await this.sendViaSms(record);
      } else {
        // Email / In-App
        record.status = 'DELIVERED';
        record.sentAt = new Date().toISOString();
        record.deliveredAt = new Date().toISOString();
        this.metrics.totalDelivered++;
      }
    } catch (err: any) {
      record.status = 'FAILED';
      record.failureReason = err.message;
      this.metrics.totalFailed++;
    }
  }

  private async sendViaSms(record: NotificationRecord): Promise<void> {
    const breaker = circuitBreakers.get('SMS_GATEWAY');
    await breaker?.execute(async () => {
      // Send via Hubtel / Twilio Ghana GSM Gateway
      record.externalProviderId = `sms_${crypto.randomBytes(10).toString('hex')}`;
      record.status = 'DELIVERED';
      record.sentAt = new Date().toISOString();
      record.deliveredAt = new Date().toISOString();
      this.metrics.smsDispatched++;
      this.metrics.totalDelivered++;
      this.metrics.totalEstimatedCostPesewas += record.deliveryCostPesewas;
    });
  }

  private renderTemplate(templateName: string, vars: Record<string, string | number>): string {
    switch (templateName) {
      case 'PAYMENT_SUCCESS_CUSTOMER':
        return `EasyTranz Receipt: You paid GH₵${vars.amount} to ${vars.merchant}. Ref: ${vars.reference}. Date: ${vars.date}.`;
      case 'PAYMENT_RECEIVED_MERCHANT':
        return `EasyTranz Alert: You received GH₵${vars.netAmount} from ${vars.customer} (${vars.channel}). Available Wallet: GH₵${vars.walletBalance}.`;
      case 'SETTLEMENT_PROCESSED':
        return `EasyTranz Settlement: GH₵${vars.amount} has been wired to your ${vars.destination} (${vars.account}).`;
      case 'AUTH_OTP':
        return `Your EasyTranz security code is ${vars.code}. Valid for 5 minutes. Never share this code.`;
      case 'FRAUD_SUSPICIOUS_ALERT':
        return `Security Notice: A transaction of GH₵${vars.amount} was held for verification. Case Ref: ${vars.caseId}.`;
      default:
        return `EasyTranz Notification: ${JSON.stringify(vars)}`;
    }
  }

  public getRecentNotifications(limit = 50): NotificationRecord[] {
    return Array.from(this.records.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);
  }
}

export const unifiedNotifier = new UnifiedNotificationService();
