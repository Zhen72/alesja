import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server.js';

const baseEnv = {
  PORT: '0',
  DB_HOST: '127.0.0.1',
  DB_USER: 'u',
  DB_NAME: 'd',
  SESSION_SECRET: 's'.repeat(64),
};

test('startServer: поднимает HTTP-сервер с внедрёнными зависимостями', async (t) => {
  let schemaCalls = 0;
  let poolEnded = false;
  const fakePool = { end: async () => { poolEnded = true; } };
  const env = { PORT: '0', DB_HOST: '127.0.0.1', DB_USER: 'u', DB_NAME: 'd', SESSION_SECRET: 's'.repeat(64) };
  const { server, config } = await startServer({
    env,
    createPool: () => fakePool,
    ensureSchema: async () => { schemaCalls++; },
    appFactory: () => (req, res) => { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); res.end('ok'); },
  });
  t.after(() => new Promise((resolve) => server.close(() => resolve(fakePool.end()))));
  assert.equal(schemaCalls, 1);
  assert.equal(config.port, 0);
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'ok');
});

test('startServer: передаёт зависимости в appFactory и слушает 127.0.0.1', async (t) => {
  let received;
  const fakePool = { end: async () => {} };
  const { server } = await startServer({
    env: baseEnv,
    createPool: () => fakePool,
    ensureSchema: async () => {},
    appFactory: (deps) => {
      received = deps;
      return (req, res) => { res.writeHead(204); res.end(); };
    },
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  assert.equal(received.config.port, 0);
  assert.equal(received.config.host, '127.0.0.1');
  assert.equal(received.projectRoot, process.cwd());
  assert.equal(received.logger, console);
  assert.equal(typeof received.userStore.findByLogin, 'function');
  assert.equal(typeof received.sessionStore.create, 'function');
  assert.equal(server.address().address, '127.0.0.1');
});

test('startServer: при ошибке ensureSchema закрывает pool и пробрасывает ошибку', async () => {
  let ended = false;
  const fakePool = { end: async () => { ended = true; } };
  await assert.rejects(
    startServer({
      env: baseEnv,
      createPool: () => fakePool,
      ensureSchema: async () => { throw new Error('БД недоступна'); },
    }),
    /БД недоступна/,
  );
  assert.equal(ended, true);
});
