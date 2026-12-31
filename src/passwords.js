import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const MIN_LENGTH = 8;
const MAX_LENGTH = 128;

const HEX_RE = /^[0-9a-f]+$/;

export async function hashPassword(password) {
  if (typeof password !== 'string') {
    throw new TypeError('Пароль должен быть строкой');
  }
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const key = await scrypt(password, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${key.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 6) {
    return false;
  }

  const [scheme, nRaw, rRaw, pRaw, salt, hashHex] = parts;
  if (scheme !== 'scrypt') {
    return false;
  }
  if (nRaw !== String(SCRYPT_N) || rRaw !== String(SCRYPT_R) || pRaw !== String(SCRYPT_P)) {
    return false;
  }
  if (!HEX_RE.test(salt) || !HEX_RE.test(hashHex)) {
    return false;
  }

  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== KEY_LENGTH) {
    return false;
  }

  let actual;
  try {
    actual = await scrypt(password, salt, KEY_LENGTH, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    });
  } catch {
    return false;
  }

  return crypto.timingSafeEqual(actual, expected);
}

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_LENGTH) {
    return `Пароль должен содержать не менее ${MIN_LENGTH} символов`;
  }
  if (password.length > MAX_LENGTH) {
    return `Пароль должен содержать не более ${MAX_LENGTH} символов`;
  }
  return null;
}
