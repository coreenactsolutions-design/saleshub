import { NextFunction, Request, Response } from 'express';

export interface RateLimitOptions {
  /** Bucket name — separate counters per bucket. */
  name: string;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Maximum requests allowed per key inside the window. */
  max: number;
  /** Optional key builder (defaults to client IP). */
  keyFn?: (req: Request) => string;
  /** Optional message shown to the client when the limit is hit. */
  message?: string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const store = new Map<string, Bucket>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of store) {
    if (bucket.resetAt <= now) store.delete(key);
  }
}

/**
 * Small in-memory fixed-window rate limiter.
 *
 * Used on unauthenticated auth endpoints (login, MFA, password reset, signup) to slow down
 * credential stuffing / brute-force attempts. Counters are per process — a multi-instance
 * deployment should front these endpoints with a shared limiter (e.g. at the edge).
 */
export function rateLimit(opts: RateLimitOptions) {
  const keyFn = opts.keyFn ?? ((req: Request) => req.ip ?? 'unknown');
  return (req: Request, res: Response, next: NextFunction) => {
    // Tests hit auth endpoints dozens of times from 127.0.0.1; they opt in explicitly.
    if (process.env.RATE_LIMIT_DISABLED === '1') return next();
    if (process.env.NODE_ENV === 'test' && process.env.RATE_LIMIT_TEST !== '1') return next();

    const now = Date.now();
    sweep(now);
    const key = `${opts.name}:${keyFn(req)}`;
    let bucket = store.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      store.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > opts.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: {
          code: 'rate_limited',
          message: opts.message ?? 'Too many requests. Please wait a moment and try again.',
        },
      });
    }
    next();
  };
}

/** Test helper: clear all counters. */
export function resetRateLimitStore() {
  store.clear();
}
