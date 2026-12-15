import { Request, Response, NextFunction } from 'express';
import { getSharedRedisClient, isRedisConfigured } from '../infrastructure/redis-adapter.ts';

export type RateLimitDimension = 'IP' | 'USER' | 'MERCHANT' | 'API_KEY' | 'ENDPOINT' | 'DEVICE';

export interface RateLimitPolicy {
  key: string;
  maxTokens: number; // Maximum burst capacity
  refillRatePerSec: number; // Tokens added per second
  windowMs: number; // Sliding window duration
  maxRequests: number; // Max requests within window
  progressiveDelayAfter?: number;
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
      expiresAt: Date.now() + Math.max(1, ttlSec) * 1000,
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
      item.expiresAt = Date.now() + Math.max(1, ttlSec) * 1000;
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

  public policies: Record<string, RateLimitPolicy> = {
    LOGIN: {
      key: 'login',
      maxTokens: 5,
      refillRatePerSec: 5 / 900,
      windowMs: 15 * 60 * 1000,
      maxRequests: 5,
      lockoutThreshold: 5,
      lockoutDurationSec: 900,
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
      maxTokens: 30,
      refillRatePerSec: 0.5,
      windowMs: 60 * 1000,
      maxRequests: 30,
    },
    API_CHECKOUT: {
      key: 'api_checkout',
      maxTokens: 150,
      refillRatePerSec: 5,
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
    this.adapter = adapter || getSharedRedisClient() || new InMemoryDistributedAdapter();
  }

  public isDistributedBacked(): boolean {
    return isRedisConfigured();
  }

  /**
   * Evaluates request against policy using distributed Redis counters (when configured)
   * plus local token-bucket and sliding-window tracking.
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
    const bucketKey = `etz:rl:${dimension}:${policy.key}:${identifier}`;
    const lockKey = `etz:rl:lock:${dimension}:${policy.key}:${identifier}`;
    const now = Date.now();

    // 1. Check distributed & local lockout
    try {
      const distributedLock = await this.adapter.get(lockKey);
      if (distributedLock) {
        const lockUntilMs = Number(distributedLock);
        if (Number.isFinite(lockUntilMs) && lockUntilMs > now) {
          this.metrics.totalBlocked++;
          this.metrics.violationsByDimension[dimension]++;
          return {
            allowed: false,
            remainingTokens: 0,
            totalLimit: policy.maxRequests,
            retryAfterSec: Math.max(1, Math.ceil((lockUntilMs - now) / 1000)),
            isLockedOut: true,
            dimension,
            identifier,
          };
        }
      }
    } catch (err) {
      console.error('[RateLimiter] Distributed lock check failed:', (err as Error).message);
    }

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

    // 2. Shared distributed counter (synchronizes across all pods when REDIS_URL is configured)
    if (this.isDistributedBacked()) {
      try {
        const windowBucket = Math.floor(now / policy.windowMs);
        const distWindowKey = `${bucketKey}:w:${windowBucket}`;
        const count = await this.adapter.incr(distWindowKey);
        if (count === 1) {
          await this.adapter.expire(distWindowKey, Math.ceil(policy.windowMs / 1000) + 5);
        }
        if (count > policy.maxRequests) {
          this.metrics.totalBlocked++;
          this.metrics.violationsByDimension[dimension]++;
          const windowEnd = (windowBucket + 1) * policy.windowMs;
          const retryAfterSec = Math.max(1, Math.ceil((windowEnd - now) / 1000));
          return {
            allowed: false,
            remainingTokens: 0,
            totalLimit: policy.maxRequests,
            retryAfterSec,
            dimension,
            identifier,
          };
        }
        this.metrics.totalAllowed++;
        return {
          allowed: true,
          remainingTokens: Math.max(0, policy.maxRequests - count),
          totalLimit: policy.maxRequests,
          dimension,
          identifier,
        };
      } catch (err) {
        console.error('[RateLimiter] Redis window evaluation error, using local fallback:', (err as Error).message);
      }
    }

    // 3. Token Bucket Refill Calculation (local fallback / single-node mode)
    let bucket = this.tokenBuckets.get(bucketKey);
    if (!bucket) {
      bucket = { tokens: policy.maxTokens, lastRefill: now };
    } else {
      const elapsedSec = (now - bucket.lastRefill) / 1000;
      const refilledTokens = elapsedSec * policy.refillRatePerSec;
      bucket.tokens = Math.min(policy.maxTokens, bucket.tokens + refilledTokens);
      bucket.lastRefill = now;
    }

    // 4. Sliding Window History Verification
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

  public recordFailure(dimension: RateLimitDimension, identifier: string, policyName: string): boolean {
    const policy = this.policies[policyName];
    if (!policy || !policy.lockoutThreshold) return false;

    const bucketKey = `etz:rl:${dimension}:${policy.key}:${identifier}`;
    const lockKey = `etz:rl:lock:${dimension}:${policy.key}:${identifier}`;
    const now = Date.now();
    const timestamps = (this.slidingWindows.get(bucketKey) || []).filter((t) => now - t < policy.windowMs);
    timestamps.push(now);
    this.slidingWindows.set(bucketKey, timestamps);

    const lockDurationSec = policy.lockoutDurationSec || 900;
    if (timestamps.length >= policy.lockoutThreshold) {
      const lockUntil = now + lockDurationSec * 1000;
      this.lockouts.set(bucketKey, lockUntil);
      this.adapter.set(lockKey, String(lockUntil), lockDurationSec).catch(() => {});
      this.metrics.lockedOutEntities++;
      return true;
    }

    if (this.isDistributedBacked()) {
      const failKey = `${bucketKey}:fail`;
      this.adapter
        .incr(failKey)
        .then(async (cnt) => {
          if (cnt === 1) {
            await this.adapter.expire(failKey, Math.ceil(policy.windowMs / 1000));
          }
          if (cnt >= (policy.lockoutThreshold || 5)) {
            const lockUntil = Date.now() + lockDurationSec * 1000;
            this.lockouts.set(bucketKey, lockUntil);
            await this.adapter.set(lockKey, String(lockUntil), lockDurationSec);
          }
        })
        .catch(() => {});
    }

    return false;
  }

  public resetLimit(dimension: RateLimitDimension, identifier: string, policyName: string): void {
    const policy = this.policies[policyName];
    if (!policy) return;
    const bucketKey = `etz:rl:${dimension}:${policy.key}:${identifier}`;
    const lockKey = `etz:rl:lock:${dimension}:${policy.key}:${identifier}`;
    this.tokenBuckets.delete(bucketKey);
    this.slidingWindows.delete(bucketKey);
    this.lockouts.delete(bucketKey);
    this.adapter.del(lockKey).catch(() => {});
    this.adapter.del(`${bucketKey}:fail`).catch(() => {});
  }

  public middleware(
    policyName: keyof typeof this.policies,
    dimensionSelector?: (req: Request) => { dimension: RateLimitDimension; identifier: string }
  ) {
    return async (req: Request, res: Response, next: NextFunction) => {
      let dimension: RateLimitDimension = 'IP';
      let identifier = req.ip || req.socket.remoteAddress || '127.0.0.1';

      if (dimensionSelector) {
        const selected = dimensionSelector(req);
        dimension = selected.dimension;
        identifier = selected.identifier;
      }

      const status = await this.checkLimit(dimension, identifier, policyName);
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
