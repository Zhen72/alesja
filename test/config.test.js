import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';

const base = {
  DB_HOST: '127.0.0.1', DB_USER: 'showcase', DB_NAME: 'showcase',
  SESSION_SECRET: 'a'.repeat(64),
};

test('loadConfig: значения по умолчанию и cookieSecure по NODE_ENV', () => {
  const dev = loadConfig(base);
  assert.equal(dev.host, '127.0.0.1');
  assert.equal(dev.port, 3000);
  assert.equal(dev.db.port, 3306);
  assert.equal(dev.sessionTtlMs, 7 * 24 * 60 * 60 * 1000);
  assert.equal(dev.cookieSecure, false);
  assert.equal(loadConfig({ ...base, NODE_ENV: 'production' }).cookieSecure, true);
});

test('loadConfig: PORT=0 допустим для тестов, плохой PORT отклоняется', () => {
  assert.equal(loadConfig({ ...base, PORT: '0' }).port, 0);
  assert.throws(() => loadConfig({ ...base, PORT: 'abc' }), /PORT/);
});

test('loadConfig: обязательные поля и длина SESSION_SECRET проверяются', () => {
  assert.throws(() => loadConfig({ ...base, DB_HOST: '' }), /DB_HOST/);
  assert.throws(() => loadConfig({ ...base, SESSION_SECRET: 'short' }), /SESSION_SECRET/);
});

test('loadConfig: известные значения-заглушки SESSION_SECRET отклоняются', () => {
  assert.throws(() => loadConfig({ ...base, SESSION_SECRET: 'change-me' }), /SESSION_SECRET/);
  assert.throws(
    () => loadConfig({ ...base, SESSION_SECRET: 'replace-with-at-least-32-characters' }),
    /SESSION_SECRET/,
  );
});
