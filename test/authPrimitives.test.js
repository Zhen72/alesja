// test/authPrimitives.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, validatePassword } from '../src/passwords.js';
import { createSessionToken, hashSessionToken, signSessionToken, verifySessionToken } from '../src/sessionTokens.js';
import { createLoginRateLimiter } from '../src/rateLimiter.js';

test('пароли: scrypt-хеш, проверка и валидация длины', async () => {
  const hash = await hashPassword('secret123');
  assert.match(hash, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(hash, 'secret123');
  assert.equal(await verifyPassword('secret123', hash), true);
  assert.equal(await verifyPassword('wrong123', hash), false);
  assert.equal(await verifyPassword('secret123', 'broken'), false);
  assert.match(validatePassword('short'), /8/);
  assert.equal(validatePassword('secret123'), null);
  assert.match(validatePassword('x'.repeat(129)), /128/);
});

test('токены: подпись, проверка, подделка отклоняется', () => {
  const secret = 's'.repeat(64);
  const { token, tokenHash } = createSessionToken();
  assert.equal(tokenHash, hashSessionToken(token));
  const signed = signSessionToken(token, secret);
  assert.equal(verifySessionToken(signed, secret), token);
  assert.equal(verifySessionToken(signed + 'x', secret), null);
  assert.equal(verifySessionToken(signed, 'x'.repeat(64)), null);
  assert.equal(verifySessionToken('garbage', secret), null);
});

test('rate limiter: 5 ошибок за 15 минут, окно сбрасывается', () => {
  let current = 1000;
  const limiter = createLoginRateLimiter({ now: () => current });
  for (let i = 0; i < 4; i++) limiter.recordFailure('1.2.3.4');
  assert.equal(limiter.isBlocked('1.2.3.4'), false);
  limiter.recordFailure('1.2.3.4');
  assert.equal(limiter.isBlocked('1.2.3.4'), true);
  current += 15 * 60 * 1000 + 1;
  assert.equal(limiter.isBlocked('1.2.3.4'), false);
  limiter.recordFailure('1.2.3.4');
  limiter.reset('1.2.3.4');
  assert.equal(limiter.isBlocked('1.2.3.4'), false);
});

test('rate limiter: удаляет устаревшие ключи и ограничивает размер Map', () => {
  let current = 0;
  const limiter = createLoginRateLimiter({ now: () => current, maxKeys: 3, windowMs: 1000 });
  limiter.recordFailure('a');
  limiter.recordFailure('b');
  assert.equal(limiter.size, 2);
  current += 1001;
  limiter.recordFailure('c');
  assert.equal(limiter.size, 1);
  limiter.recordFailure('d');
  limiter.recordFailure('e');
  limiter.recordFailure('f');
  assert.equal(limiter.size, 3);
});

test('rate limiter: при переполнении вытесняет самую старую запись', () => {
  let current = 0;
  const limiter = createLoginRateLimiter({ now: () => current, maxKeys: 2 });
  for (let i = 0; i < 5; i++) limiter.recordFailure('old');
  assert.equal(limiter.isBlocked('old'), true);
  current += 1;
  limiter.recordFailure('other');
  assert.equal(limiter.size, 2);
  current += 1;
  limiter.recordFailure('new');
  assert.equal(limiter.size, 2);
  assert.equal(limiter.isBlocked('old'), false);
});
