import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getFirebaseTokenRevocationMs } from '../db/users.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

const FIREBASE_CHECK_REVOKED = process.env.FIREBASE_CHECK_REVOKED !== 'false';

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    let decoded: DecodedIdToken;
    try {
      // Enforce Firebase token revocation check when IAM permissions permit (F-17)
      decoded = await adminAuth.verifyIdToken(token, FIREBASE_CHECK_REVOKED);
    } catch (err: any) {
      const msg = String(err?.message || '');
      const code = String(err?.code || '');
      // Fallback ONLY when Cloud IAM lacks roles/firebaseauth.viewer on Starter Tier (PERMISSION_DENIED),
      // while ALWAYS verifying signature/expiry + local DB revocation timestamp below.
      if (
        FIREBASE_CHECK_REVOKED &&
        (code === 'auth/insufficient-permission' ||
          msg.includes('PERMISSION_DENIED') ||
          msg.includes('7 PERMISSION_DENIED'))
      ) {
        decoded = await adminAuth.verifyIdToken(token, false);
      } else {
        throw err;
      }
    }

    if (!decoded.uid) {
      res.status(401).json({ error: 'Unauthorized: Token missing subject UID' });
      return;
    }

    // F-05 / F-17: Require verified email for Google Workspace & identity endpoints
    if (!decoded.email || decoded.email_verified !== true) {
      res.status(403).json({ error: 'Forbidden: Verified email claim required' });
      return;
    }

    // Check PostgreSQL token revocation list (fail-closed if token was issued before revocation)
    try {
      const revokedAfterMs = await getFirebaseTokenRevocationMs(decoded.uid);
      if (revokedAfterMs !== null && decoded.auth_time * 1000 < revokedAfterMs) {
        res.status(401).json({ error: 'Unauthorized: Session token has been revoked' });
        return;
      }
    } catch (dbErr) {
      if (process.env.NODE_ENV === 'production') {
        console.error('Firebase revocation check failed against DB:', dbErr instanceof Error ? dbErr.message : dbErr);
        res.status(503).json({ error: 'Authentication service temporarily unavailable' });
        return;
      }
    }

    req.user = decoded;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error instanceof Error ? error.message : 'Invalid token');
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};
