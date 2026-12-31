import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdmin } from '../src/cli/createAdmin.js';
import { verifyPassword } from '../src/passwords.js';
import { createFakeUserStore } from './support/fakes.js';

test('createAdmin: создаёт админа с хешем пароля', async () => {
  const store = createFakeUserStore();
  const user = await createAdmin({ login: 'boss', password: 'secret123', userStore: store });
  assert.equal(user.isAdmin, true);
  assert.equal(user.login, 'boss');
  assert.equal(await verifyPassword('secret123', (await store.findByLogin('boss')).passwordHash), true);
});

test('createAdmin: дубликат, плохой логин и короткий пароль отклоняются', async () => {
  const store = createFakeUserStore();
  await createAdmin({ login: 'boss', password: 'secret123', userStore: store });
  await assert.rejects(() => createAdmin({ login: 'boss', password: 'secret123', userStore: store }), /уже существует/);
  await assert.rejects(() => createAdmin({ login: 'x', password: 'secret123', userStore: store }), /логин/i);
  await assert.rejects(() => createAdmin({ login: 'newbie', password: 'short', userStore: store }), /8/);
});
