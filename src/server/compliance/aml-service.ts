import crypto from 'crypto';
import { encryptField } from '../security/crypto-utils.ts';
import { dbRepository } from '../../db/repository.ts';

export type KycTier = 1 | 2 | 3;
export type KycStatus = 'KYC_PENDING' | 'KYC_UNDER_REVIEW' | 'KYC_APPROVED' | 'KYC_REJECTED' | 'KYC_EXPIRED';

export interface KycRecord {
  id: string;
  merchantId: string;
  companyName: string;
  tier: KycTier;
  status: KycStatus;
  documentType: 'GHANA_CARD' | 'PASSPORT' | 'DRIVERS_LICENSE' | 'BUSINESS_CERTIFICATE';
  encryptedDocumentNumber: string; // Stored AES-256-GCM encrypted
  documentMasked: string;
  tinNumber?: string;
  dateOfBirth?: string;
  verifiedAt?: string;
  reviewedBy?: string;
  rejectionReason?: string;
  submittedAt: string;
  updatedAt: string;
}

export interface SuspiciousActivityReport {
  id: string;
  reference: string;
  merchantId: string;
  suspectName: string;
  amount: number;
  currency: string;
  category: 'STRUCTURING' | 'RAPID_MOVEMENT' | 'UNUSUAL_VOLUME' | 'SANCTION_MATCH' | 'HIGH_RISK_MERCHANT';
  narrative: string;
  status: 'FILED_INTERNAL' | 'ESCALATED_FIC' | 'DISMISSED';
  filedBy: string;
  filedAt: string;
}

const SAMPLE_SANCTIONS_WATCHLIST = [
  { name: 'VIKTOR BOUT', category: 'SANCTIONS', entity: 'OFAC SDN' },
  { name: 'SEMYON MOGILEVICH', category: 'WANTED_FUGITIVE', entity: 'INTERPOL' },
  { name: 'KODJO PEP TEST', category: 'PEP', entity: 'GHANA_GAZETTE_PEP' },
];

class AmlAndComplianceService {
  private kycRecords: Map<string, KycRecord> = new Map();
  private sarReports: SuspiciousActivityReport[] = [];

  constructor() {
    if (process.env.NODE_ENV !== 'production') {
      this.seedDevKycRecords();
    }
  }

  private seedDevKycRecords() {
    const docNum = 'GHA-724189302-4';
    this.kycRecords.set('ETZ-GH-8F29K7X4', {
      id: 'kyc_rec_01',
      merchantId: 'ETZ-GH-8F29K7X4',
      companyName: 'Accra Fresh Mart Ltd',
      tier: 3,
      status: 'KYC_APPROVED',
      documentType: 'GHANA_CARD',
      encryptedDocumentNumber: encryptField(docNum),
      documentMasked: 'GHA-••••••••2-4',
      tinNumber: 'C0012498765',
      verifiedAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      reviewedBy: 'Compliance Officer (Dev Seed)',
      submittedAt: new Date(Date.now() - 32 * 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    });

    this.sarReports.push({
      id: 'SAR-GH-2026-001',
      reference: 'ETX-2026-SUSPECT-09',
      merchantId: 'ETZ-GH-3W71L4V8',
      suspectName: 'Anonymous Telco Subscriber',
      amount: 4500000,
      currency: 'GHS',
      category: 'UNUSUAL_VOLUME',
      narrative: 'Sample AML threshold alert in non-production sandbox.',
      status: 'FILED_INTERNAL',
      filedBy: 'Automated AML Rule Engine',
      filedAt: new Date(Date.now() - 24 * 3600000).toISOString(),
    });
  }

  public getKycRecord(merchantId: string): KycRecord | undefined {
    return this.kycRecords.get(merchantId);
  }

  public getAllKycRecords(): KycRecord[] {
    return Array.from(this.kycRecords.values()).sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
  }

  public submitKycDocument(params: {
    merchantId: string;
    companyName: string;
    tier: KycTier;
    documentType: KycRecord['documentType'];
    documentNumber: string;
    tinNumber?: string;
  }): KycRecord {
    const masked =
      params.documentNumber.length > 4
        ? `${params.documentNumber.slice(0, 3)}••••${params.documentNumber.slice(-2)}`
        : '••••';

    const record: KycRecord = {
      id: `kyc_rec_${crypto.randomBytes(8).toString('hex')}`,
      merchantId: params.merchantId,
      companyName: params.companyName,
      tier: params.tier,
      status: 'KYC_UNDER_REVIEW',
      documentType: params.documentType,
      encryptedDocumentNumber: encryptField(params.documentNumber),
      documentMasked: masked,
      tinNumber: params.tinNumber,
      submittedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.kycRecords.set(params.merchantId, record);
    dbRepository.queuePersistKycRecord(record);
    return record;
  }

  public reviewKyc(params: {
    merchantId: string;
    decision: 'APPROVE' | 'REJECT';
    reviewerName: string;
    rejectionReason?: string;
  }): KycRecord | null {
    const record = this.kycRecords.get(params.merchantId);
    if (!record) return null;

    if (params.decision === 'APPROVE') {
      record.status = 'KYC_APPROVED';
      record.verifiedAt = new Date().toISOString();
      record.reviewedBy = params.reviewerName;
      record.rejectionReason = undefined;
    } else {
      record.status = 'KYC_REJECTED';
      record.rejectionReason = params.rejectionReason || 'Document verification failed automated validity checks.';
      record.reviewedBy = params.reviewerName;
    }

    record.updatedAt = new Date().toISOString();
    this.kycRecords.set(params.merchantId, record);
    dbRepository.queuePersistKycRecord(record);
    return record;
  }

  public screenWatchlist(name: string): {
    matched: boolean;
    entity?: string;
    category?: string;
    score: number;
  } {
    if (!name) return { matched: false, score: 0 };
    const cleanName = name.toUpperCase().trim();

    for (const item of SAMPLE_SANCTIONS_WATCHLIST) {
      if (cleanName === item.name || cleanName.includes(item.name)) {
        return {
          matched: true,
          entity: item.entity,
          category: item.category,
          score: 100,
        };
      }
    }

    return { matched: false, score: 0 };
  }

  public getSarReports(): SuspiciousActivityReport[] {
    return this.sarReports;
  }

  public fileSarReport(report: Omit<SuspiciousActivityReport, 'id' | 'filedAt'>): SuspiciousActivityReport {
    const entry: SuspiciousActivityReport = {
      id: `SAR-GH-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      ...report,
      filedAt: new Date().toISOString(),
    };
    this.sarReports.unshift(entry);
    return entry;
  }

  public hydrateFromDb(records: KycRecord[]): void {
    if (!records || records.length === 0) return;
    if (process.env.NODE_ENV === 'production') {
      this.kycRecords.clear();
    }
    for (const r of records) {
      this.kycRecords.set(r.merchantId, r);
    }
  }
}

export const amlService = new AmlAndComplianceService();
