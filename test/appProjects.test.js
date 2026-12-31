import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/passwords.js';
import { createFakeUserStore, createFakeSessionStore } from './support/fakes.js';
import { startTestServer, loginAs } from './support/testServer.js';

async function setup(t) {
  const outer = await fs.mkdtemp(path.join(os.tmpdir(), 'showcase-static-'));
  t.after(() => fs.rm(outer, { recursive: true, force: true }));
  const root = path.join(outer, 'site');
  await fs.mkdir(root);
  const demo = path.join(root, 'demo');
  await fs.mkdir(path.join(demo, 'assets'), { recursive: true });
  await fs.writeFile(path.join(demo, 'project.json'), JSON.stringify({ name: 'Демо', description: 'Описание' }));
  await fs.writeFile(path.join(demo, 'index.html'), '<h1>demo page</h1>');
  await fs.writeFile(path.join(demo, 'assets', 'app.js'), 'console.log(1)');
  await fs.writeFile(path.join(outer, 'secret.txt'), 'TOP-SECRET');
  const userStore = createFakeUserStore();
  await userStore.createUser({ login: 'anya', passwordHash: await hashPassword('secret123'), isAdmin: false });
  const config = { sessionSecret: 's'.repeat(64), sessionTtlMs: 3600000, cookieSecure: false };
  const app = createApp({ config, userStore, sessionStore: createFakeSessionStore(), projectRoot: root, logger: { warn() {} } });
  const server = await startTestServer(app);
  t.after(() => server.close());
  return { ...server, root, outer };
}

test('файлы проекта: без входа 303, после входа index и вложенный файл', async (t) => {
  const { baseUrl } = await setup(t);
  assert.equal((await fetch(baseUrl + '/demo/', { redirect: 'manual' })).status, 303);
  const cookie = await loginAs(baseUrl, 'anya', 'secret123');
  const page = await fetch(baseUrl + '/demo/', { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /demo page/);
  const js = await fetch(baseUrl + '/demo/assets/app.js', { headers: { cookie } });
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.equal(js.headers.get('x-content-type-options'), 'nosniff');
  const head = await fetch(baseUrl + '/demo/assets/app.js', { method: 'HEAD', headers: { cookie } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('файлы проекта: выход за папку и невалидный проект запрещены', async (t) => {
  const { baseUrl, root } = await setup(t);
  const cookie = await loginAs(baseUrl, 'anya', 'secret123');
  const raw = await new Promise((resolve, reject) => {
    const req = http.request(baseUrl + '/demo/%2e%2e/secret.txt', { headers: { cookie } }, (res) => {
      let body = ''; res.setEncoding('utf8'); res.on('data', (c) => body += c); res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject); req.end();
  });
  assert.ok([400, 404].includes(raw.status));
  assert.doesNotMatch(raw.body, /TOP-SECRET/);
  const bad = await fetch(baseUrl + '/BadName/', { headers: { cookie } });
  assert.equal(bad.status, 404);
  await fs.mkdir(path.join(root, 'nometa'));
  await fs.writeFile(path.join(root, 'nometa', 'index.html'), 'no meta');
  assert.equal((await fetch(baseUrl + '/nometa/', { headers: { cookie } })).status, 404);
});
