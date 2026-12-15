import crypto from 'crypto';
import { Business, DeveloperAccount, Transaction, SmsMessage } from '../types/index.ts';
import { circuitBreakers } from './infrastructure/circuit-breaker.ts';
import { maskSensitiveValue } from './security/crypto-utils.ts';

export class SmsGatewayService {
  private senderId = 'EasyTranz';

  public normalizeGhanaPhone(phone: string): string {
    const cleaned = (phone || '').replace(/[^0-9+]/g, '');
    if (!cleaned) return '';
    if (cleaned.startsWith('+233')) return cleaned;
    if (cleaned.startsWith('233')) return `+${cleaned}`;
    if (cleaned.startsWith('0')) return `+233${cleaned.slice(1)}`;
    if (cleaned.length === 9) return `+233${cleaned}`;
    return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  }

  public isExternalProviderConfigured(): { configured: boolean; provider: 'arkesel' | 'termii' | 'twilio' | 'sandbox' } {
    if (process.env.ARKESEL_API_KEY) return { configured: true, provider: 'arkesel' };
    if (process.env.TERMII_API_KEY) return { configured: true, provider: 'termii' };
    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER) {
      return { configured: true, provider: 'twilio' };
    }
    return { configured: false, provider: 'sandbox' };
  }

  /**
   * Executes real outbound HTTP dispatch to Arkesel, Termii, or Twilio when configured,
   * wrapped inside the SMS_GATEWAY circuit breaker, with deterministic sandbox fallback.
   */
  public async dispatchRealSms(phone: string, message: string): Promise<{
    externalId: string;
    provider: string;
    status: 'SENT' | 'DELIVERED';
  }> {
    const normalized = this.normalizeGhanaPhone(phone);
    const { configured, provider } = this.isExternalProviderConfigured();
    if (!normalized || !configured) {
      return {
        externalId: `sms_sim_${crypto.randomBytes(6).toString('hex')}`,
        provider: 'sandbox',
        status: 'DELIVERED',
      };
    }

    const breaker = circuitBreakers.get('SMS_GATEWAY');
    const executeSend = async (): Promise<{ externalId: string; provider: string; status: 'SENT' | 'DELIVERED' }> => {
      if (provider === 'arkesel') {
        const res = await fetch('https://sms.arkesel.com/api/v2/sms/send', {
          method: 'POST',
          headers: {
            'api-key': process.env.ARKESEL_API_KEY || '',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            sender: this.senderId,
            message,
            recipients: [normalized.replace(/^\+/, '')],
          }),
          signal: AbortSignal.timeout(6000),
        });
        const data = (await res.json().catch(() => ({}))) as any;
        if (!res.ok) throw new Error(data?.message || `Arkesel HTTP ${res.status}`);
        return {
          externalId: data?.data?.[0]?.id || `ark_${crypto.randomBytes(6).toString('hex')}`,
          provider: 'arkesel',
          status: 'SENT',
        };
      }

      if (provider === 'termii') {
        const res = await fetch('https://api.ng.termii.com/api/sms/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: normalized.replace(/^\+/, ''),
            from: this.senderId,
            sms: message,
            type: 'plain',
            channel: 'generic',
            api_key: process.env.TERMII_API_KEY || '',
          }),
          signal: AbortSignal.timeout(6000),
        });
        const data = (await res.json().catch(() => ({}))) as any;
        if (!res.ok) throw new Error(data?.message || `Termii HTTP ${res.status}`);
        return {
          externalId: data?.message_id || `trm_${crypto.randomBytes(6).toString('hex')}`,
          provider: 'termii',
          status: 'SENT',
        };
      }

      // Twilio
      const sid = process.env.TWILIO_ACCOUNT_SID || '';
      const token = process.env.TWILIO_AUTH_TOKEN || '';
      const from = process.env.TWILIO_FROM_NUMBER || '';
      const auth = Buffer.from(`${sid}:${token}`).toString('base64');
      const form = new URLSearchParams({ To: normalized, From: from, Body: message });
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(6000),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) throw new Error(data?.message || `Twilio HTTP ${res.status}`);
      return {
        externalId: data?.sid || `tw_${crypto.randomBytes(6).toString('hex')}`,
        provider: 'twilio',
        status: 'SENT',
      };
    };

    if (breaker) {
      return breaker.execute(executeSend, async () => ({
        externalId: `sms_fallback_${crypto.randomBytes(6).toString('hex')}`,
        provider: 'sandbox-fallback',
        status: 'DELIVERED',
      }));
    }

    return executeSend();
  }

  public createMerchantRegistrationSms(business: Business): SmsMessage {
    const text = `Welcome to EasyTranz! Your business "${business.companyName}" is successfully registered. Your unique Business ID is ${business.businessId}. Your dynamic payment QR code is active. Payments Made Easier.`;

    const sms: SmsMessage = {
      id: `sms_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: maskSensitiveValue(business.momoNumber, 4, 3),
      recipientName: business.ownerName,
      recipientType: 'merchant',
      senderId: this.senderId,
      message: text,
      status: 'DELIVERED',
      deliveredAt: new Date().toISOString(),
    };

    this.dispatchRealSms(business.momoNumber, text).catch((err) =>
      console.error('[SMS Gateway Dispatch Error]', err?.message || err)
    );
    return sms;
  }

  public createDeveloperRegistrationSms(developer: DeveloperAccount, phone?: string): SmsMessage {
    const targetPhone = phone || developer.phone || '0244001122';
    const text = `Hello ${developer.fullName}! Your EasyTranz Developer Account for "${developer.appName}" is activated. Your Test API Key (etz_test_...) has been provisioned. Start building at /docs.`;

    const sms: SmsMessage = {
      id: `sms_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: maskSensitiveValue(targetPhone, 4, 3),
      recipientName: developer.fullName,
      recipientType: 'developer',
      senderId: this.senderId,
      message: text,
      status: 'DELIVERED',
      deliveredAt: new Date().toISOString(),
    };

    this.dispatchRealSms(targetPhone, text).catch((err) =>
      console.error('[SMS Gateway Dispatch Error]', err?.message || err)
    );
    return sms;
  }

  public createPaymentReceiptSms(transaction: Transaction): SmsMessage | null {
    if (!transaction.customerPhone) return null;

    const amountGHS = (transaction.amount / 100).toFixed(2);
    const text = `EasyTranz: Payment of GH₵${amountGHS} to ${transaction.companyName} was SUCCESSFUL. Ref: ${transaction.reference}. Telco Channel: ${transaction.channel.toUpperCase()}.`;

    const sms: SmsMessage = {
      id: `sms_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: maskSensitiveValue(transaction.customerPhone, 4, 3),
      recipientName: transaction.customerName || 'Customer',
      recipientType: 'customer',
      senderId: this.senderId,
      message: text,
      status: 'DELIVERED',
      deliveredAt: new Date().toISOString(),
    };

    this.dispatchRealSms(transaction.customerPhone, text).catch((err) =>
      console.error('[SMS Gateway Dispatch Error]', err?.message || err)
    );
    return sms;
  }

  public sendSms(params: {
    recipientPhone: string;
    recipientName: string;
    recipientType: 'merchant' | 'developer' | 'customer';
    message: string;
    suppressContentLog?: boolean;
  }): SmsMessage {
    const sms: SmsMessage = {
      id: `sms_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: maskSensitiveValue(params.recipientPhone, 4, 3),
      recipientName: params.recipientName,
      recipientType: params.recipientType,
      senderId: this.senderId,
      message: params.suppressContentLog ? '[REDACTED SENSITIVE OTP MESSAGE]' : params.message,
      status: 'DELIVERED',
      deliveredAt: new Date().toISOString(),
    };

    this.dispatchRealSms(params.recipientPhone, params.message).catch((err) =>
      console.error('[SMS Gateway Dispatch Error]', err?.message || err)
    );
    return sms;
  }
}

export const smsGateway = new SmsGatewayService();
