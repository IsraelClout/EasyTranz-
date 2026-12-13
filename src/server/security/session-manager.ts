import crypto from 'crypto';

export interface UserSession {
  sessionId: string;
  userId: string;
  userType: 'merchant' | 'developer' | 'admin';
  deviceFingerprint: string;
  deviceName: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  mfaVerified: boolean;
  mfaMethod?: 'totp' | 'email_otp' | 'sms_otp' | 'backup_code';
}

export interface SecurityEvent {
  id: string;
  userId: string;
  userType: 'merchant' | 'developer' | 'admin';
  eventType: 'LOGIN_SUCCESS' | 'LOGIN_FAILED' | 'MFA_CHALLENGE' | 'MFA_VERIFIED' | 'PASSWORD_CHANGED' | 'SESSION_REVOKED' | 'SUSPICIOUS_LOGIN';
  ipAddress: string;
  userAgent: string;
  metadata?: Record<string, any>;
  timestamp: string;
}

class SessionAndSecurityManager {
  private sessions: Map<string, UserSession> = new Map();
  private securityEvents: SecurityEvent[] = [];
  private knownDevices: Map<string, Set<string>> = new Map(); // userId -> Set of device fingerprints

  /**
   * Create and register a secure session.
   */
  public createSession(params: {
    userId: string;
    userType: 'merchant' | 'developer' | 'admin';
    ipAddress: string;
    userAgent: string;
    mfaVerified?: boolean;
    mfaMethod?: 'totp' | 'email_otp' | 'sms_otp' | 'backup_code';
  }): UserSession {
    const sessionId = `etz_sess_${crypto.randomBytes(24).toString('hex')}`;
    const deviceFingerprint = crypto
      .createHash('sha256')
      .update(`${params.userAgent}:${params.ipAddress}`)
      .digest('hex')
      .slice(0, 16);

    const deviceName = this.parseDeviceName(params.userAgent);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24 hours absolute expiry

    const session: UserSession = {
      sessionId,
      userId: params.userId,
      userType: params.userType,
      deviceFingerprint,
      deviceName,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      createdAt: now.toISOString(),
      lastActivityAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      mfaVerified: params.mfaVerified || false,
      mfaMethod: params.mfaMethod,
    };

    this.sessions.set(sessionId, session);

    // Track known device
    if (!this.knownDevices.has(params.userId)) {
      this.knownDevices.set(params.userId, new Set());
    }
    const isNewDevice = !this.knownDevices.get(params.userId)!.has(deviceFingerprint);
    this.knownDevices.get(params.userId)!.add(deviceFingerprint);

    // Record login security event
    this.recordSecurityEvent({
      userId: params.userId,
      userType: params.userType,
      eventType: isNewDevice ? 'SUSPICIOUS_LOGIN' : 'LOGIN_SUCCESS',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { deviceName, isNewDevice, mfaVerified: session.mfaVerified },
    });

    return session;
  }

  /**
   * Validate and rotate session activity.
   */
  public validateSession(sessionId: string): UserSession | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    const now = Date.now();
    if (new Date(session.expiresAt).getTime() < now) {
      this.sessions.delete(sessionId);
      return null;
    }

    // Inactivity timeout: 2 hours of inactivity invalidates session
    const lastActive = new Date(session.lastActivityAt).getTime();
    if (now - lastActive > 2 * 60 * 60 * 1000) {
      this.sessions.delete(sessionId);
      return null;
    }

    // Update last activity
    session.lastActivityAt = new Date().toISOString();
    return session;
  }

  /**
   * Rotate session ID after privilege change (e.g. MFA verification or password change)
   */
  public rotateSession(oldSessionId: string): UserSession | null {
    const oldSession = this.sessions.get(oldSessionId);
    if (!oldSession) return null;

    this.sessions.delete(oldSessionId);
    const newSessionId = `etz_sess_${crypto.randomBytes(24).toString('hex')}`;
    const updatedSession: UserSession = {
      ...oldSession,
      sessionId: newSessionId,
      lastActivityAt: new Date().toISOString(),
    };

    this.sessions.set(newSessionId, updatedSession);
    return updatedSession;
  }

  /**
   * Revoke specific session.
   */
  public revokeSession(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (session) {
      this.recordSecurityEvent({
        userId: session.userId,
        userType: session.userType,
        eventType: 'SESSION_REVOKED',
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
        metadata: { revokedSessionId: sessionId },
      });
      return this.sessions.delete(sessionId);
    }
    return false;
  }

  /**
   * Revoke all sessions for a user (logout from all devices).
   */
  public revokeAllUserSessions(userId: string): number {
    let count = 0;
    for (const [sId, sess] of this.sessions.entries()) {
      if (sess.userId === userId) {
        this.sessions.delete(sId);
        count++;
      }
    }
    return count;
  }

  /**
   * List active sessions for an account.
   */
  public getUserSessions(userId: string): UserSession[] {
    const active: UserSession[] = [];
    const now = Date.now();
    for (const s of this.sessions.values()) {
      if (s.userId === userId && new Date(s.expiresAt).getTime() > now) {
        active.push(s);
      }
    }
    return active;
  }

  public recordSecurityEvent(event: Omit<SecurityEvent, 'id' | 'timestamp'>): void {
    const entry: SecurityEvent = {
      id: `sec_evt_${crypto.randomBytes(12).toString('hex')}`,
      ...event,
      timestamp: new Date().toISOString(),
    };
    this.securityEvents.unshift(entry);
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
    if (!ua) return 'Unknown Device';
    if (ua.includes('iPhone')) return 'Apple iPhone (Safari)';
    if (ua.includes('Android')) return 'Android Mobile (Chrome)';
    if (ua.includes('Macintosh')) return 'MacBook (macOS)';
    if (ua.includes('Windows')) return 'Windows Workstation';
    if (ua.includes('Linux')) return 'Linux Desktop';
    return 'Web Browser Terminal';
  }
}

export const sessionManager = new SessionAndSecurityManager();
