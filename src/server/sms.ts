import crypto from 'crypto';
import { Business, DeveloperAccount, Transaction, SmsMessage } from '../types/index.ts';

export class SmsGatewayService {
  private senderId = 'EasyTranz';

  /**
   * Dispatches an SMS confirmation to the merchant upon successful registration
   */
  public createMerchantRegistrationSms(business: Business): SmsMessage {
    const text = `Welcome to EasyTranz! Your business "${business.companyName}" is successfully registered. Your unique Business ID is ${business.businessId}. Your dynamic payment QR code is active. Payments Made Easier.`;

    const sms: SmsMessage = {
      id: `sms_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: business.momoNumber,
      recipientName: business.ownerName,
      recipientType: 'merchant',
      senderId: this.senderId,
      message: text,
      status: 'DELIVERED',
      deliveredAt: new Date().toISOString(),
    };

    console.log(`[TELCO SMS GATEWAY] Sent to ${sms.recipientPhone} via ${business.network} SMS: "${sms.message}"`);
    return sms;
  }

  /**
   * Dispatches an SMS confirmation to the developer upon account creation
   */
  public createDeveloperRegistrationSms(developer: DeveloperAccount, phone?: string): SmsMessage {
    const targetPhone = phone || developer.phone || '0244001122';
    const text = `Hello ${developer.fullName}! Your EasyTranz Developer Account for "${developer.appName}" is activated. Your Test API Key (etz_test_...) has been provisioned. Start building at /docs.`;

    const sms: SmsMessage = {
      id: `sms_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: targetPhone,
      recipientName: developer.fullName,
      recipientType: 'developer',
      senderId: this.senderId,
      message: text,
      status: 'DELIVERED',
      deliveredAt: new Date().toISOString(),
    };

    console.log(`[TELCO SMS GATEWAY] Sent to ${sms.recipientPhone} (Developer SMS): "${sms.message}"`);
    return sms;
  }

  /**
   * Dispatches an SMS receipt to the customer
   */
  public createPaymentReceiptSms(transaction: Transaction): SmsMessage | null {
    if (!transaction.customerPhone) return null;

    const amountGHS = (transaction.amount / 100).toFixed(2);
    const text = `EasyTranz: Payment of GH₵${amountGHS} to ${transaction.companyName} was SUCCESSFUL. Ref: ${transaction.reference}. Telco Channel: ${transaction.channel.toUpperCase()}.`;

    const sms: SmsMessage = {
      id: `sms_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: transaction.customerPhone,
      recipientName: transaction.customerName || 'Customer',
      recipientType: 'customer',
      senderId: this.senderId,
      message: text,
      status: 'DELIVERED',
      deliveredAt: new Date().toISOString(),
    };

    console.log(`[TELCO SMS GATEWAY] Receipt sent to ${sms.recipientPhone}: "${sms.message}"`);
    return sms;
  }

  /**
   * Generic SMS sender for OTPs and critical alerts
   */
  public sendSms(params: {
    recipientPhone: string;
    recipientName: string;
    recipientType: 'merchant' | 'developer' | 'customer';
    message: string;
  }): SmsMessage {
    const sms: SmsMessage = {
      id: `sms_${crypto.randomBytes(8).toString('hex')}`,
      recipientPhone: params.recipientPhone,
      recipientName: params.recipientName,
      recipientType: params.recipientType,
      senderId: this.senderId,
      message: params.message,
      status: 'DELIVERED',
      deliveredAt: new Date().toISOString(),
    };

    console.log(`[TELCO SMS GATEWAY] Sent to ${sms.recipientPhone} (${params.recipientType}): "${sms.message}"`);
    return sms;
  }
}

export const smsGateway = new SmsGatewayService();
