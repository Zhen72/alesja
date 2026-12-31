import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/passwords.js';
import { createSessionToken, hashSessionToken, signSessionToken } from '../src/sessionTokens.js';
import { createFakeUserStore, createFakeSessionStore } from './support/fakes.js';
import { startTestServer, loginAs } from './support/testServer.js';

async function setup(t, { cookieSecure = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'showcase-app-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const p = path.join(root, 'demo');
  await fs.mkdir(p);
  await fs.writeFile(path.join(p, 'project.json'), JSON.stringify({ name: 'Демо', description: 'Описание демо' }));
  await fs.writeFile(path.join(p, 'index.html'), '<h1>demo</h1>');
  const userStore = createFakeUserStore();
  await userStore.createUser({ login: 'anya', passwordHash: await hashPassword('secret123'), isAdmin: false });
  const sessionStore = createFakeSessionStore();
  const config = { sessionSecret: 's'.repeat(64), sessionTtlMs: 7 * 24 * 3600 * 1000, cookieSecure };
  const app = createApp({ config, userStore, sessionStore, projectRoot: root, logger: { warn() {} } });
  const server = await startTestServer(app);
  t.after(() => server.close());
  return { ...server, userStore, sessionStore, config };
}

test('GET / без сессии перенаправляет на /login', async (t) => {
  const { baseUrl } = await setup(t);
  const res = await fetch(baseUrl + '/', { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login');
});

test('вход: ставит защищённую cookie и показывает проект', async (t) => {
  const { baseUrl } = await setup(t);
  const login = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'login=anya&password=secret123',
  });
  assert.equal(login.status, 303);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /showcase_session=.*HttpOnly.*SameSite=Lax/);
  const cookie = setCookie.split(';')[0];
  const home = await fetch(baseUrl + '/', { headers: { cookie } });
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /Демо/);
  assert.match(html, /Описание демо/);
});

test('вход: 5 ошибок включают ограничение, заблокированный пользователь получает 403', async (t) => {
  const { baseUrl, userStore } = await setup(t);
  for (let i = 0; i < 5; i++) {
    const r = await fetch(baseUrl + '/login', {
      method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '9.9.9.9' },
      body: 'login=anya&password=wrong',
    });
    assert.equal(r.status, 401);
  }
  const limited = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '9.9.9.9' },
    body: 'login=anya&password=secret123',
  });
  assert.equal(limited.status, 429);
  const blocked = await userStore.createUser({ login: 'blocked', passwordHash: await hashPassword('secret123'), isAdmin: false });
  await userStore.setBlocked(blocked.id, true);
  const r = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '8.8.8.8' },
    body: 'login=blocked&password=secret123',
  });
  assert.equal(r.status, 403);
  assert.match(await r.text(), /заблокирована/);
});

test('сессия: подделанная, истёкшая и заблокированная cookie отклоняются', async (t) => {
  const { baseUrl, sessionStore, userStore, config } = await setup(t);
  const anya = await userStore.findByLogin('anya');
  const { token, tokenHash } = createSessionToken();
  await sessionStore.create({ tokenHash, userId: anya.id, expiresAt: Date.now() + 60000 });
  const signed = signSessionToken(token, config.sessionSecret);
  const bad = await fetch(baseUrl + '/', { redirect: 'manual', headers: { cookie: 'showcase_session=' + signed + 'x' } });
  assert.equal(bad.status, 303);
  await sessionStore.deleteByTokenHash(tokenHash);
  await sessionStore.create({ tokenHash, userId: anya.id, expiresAt: Date.now() - 1 });
  const expired = await fetch(baseUrl + '/', { redirect: 'manual', headers: { cookie: 'showcase_session=' + signed } });
  assert.equal(expired.status, 303);
  assert.equal(await sessionStore.findByTokenHash(tokenHash), null);
  await sessionStore.create({ tokenHash, userId: anya.id, expiresAt: Date.now() + 60000 });
  await userStore.setBlocked(anya.id, true);
  const blocked = await fetch(baseUrl + '/', { redirect: 'manual', headers: { cookie: 'showcase_session=' + signed } });
  assert.equal(blocked.status, 303);
  assert.equal(await sessionStore.findByTokenHash(tokenHash), null);
});

test('выход: удаляет сессию и очищает cookie', async (t) => {
  const { baseUrl, sessionStore, userStore, config } = await setup(t);
  const cookie = await loginAs(baseUrl, 'anya', 'secret123');
  const tokenValue = cookie.split('=')[1];
  const token = tokenValue.split('.')[0];
  const res = await fetch(baseUrl + '/logout', { method: 'POST', redirect: 'manual', headers: { cookie } });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(await sessionStore.findByTokenHash(hashSessionToken(token)), null);
});

test('GET /login: форма без сессии, редирект для вошедшего', async (t) => {
  const { baseUrl } = await setup(t);
  const anon = await fetch(baseUrl + '/login');
  assert.equal(anon.status, 200);
  assert.match(await anon.text(), /<form method="post" action="\/login">/);
  const cookie = await loginAs(baseUrl, 'anya', 'secret123');
  const authed = await fetch(baseUrl + '/login', { redirect: 'manual', headers: { cookie } });
  assert.equal(authed.status, 303);
  assert.equal(authed.headers.get('location'), '/');
});

test('cookie в продакшене помечена Secure', async (t) => {
  const { baseUrl } = await setup(t, { cookieSecure: true });
  const res = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'login=anya&password=secret123',
  });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('set-cookie'), /; Secure/);
});

test('неизвестные маршруты и неверный тип формы обрабатываются', async (t) => {
  const { baseUrl } = await setup(t);
  const cookie = await loginAs(baseUrl, 'anya', 'secret123');
  const notFound = await fetch(baseUrl + '/nope', { headers: { cookie } });
  assert.equal(notFound.status, 404);
  assert.equal(await notFound.text(), 'Страница не найдена');
  const badMethod = await fetch(baseUrl + '/login', { method: 'DELETE' });
  assert.equal(badMethod.status, 404);
  const badType = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(badType.status, 415);
});

test('непойманная ошибка хранилища даёт 500', async (t) => {
  const { baseUrl, userStore } = await setup(t);
  userStore.findByLogin = async () => { throw new Error('boom'); };
  const res = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'login=anya&password=secret123',
  });
  assert.equal(res.status, 500);
  assert.equal(await res.text(), 'Внутренняя ошибка сервера');
});
