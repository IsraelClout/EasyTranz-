import crypto from 'crypto';
import { AuthSession } from '../../types/index.ts';
import { dbRepository, PersistedSessionRecord } from '../../db/repository.ts';

export type UserRole = 'merchant' | 'developer' | 'admin';

export interface SecurityEvent {
  id: string;
  userId: string;
  eventType:
    | 'LOGIN_SUCCESS'
    | 'LOGIN_FAILED'
    | 'MFA_VERIFIED'
    | 'MFA_FAILED'
    | 'SESSION_CREATED'
    | 'SESSION_REVOKED'
    | 'ALL_SESSIONS_REVOKED'
    | 'PASSWORD_CHANGED'
    | 'API_KEY_CREATED'
    | 'API_KEY_REVOKED'
    | 'DUAL_AUTH_APPROVED'
    | 'ADMIN_CLAIMED';
  ipAddress: string;
  userAgent: string;
  details: string;
  timestamp: string;
}

interface InternalSessionRecord extends AuthSession {
  tokenHash: string;
}

const MAX_IDLE_MS = 30 * 60 * 1000;
const MAX_ABSOLUTE_MS = 8 * 60 * 60 * 1000;

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export class SessionManager {
  private sessions: Map<string, InternalSessionRecord> = new Map();
  private tokenHashToSessionId: Map<string, string> = new Map();
  private securityEvents: SecurityEvent[] = [];

  constructor() {
    setInterval(() => this.cleanupExpiredSessions(), 60 * 1000).unref();
  }

  public createSession(params: {
    userId: string;
    userType: UserRole;
    email: string;
    ipAddress: string;
    userAgent: string;
    mfaVerified?: boolean;
  }): { session: AuthSession; token: string } {
    const sessionId = `sess_${crypto.randomBytes(24).toString('hex')}`;
    const token = `etz_sess_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = hashSessionToken(token);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + MAX_ABSOLUTE_MS);

    const record: InternalSessionRecord = {
      sessionId,
      userId: params.userId,
      userType: params.userType,
      email: params.email,
      ipAddress: params.ipAddress || 'unknown',
      userAgent: params.userAgent || 'unknown',
      deviceName: this.parseDeviceName(params.userAgent || ''),
      mfaVerified: Boolean(params.mfaVerified),
      createdAt: now.toISOString(),
      lastActivityAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      revoked: false,
      tokenHash,
    };

    this.sessions.set(sessionId, record);
    this.tokenHashToSessionId.set(tokenHash, sessionId);
    dbRepository.queuePersistSession(record);

    this.logSecurityEvent({
      userId: params.userId,
      eventType: 'SESSION_CREATED',
      ipAddress: record.ipAddress,
      userAgent: record.userAgent,
      details: `Session created on ${record.deviceName}`,
    });

    return { session: this.toPublicSession(record), token };
  }

  private toPublicSession(record: InternalSessionRecord): AuthSession {
    const { tokenHash: _omit, ...pub } = record;
    return pub;
  }

  private evaluateRecord(session: InternalSessionRecord): AuthSession | null {
    if (session.revoked) return null;
    const now = Date.now();
    if (now > new Date(session.expiresAt).getTime()) {
      this.revokeSession(session.sessionId, 'Absolute timeout reached');
      return null;
    }

    const lastActive = new Date(session.lastActivityAt).getTime();
    if (now - lastActive > MAX_IDLE_MS) {
      this.revokeSession(session.sessionId, 'Inactivity timeout reached (30 mins)');
      return null;
    }

    const prevActivityMs = lastActive;
    session.lastActivityAt = new Date().toISOString();
    if (now - prevActivityMs > 60_000) {
      dbRepository.queuePersistSession(session);
    }
    return this.toPublicSession(session);
  }

  public validateSession(token: string): AuthSession | null {
    if (!token || !token.startsWith('etz_sess_')) return null;

    const tokenHash = hashSessionToken(token);
    const sessionId = this.tokenHashToSessionId.get(tokenHash);
    if (!sessionId) return null;

    const session = this.sessions.get(sessionId);
    if (!session) return null;
    return this.evaluateRecord(session);
  }

  /**
   * Authoritative multi-instance session validation that falls back to PostgreSQL on local cache miss (F-03, F-17)
   */
  public async validateSessionAsync(token: string): Promise<AuthSession | null> {
    if (!token || !token.startsWith('etz_sess_')) return null;

    const tokenHash = hashSessionToken(token);
    const cachedId = this.tokenHashToSessionId.get(tokenHash);
    if (cachedId) {
      const local = this.sessions.get(cachedId);
      if (local) {
        return this.evaluateRecord(local);
      }
    }

    const persisted = await dbRepository.getSessionByTokenHash(tokenHash);
    if (!persisted || persisted.revoked) return null;

    this.sessions.set(persisted.sessionId, persisted);
    this.tokenHashToSessionId.set(persisted.tokenHash, persisted.sessionId);
    return this.evaluateRecord(persisted);
  }

  public markMfaVerified(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.revoked) return false;
    session.mfaVerified = true;
    session.lastActivityAt = new Date().toISOString();
    dbRepository.queuePersistSession(session);
    this.logSecurityEvent({
      userId: session.userId,
      eventType: 'MFA_VERIFIED',
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      details: 'Session upgraded to MFA verified',
    });
    return true;
  }

  public revokeSession(sessionId: string, reason = 'Manual revocation'): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) {
      dbRepository.queueRevokeSessionById(sessionId);
      return false;
    }

    session.revoked = true;
    this.tokenHashToSessionId.delete(session.tokenHash);
    dbRepository.queuePersistSession(session);

    this.logSecurityEvent({
      userId: session.userId,
      eventType: 'SESSION_REVOKED',
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      details: `Session revoked: ${reason}`,
    });
    return true;
  }

  public revokeAllUserSessions(userId: string, exceptSessionId?: string): number {
    let count = 0;
    for (const [id, session] of this.sessions.entries()) {
      if (session.userId === userId && id !== exceptSessionId && !session.revoked) {
        session.revoked = true;
        this.tokenHashToSessionId.delete(session.tokenHash);
        count++;
      }
    }
    dbRepository.queueRevokeAllSessions(userId, exceptSessionId);

    if (count > 0) {
      this.logSecurityEvent({
        userId,
        eventType: 'ALL_SESSIONS_REVOKED',
        ipAddress: 'system',
        userAgent: 'system',
        details: `Revoked ${count} active sessions for user`,
      });
    }
    return count;
  }

  public getUserSessions(userId: string): AuthSession[] {
    const results: AuthSession[] = [];
    const now = Date.now();
    for (const session of this.sessions.values()) {
      if (session.userId === userId && !session.revoked && now <= new Date(session.expiresAt).getTime()) {
        results.push(this.toPublicSession(session));
      }
    }
    return results.sort((a, b) => new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime());
  }

  public logSecurityEvent(event: Omit<SecurityEvent, 'id' | 'timestamp'>): void {
    this.securityEvents.unshift({
      id: `sec_${crypto.randomBytes(8).toString('hex')}`,
      ...event,
      timestamp: new Date().toISOString(),
    });
    if (this.securityEvents.length > 500) {
      this.securityEvents.pop();
    }
  }

  public getSecurityEvents(userId?: string): SecurityEvent[] {
    if (userId) {
      return this.securityEvents.filter((e) => e.userId === userId);
    }
    return this.securityEvents;
  }

  private parseDeviceName(ua: string): string {
    if (/iPhone/i.test(ua)) return 'Apple iPhone (Safari Mobile)';
    if (/Android/i.test(ua)) return 'Android Handset';
    if (/Macintosh|Mac OS/i.test(ua)) return 'macOS Workstation';
    if (/Windows/i.test(ua)) return 'Windows PC';
    if (/Linux/i.test(ua)) return 'Linux Terminal';
    return 'API / Automated Client';
  }

  private cleanupExpiredSessions(): void {
    const now = Date.now();
    for (const [id, session] of this.sessions.entries()) {
      const expiresAt = new Date(session.expiresAt).getTime();
      const lastActive = new Date(session.lastActivityAt).getTime();
      if (session.revoked || now > expiresAt || now - lastActive > MAX_IDLE_MS) {
        this.sessions.delete(id);
        this.tokenHashToSessionId.delete(session.tokenHash);
      }
    }
  }

  public hydrateFromDb(persisted: PersistedSessionRecord[]): void {
    const now = Date.now();
    for (const rec of persisted) {
      const expiresAt = new Date(rec.expiresAt).getTime();
      const lastActive = new Date(rec.lastActivityAt).getTime();
      if (!rec.revoked && now <= expiresAt && now - lastActive <= MAX_IDLE_MS) {
        this.sessions.set(rec.sessionId, rec);
        this.tokenHashToSessionId.set(rec.tokenHash, rec.sessionId);
      }
    }
  }
}

export const sessionManager = new SessionManager();
