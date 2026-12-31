import crypto from 'node:crypto';

const TOKEN_BYTES = 32;
const HEX_64_RE = /^[0-9a-f]{64}$/;

function hmac(token, secret) {
  return crypto.createHmac('sha256', secret).update(token, 'utf8').digest();
}

export function createSessionToken() {
  const token = crypto.randomBytes(TOKEN_BYTES).toString('hex');
  return { token, tokenHash: hashSessionToken(token) };
}

export function hashSessionToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function signSessionToken(token, secret) {
  return `${token}.${hmac(token, secret).toString('hex')}`;
}

export function verifySessionToken(cookieValue, secret) {
  if (typeof cookieValue !== 'string' || typeof secret !== 'string') {
    return null;
  }

  const parts = cookieValue.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [token, signature] = parts;
  if (!HEX_64_RE.test(token) || !HEX_64_RE.test(signature)) {
    return null;
  }

  const expected = hmac(token, secret);
  const actual = Buffer.from(signature, 'hex');
  return crypto.timingSafeEqual(actual, expected) ? token : null;
}
