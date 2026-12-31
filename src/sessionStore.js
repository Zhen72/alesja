export function createSessionStore(pool) {
  return {
    async create({ tokenHash, userId, expiresAt }) {
      await pool.execute(
        'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
        [tokenHash, userId, Number(expiresAt)],
      );
    },

    async findByTokenHash(tokenHash) {
      const [rows] = await pool.execute(
        'SELECT user_id, expires_at FROM sessions WHERE token_hash = ? LIMIT 1',
        [tokenHash],
      );
      if (!rows.length) return null;
      return {
        userId: rows[0].user_id,
        expiresAt: Number(rows[0].expires_at),
      };
    },

    async deleteByTokenHash(tokenHash) {
      await pool.execute('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
    },

    async deleteByUserId(userId) {
      await pool.execute('DELETE FROM sessions WHERE user_id = ?', [userId]);
    },

    async deleteExpired(now) {
      await pool.execute('DELETE FROM sessions WHERE expires_at <= ?', [Number(now)]);
    },
  };
}
