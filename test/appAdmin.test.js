import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/passwords.js';
import { createFakeUserStore, createFakeSessionStore } from './support/fakes.js';
import { startTestServer, loginAs } from './support/testServer.js';

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'showcase-admin-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const userStore = createFakeUserStore();
  const admin = await userStore.createUser({ login: 'admin', passwordHash: await hashPassword('secret123'), isAdmin: true });
  const sessionStore = createFakeSessionStore();
  const config = { sessionSecret: 's'.repeat(64), sessionTtlMs: 7 * 24 * 3600 * 1000, cookieSecure: false };
  const app = createApp({ config, userStore, sessionStore, projectRoot: root, logger: { warn() {} } });
  const server = await startTestServer(app);
  t.after(() => server.close());
  return { ...server, userStore, sessionStore, admin };
}
function post(baseUrl, url, body, cookie, ip = '1.1.1.1') {
  return fetch(baseUrl + url, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie, 'x-forwarded-for': ip }, body,
  });
}

test('админка: обычный пользователь получает 403, админ видит список', async (t) => {
  const { baseUrl, userStore } = await setup(t);
  await userStore.createUser({ login: 'anya', passwordHash: await hashPassword('secret123'), isAdmin: false });
  const userCookie = await loginAs(baseUrl, 'anya', 'secret123');
  assert.equal((await fetch(baseUrl + '/admin', { headers: { cookie: userCookie } })).status, 403);
  const adminCookie = await loginAs(baseUrl, 'admin', 'secret123', '2.2.2.2');
  const res = await fetch(baseUrl + '/admin', { headers: { cookie: adminCookie } });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /anya/);
});

test('админка: создание, дубликат, блокировка с удалением сессии, разблокировка, смена пароля', async (t) => {
  const { baseUrl, userStore, sessionStore, admin } = await setup(t);
  const adminCookie = await loginAs(baseUrl, 'admin', 'secret123');
  const created = await post(baseUrl, '/admin/users', 'login=newuser&password=password1', adminCookie);
  assert.equal(created.status, 303);
  const newUser = await userStore.findByLogin('newuser');
  assert.equal(newUser.isAdmin, false);
  assert.equal(await verifyPassword('password1', newUser.passwordHash), true);
  const dup = await post(baseUrl, '/admin/users', 'login=newuser&password=password1', adminCookie);
  assert.equal(dup.status, 400);
  assert.match(await dup.text(), /уже существует/);
  const weak = await post(baseUrl, '/admin/users', 'login=weakuser&password=short', adminCookie);
  assert.equal(weak.status, 400);
  const userCookie = await loginAs(baseUrl, 'newuser', 'password1', '3.3.3.3');
  const block = await post(baseUrl, '/admin/users/' + newUser.id + '/block', '', adminCookie);
  assert.equal(block.status, 303);
  assert.equal((await userStore.findById(newUser.id)).isBlocked, true);
  assert.equal((await fetch(baseUrl + '/', { redirect: 'manual', headers: { cookie: userCookie } })).status, 303);
  assert.equal((await post(baseUrl, '/admin/users/' + newUser.id + '/unblock', '', adminCookie)).status, 303);
  assert.equal((await userStore.findById(newUser.id)).isBlocked, false);
  assert.equal((await post(baseUrl, '/admin/users/' + newUser.id + '/password', 'password=password2', adminCookie)).status, 303);
  assert.equal(await verifyPassword('password2', (await userStore.findById(newUser.id)).passwordHash), true);
  assert.equal((await post(baseUrl, '/admin/users/' + admin.id + '/block', '', adminCookie)).status, 400);
  assert.equal((await userStore.findById(admin.id)).isBlocked, false);
});

test('админка: без входа редирект, несуществующий пользователь даёт 404', async (t) => {
  const { baseUrl } = await setup(t);
  const anon = await fetch(baseUrl + '/admin', { redirect: 'manual' });
  assert.equal(anon.status, 303);
  assert.equal(anon.headers.get('location'), '/login');
  const adminCookie = await loginAs(baseUrl, 'admin', 'secret123');
  for (const action of ['block', 'unblock', 'password']) {
    const res = await post(baseUrl, '/admin/users/999/' + action, 'password=password1', adminCookie);
    assert.equal(res.status, 404);
    assert.equal(await res.text(), 'Пользователь не найден');
  }
  const badId = await post(baseUrl, '/admin/users/abc/block', '', adminCookie);
  assert.equal(badId.status, 404);
});

test('админка: слишком большое тело формы даёт 413', async (t) => {
  const { baseUrl } = await setup(t);
  const adminCookie = await loginAs(baseUrl, 'admin', 'secret123');
  const res = await post(baseUrl, '/admin/users', 'x=' + 'a'.repeat(20000), adminCookie);
  assert.equal(res.status, 413);
});
