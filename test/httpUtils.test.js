import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { parseCookies, serializeCookie, clearCookie, readFormBody, clientIp } from '../src/httpUtils.js';

test('cookie: разбор, установка с флагами, очистка', () => {
  assert.deepEqual(parseCookies('a=1; showcase_session=x.y'), { a: '1', showcase_session: 'x.y' });
  const c = serializeCookie('showcase_session', 'tok.sig', { maxAgeSeconds: 604800, secure: true });
  assert.match(c, /showcase_session=tok\.sig/);
  assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/); assert.match(c, /Path=\//); assert.match(c, /Secure/);
  assert.match(clearCookie('showcase_session', { secure: false }), /Max-Age=0/);
});

test('readFormBody: парсит urlencoded и отклоняет слишком большое тело', async () => {
  const ok = Readable.from(['login=anya&password=secret']);
  ok.headers = { 'content-type': 'application/x-www-form-urlencoded' };
  assert.equal((await readFormBody(ok)).get('login'), 'anya');
  const big = Readable.from(['a'.repeat(20000)]);
  big.headers = { 'content-type': 'application/x-www-form-urlencoded' };
  await assert.rejects(() => readFormBody(big, { maxBytes: 100 }), (e) => e.status === 413);
});

test('clientIp: берёт первый адрес X-Forwarded-For', () => {
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '5.6.7.8, 127.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } }), '5.6.7.8');
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }), '127.0.0.1');
});

test('clientIp: слишком длинный X-Forwarded-For игнорируется', () => {
  const huge = 'x'.repeat(5000);
  assert.equal(
    clientIp({ headers: { 'x-forwarded-for': `${huge}, 5.6.7.8` }, socket: { remoteAddress: '127.0.0.1' } }),
    '127.0.0.1',
  );
  assert.equal(clientIp({ headers: { 'x-forwarded-for': huge }, socket: { remoteAddress: '10.0.0.2' } }), '10.0.0.2');
  assert.equal(clientIp({ headers: { 'x-forwarded-for': huge }, socket: {} }), '');
});
