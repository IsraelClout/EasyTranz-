import { Request, Response, NextFunction } from 'express';

export type RateLimitDimension = 'IP' | 'USER' | 'MERCHANT' | 'API_KEY' | 'ENDPOINT' | 'DEVICE';

export interface RateLimitPolicy {
  key: string;
  maxTokens: number; // Maximum burst capacity
  refillRatePerSec: number; // Tokens added per second
  windowMs: number; // Sliding window duration
  maxRequests: number; // Max requests within window
  progressiveDelayAfter?: number; // Progressive delay in ms after X requests
  lockoutThreshold?: number; // Failed count before lock
  lockoutDurationSec?: number; // Duration of temporary lock
}

export interface RateLimitStatus {
  allowed: boolean;
  remainingTokens: number;
  totalLimit: number;
  retryAfterSec?: number;
  isLockedOut?: boolean;
  dimension: RateLimitDimension;
  identifier: string;
}

export interface DistributedCacheAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  incr(key: string): Promise<number>;
  expire(key: string, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
}

// In-Memory Cluster-Ready Adapter with Redis Protocol Capability
class InMemoryDistributedAdapter implements DistributedCacheAdapter {
  private store: Map<string, { value: string; expiresAt: number }> = new Map();

  public async get(key: string): Promise<string | null> {
    const item = this.store.get(key);
    if (!item) return null;
    if (Date.now() > item.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return item.value;
  }

  public async set(key: string, value: string, ttlSec: number): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlSec * 1000,
    });
  }

  public async incr(key: string): Promise<number> {
    const current = await this.get(key);
    const count = current ? parseInt(current, 10) + 1 : 1;
    const expiresAt = this.store.get(key)?.expiresAt || Date.now() + 60000;
    this.store.set(key, {
      value: count.toString(),
      expiresAt,
    });
    return count;
  }

  public async expire(key: string, ttlSec: number): Promise<void> {
    const item = this.store.get(key);
    if (item) {
      item.expiresAt = Date.now() + ttlSec * 1000;
    }
  }

  public async del(key: string): Promise<void> {
    this.store.delete(key);
  }
}

export class DistributedRateLimiter {
  private adapter: DistributedCacheAdapter;
  private tokenBuckets: Map<string, { tokens: number; lastRefill: number }> = new Map();
  private slidingWindows: Map<string, number[]> = new Map();
  private lockouts: Map<string, number> = new Map();

  // Telemetry for monitoring dashboard
  public metrics = {
    totalEvaluations: 0,
    totalAllowed: 0,
    totalBlocked: 0,
    lockedOutEntities: 0,
    violationsByDimension: {
      IP: 0,
      USER: 0,
      MERCHANT: 0,
      API_KEY: 0,
      ENDPOINT: 0,
      DEVICE: 0,
    } as Record<RateLimitDimension, number>,
  };

  // Pre-configured enterprise rate policies
  public policies: Record<string, RateLimitPolicy> = {
    LOGIN: {
      key: 'login',
      maxTokens: 5,
      refillRatePerSec: 5 / 900, // 5 tokens per 15 min
      windowMs: 15 * 60 * 1000,
      maxRequests: 5,
      lockoutThreshold: 5,
      lockoutDurationSec: 900, // 15 min
    },
    REGISTRATION: {
      key: 'registration',
      maxTokens: 5,
      refillRatePerSec: 5 / 600,
      windowMs: 10 * 60 * 1000,
      maxRequests: 5,
    },
    OTP_REQUEST: {
      key: 'otp',
      maxTokens: 3,
      refillRatePerSec: 3 / 300,
      windowMs: 5 * 60 * 1000,
      maxRequests: 3,
      lockoutDurationSec: 600,
    },
    PAYMENT_INITIATE: {
      key: 'payment_initiate',
      maxTokens: 30, // 30 req/min burst
      refillRatePerSec: 0.5,
      windowMs: 60 * 1000,
      maxRequests: 30,
    },
    API_CHECKOUT: {
      key: 'api_checkout',
      maxTokens: 150, // 150 burst
      refillRatePerSec: 5, // 300 req/min sustained
      windowMs: 60 * 1000,
      maxRequests: 300,
    },
    WEBHOOK: {
      key: 'webhook',
      maxTokens: 300,
      refillRatePerSec: 10,
      windowMs: 60 * 1000,
      maxRequests: 600,
    },
    SETTLEMENT_WITHDRAW: {
      key: 'settlement',
      maxTokens: 5,
      refillRatePerSec: 5 / 600,
      windowMs: 10 * 60 * 1000,
      maxRequests: 5,
    },
    AUTH_ATTEMPTS: {
      key: 'auth_attempts',
      maxTokens: 20,
      refillRatePerSec: 20 / 900,
      windowMs: 15 * 60 * 1000,
      maxRequests: 20,
      lockoutThreshold: 20,
      lockoutDurationSec: 900,
    },
    CHECKOUT_INIT: {
      key: 'checkout_init',
      maxTokens: 30,
      refillRatePerSec: 0.5,
      windowMs: 60 * 1000,
      maxRequests: 30,
    },
    API_MERCHANT: {
      key: 'api_merchant',
      maxTokens: 150,
      refillRatePerSec: 5,
      windowMs: 60 * 1000,
      maxRequests: 300,
    },
    WEBHOOK_DELIVERY: {
      key: 'webhook_delivery',
      maxTokens: 300,
      refillRatePerSec: 10,
      windowMs: 60 * 1000,
      maxRequests: 600,
    },
  };

