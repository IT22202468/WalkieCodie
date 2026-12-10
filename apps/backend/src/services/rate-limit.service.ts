export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export interface SlidingWindowRateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  nowFn?: () => number;
}

/**
 * Simple in-memory per-key sliding-window rate limiter to protect `/tasks` creation
 * from runaway UI retries or abuse regardless of provider-side quotas.
 */
export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly nowFn: () => number;
  private readonly maxKeys: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options: SlidingWindowRateLimiterOptions & { maxKeys?: number }) {
    this.maxRequests = Math.max(1, options.maxRequests);
    this.windowMs = Math.max(1000, options.windowMs);
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.maxKeys = options.maxKeys ?? 2000;
  }

  private pruneExpired(cutoff: number): void {
    for (const [k, list] of this.buckets.entries()) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.buckets.delete(k);
      } else if (fresh.length !== list.length) {
        this.buckets.set(k, fresh);
      }
    }
    while (this.buckets.size > this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  consume(key: string): RateLimitCheckResult {
    const now = this.nowFn();
    const cutoff = now - this.windowMs;
    if (this.buckets.size > this.maxKeys) {
      this.pruneExpired(cutoff);
    }
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - now);
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      retryAfterSeconds: 0,
    };
  }
}
