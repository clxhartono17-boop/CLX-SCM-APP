/**
 * Rate limiter sederhana berbasis memori (fixed window).
 *
 * Catatan: pada deployment serverless (Vercel) state ini hanya berlaku per-instance sehingga
 * bersifat "best effort". Untuk proteksi penuh gunakan store terpusat (Redis/Upstash) atau
 * fitur firewall platform.
 */
export interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** Batas jumlah key yang disimpan agar memori tidak membengkak. */
  maxKeys?: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly options: RateLimitOptions) {}

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
    const maxKeys = this.options.maxKeys ?? 5000;
    while (this.buckets.size > maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }

  /** Mencatat satu percobaan dan mengembalikan apakah masih diizinkan. */
  hit(key: string, now = Date.now()): RateLimitResult {
    if (this.buckets.size > (this.options.maxKeys ?? 5000)) this.prune(now);

    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + this.options.windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;

    const allowed = bucket.count <= this.options.max;
    return {
      allowed,
      remaining: Math.max(0, this.options.max - bucket.count),
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  /** Menghapus counter (mis. setelah login sukses). */
  reset(key: string): void {
    this.buckets.delete(key);
  }
}