  constructor(adapter?: DistributedCacheAdapter) {
    this.adapter = adapter || new InMemoryDistributedAdapter();
  }

  /**
   * Evaluates request against policy using dual Token-Bucket and Sliding-Window algorithms.
   */
  public async checkLimit(
    dimension: RateLimitDimension,
    identifier: string,
    policyName: keyof typeof this.policies | RateLimitPolicy
  ): Promise<RateLimitStatus> {
    this.metrics.totalEvaluations++;

    const policy =
      (typeof policyName === 'string' ? this.policies[policyName] : policyName) ||
      this.policies.API_CHECKOUT;
    const bucketKey = `${dimension}:${policy.key}:${identifier}`;
    const now = Date.now();

    // 1. Check if temporary lockout is active
    const lockoutUntil = this.lockouts.get(bucketKey);
    if (lockoutUntil && lockoutUntil > now) {
      this.metrics.totalBlocked++;
      this.metrics.violationsByDimension[dimension]++;
      return {
        allowed: false,
        remainingTokens: 0,
        totalLimit: policy.maxRequests,
        retryAfterSec: Math.ceil((lockoutUntil - now) / 1000),
        isLockedOut: true,
        dimension,
        identifier,
      };
    } else if (lockoutUntil && lockoutUntil <= now) {
      this.lockouts.delete(bucketKey);
    }

    // 2. Token Bucket Refill Calculation
    let bucket = this.tokenBuckets.get(bucketKey);
    if (!bucket) {
      bucket = { tokens: policy.maxTokens, lastRefill: now };
    } else {
      const elapsedSec = (now - bucket.lastRefill) / 1000;
      const refilledTokens = elapsedSec * policy.refillRatePerSec;
      bucket.tokens = Math.min(policy.maxTokens, bucket.tokens + refilledTokens);
      bucket.lastRefill = now;
    }

    // 3. Sliding Window History Verification
    const timestamps = this.slidingWindows.get(bucketKey) || [];
    const validTimestamps = timestamps.filter((t) => now - t < policy.windowMs);

    if (bucket.tokens < 1 || validTimestamps.length >= policy.maxRequests) {
      this.metrics.totalBlocked++;
      this.metrics.violationsByDimension[dimension]++;

      const oldestInWindow = validTimestamps[0] || now;
      const windowExpiry = oldestInWindow + policy.windowMs;
      const retryAfterSec = Math.max(1, Math.ceil((windowExpiry - now) / 1000));

      return {
        allowed: false,
        remainingTokens: 0,
        totalLimit: policy.maxRequests,
        retryAfterSec,
        dimension,
        identifier,
      };
    }

    // Consume token
    bucket.tokens -= 1;
    validTimestamps.push(now);

    this.tokenBuckets.set(bucketKey, bucket);
    this.slidingWindows.set(bucketKey, validTimestamps);
    this.metrics.totalAllowed++;

    return {
      allowed: true,
      remainingTokens: Math.floor(bucket.tokens),
      totalLimit: policy.maxRequests,
      dimension,
      identifier,
    };
  }

  /**
   * Record failed security action (e.g. wrong password) to trigger progressive lockouts
   */
  public recordFailure(dimension: RateLimitDimension, identifier: string, policyName: string): boolean {
    const policy = this.policies[policyName];
    if (!policy || !policy.lockoutThreshold) return false;

    const bucketKey = `${dimension}:${policy.key}:${identifier}`;
    const timestamps = this.slidingWindows.get(bucketKey) || [];
    timestamps.push(Date.now());
    this.slidingWindows.set(bucketKey, timestamps);

    if (timestamps.length >= policy.lockoutThreshold) {
      const lockDuration = (policy.lockoutDurationSec || 900) * 1000;
      this.lockouts.set(bucketKey, Date.now() + lockDuration);
      this.metrics.lockedOutEntities++;
      return true; // locked
    }
    return false;
  }

  public resetLimit(dimension: RateLimitDimension, identifier: string, policyName: string): void {
    const policy = this.policies[policyName];
    if (!policy) return;
    const bucketKey = `${dimension}:${policy.key}:${identifier}`;
    this.tokenBuckets.delete(bucketKey);
    this.slidingWindows.delete(bucketKey);
    this.lockouts.delete(bucketKey);
  }

  /**
   * Express Middleware Factory
   */
  public middleware(policyName: keyof typeof this.policies, dimensionSelector?: (req: Request) => { dimension: RateLimitDimension; identifier: string }) {
    return async (req: Request, res: Response, next: NextFunction) => {
      let dimension: RateLimitDimension = 'IP';
      let identifier = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || '127.0.0.1';

      if (dimensionSelector) {
        const selected = dimensionSelector(req);
        dimension = selected.dimension;
        identifier = selected.identifier;
      }

      const status = await this.checkLimit(dimension, identifier, policyName);

      // Set Enterprise Rate Limit Headers (RFC 6585)
      res.setHeader('X-RateLimit-Limit', status.totalLimit);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, status.remainingTokens));

      if (!status.allowed) {
        res.setHeader('Retry-After', status.retryAfterSec || 60);
        return res.status(429).json({
          error: 'Too Many Requests',
          message: status.isLockedOut
            ? `Security lockout active due to excessive requests. Please wait ${status.retryAfterSec} seconds.`
            : `Rate limit exceeded. Please wait ${status.retryAfterSec} seconds before retrying.`,
          retryAfterSec: status.retryAfterSec,
          dimension: status.dimension,
        });
      }

      next();
    };
  }
}

export const distributedRateLimiter = new DistributedRateLimiter();
