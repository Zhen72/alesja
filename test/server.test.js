import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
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
  const fakePool = { execute: async () => [[], []], end: async () => { poolEnded = true; } };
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
  const fakePool = { execute: async () => [[], []], end: async () => {} };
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
  assert.equal(received.projectRoot, path.join(process.cwd(), 'projects'));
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

test('startServer: удаляет просроченные сессии при старте и периодически, таймер останавливается при закрытии', async (t) => {
  const cleanupCalls = [];
  const fixedNow = 1_700_000_000_000;
  const fakePool = {
    execute: async (sql, params) => {
      if (sql.startsWith('DELETE FROM sessions')) {
        cleanupCalls.push(params);
      }
      return [[], []];
    },
    end: async () => {},
  };
  const { server } = await startServer({
    env: baseEnv,
    now: () => fixedNow,
    sessionCleanupIntervalMs: 10,
    createPool: () => fakePool,
    ensureSchema: async () => {},
    appFactory: () => (req, res) => { res.writeHead(204); res.end(); },
  });
  let closed = false;
  t.after(() => new Promise((resolve) => {
    if (closed) return resolve();
    server.close(() => resolve());
  }));

  assert.equal(cleanupCalls.length, 1);
  assert.deepEqual(cleanupCalls[0], [fixedNow]);

  for (let i = 0; i < 50 && cleanupCalls.length < 2; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(cleanupCalls.length >= 2, 'ожидалась периодическая очистка сессий');

  await new Promise((resolve) => server.close(() => { closed = true; resolve(); }));
  const callsAfterClose = cleanupCalls.length;
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(cleanupCalls.length, callsAfterClose);
});

test('startServer: ошибка очистки сессий при старте логируется и не мешает запуску', async (t) => {
  const warnings = [];
  const fakePool = {
    execute: async () => { throw new Error('нет доступа'); },
    end: async () => {},
  };
  const { server } = await startServer({
    env: baseEnv,
    createPool: () => fakePool,
    ensureSchema: async () => {},
    logger: { warn: (...args) => warnings.push(args) },
    appFactory: () => (req, res) => { res.writeHead(204); res.end(); },
  });
  t.after(() => new Promise((resolve) => server.close(() => resolve())));
  assert.equal(warnings.length, 1);
  assert.match(String(warnings[0][1]), /нет доступа/);
  assert.equal(server.listening, true);
});
