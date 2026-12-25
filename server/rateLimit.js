/** Sliding window: at most `max` hits per `windowMs` for each key. Kept in memory. */
export class RateLimiter {
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map();
    this.sweeper = setInterval(() => this.sweep(), 60_000).unref();
  }

  recent(key, now) {
    return (this.hits.get(key) ?? []).filter((at) => now - at < this.windowMs);
  }

  /** Records a hit and returns 0, or returns the seconds to wait if over the limit. */
  hit(key, now = Date.now()) {
    const recent = this.recent(key, now);
    if (recent.length >= this.max) return Math.ceil((recent[0] + this.windowMs - now) / 1000);
    this.hits.set(key, [...recent, now]);
    return 0;
  }

  blocked(key, now = Date.now()) {
    return this.recent(key, now).length >= this.max;
  }

  sweep(now = Date.now()) {
    for (const key of this.hits.keys()) if (!this.recent(key, now).length) this.hits.delete(key);
  }
}
