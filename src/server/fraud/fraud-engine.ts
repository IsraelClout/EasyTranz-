import crypto from 'crypto';
import { dbRepository } from '../../db/repository.ts';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type CaseStatus = 'PENDING_REVIEW' | 'RELEASED_APPROVED' | 'REJECTED_BLOCKED';

export interface FraudCase {
  id: string;
  transactionReference: string;
  merchantId: string;
  amount: number;
  currency: string;
  riskScore: number;
  riskLevel: RiskLevel;
  reasons: string[];
  status: CaseStatus;
  reviewerId?: string;
  reviewerName?: string;
  reviewerNotes?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface RiskEvaluationResult {
  riskScore: number;
  riskLevel: RiskLevel;
  recommendation: 'APPROVE' | 'FLAG_MONITOR' | 'HOLD_FOR_REVIEW' | 'BLOCK_IMMEDIATELY';
  reasons: string[];
  requiresHumanReview: boolean;
  caseId?: string;
}

class AdvancedFraudDetectionEngine {
  private cases: Map<string, FraudCase> = new Map();
  private customerVelocity: Map<string, number[]> = new Map();
  private failedAttempts: Map<string, number[]> = new Map();

  constructor() {
    if (process.env.NODE_ENV !== 'production') {
      const sampleCaseId = 'CASE-2026-0042';
      this.cases.set(sampleCaseId, {
        id: sampleCaseId,
        transactionReference: 'ETX-2026-FLAGGED-01',
        merchantId: 'ETZ-GH-8F29K7X4',
        amount: 1450000,
        currency: 'GHS',
        riskScore: 78,
        riskLevel: 'HIGH',
        reasons: [
          'Transaction amount exceeds 30-day sandbox baseline (GH₵150.00)',
          '3 rapid payment attempts from new handset identifier within 90 seconds',
        ],
        status: 'PENDING_REVIEW',
        createdAt: new Date(Date.now() - 4 * 3600000).toISOString(),
      });
    }
  }

  public evaluateTransaction(params: {
    reference: string;
    merchantId: string;
    amount: number;
    currency: string;
    customerPhone?: string;
    customerEmail?: string;
    ipAddress?: string;
    merchantKycTier?: number;
    platformMaxLimitGHS?: number;
  }): RiskEvaluationResult {
    const reasons: string[] = [];
    let score = 5;
    const now = Date.now();

    const maxLimitPesewas = (params.platformMaxLimitGHS || 20000) * 100;
    const amount = Math.round(params.amount || 0);

    if (amount > maxLimitPesewas) {
      score = 95;
      reasons.push(`Amount exceeds platform single transaction limit (GH₵${(maxLimitPesewas / 100).toLocaleString()})`);
    }

    if (amount >= 500000) {
      score += 25;
      reasons.push('High-value transaction threshold reached (GH₵5,000+)');
    }

    const velocityKey = params.customerPhone || params.customerEmail || params.ipAddress || 'anonymous';
    const recentTimes = this.customerVelocity.get(velocityKey) || [];
    const windowTimes = recentTimes.filter((t) => now - t < 10 * 60 * 1000);
    windowTimes.push(now);
    this.customerVelocity.set(velocityKey, windowTimes);

    if (windowTimes.length > 3) {
      score += 30;
      reasons.push(`Rapid transaction velocity: ${windowTimes.length} payments initiated within 10 minutes`);
    }

    const recentFails = this.failedAttempts.get(velocityKey) || [];
    const windowFails = recentFails.filter((t) => now - t < 5 * 60 * 1000);
    if (windowFails.length >= 2) {
      score += 35;
      reasons.push(`Multiple recent failed attempts detected (${windowFails.length} in last 5 minutes)`);
    }

    const kycTier = params.merchantKycTier || 1;
    if (kycTier === 1 && amount > 200000) {
      const tierExcess = amount > 1000000 ? 35 : 20;
      score += tierExcess;
      reasons.push('Merchant is KYC Tier 1 (limit GH₵2,000.00/tx). Upgrade to Tier 2 required for higher limits');
    }

    score = Math.min(100, Math.max(0, score));
    let riskLevel: RiskLevel = 'LOW';
    let recommendation: RiskEvaluationResult['recommendation'] = 'APPROVE';
    let requiresHumanReview = false;

    if (score >= 85) {
      riskLevel = 'CRITICAL';
      recommendation = 'BLOCK_IMMEDIATELY';
      requiresHumanReview = true;
    } else if (score >= 60) {
      riskLevel = 'HIGH';
      recommendation = 'HOLD_FOR_REVIEW';
      requiresHumanReview = true;
    } else if (score >= 30) {
      riskLevel = 'MEDIUM';
      recommendation = 'FLAG_MONITOR';
    } else {
      riskLevel = 'LOW';
      recommendation = 'APPROVE';
    }

    let caseId: string | undefined;

    if (requiresHumanReview) {
      caseId = `CASE-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const fraudCase: FraudCase = {
        id: caseId,
        transactionReference: params.reference,
        merchantId: params.merchantId,
        amount,
        currency: params.currency,
        riskScore: score,
        riskLevel,
        reasons,
        status: 'PENDING_REVIEW',
        createdAt: new Date().toISOString(),
      };
      this.cases.set(caseId, fraudCase);
      dbRepository.queuePersistFraudCase(fraudCase);
    }

    return {
      riskScore: score,
      riskLevel,
      recommendation,
      reasons: reasons.length ? reasons : ['Normal behavioral and velocity indicators verified.'],
      requiresHumanReview,
      caseId,
    };
  }

  public recordFailedPayment(identifier: string): void {
    const list = this.failedAttempts.get(identifier) || [];
    list.push(Date.now());
    this.failedAttempts.set(identifier, list);
  }

  public getCases(): FraudCase[] {
    return Array.from(this.cases.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  public resolveCase(params: {
    caseId: string;
    reviewerId: string;
    reviewerName: string;
    decision: 'RELEASE' | 'REJECT';
    notes: string;
  }): { success: boolean; case?: FraudCase; error?: string } {
    const fraudCase = this.cases.get(params.caseId);
    if (!fraudCase) return { success: false, error: 'Case not found' };

    fraudCase.status = params.decision === 'RELEASE' ? 'RELEASED_APPROVED' : 'REJECTED_BLOCKED';
    fraudCase.reviewerId = params.reviewerId;
    fraudCase.reviewerName = params.reviewerName;
    fraudCase.reviewerNotes = params.notes;
    fraudCase.resolvedAt = new Date().toISOString();

    this.cases.set(fraudCase.id, fraudCase);
    dbRepository.queuePersistFraudCase(fraudCase);
    return { success: true, case: fraudCase };
  }

  public hydrateFromDb(cases: FraudCase[]): void {
    if (!cases || cases.length === 0) return;
    if (process.env.NODE_ENV === 'production') {
      this.cases.clear();
    }
    for (const c of cases) {
      this.cases.set(c.id, c);
    }
  }
}

export const fraudEngine = new AdvancedFraudDetectionEngine();
