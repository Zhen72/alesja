import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, ensureSchema } from '../../src/db.js';
import { createUserStore, UserAlreadyExistsError } from '../../src/userStore.js';
import { createSessionStore } from '../../src/sessionStore.js';

const enabled = Boolean(process.env.TEST_DB_HOST);

test('stores: пользователи, дубликат, блокировка, пароль', { skip: !enabled }, async () => {
  const pool = createPool({
    host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD || '',
    database: process.env.TEST_DB_NAME,
  });
  await ensureSchema(pool);
  const users = createUserStore(pool);
  const login = 'test_' + Date.now();
  const created = await users.createUser({ login, passwordHash: 'h1', isAdmin: false });
  assert.equal(created.login, login);
  await assert.rejects(() => users.createUser({ login, passwordHash: 'h2', isAdmin: false }), UserAlreadyExistsError);
  await users.setBlocked(created.id, true);
  assert.equal((await users.findById(created.id)).isBlocked, true);
  await users.updatePassword(created.id, 'h3');
  assert.equal((await users.findByLogin(login)).passwordHash, 'h3');
  await users.setBlocked(created.id, false);
  assert.equal((await users.listUsers()).some((u) => u.login === login && !('passwordHash' in u)), true);
  await pool.end();
});

test('stores: сессии создаются, находятся, удаляются по токену и пользователю', { skip: !enabled }, async () => {
  const pool = createPool({
    host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD || '',
    database: process.env.TEST_DB_NAME,
  });
  await ensureSchema(pool);
  const users = createUserStore(pool);
  const sessions = createSessionStore(pool);
  const user = await users.createUser({ login: 'sess_' + Date.now(), passwordHash: 'h', isAdmin: false });
  const h1 = 'a'.repeat(64), h2 = 'b'.repeat(64);
  await sessions.create({ tokenHash: h1, userId: user.id, expiresAt: Date.now() + 60000 });
  assert.equal((await sessions.findByTokenHash(h1)).userId, user.id);
  await sessions.create({ tokenHash: h2, userId: user.id, expiresAt: Date.now() - 1 });
  await sessions.deleteExpired(Date.now());
  assert.equal(await sessions.findByTokenHash(h2), null);
  await sessions.deleteByUserId(user.id);
  assert.equal(await sessions.findByTokenHash(h1), null);
  await pool.end();
});
