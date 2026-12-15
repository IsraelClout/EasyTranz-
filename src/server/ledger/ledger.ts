import crypto from 'crypto';
import { dbRepository } from '../../db/repository.ts';
import type { EnvironmentMode } from '../../types/index.ts';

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
  environment: EnvironmentMode;
  entryType: 'PAYMENT_COLLECTION' | 'SETTLEMENT_PAYOUT' | 'REFUND_REVERSAL' | 'FEE_ASSESSMENT';
  description: string;
  currency: 'GHS' | 'USD';
  lines: JournalLine[];
  postedAt: string;
  reversedByEntryId?: string;
  reversalOfEntryId?: string;
  hash: string;
  previousHash: string;
}

export interface TrialBalance {
  asOf: string;
  currency: string;
  environment?: EnvironmentMode | 'all';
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
    if (process.env.NODE_ENV !== 'production') {
      this.seedInitialTestLedger();
    }
  }

  private seedInitialTestLedger() {
    this.recordPaymentCollection({
      reference: 'ETX-2026-8A9F1B2C',
      merchantId: 'ETZ-GH-8F29K7X4',
      grossAmount: 15000,
      feeAmount: 225,
      currency: 'GHS',
      environment: 'test',
      description: 'Sandbox MTN Mobile Money payment at Accra Fresh Mart Ltd',
    });

    this.recordPaymentCollection({
      reference: 'ETX-2026-3C7D4E5F',
      merchantId: 'ETZ-GH-8F29K7X4',
      grossAmount: 8500,
      feeAmount: 128,
      currency: 'GHS',
      environment: 'test',
      description: 'Sandbox QR checkout payment at Accra Fresh Mart Ltd',
    });
  }

  public postJournalEntry(
    params: {
      reference: string;
      entryType: JournalEntry['entryType'];
      description: string;
      currency: 'GHS' | 'USD';
      environment?: EnvironmentMode;
      lines: Array<{
        accountCode: string;
        type: 'DEBIT' | 'CREDIT';
        amount: number;
        merchantId?: string;
      }>;
      reversalOfEntryId?: string;
    },
    options?: { skipQueuePersist?: boolean }
  ): JournalEntry {
    const {
      reference,
      entryType,
      description,
      currency,
      lines,
      reversalOfEntryId,
      environment = 'test',
    } = params;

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
      if (!Number.isFinite(integerAmount) || integerAmount <= 0) {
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

    if (sumDebits !== sumCredits) {
      throw new Error(
        `Unbalanced Journal Entry rejected! Total Debits (${sumDebits}) !== Total Credits (${sumCredits}) for ref ${reference}`
      );
    }

    const id = `JE-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const postedAt = new Date().toISOString();
    const previousHash = this.lastHash;

    const payloadToHash = `${id}:${environment}:${reference}:${sumDebits}:${postedAt}:${previousHash}`;
    const hash = crypto.createHash('sha256').update(payloadToHash).digest('hex');
    this.lastHash = hash;

    const entry: JournalEntry = {
      id,
      reference,
      environment,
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
    if (!options?.skipQueuePersist) {
      dbRepository.queuePersistLedgerEntry(entry);
    }
    return entry;
  }

  public recordPaymentCollection(
    params: {
      reference: string;
      merchantId: string;
      grossAmount: number;
      feeAmount: number;
      currency: 'GHS' | 'USD';
      environment?: EnvironmentMode;
      description: string;
    },
    options?: { skipQueuePersist?: boolean }
  ): JournalEntry {
    const netMerchant = params.grossAmount - params.feeAmount;
    const lines: Array<{
      accountCode: string;
      type: 'DEBIT' | 'CREDIT';
      amount: number;
      merchantId?: string;
    }> = [
      {
        accountCode: '1000',
        type: 'DEBIT',
        amount: params.grossAmount,
        merchantId: params.merchantId,
      },
      {
        accountCode: '2000',
        type: 'CREDIT',
        amount: netMerchant,
        merchantId: params.merchantId,
      },
    ];

    if (params.feeAmount > 0) {
      lines.push({
        accountCode: '3000',
        type: 'CREDIT',
        amount: params.feeAmount,
        merchantId: params.merchantId,
      });
    }

    return this.postJournalEntry(
      {
        reference: params.reference,
        environment: params.environment || 'test',
        entryType: 'PAYMENT_COLLECTION',
        description: params.description,
        currency: params.currency,
        lines,
      },
      options
    );
  }

  public recordSettlementPayout(
    params: {
      settlementReference: string;
      merchantId: string;
      amount: number;
      currency: 'GHS' | 'USD';
      environment?: EnvironmentMode;
      description: string;
    },
    options?: { skipQueuePersist?: boolean }
  ): JournalEntry {
    return this.postJournalEntry(
      {
        reference: params.settlementReference,
        environment: params.environment || 'live',
        entryType: 'SETTLEMENT_PAYOUT',
        description: params.description,
        currency: params.currency,
        lines: [
          {
            accountCode: '2000',
            type: 'DEBIT',
            amount: params.amount,
            merchantId: params.merchantId,
          },
          {
            accountCode: '1100',
            type: 'CREDIT',
            amount: params.amount,
            merchantId: params.merchantId,
          },
        ],
      },
      options
    );
  }

  public recordRefundReversal(
    params: {
      originalEntryId: string;
      refundReference: string;
      merchantId: string;
      grossAmount: number;
      feeAmount: number;
      currency: 'GHS' | 'USD';
      environment?: EnvironmentMode;
      reason: string;
    },
    options?: { skipQueuePersist?: boolean }
  ): JournalEntry {
    const originalEntry = this.journal.find(
      (e) => e.id === params.originalEntryId || e.reference === params.originalEntryId
    );
    const environment = params.environment || originalEntry?.environment || 'test';
    const netMerchant = params.grossAmount - params.feeAmount;

    const lines: Array<{
      accountCode: string;
      type: 'DEBIT' | 'CREDIT';
      amount: number;
      merchantId?: string;
    }> = [
      {
        accountCode: '2000',
        type: 'DEBIT',
        amount: netMerchant,
        merchantId: params.merchantId,
      },
    ];

    if (params.feeAmount > 0) {
      lines.push({
        accountCode: '3000',
        type: 'DEBIT',
        amount: params.feeAmount,
        merchantId: params.merchantId,
      });
    }

    lines.push({
      accountCode: '1000',
      type: 'CREDIT',
      amount: params.grossAmount,
      merchantId: params.merchantId,
    });

    const reversalEntry = this.postJournalEntry(
      {
        reference: params.refundReference,
        environment,
        entryType: 'REFUND_REVERSAL',
        description: `Reversal of ${params.originalEntryId}: ${params.reason}`,
        currency: params.currency,
        reversalOfEntryId: params.originalEntryId,
        lines,
      },
      options
    );

    if (originalEntry) {
      originalEntry.reversedByEntryId = reversalEntry.id;
      if (!options?.skipQueuePersist) {
        dbRepository.queuePersistLedgerEntry(originalEntry);
      }
    }

    return reversalEntry;
  }

  public getMerchantLedgerBalance(
    merchantId: string,
    environment: EnvironmentMode = 'live'
  ): {
    availableBalance: number;
    totalCredits: number;
    totalDebits: number;
  } {
    let credits = 0;
    let debits = 0;

    for (const entry of this.journal) {
      if ((entry.environment || 'test') !== environment) continue;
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

  public getTrialBalance(currency: 'GHS' | 'USD' = 'GHS', environment?: EnvironmentMode): TrialBalance {
    const accountTotals: Record<string, { debits: number; credits: number }> = {};

    for (const code of Object.keys(CHART_OF_ACCOUNTS)) {
      accountTotals[code] = { debits: 0, credits: 0 };
    }

    let grandTotalDebits = 0;
    let grandTotalCredits = 0;

    for (const entry of this.journal) {
      if (entry.currency !== currency) continue;
      if (environment && (entry.environment || 'test') !== environment) continue;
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
      environment: environment || 'all',
      totalDebits: grandTotalDebits,
      totalCredits: grandTotalCredits,
      isBalanced: grandTotalDebits === grandTotalCredits,
      accounts,
    };
  }

  public getJournalEntries(limit = 100, environment?: EnvironmentMode): JournalEntry[] {
    const filtered = environment
      ? this.journal.filter((e) => (e.environment || 'test') === environment)
      : this.journal;
    return filtered.slice(-limit).reverse();
  }

  public getAllEntries(): JournalEntry[] {
    return this.journal;
  }

  public hydrateFromDb(entries: JournalEntry[]): void {
    if (!entries || entries.length === 0) return;
    this.journal = entries.map((e) => ({
      ...e,
      environment: e.environment || 'test',
    }));
    this.lastHash = entries[entries.length - 1].hash || '0'.repeat(64);
  }
}

export const financialLedger = new DoubleEntryAccountingLedger();
