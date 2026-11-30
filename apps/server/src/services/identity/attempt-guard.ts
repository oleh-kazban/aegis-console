const FREE_FAILURES = 5;
const MAX_DELAY_MS = 30_000;

interface Entry {
  failures: number;
  lastFailureAt: number;
  blockedUntil: number;
}

export type AttemptCheck = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** In-memory failed sign-in counters (one process). A restart clears them. */
export class LoginAttemptGuard {
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(options: { now?: () => number; maxEntries?: number; ttlMs?: number } = {}) {
    this.now = options.now ?? Date.now;
    this.maxEntries = options.maxEntries ?? 10_000;
    this.ttlMs = options.ttlMs ?? 15 * 60_000;
  }

  get size(): number {
    return this.entries.size;
  }

  /** Read-only apart from dropping an expired entry: a refused check neither counts nor extends. */
  check(key: string): AttemptCheck {
    const now = this.now();
    const entry = this.live(key, now);
    if (entry && now < entry.blockedUntil) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000)),
      };
    }
    return { allowed: true };
  }

  recordFailure(key: string): void {
    const now = this.now();
    const failures = (this.live(key, now)?.failures ?? 0) + 1;
    // Delete then set keeps Map order equal to lastFailureAt order: the first key expires first.
    this.entries.delete(key);
    this.dropExpired(now);
    if (this.entries.size >= this.maxEntries) {
      this.evictOne();
    }
    this.entries.set(key, {
      failures,
      lastFailureAt: now,
      blockedUntil:
        failures >= FREE_FAILURES
          ? now + Math.min(MAX_DELAY_MS, 1000 * 2 ** (failures - FREE_FAILURES))
          : 0,
    });
  }

  recordSuccess(key: string): void {
    this.entries.delete(key);
  }

  private live(key: string, now: number): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry && now - entry.lastFailureAt >= this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  /** Unknown-name entries go first so a flood of made-up names cannot evict real accounts. */
  private evictOne(): void {
    for (const key of this.entries.keys()) {
      if (key.startsWith('l:')) {
        this.entries.delete(key);
        return;
      }
    }
    const oldest = this.entries.keys().next();
    if (!oldest.done) this.entries.delete(oldest.value);
  }

  private dropExpired(now: number): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.lastFailureAt < this.ttlMs) break;
      this.entries.delete(key);
    }
  }
}
