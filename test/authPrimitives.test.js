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
