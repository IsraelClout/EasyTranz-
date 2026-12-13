export interface RateLimitStatus {
  allowed: boolean;
  remaining: number;
  resetTimeMs: number;
  lockoutActive?: boolean;
  lockoutRemainingMs?: number;
  retryAfterSec?: number;
}

interface AttemptRecord {
  count: number;
  firstAttemptAt: number;
  lastAttemptAt: number;
  lockedUntil?: number;
}

class SecurityRateLimiter {
  // Key: identifier (e.g. `login:ip:1.2.3.4` or `login:acc:admin@easytranz.internal`)
  private attempts: Map<string, AttemptRecord> = new Map();

  /**
   * Check login rate limit and account lockout status.
   * Enforces 5 failed attempts -> 15-minute progressive lockout.
   */
  public checkLoginLimit(key: string, maxAttempts = 5, windowMs = 15 * 60 * 1000, lockoutMs = 15 * 60 * 1000): RateLimitStatus {
    const now = Date.now();
    const record = this.attempts.get(key);

    if (!record) {
      return { allowed: true, remaining: maxAttempts, resetTimeMs: now + windowMs };
    }

    // Check if currently locked out
    if (record.lockedUntil && record.lockedUntil > now) {
      const remainingMs = record.lockedUntil - now;
      return {
        allowed: false,
        remaining: 0,
        resetTimeMs: record.lockedUntil,
        lockoutActive: true,
        lockoutRemainingMs: remainingMs,
        retryAfterSec: Math.ceil(remainingMs / 1000),
      };
    }

    // Window expired: clear record
    if (now - record.firstAttemptAt > windowMs) {
      this.attempts.delete(key);
      return { allowed: true, remaining: maxAttempts, resetTimeMs: now + windowMs };
    }

    const remaining = Math.max(0, maxAttempts - record.count);
    return {
      allowed: record.count < maxAttempts,
      remaining,
      resetTimeMs: record.firstAttemptAt + windowMs,
    };
  }

  /**
   * Record a failed login attempt.
   */
  public recordFailedAttempt(key: string, maxAttempts = 5, windowMs = 15 * 60 * 1000, lockoutMs = 15 * 60 * 1000): RateLimitStatus {
    const now = Date.now();
    let record = this.attempts.get(key);

    if (!record || now - record.firstAttemptAt > windowMs) {
      record = { count: 1, firstAttemptAt: now, lastAttemptAt: now };
    } else {
      record.count += 1;
      record.lastAttemptAt = now;
    }

    if (record.count >= maxAttempts) {
      record.lockedUntil = now + lockoutMs;
    }

    this.attempts.set(key, record);

    return this.checkLoginLimit(key, maxAttempts, windowMs, lockoutMs);
  }

  /**
   * Clear attempts on successful authentication.
   */
  public clearAttempts(key: string): void {
    this.attempts.delete(key);
  }

  /**
   * General sliding-window API rate limiter
   */
  public checkApiLimit(apiKeyOrIp: string, maxRequests = 100, windowMs = 60 * 1000): RateLimitStatus {
    const now = Date.now();
    const key = `api:${apiKeyOrIp}`;
    let record = this.attempts.get(key);

    if (!record || now - record.firstAttemptAt > windowMs) {
      record = { count: 1, firstAttemptAt: now, lastAttemptAt: now };
      this.attempts.set(key, record);
      return { allowed: true, remaining: maxRequests - 1, resetTimeMs: now + windowMs };
    }

    record.count += 1;
    record.lastAttemptAt = now;
    this.attempts.set(key, record);

    const allowed = record.count <= maxRequests;
    return {
      allowed,
      remaining: Math.max(0, maxRequests - record.count),
      resetTimeMs: record.firstAttemptAt + windowMs,
      retryAfterSec: allowed ? 0 : Math.ceil((record.firstAttemptAt + windowMs - now) / 1000),
    };
  }

  /**
   * Periodically garbage-collect stale records
   */
  public pruneStaleRecords(): void {
    const now = Date.now();
    for (const [key, record] of this.attempts.entries()) {
      if (record.lockedUntil && record.lockedUntil > now) continue;
      if (now - record.lastAttemptAt > 60 * 60 * 1000) {
        this.attempts.delete(key);
      }
    }
  }
}

export const rateLimiter = new SecurityRateLimiter();
setInterval(() => rateLimiter.pruneStaleRecords(), 10 * 60 * 1000);
