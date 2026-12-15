import crypto from 'crypto';

export interface PaystackInitResponse {
  status: boolean;
  message: string;
  data?: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

export interface PaystackVerifyResponse {
  status: boolean;
  message: string;
  data?: {
    id: number;
    status: 'success' | 'failed' | 'abandoned';
    reference: string;
    amount: number; // in pesewas / kobo
    currency: string;
    channel: string;
    gateway_response: string;
    paid_at: string;
    customer: {
      email: string;
      phone?: string;
    };
  };
}

export class PaymentProviderGateway {
  private secretKey: string;
  private publicKey: string;
  private webhookSecret: string;

  constructor() {
    this.secretKey = process.env.PAYSTACK_SECRET_KEY || '';
    this.publicKey = process.env.PAYSTACK_PUBLIC_KEY || '';
    this.webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET || this.secretKey;
  }

  public isConfigured(): boolean {
    return Boolean(this.secretKey && this.secretKey.startsWith('sk_'));
  }

  public getGatewayStatus() {
    return {
      isConfigured: this.isConfigured(),
      hasSecretKey: Boolean(this.secretKey),
      hasPublicKey: Boolean(this.publicKey),
      hasWebhookSecret: Boolean(this.webhookSecret),
      provider: 'Paystack Payment Gateway (Ghana MoMo & Bank Cards)',
      supportedCurrencies: ['GHS', 'USD', 'NGN'],
      supportedChannels: ['mtn_momo', 'telecel_cash', 'at_money', 'card'],
      complianceLevel: 'PCI-DSS Level 1 / BoG Compliant',
    };
  }

  /**
   * Initializes a transaction with Paystack for live real-money processing,
   * or produces a sandbox checkout session in test mode.
   */
  public async initializeTransaction(params: {
    reference: string;
    amount: number; // in pesewas
    email: string;
    currency?: string;
    callback_url?: string;
    channels?: string[];
    environment?: 'test' | 'live';
    metadata?: Record<string, any>;
  }): Promise<PaystackInitResponse> {
    const isLive = params.environment === 'live';

    if (isLive) {
      if (!this.isConfigured()) {
        return {
          status: false,
          message:
            'Live payment gateway credentials (PAYSTACK_SECRET_KEY) are not configured. Configure your live API keys in the server environment or use Test Sandbox Mode for simulation.',
        };
      }

      try {
        const response = await fetch('https://api.paystack.co/transaction/initialize', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            reference: params.reference,
            amount: params.amount,
            email: params.email,
            currency: params.currency || 'GHS',
            callback_url: params.callback_url,
            channels: params.channels || ['card', 'mobile_money'],
            metadata: params.metadata,
          }),
        });

        const data = (await response.json()) as PaystackInitResponse;
        if (!response.ok || !data.status) {
          return {
            status: false,
            message: data.message || 'Payment provider declined initialization.',
          };
        }
        return data;
      } catch (error: any) {
        console.error('Paystack initialization network error:', error);
        return {
          status: false,
          message: `Network error connecting to payment gateway: ${error.message}`,
        };
      }
    }

    // Sandbox Test Simulator
    const accessCode = `sim_acc_${crypto.randomBytes(8).toString('hex')}`;
    return {
      status: true,
      message: 'Sandbox authorization session initialized',
      data: {
        authorization_url: `/pay/simulator/${params.reference}`,
        access_code: accessCode,
        reference: params.reference,
      },
    };
  }

  /**
   * Authoritatively verifies a transaction reference against Paystack in live mode,
   * or against sandbox simulator state in test mode.
   * NEVER marks an unverified live payment successful.
   */
  public async verifyTransaction(
    reference: string,
    environment?: 'test' | 'live'
  ): Promise<PaystackVerifyResponse> {
    const isLive = environment === 'live';

    if (isLive) {
      if (!this.isConfigured()) {
        return {
          status: false,
          message: 'Cannot verify live payment: Live payment provider (Paystack) is not configured.',
        };
      }

      try {
        const response = await fetch(
          `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${this.secretKey}`,
            },
          }
        );
        const data = (await response.json()) as PaystackVerifyResponse;
        return data;
      } catch (err: any) {
        console.error('Paystack verification network error:', err);
        return {
          status: false,
          message: `Payment gateway verification failed: ${err.message}`,
        };
      }
    }

    // Deterministic test mode verification response (never invokes live clearing)
    return {
      status: true,
      message: 'Sandbox transaction verified',
      data: {
        id: crypto.randomInt(100000, 999999),
        status: 'success',
        reference,
        amount: 10000,
        currency: 'GHS',
        channel: 'mobile_money',
        gateway_response: 'Approved by Telco Network (Sandbox Test Approval)',
        paid_at: new Date().toISOString(),
        customer: {
          email: 'customer@easytranz.internal',
        },
      },
    };
  }

  /**
   * Validates Paystack Webhook HMAC SHA512 signature using constant-time comparison.
   * Fail-closed: rejects missing secrets or missing/malformed signatures in all environments.
   */
  public verifyWebhookSignature(payload: string | Buffer, signature: string | undefined): boolean {
    if (!this.webhookSecret || !signature || typeof signature !== 'string') {
      return false;
    }

    try {
      const payloadString = Buffer.isBuffer(payload) ? payload.toString('utf8') : payload;
      const expectedHash = crypto
        .createHmac('sha512', this.webhookSecret)
        .update(payloadString)
        .digest('hex');

      const expectedBuf = Buffer.from(expectedHash, 'utf8');
      const signatureBuf = Buffer.from(signature.trim().toLowerCase(), 'utf8');

      if (expectedBuf.length !== signatureBuf.length) {
        return false;
      }

      return crypto.timingSafeEqual(expectedBuf, signatureBuf);
    } catch (e) {
      console.error('Error validating webhook signature:', e);
      return false;
    }
  }
}

export const paymentGateway = new PaymentProviderGateway();

