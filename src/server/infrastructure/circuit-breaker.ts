export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerConfig {
  name: string;
  failureThreshold: number; // consecutive or ratio failures to trip
  recoveryTimeMs: number; // time to wait before trying half-open
  timeoutMs: number; // timeout for downstream call
  halfOpenMaxCalls: number; // successful trial calls to close circuit
}

export interface CircuitBreakerStats {
  name: string;
  state: CircuitState;
  failures: number;
  successes: number;
  totalCalls: number;
  lastStateChange: string;
  lastFailureReason?: string;
  isAvailable: boolean;
}

export class CircuitBreaker {
  public name: string;
  public state: CircuitState = 'CLOSED';
  private failureThreshold: number;
  private recoveryTimeMs: number;
  private timeoutMs: number;
  private halfOpenMaxCalls: number;

  private failureCount = 0;
  private successCount = 0;
  private totalCalls = 0;
  private lastStateChangeTime = Date.now();
  private lastFailureReason?: string;

  constructor(config: CircuitBreakerConfig) {
    this.name = config.name;
    this.failureThreshold = config.failureThreshold;
    this.recoveryTimeMs = config.recoveryTimeMs;
    this.timeoutMs = config.timeoutMs;
    this.halfOpenMaxCalls = config.halfOpenMaxCalls;
  }

  public async execute<T>(action: () => Promise<T>, fallback?: () => Promise<T>): Promise<T> {
    this.totalCalls++;
    const now = Date.now();

    // 1. Check if OPEN circuit should transition to HALF_OPEN
    if (this.state === 'OPEN') {
      if (now - this.lastStateChangeTime >= this.recoveryTimeMs) {
        this.transitionTo('HALF_OPEN');
      } else {
        if (fallback) {
          return await fallback();
        }
        throw new Error(`[CircuitBreaker: ${this.name}] Circuit is OPEN. Downstream dependency is temporarily unavailable.`);
      }
    }

    // 2. Execute with timeout
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error(`[CircuitBreaker: ${this.name}] Downstream call timed out after ${this.timeoutMs}ms`)), this.timeoutMs);
      });

      const result = await Promise.race([action(), timeoutPromise]);

      this.onSuccess();
      return result;
    } catch (err: any) {
      this.onFailure(err.message || 'Execution failed');
      if (fallback) {
        return await fallback();
      }
      throw err;
    }
  }

  private onSuccess() {
    this.successCount++;

    if (this.state === 'HALF_OPEN') {
      if (this.successCount >= this.halfOpenMaxCalls) {
        this.transitionTo('CLOSED');
        this.failureCount = 0;
      }
    } else if (this.state === 'CLOSED') {
      // In healthy state, decay failures
      this.failureCount = Math.max(0, this.failureCount - 1);
    }
  }

  private onFailure(reason: string) {
    this.failureCount++;
    this.lastFailureReason = reason;

    if (this.state === 'HALF_OPEN' || this.failureCount >= this.failureThreshold) {
      this.transitionTo('OPEN');
    }
  }

  private transitionTo(newState: CircuitState) {
    this.state = newState;
    this.lastStateChangeTime = Date.now();
    this.successCount = 0;
  }

  public forceState(newState: CircuitState) {
    this.transitionTo(newState);
    if (newState === 'CLOSED') this.failureCount = 0;
  }

  public getStats(): CircuitBreakerStats {
    return {
      name: this.name,
      state: this.state,
      failures: this.failureCount,
      successes: this.successCount,
      totalCalls: this.totalCalls,
      lastStateChange: new Date(this.lastStateChangeTime).toISOString(),
      lastFailureReason: this.lastFailureReason,
      isAvailable: this.state !== 'OPEN',
    };
  }
}

class CircuitBreakerRegistry {
  private breakers: Map<string, CircuitBreaker> = new Map();

  constructor() {
    // Seed core gateway circuit breakers
    this.register({
      name: 'MTN_MOMO_SWITCH',
      failureThreshold: 4,
      recoveryTimeMs: 15000,
      timeoutMs: 8000,
      halfOpenMaxCalls: 2,
    });

    this.register({
      name: 'TELECEL_CASH_SWITCH',
      failureThreshold: 4,
      recoveryTimeMs: 15000,
      timeoutMs: 8000,
      halfOpenMaxCalls: 2,
    });

    this.register({
      name: 'PAYSTACK_CARD_GATEWAY',
      failureThreshold: 5,
      recoveryTimeMs: 20000,
      timeoutMs: 10000,
      halfOpenMaxCalls: 3,
    });

    this.register({
      name: 'SMS_GATEWAY',
      failureThreshold: 5,
      recoveryTimeMs: 10000,
      timeoutMs: 5000,
      halfOpenMaxCalls: 2,
    });

    this.register({
      name: 'WHATSAPP_BUSINESS_API',
      failureThreshold: 5,
      recoveryTimeMs: 15000,
      timeoutMs: 6000,
      halfOpenMaxCalls: 2,
    });
  }

  public register(config: CircuitBreakerConfig): CircuitBreaker {
    const breaker = new CircuitBreaker(config);
    this.breakers.set(config.name, breaker);
    return breaker;
  }

  public get(name: string): CircuitBreaker | undefined {
    return this.breakers.get(name);
  }

  public getAllStats(): CircuitBreakerStats[] {
    return Array.from(this.breakers.values()).map((b) => b.getStats());
  }
}

export const circuitBreakers = new CircuitBreakerRegistry();
