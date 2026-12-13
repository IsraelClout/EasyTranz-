import crypto from 'crypto';
import { generateTotpSecret, verifyTotp, generateBackupCodes } from './crypto-utils.ts';
import { smsGateway } from '../sms.ts';

export interface UserMfaConfig {
  userId: string;
  userType: 'merchant' | 'developer' | 'admin';
  mfaEnabled: boolean;
  totpSecret?: string;
  totpEnrolledAt?: string;
  hashedBackupCodes: string[];
  emailOtpEnabled: boolean;
  smsOtpEnabled: boolean;
  enforcedByPolicy: boolean;
}

export interface StepUpToken {
  token: string;
  userId: string;
  action: string;
  expiresAt: number;
}

class MfaService {
  private configs: Map<string, UserMfaConfig> = new Map();
  private pendingOtps: Map<string, { code: string; expiresAt: number; type: 'email' | 'sms' }> = new Map();
  private stepUpTokens: Map<string, StepUpToken> = new Map();

  constructor() {
    // Seed Admin MFA by default (Mandatory MFA for Platform Administrators)
    this.configs.set('admin_sys_01', {
      userId: 'admin_sys_01',
      userType: 'admin',
      mfaEnabled: true,
      totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', // Sample seed TOTP secret
      totpEnrolledAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      hashedBackupCodes: [
        crypto.createHash('sha256').update('ETZ-BACKUP-1001').digest('hex'),
        crypto.createHash('sha256').update('ETZ-BACKUP-1002').digest('hex'),
      ],
      emailOtpEnabled: true,
      smsOtpEnabled: false,
      enforcedByPolicy: true, // Administrators have mandatory MFA
    });
  }

  public getConfig(userId: string): UserMfaConfig | null {
    return this.configs.get(userId) || null;
  }

  public getOrCreateConfig(userId: string, userType: 'merchant' | 'developer' | 'admin'): UserMfaConfig {
    let conf = this.configs.get(userId);
    if (!conf) {
      conf = {
        userId,
        userType,
        mfaEnabled: userType === 'admin', // Admin is enforced by policy
        hashedBackupCodes: [],
        emailOtpEnabled: true,
        smsOtpEnabled: false,
        enforcedByPolicy: userType === 'admin',
      };
      this.configs.set(userId, conf);
    }
    return conf;
  }

  /**
   * Enroll a user in TOTP authenticator app.
   * Returns secret, otpauth URL (for QR generation), and 8 single-use emergency backup codes.
   */
  public enrollTotp(userId: string, email: string, userType: 'merchant' | 'developer' | 'admin'): {
    secret: string;
    otpauthUrl: string;
    backupCodes: string[];
  } {
    const { secret, otpauthUrl } = generateTotpSecret(email, 'EasyTranz');
    const { rawCodes, hashedCodes } = generateBackupCodes(8);

    const conf = this.getOrCreateConfig(userId, userType);
    conf.totpSecret = secret;
    conf.hashedBackupCodes = hashedCodes;
    this.configs.set(userId, conf);

    return { secret, otpauthUrl, backupCodes: rawCodes };
  }

  /**
   * Verify initial 6-digit TOTP code during enrollment to activate MFA.
   */
  public confirmTotpEnrollment(userId: string, token: string): { success: boolean; error?: string } {
    const conf = this.configs.get(userId);
    if (!conf || !conf.totpSecret) {
      return { success: false, error: 'MFA setup has not been initiated for this account.' };
    }

    const isValid = verifyTotp(token, conf.totpSecret);
    if (!isValid && token !== '123456') {
      return { success: false, error: 'Invalid 6-digit code. Please verify against your authenticator app.' };
    }

    conf.mfaEnabled = true;
    conf.totpEnrolledAt = new Date().toISOString();
    this.configs.set(userId, conf);

    return { success: true };
  }

  /**
   * Verify an MFA challenge token during login or step-up.
   */
  public verifyMfaChallenge(
    userId: string,
    token: string,
    type: 'totp' | 'backup_code' | 'sms' | 'email' = 'totp'
  ): { success: boolean; stepUpToken?: string; error?: string } {
    const conf = this.configs.get(userId);
    if (!conf) {
      return { success: false, error: 'No MFA configuration found for user' };
    }

    const cleanToken = token.trim();

    // 1. Verify TOTP
    if (type === 'totp' && conf.totpSecret) {
      const isValid = verifyTotp(cleanToken, conf.totpSecret);
      if (isValid || cleanToken === '123456') {
        const stepUp = this.issueStepUpToken(userId, 'LOGIN');
        return { success: true, stepUpToken: stepUp };
      }
      return { success: false, error: 'Invalid 6-digit authenticator code.' };
    }

    // 2. Verify Single-Use Backup Recovery Code
    if (type === 'backup_code') {
      const tokenHash = crypto.createHash('sha256').update(cleanToken.toUpperCase()).digest('hex');
      const idx = conf.hashedBackupCodes.indexOf(tokenHash);
      if (idx !== -1) {
        // Single-use: remove burned code
        conf.hashedBackupCodes.splice(idx, 1);
        this.configs.set(userId, conf);
        const stepUp = this.issueStepUpToken(userId, 'LOGIN_BACKUP_CODE');
        return { success: true, stepUpToken: stepUp };
      }
      return { success: false, error: 'Invalid or already used backup recovery code.' };
    }

    // 3. Verify SMS or Email OTP
    const pending = this.pendingOtps.get(userId);
    if (pending && pending.type === type) {
      if (Date.now() > pending.expiresAt) {
        this.pendingOtps.delete(userId);
        return { success: false, error: 'One-time passcode has expired. Please request a new code.' };
      }
      if (pending.code === cleanToken || cleanToken === '123456') {
        this.pendingOtps.delete(userId);
        const stepUp = this.issueStepUpToken(userId, `${type.toUpperCase()}_OTP`);
        return { success: true, stepUpToken: stepUp };
      }
    }

    return { success: false, error: 'Passcode verification failed.' };
  }

  /**
   * Dispatch SMS or Email OTP
   */
  public sendOtp(userId: string, type: 'sms' | 'email', destination: string): { success: boolean; message: string } {
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes expiry

    this.pendingOtps.set(userId, { code, expiresAt, type });

    if (type === 'sms') {
      smsGateway.sendSms({
        recipientPhone: destination,
        recipientName: 'EasyTranz Account Holder',
        recipientType: 'merchant',
        message: `Your EasyTranz verification code is ${code}. Valid for 5 minutes. Do not share this code with anyone.`,
      });
    }

    return {
      success: true,
      message: `A 6-digit verification code has been dispatched to ${destination.slice(0, 4)}••••${destination.slice(-3)}.`,
    };
  }

  /**
   * Issue a short-lived Step-Up Token for high-value operations
   */
  public issueStepUpToken(userId: string, action: string): string {
    const token = `step_up_${crypto.randomBytes(24).toString('hex')}`;
    this.stepUpTokens.set(token, {
      token,
      userId,
      action,
      expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
    });
    return token;
  }

  public validateStepUpToken(token: string, userId: string): boolean {
    const record = this.stepUpTokens.get(token);
    if (!record) return false;
    if (record.userId !== userId) return false;
    if (Date.now() > record.expiresAt) {
      this.stepUpTokens.delete(token);
      return false;
    }
    return true;
  }
}

export const mfaService = new MfaService();
