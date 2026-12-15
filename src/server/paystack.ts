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
    metadata?: Record<string, any>;
    customer: {
      email: string;
      phone?: string;
    };
  };
}

export interface PaystackTransferResponse {
  status: boolean;
  message: string;
  data?: {
    transfer_code: string;
    reference: string;
    status: string;
    recipient_code?: string;
  };
}

export interface PaystackRefundResponse {
  status: boolean;
  message: string;
  data?: {
    id: string | number;
    status: string;
    amount: number;
    currency: string;
  };
}

export class PaymentProviderGateway {
  private get secretKey(): string {
    return process.env.PAYSTACK_SECRET_KEY?.trim() || '';
  }

  private get publicKey(): string {
    return process.env.PAYSTACK_PUBLIC_KEY?.trim() || '';
  }

  private get webhookSecret(): string {
    return process.env.PAYSTACK_WEBHOOK_SECRET?.trim() || this.secretKey;
  }

  public isConfigured(): boolean {
    return Boolean(this.secretKey && this.secretKey.startsWith('sk_'));
  }

  public isLiveKeyConfigured(): boolean {
    return Boolean(this.secretKey && this.secretKey.startsWith('sk_live_'));
  }

  public getGatewayStatus() {
    return {
      isConfigured: this.isConfigured(),
      isLiveKeyConfigured: this.isLiveKeyConfigured(),
      hasSecretKey: Boolean(this.secretKey),
      hasPublicKey: Boolean(this.publicKey),
      hasWebhookSecret: Boolean(this.webhookSecret),
      transfersSupported: true,
      refundsSupported: true,
      provider: 'Paystack Payment Gateway (Ghana MoMo & Bank Cards)',
      supportedCurrencies: ['GHS', 'USD', 'NGN'],
      supportedChannels: ['mtn_momo', 'telecel_cash', 'at_money', 'card'],
      complianceLevel: 'PCI-DSS Level 1 / BoG Compliant',
    };
  }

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
            'Live payment gateway credentials (PAYSTACK_SECRET_KEY) are not configured. Use Test Sandbox Mode or configure live Paystack credentials.',
        };
      }
      if (process.env.NODE_ENV === 'production' && !this.isLiveKeyConfigured()) {
        return {
          status: false,
          message: 'Live production transactions require a live Paystack secret key (sk_live_).',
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
            amount: Math.round(params.amount),
            email: params.email,
            currency: params.currency || 'GHS',
            callback_url: params.callback_url,
            channels: params.channels || ['card', 'mobile_money'],
            metadata: params.metadata,
          }),
          signal: AbortSignal.timeout(10000),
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
        console.error('Paystack initialization network error:', error?.message || error);
        return {
          status: false,
          message: 'Unable to reach live payment gateway provider.',
        };
      }
    }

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
   * Authoritatively verifies a transaction reference against Paystack in live mode.
   * Never fabricates amounts or statuses for live transactions (F-01).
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
            signal: AbortSignal.timeout(10000),
          }
        );
        const data = (await response.json()) as PaystackVerifyResponse;
        return data;
      } catch (err: any) {
        console.error('Paystack verification network error:', err?.message || err);
        return {
          status: false,
          message: 'Payment gateway verification request failed.',
        };
      }
    }

    return {
      status: true,
      message: 'Sandbox transaction verified',
      data: {
        id: crypto.randomInt(100000, 999999),
        status: 'success',
        reference,
        amount: 0,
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

  public async createTransferRecipient(params: {
    name: string;
    accountNumber: string;
    type: 'momo' | 'bank';
    bankCode?: string;
    network?: 'MTN' | 'Telecel' | 'AT';
    currency?: string;
    environment?: 'test' | 'live';
  }): Promise<{ status: boolean; recipientCode?: string; message: string }> {
    const isLive = params.environment === 'live';
    if (!this.isConfigured()) {
      if (isLive) {
        return { status: false, message: 'Live transfer recipient requires PAYSTACK_SECRET_KEY configuration.' };
      }
      return {
        status: true,
        recipientCode: `RCP_SIM_${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        message: 'Sandbox transfer recipient created',
      };
    }

    const momoBankCode =
      params.network === 'Telecel' ? 'VOD' : params.network === 'AT' ? 'ATL' : 'MTN';

    try {
      const response = await fetch('https://api.paystack.co/transferrecipient', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: params.type === 'momo' ? 'mobile_money' : 'ghipss',
          name: params.name,
          account_number: params.accountNumber,
          bank_code: params.type === 'momo' ? momoBankCode : (params.bankCode || 'GH010100'),
          currency: params.currency || 'GHS',
        }),
        signal: AbortSignal.timeout(10000),
      });
      const json = (await response.json()) as any;
      if (!response.ok || !json.status) {
        return { status: false, message: json.message || 'Failed to create transfer recipient.' };
      }
      return {
        status: true,
        recipientCode: json.data?.recipient_code,
        message: json.message || 'Transfer recipient created',
      };
    } catch {
      return { status: false, message: 'Paystack recipient service unavailable.' };
    }
  }

  public async initiateTransfer(params: {
    amount: number; // pesewas
    reference: string;
    name: string;
    accountNumber: string;
    type: 'momo' | 'bank';
    network?: 'MTN' | 'Telecel' | 'AT';
    reason: string;
    environment?: 'test' | 'live';
  }): Promise<PaystackTransferResponse> {
    const isLive = params.environment === 'live';

    if (!this.isConfigured()) {
      if (isLive) {
        return {
          status: false,
          message: 'Live settlement transfers require PAYSTACK_SECRET_KEY configuration.',
        };
      }
      return {
        status: true,
        message: 'Sandbox settlement transfer queued',
        data: {
          transfer_code: `TRF_SIM_${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
          reference: params.reference,
          status: 'success',
        },
      };
    }

    const recipientRes = await this.createTransferRecipient({
      name: params.name,
      accountNumber: params.accountNumber,
      type: params.type,
      network: params.network,
      environment: params.environment,
    });

    if (!recipientRes.status || !recipientRes.recipientCode) {
      return { status: false, message: recipientRes.message };
    }

    try {
      const response = await fetch('https://api.paystack.co/transfer', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source: 'balance',
          amount: Math.round(params.amount),
          recipient: recipientRes.recipientCode,
          reference: params.reference,
          reason: params.reason,
          currency: 'GHS',
        }),
        signal: AbortSignal.timeout(10000),
      });
      const json = (await response.json()) as PaystackTransferResponse;
      if (!response.ok || !json.status) {
        return { status: false, message: json.message || 'Transfer rejected by payment provider.' };
      }
      return json;
    } catch {
      return { status: false, message: 'Paystack transfer service unavailable.' };
    }
  }

  public async initiateRefund(params: {
    transactionReference: string;
    amount: number; // pesewas
    currency?: string;
    reason?: string;
    environment?: 'test' | 'live';
  }): Promise<PaystackRefundResponse> {
    const isLive = params.environment === 'live';

    if (!this.isConfigured()) {
      if (isLive) {
        return {
          status: false,
          message: 'Live transaction refunds require PAYSTACK_SECRET_KEY configuration.',
        };
      }
      return {
        status: true,
        message: 'Sandbox refund processed',
        data: {
          id: `RFND_SIM_${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
          status: 'processed',
          amount: params.amount,
          currency: params.currency || 'GHS',
        },
      };
    }

    try {
      const response = await fetch('https://api.paystack.co/refund', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          transaction: params.transactionReference,
          amount: Math.round(params.amount),
          currency: params.currency || 'GHS',
          merchant_note: params.reason || 'EasyTranz merchant refund',
        }),
        signal: AbortSignal.timeout(10000),
      });
      const json = (await response.json()) as PaystackRefundResponse;
      if (!response.ok || !json.status) {
        return { status: false, message: json.message || 'Refund declined by payment provider.' };
      }
      return json;
    } catch {
      return { status: false, message: 'Paystack refund service unavailable.' };
    }
  }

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
    } catch {
      return false;
    }
  }
}

export const paymentGateway = new PaymentProviderGateway();
