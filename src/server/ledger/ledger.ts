import crypto from 'crypto';

export type AccountCategory = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

export interface LedgerAccount {
  code: string;
  name: string;
  category: AccountCategory;
  description: string;
}

export const CHART_OF_ACCOUNTS: Record<string, LedgerAccount> = {
  '1000': {
    code: '1000',
    name: 'ASSET_PAYMENT_CLEARING',
    category: 'ASSET',
    description: 'Funds authorized and in clearing pipeline from Telco/Card networks',
  },
  '1100': {
    code: '1100',
    name: 'ASSET_SETTLED_BANK_FUNDS',
    category: 'ASSET',
    description: 'Physical settled funds in commercial banking escrow accounts',
  },
  '2000': {
    code: '2000',
    name: 'LIABILITY_MERCHANT_WALLET',
    category: 'LIABILITY',
    description: 'Available balances payable to registered retail merchants',
  },
  '2100': {
    code: '2100',
    name: 'LIABILITY_PENDING_SETTLEMENTS',
    category: 'LIABILITY',
    description: 'Merchant payouts currently in transit via Mobile Money or ACH',
  },
  '3000': {
    code: '3000',
    name: 'REVENUE_GATEWAY_FEES',
    category: 'REVENUE',
    description: 'EasyTranz platform processing commission fee earnings',
  },
  '4000': {
    code: '4000',
    name: 'EXPENSE_TELCO_SWITCH_COST',
    category: 'EXPENSE',
    description: 'Interchange and switch fees paid to Ghana interbank switches and telcos',
  },
};

export interface JournalLine {
  id: string;
  accountCode: string;
  accountName: string;
  type: 'DEBIT' | 'CREDIT';
  amount: number; // in pesewas (integer)
  currency: 'GHS' | 'USD';
  merchantId?: string;
}

export interface JournalEntry {
  id: string;
  reference: string;
  entryType: 'PAYMENT_COLLECTION' | 'SETTLEMENT_PAYOUT' | 'REFUND_REVERSAL' | 'FEE_ASSESSMENT';
  description: string;
  currency: 'GHS' | 'USD';
  lines: JournalLine[];
  postedAt: string;
  reversedByEntryId?: string;
  reversalOfEntryId?: string;
  hash: string; // Chained cryptographic tamper-evident hash
  previousHash: string;
}

export interface TrialBalance {
  asOf: string;
  currency: string;
  totalDebits: number;
  totalCredits: number;
  isBalanced: boolean;
  accounts: Array<{
    code: string;
    name: string;
    category: AccountCategory;
    debitTotal: number;
    creditTotal: number;
    netBalance: number;
  }>;
}

class DoubleEntryAccountingLedger {
  private journal: JournalEntry[] = [];
  private lastHash: string = '0'.repeat(64);

  constructor() {
    this.seedInitialLedger();
  }

  private seedInitialLedger() {
    // Seed initial ledger journal entries for Accra Fresh Mart flagship merchant
    this.recordPaymentCollection({
      reference: 'ETX-2026-8A9F1B2C',
      merchantId: 'ETZ-GH-8F29K7X4',
      grossAmount: 15000, // GH₵150.00
      feeAmount: 225, // 1.5% = GH₵2.25
      currency: 'GHS',
      description: 'Customer payment via MTN Mobile Money at Accra Fresh Mart Ltd',
    });

    this.recordPaymentCollection({
      reference: 'ETX-2026-3C7D4E5F',
      merchantId: 'ETZ-GH-8F29K7X4',
      grossAmount: 8500, // GH₵85.00
      feeAmount: 128,
      currency: 'GHS',
      description: 'Customer QR checkout payment at Accra Fresh Mart Ltd',
    });
  }

