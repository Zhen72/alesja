export function createLoginRateLimiter({
  maxAttempts = 5,
  windowMs = 15 * 60 * 1000,
  now = Date.now,
} = {}) {
  // shortcut: записи IP, которые больше не проверяются, остаются в Map; чистить при росте числа ключей
  const attempts = new Map();

  function recentAttempts(key) {
    const stored = attempts.get(key);
    if (!stored) {
      return [];
    }

    const cutoff = now() - windowMs;
    const fresh = stored.filter((timestamp) => timestamp > cutoff);
    if (fresh.length === 0) {
      attempts.delete(key);
    } else if (fresh.length !== stored.length) {
      attempts.set(key, fresh);
    }
    return fresh;
  }

  return {
    isBlocked(key) {
      return recentAttempts(key).length >= maxAttempts;
    },
    recordFailure(key) {
      const fresh = recentAttempts(key);
      fresh.push(now());
      attempts.set(key, fresh);
    },
    reset(key) {
      attempts.delete(key);
    },
  };
}
