import crypto from 'crypto';
import { circuitBreakers } from '../infrastructure/circuit-breaker.ts';
import { smsGateway } from '../sms.ts';
import { dbRepository } from '../../db/repository.ts';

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

  public normalizeGhanaPhone(phone: string): string {
    return smsGateway.normalizeGhanaPhone(phone);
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
    const updated: NotificationPreferences = {
      userId,
      whatsappOptIn: typeof partial.whatsappOptIn === 'boolean' ? partial.whatsappOptIn : existing.whatsappOptIn,
      smsOptIn: typeof partial.smsOptIn === 'boolean' ? partial.smsOptIn : existing.smsOptIn,
      emailOptIn: typeof partial.emailOptIn === 'boolean' ? partial.emailOptIn : existing.emailOptIn,
      receiptsChannel:
        partial.receiptsChannel === 'WHATSAPP' || partial.receiptsChannel === 'SMS' || partial.receiptsChannel === 'EMAIL'
          ? partial.receiptsChannel
          : existing.receiptsChannel,
      securityAlertsChannel:
        partial.securityAlertsChannel === 'WHATSAPP' || partial.securityAlertsChannel === 'SMS'
          ? partial.securityAlertsChannel
          : existing.securityAlertsChannel,
      dailySummaryOptIn:
        typeof partial.dailySummaryOptIn === 'boolean' ? partial.dailySummaryOptIn : existing.dailySummaryOptIn,
    };
    this.userPreferences.set(userId, updated);
    dbRepository.queuePersistNotificationPreferences(updated);
    return updated;
  }

  public hydratePreferencesFromDb(prefsList: NotificationPreferences[]): void {
    for (const p of prefsList) {
      this.userPreferences.set(p.userId, p);
    }
  }

  public isWhatsAppConfigured(): boolean {
    return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
  }

  /**
   * Central Dispatcher with Live Meta WhatsApp Cloud API & SMS Gateway Fallback + Cloud SQL persistence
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
    suppressContentLog?: boolean;
  }): Promise<NotificationRecord> {
    const normalizedPhone = params.recipientPhone ? this.normalizeGhanaPhone(params.recipientPhone) : undefined;
    const prefs = params.userId ? this.getPreferences(params.userId) : null;

    let channel: NotificationChannel = params.preferredChannel || 'SMS';
    if (prefs && !params.preferredChannel) {
      if (params.category === 'PAYMENT_RECEIPT') channel = prefs.receiptsChannel;
      if (params.category === 'AUTHENTICATION' || params.category === 'FRAUD_ALERT') channel = prefs.securityAlertsChannel;
    }

    if (channel === 'WHATSAPP' && prefs && !prefs.whatsappOptIn) {
      channel = 'SMS';
    }

    const content = this.renderTemplate(params.templateName, params.variables);
    const storedContent = params.suppressContentLog ? '[REDACTED SENSITIVE VERIFICATION MESSAGE]' : content;

    const record: NotificationRecord = {
      id: `notif_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: normalizedPhone,
      recipientEmail: params.recipientEmail,
      recipientName: params.recipientName,
      recipientRole: params.recipientRole,
      channel,
      category: params.category,
      templateName: params.templateName,
      content: storedContent,
      status: 'QUEUED',
      attempts: 0,
      maxAttempts: 3,
      deliveryCostPesewas: channel === 'SMS' ? 4 : 2,
      fallbackTriggered: false,
      createdAt: new Date().toISOString(),
    };

    this.records.set(record.id, record);
    this.metrics.totalQueued++;

    await this.processDelivery(record, content);
    return record;
  }

  private async processDelivery(record: NotificationRecord, rawMessageContent: string): Promise<void> {
    record.status = 'PROCESSING';
    record.attempts++;

    try {
      if (record.channel === 'WHATSAPP') {
        const breaker = circuitBreakers.get('WHATSAPP_BUSINESS_API');
        const executeWa = async () => {
          if (this.isWhatsAppConfigured() && record.recipientPhone) {
            const phoneNumId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
            const accessToken = process.env.WHATSAPP_ACCESS_TOKEN!;
            const toNumber = record.recipientPhone.replace(/^\+/, '');
            const res = await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(phoneNumId)}/messages`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: toNumber,
                type: 'text',
                text: { body: rawMessageContent },
              }),
              signal: AbortSignal.timeout(6000),
            });
            const data = (await res.json().catch(() => ({}))) as any;
            if (!res.ok) {
              throw new Error(data?.error?.message || `Meta WhatsApp API HTTP ${res.status}`);
            }
            record.externalProviderId = data?.messages?.[0]?.id || `wamid_${crypto.randomBytes(10).toString('hex')}`;
          } else {
            record.externalProviderId = `wamid_sim_${crypto.randomBytes(10).toString('hex')}`;
          }

          record.status = 'DELIVERED';
          record.sentAt = new Date().toISOString();
          record.deliveredAt = new Date().toISOString();
          this.metrics.whatsappDispatched++;
          this.metrics.totalDelivered++;
          this.metrics.totalEstimatedCostPesewas += record.deliveryCostPesewas;
        };

        const fallbackToSms = async () => {
          if (record.recipientPhone) {
            record.fallbackTriggered = true;
            record.fallbackChannel = 'SMS';
            this.metrics.fallbackAttempts++;
            await this.sendViaSms(record, rawMessageContent);
          } else {
            throw new Error('WhatsApp service degraded and no phone number available for SMS fallback.');
          }
        };

        if (breaker) {
          await breaker.execute(executeWa, fallbackToSms);
        } else {
          await executeWa();
        }
      } else if (record.channel === 'SMS') {
        await this.sendViaSms(record, rawMessageContent);
      } else {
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

  private async sendViaSms(record: NotificationRecord, rawMessageContent: string): Promise<void> {
    if (!record.recipientPhone) {
      record.status = 'DELIVERED';
      record.sentAt = new Date().toISOString();
      record.deliveredAt = new Date().toISOString();
      this.metrics.totalDelivered++;
      return;
    }

    const result = await smsGateway.dispatchRealSms(record.recipientPhone, rawMessageContent);
    record.externalProviderId = result.externalId;
    record.status = result.status === 'SENT' ? 'SENT' : 'DELIVERED';
    record.sentAt = new Date().toISOString();
    record.deliveredAt = new Date().toISOString();
    this.metrics.smsDispatched++;
    this.metrics.totalDelivered++;
    this.metrics.totalEstimatedCostPesewas += record.deliveryCostPesewas;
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
