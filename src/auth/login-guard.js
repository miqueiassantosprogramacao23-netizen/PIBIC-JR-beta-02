/**
 * Proteções em memória contra força bruta e reenvio abusivo de códigos.
 * Funciona bem em instância única (Render free / WEB_CONCURRENCY=1).
 */

export function createAttemptGuard({
  maxAttempts = 5,
  windowMs = 15 * 60 * 1000,
  blockMs = 15 * 60 * 1000,
  now = Date.now,
  maxEntries = 10000
} = {}) {
  const entries = new Map();

  function cleanup() {
    if (entries.size < maxEntries) return;
    const current = now();
    for (const [key, entry] of entries) {
      if ((entry.blockedUntil || 0) <= current && current - entry.firstAt > windowMs) {
        entries.delete(key);
      }
    }
    // Ainda muito cheio: descarta entradas mais antigas
    if (entries.size >= maxEntries) {
      const excess = entries.size - Math.floor(maxEntries * 0.8);
      let removed = 0;
      for (const key of entries.keys()) {
        entries.delete(key);
        if (++removed >= excess) break;
      }
    }
  }

  return {
    check(key) {
      const snapshot = now();
      const entry = entries.get(key);
      if (!entry) {
        return { allowed: true, remaining: maxAttempts, retryAfterMs: 0 };
      }
      if (entry.blockedUntil && snapshot < entry.blockedUntil) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterMs: entry.blockedUntil - snapshot
        };
      }
      if (entry.blockedUntil && snapshot >= entry.blockedUntil) {
        entries.delete(key);
        return { allowed: true, remaining: maxAttempts, retryAfterMs: 0 };
      }
      if (snapshot - entry.firstAt > windowMs) {
        entries.delete(key);
        return { allowed: true, remaining: maxAttempts, retryAfterMs: 0 };
      }
      return {
        allowed: true,
        remaining: Math.max(0, maxAttempts - entry.count),
        retryAfterMs: 0
      };
    },

    fail(key) {
      cleanup();
      const snapshot = now();
      const entry = entries.get(key);
      if (!entry || snapshot - entry.firstAt > windowMs) {
        entries.set(key, {
          count: 1,
          firstAt: snapshot,
          blockedUntil: 1 >= maxAttempts ? snapshot + blockMs : 0
        });
      } else {
        entry.count += 1;
        if (entry.count >= maxAttempts) {
          entry.blockedUntil = snapshot + blockMs;
        }
      }
    },

    reset(key) {
      entries.delete(key);
    },

    size() {
      return entries.size;
    }
  };
}

export function createCooldownStore({ ms = 60 * 1000, now = Date.now, maxEntries = 5000 } = {}) {
  const lastSent = new Map();

  function cleanup() {
    if (lastSent.size < maxEntries) return;
    const cutoff = now() - ms;
    for (const [key, timestamp] of lastSent) {
      if (timestamp <= cutoff) lastSent.delete(key);
    }
    if (lastSent.size >= maxEntries) {
      const excess = lastSent.size - Math.floor(maxEntries * 0.8);
      let removed = 0;
      for (const key of lastSent.keys()) {
        lastSent.delete(key);
        if (++removed >= excess) break;
      }
    }
  }

  return {
    remainingSeconds(key) {
      const timestamp = lastSent.get(key);
      if (!timestamp) return 0;
      const remaining = timestamp + ms - now();
      return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
    },
    mark(key) {
      cleanup();
      lastSent.set(key, now());
    },
    clear(key) {
      lastSent.delete(key);
    }
  };
}