  /**
   * Post a balanced journal entry to the immutable ledger.
   * Throws an error if sum(Debits) !== sum(Credits).
   */
  public postJournalEntry(params: {
    reference: string;
    entryType: JournalEntry['entryType'];
    description: string;
    currency: 'GHS' | 'USD';
    lines: Array<{
      accountCode: string;
      type: 'DEBIT' | 'CREDIT';
      amount: number;
      merchantId?: string;
    }>;
    reversalOfEntryId?: string;
  }): JournalEntry {
    const { reference, entryType, description, currency, lines, reversalOfEntryId } = params;

    if (!lines || lines.length < 2) {
      throw new Error('A double-entry journal entry must have at least two lines.');
    }

    let sumDebits = 0;
    let sumCredits = 0;

    const journalLines: JournalLine[] = lines.map((l) => {
      const account = CHART_OF_ACCOUNTS[l.accountCode];
      if (!account) {
        throw new Error(`Invalid account code: ${l.accountCode}`);
      }
      const integerAmount = Math.round(l.amount);
      if (integerAmount <= 0) {
        throw new Error(`Journal line amount must be positive integer: ${l.amount}`);
      }

      if (l.type === 'DEBIT') {
        sumDebits += integerAmount;
      } else {
        sumCredits += integerAmount;
      }

      return {
        id: `jl_${crypto.randomBytes(8).toString('hex')}`,
        accountCode: l.accountCode,
        accountName: account.name,
        type: l.type,
        amount: integerAmount,
        currency,
        merchantId: l.merchantId,
      };
    });

    // Enforce Core Accounting Equation Invariant: Sum(Debits) === Sum(Credits)
    if (sumDebits !== sumCredits) {
      throw new Error(
        `Unbalanced Journal Entry rejected! Total Debits (${sumDebits}) !== Total Credits (${sumCredits}) for ref ${reference}`
      );
    }

    const id = `JE-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const postedAt = new Date().toISOString();
    const previousHash = this.lastHash;

    // Cryptographic hash chaining ensures tamper-evidence
    const payloadToHash = `${id}:${reference}:${sumDebits}:${postedAt}:${previousHash}`;
    const hash = crypto.createHash('sha256').update(payloadToHash).digest('hex');
    this.lastHash = hash;

    const entry: JournalEntry = {
      id,
      reference,
      entryType,
      description,
      currency,
      lines: journalLines,
      postedAt,
      reversalOfEntryId,
      hash,
      previousHash,
    };

    this.journal.push(entry);
    return entry;
  }

  /**
   * Helper: Standard Payment Collection
   * Debit Asset (Clearing) [Gross]
   * Credit Liability (Merchant Payable) [Net]
   * Credit Revenue (Gateway Fees) [Fee]
   */
  public recordPaymentCollection(params: {
    reference: string;
    merchantId: string;
    grossAmount: number;
    feeAmount: number;
    currency: 'GHS' | 'USD';
    description: string;
  }): JournalEntry {
    const netMerchant = params.grossAmount - params.feeAmount;

    return this.postJournalEntry({
      reference: params.reference,
      entryType: 'PAYMENT_COLLECTION',
      description: params.description,
      currency: params.currency,
      lines: [
        {
          accountCode: '1000', // ASSET_PAYMENT_CLEARING
          type: 'DEBIT',
          amount: params.grossAmount,
          merchantId: params.merchantId,
        },
        {
          accountCode: '2000', // LIABILITY_MERCHANT_WALLET
          type: 'CREDIT',
          amount: netMerchant,
          merchantId: params.merchantId,
        },
        {
          accountCode: '3000', // REVENUE_GATEWAY_FEES
          type: 'CREDIT',
          amount: params.feeAmount,
          merchantId: params.merchantId,
        },
      ],
    });
  }

  /**
   * Helper: Settlement Payout to Merchant MoMo/Bank
   * Debit Liability (Merchant Payable) [Amount]
   * Credit Asset (Bank/Clearing Funds) [Amount]
   */
  public recordSettlementPayout(params: {
    settlementReference: string;
    merchantId: string;
    amount: number;
    currency: 'GHS' | 'USD';
    description: string;
  }): JournalEntry {
    return this.postJournalEntry({
      reference: params.settlementReference,
      entryType: 'SETTLEMENT_PAYOUT',
      description: params.description,
      currency: params.currency,
      lines: [
        {
          accountCode: '2000', // LIABILITY_MERCHANT_WALLET
          type: 'DEBIT',
          amount: params.amount,
          merchantId: params.merchantId,
        },
        {
          accountCode: '1100', // ASSET_SETTLED_BANK_FUNDS
          type: 'CREDIT',
          amount: params.amount,
          merchantId: params.merchantId,
        },
      ],
    });
  }

  /**
   * Helper: Transaction Refund Reversal
   * Rather than deleting historical transactions, posts an exact inverse reversing entry.
   */
  public recordRefundReversal(params: {
    originalEntryId: string;
    refundReference: string;
    merchantId: string;
    grossAmount: number;
    feeAmount: number;
    currency: 'GHS' | 'USD';
    reason: string;
  }): JournalEntry {
    const originalEntry = this.journal.find((e) => e.id === params.originalEntryId);
    const netMerchant = params.grossAmount - params.feeAmount;

    const reversalEntry = this.postJournalEntry({
      reference: params.refundReference,
      entryType: 'REFUND_REVERSAL',
      description: `Reversal of ${params.originalEntryId}: ${params.reason}`,
      currency: params.currency,
      reversalOfEntryId: params.originalEntryId,
      lines: [
        {
          accountCode: '2000', // LIABILITY_MERCHANT_WALLET
          type: 'DEBIT',
          amount: netMerchant,
          merchantId: params.merchantId,
        },
        {
          accountCode: '3000', // REVENUE_GATEWAY_FEES (reverse fee)
          type: 'DEBIT',
          amount: params.feeAmount,
          merchantId: params.merchantId,
        },
        {
          accountCode: '1000', // ASSET_PAYMENT_CLEARING
          type: 'CREDIT',
          amount: params.grossAmount,
          merchantId: params.merchantId,
        },
      ],
    });

    if (originalEntry) {
      originalEntry.reversedByEntryId = reversalEntry.id;
    }

    return reversalEntry;
  }

  /**
   * Calculate exact audited balance for a merchant by summing all posted ledger debits & credits.
   */
  public getMerchantLedgerBalance(merchantId: string): {
    availableBalance: number;
    totalCredits: number;
    totalDebits: number;
  } {
    let credits = 0;
    let debits = 0;

    for (const entry of this.journal) {
      for (const line of entry.lines) {
        if (line.accountCode === '2000' && line.merchantId === merchantId) {
          if (line.type === 'CREDIT') {
            credits += line.amount;
          } else if (line.type === 'DEBIT') {
            debits += line.amount;
          }
        }
      }
    }

    return {
      availableBalance: Math.max(0, credits - debits),
      totalCredits: credits,
      totalDebits: debits,
    };
  }

  /**
   * Generate live Trial Balance to verify system-wide financial integrity
   */
  public getTrialBalance(currency: 'GHS' | 'USD' = 'GHS'): TrialBalance {
    const accountTotals: Record<string, { debits: number; credits: number }> = {};

    for (const code of Object.keys(CHART_OF_ACCOUNTS)) {
      accountTotals[code] = { debits: 0, credits: 0 };
    }

    let grandTotalDebits = 0;
    let grandTotalCredits = 0;

    for (const entry of this.journal) {
      if (entry.currency !== currency) continue;
      for (const line of entry.lines) {
        if (!accountTotals[line.accountCode]) {
          accountTotals[line.accountCode] = { debits: 0, credits: 0 };
        }
        if (line.type === 'DEBIT') {
          accountTotals[line.accountCode].debits += line.amount;
          grandTotalDebits += line.amount;
        } else {
          accountTotals[line.accountCode].credits += line.amount;
          grandTotalCredits += line.amount;
        }
      }
    }

    const accounts = Object.keys(CHART_OF_ACCOUNTS).map((code) => {
      const meta = CHART_OF_ACCOUNTS[code];
      const { debits, credits } = accountTotals[code];
      const netBalance =
        meta.category === 'ASSET' || meta.category === 'EXPENSE'
          ? debits - credits
          : credits - debits;

      return {
        code,
        name: meta.name,
        category: meta.category,
        debitTotal: debits,
        creditTotal: credits,
        netBalance,
      };
    });

    return {
      asOf: new Date().toISOString(),
      currency,
      totalDebits: grandTotalDebits,
      totalCredits: grandTotalCredits,
      isBalanced: grandTotalDebits === grandTotalCredits,
      accounts,
    };
  }

  public getJournalEntries(limit = 100): JournalEntry[] {
    return this.journal.slice(-limit).reverse();
  }
}

export const financialLedger = new DoubleEntryAccountingLedger();
