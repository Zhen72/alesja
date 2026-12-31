import { UserAlreadyExistsError } from '../../src/userStore.js';

function copyUser(user) {
  return {
    id: user.id,
    login: user.login,
    passwordHash: user.passwordHash,
    isAdmin: user.isAdmin,
    isBlocked: user.isBlocked,
  };
}

export function createFakeUserStore(initialUsers = []) {
  const users = new Map();
  let nextId = 1;

  function insert({ login, passwordHash, isAdmin, isBlocked = false }) {
    for (const user of users.values()) {
      if (user.login === login) {
        throw new UserAlreadyExistsError();
      }
    }
    const user = {
      id: nextId,
      login,
      passwordHash,
      isAdmin: Boolean(isAdmin),
      isBlocked: Boolean(isBlocked),
    };
    nextId += 1;
    users.set(user.id, user);
    return copyUser(user);
  }

  for (const user of initialUsers) {
    insert(user);
  }

  return {
    async findByLogin(login) {
      for (const user of users.values()) {
        if (user.login === login) {
          return copyUser(user);
        }
      }
      return null;
    },

    async findById(id) {
      const user = users.get(id);
      return user ? copyUser(user) : null;
    },

    async createUser(input) {
      return insert(input);
    },

    async listUsers() {
      return [...users.values()]
        .sort((a, b) => (a.login < b.login ? -1 : a.login > b.login ? 1 : 0))
        .map((user) => ({
          id: user.id,
          login: user.login,
          isAdmin: user.isAdmin,
          isBlocked: user.isBlocked,
        }));
    },

    async setBlocked(id, blocked) {
      const user = users.get(id);
      if (user) {
        user.isBlocked = Boolean(blocked);
      }
    },

    async updatePassword(id, passwordHash) {
      const user = users.get(id);
      if (user) {
        user.passwordHash = passwordHash;
      }
    },
  };
}

export function createFakeSessionStore() {
  const sessions = new Map();

  return {
    async create({ tokenHash, userId, expiresAt }) {
      sessions.set(tokenHash, { userId, expiresAt: Number(expiresAt) });
    },

    async findByTokenHash(tokenHash) {
      const session = sessions.get(tokenHash);
      return session ? { userId: session.userId, expiresAt: session.expiresAt } : null;
    },

    async deleteByTokenHash(tokenHash) {
      sessions.delete(tokenHash);
    },

    async deleteByUserId(userId) {
      for (const [tokenHash, session] of sessions) {
        if (session.userId === userId) {
          sessions.delete(tokenHash);
        }
      }
    },

    async deleteExpired(now) {
      const limit = Number(now);
      for (const [tokenHash, session] of sessions) {
        if (session.expiresAt <= limit) {
          sessions.delete(tokenHash);
        }
      }
    },
  };
}
