import crypto from 'crypto';
import { dbRepository } from '../../db/repository.ts';

export type DualAuthActionType =
  | 'SETTLEMENT_OVER_THRESHOLD'
  | 'PLATFORM_FEE_CHANGE'
  | 'GLOBAL_PAYMENT_PAUSE'
  | 'EMERGENCY_MERCHANT_FREEZE'
  | 'KYC_MANUAL_OVERRIDE';

export interface PendingAuthorizationRequest {
  id: string;
  actionType: DualAuthActionType;
  title: string;
  description: string;
  initiatorId: string;
  initiatorName: string;
  initiatorEmail: string;
  payload: Record<string, any>;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  approverId?: string;
  approverName?: string;
  rejectionReason?: string;
  createdAt: string;
  resolvedAt?: string;
  expiresAt: string;
}

class DualAuthorizationManager {
  private requests: Map<string, PendingAuthorizationRequest> = new Map();

  constructor() {
    if (process.env.NODE_ENV !== 'production') {
      const sampleId = 'auth_req_seed_01';
      this.requests.set(sampleId, {
        id: sampleId,
        actionType: 'SETTLEMENT_OVER_THRESHOLD',
        title: 'Sandbox Review Request: High-Value Payout Verification',
        description: 'Sample dual-authorization review record for non-production environment.',
        initiatorId: 'admin_sys_01',
        initiatorName: 'Platform Administrator',
        initiatorEmail: 'admin@easytranz.internal',
        payload: {
          businessId: 'ETZ-GH-8F29K7X4',
          amount: 1850000,
          currency: 'GHS',
          destinationAccount: '0244••••56 (MTN MoMo)',
        },
        status: 'PENDING',
        createdAt: new Date(Date.now() - 2 * 3600000).toISOString(),
        expiresAt: new Date(Date.now() + 22 * 3600000).toISOString(),
      });
    }
  }

  public createRequest(params: {
    actionType: DualAuthActionType;
    title: string;
    description: string;
    initiatorId: string;
    initiatorName: string;
    initiatorEmail: string;
    payload: Record<string, any>;
  }): PendingAuthorizationRequest {
    const id = `auth_req_${crypto.randomBytes(12).toString('hex')}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const req: PendingAuthorizationRequest = {
      id,
      actionType: params.actionType,
      title: params.title,
      description: params.description,
      initiatorId: params.initiatorId,
      initiatorName: params.initiatorName,
      initiatorEmail: params.initiatorEmail,
      payload: params.payload,
      status: 'PENDING',
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };

    this.requests.set(id, req);
    dbRepository.queuePersistDualAuthRequest(req);
    return req;
  }

  public getPendingRequests(): PendingAuthorizationRequest[] {
    const now = Date.now();
    return Array.from(this.requests.values())
      .filter((r) => r.status === 'PENDING' && new Date(r.expiresAt).getTime() > now)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getAllRequests(): PendingAuthorizationRequest[] {
    return Array.from(this.requests.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  public approveRequest(params: {
    requestId: string;
    approverId: string;
    approverName: string;
  }): { success: boolean; request?: PendingAuthorizationRequest; error?: string } {
    const req = this.requests.get(params.requestId);
    if (!req) return { success: false, error: 'Request not found' };
    if (req.status !== 'PENDING') return { success: false, error: `Request already resolved: ${req.status}` };

    if (req.initiatorId === params.approverId) {
      return {
        success: false,
        error: 'Separation of duties violation: Initiator cannot approve their own high-risk request.',
      };
    }

    req.status = 'APPROVED';
    req.approverId = params.approverId;
    req.approverName = params.approverName;
    req.resolvedAt = new Date().toISOString();
    this.requests.set(req.id, req);
    dbRepository.queuePersistDualAuthRequest(req);

    return { success: true, request: req };
  }

  public rejectRequest(params: {
    requestId: string;
    approverId: string;
    approverName: string;
    reason: string;
  }): { success: boolean; request?: PendingAuthorizationRequest; error?: string } {
    const req = this.requests.get(params.requestId);
    if (!req) return { success: false, error: 'Request not found' };
    if (req.status !== 'PENDING') return { success: false, error: 'Request is no longer pending.' };

    req.status = 'REJECTED';
    req.approverId = params.approverId;
    req.approverName = params.approverName;
    req.rejectionReason = params.reason;
    req.resolvedAt = new Date().toISOString();
    this.requests.set(req.id, req);
    dbRepository.queuePersistDualAuthRequest(req);

    return { success: true, request: req };
  }

  public hydrateFromDb(rows: PendingAuthorizationRequest[]): void {
    if (!rows || rows.length === 0) return;
    if (process.env.NODE_ENV === 'production') {
      this.requests.clear();
    }
    for (const r of rows) {
      this.requests.set(r.id, r);
    }
  }
}

export const dualAuthManager = new DualAuthorizationManager();
