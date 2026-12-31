export class UserAlreadyExistsError extends Error {
  constructor(message = 'Пользователь с таким логином уже существует') {
    super(message);
    this.name = 'UserAlreadyExistsError';
  }
}

function toUser(row) {
  return {
    id: row.id,
    login: row.login,
    passwordHash: row.password_hash,
    isAdmin: Boolean(row.is_admin),
    isBlocked: Boolean(row.is_blocked),
  };
}

export function createUserStore(pool) {
  return {
    async findByLogin(login) {
      const [rows] = await pool.execute(
        'SELECT id, login, password_hash, is_admin, is_blocked FROM users WHERE login = ? LIMIT 1',
        [login],
      );
      return rows.length ? toUser(rows[0]) : null;
    },

    async findById(id) {
      const [rows] = await pool.execute(
        'SELECT id, login, password_hash, is_admin, is_blocked FROM users WHERE id = ? LIMIT 1',
        [id],
      );
      return rows.length ? toUser(rows[0]) : null;
    },

    async createUser({ login, passwordHash, isAdmin }) {
      let result;
      try {
        [result] = await pool.execute(
          'INSERT INTO users (login, password_hash, is_admin) VALUES (?, ?, ?)',
          [login, passwordHash, isAdmin ? 1 : 0],
        );
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
          throw new UserAlreadyExistsError();
        }
        throw err;
      }
      return {
        id: result.insertId,
        login,
        passwordHash,
        isAdmin: Boolean(isAdmin),
        isBlocked: false,
      };
    },

    async listUsers() {
      const [rows] = await pool.execute(
        'SELECT id, login, is_admin, is_blocked FROM users ORDER BY login',
      );
      return rows.map((row) => ({
        id: row.id,
        login: row.login,
        isAdmin: Boolean(row.is_admin),
        isBlocked: Boolean(row.is_blocked),
      }));
    },

    async setBlocked(id, blocked) {
      await pool.execute(
        'UPDATE users SET is_blocked = ? WHERE id = ?',
        [blocked ? 1 : 0, id],
      );
    },

    async updatePassword(id, passwordHash) {
      await pool.execute(
        'UPDATE users SET password_hash = ? WHERE id = ?',
        [passwordHash, id],
      );
    },
  };
}
