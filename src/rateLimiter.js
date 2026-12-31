export function createLoginRateLimiter({
  maxAttempts = 5,
  windowMs = 15 * 60 * 1000,
  maxKeys = 10000,
  now = Date.now,
} = {}) {
  const attempts = new Map();
  let lastPruneAt = now();

  function recentAttempts(key, nowMs = now()) {
    const stored = attempts.get(key);
    if (!stored) {
      return [];
    }

    const cutoff = nowMs - windowMs;
    const fresh = stored.filter((timestamp) => timestamp > cutoff);
    if (fresh.length === 0) {
      attempts.delete(key);
    } else if (fresh.length !== stored.length) {
      attempts.set(key, fresh);
    }
    return fresh;
  }

  function pruneStale(nowMs) {
    const cutoff = nowMs - windowMs;
    for (const [key, stored] of attempts) {
      if (stored[stored.length - 1] <= cutoff) {
        attempts.delete(key);
      }
    }
    lastPruneAt = nowMs;
  }

  function makeRoomForNewKey(key, nowMs) {
    if (attempts.has(key)) {
      return;
    }
    if (attempts.size >= maxKeys || nowMs - lastPruneAt >= windowMs) {
      pruneStale(nowMs);
    }
    if (attempts.size < maxKeys) {
      return;
    }
    const byLastAttempt = [...attempts.entries()].sort(
      (a, b) => a[1][a[1].length - 1] - b[1][b[1].length - 1],
    );
    const toRemove = attempts.size - maxKeys + 1;
    for (let i = 0; i < toRemove; i++) {
      attempts.delete(byLastAttempt[i][0]);
    }
  }

  return {
    isBlocked(key) {
      return recentAttempts(key).length >= maxAttempts;
    },
    recordFailure(key) {
      const nowMs = now();
      makeRoomForNewKey(key, nowMs);
      const fresh = recentAttempts(key, nowMs);
      fresh.push(nowMs);
      attempts.set(key, fresh);
    },
    reset(key) {
      attempts.delete(key);
    },
    get size() {
      return attempts.size;
    },
  };
}
