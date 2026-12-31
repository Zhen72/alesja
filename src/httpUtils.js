export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export function parseCookies(header) {
  const cookies = {};
  if (typeof header !== 'string' || header === '') {
    return cookies;
  }
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) {
      continue;
    }
    const name = part.slice(0, eq).trim();
    if (name === '') {
      continue;
    }
    cookies[name] = part.slice(eq + 1).trim();
  }
  return cookies;
}

export function serializeCookie(name, value, { maxAgeSeconds, secure = false } = {}) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAgeSeconds !== undefined) {
    parts.push(`Max-Age=${Math.floor(maxAgeSeconds)}`);
  }
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function clearCookie(name, { secure = false } = {}) {
  return serializeCookie(name, '', { maxAgeSeconds: 0, secure });
}

export async function readFormBody(req, { maxBytes = 16384 } = {}) {
  const contentType = req.headers?.['content-type'];
  const mediaType = typeof contentType === 'string' ? contentType.split(';')[0].trim().toLowerCase() : '';
  if (mediaType !== 'application/x-www-form-urlencoded') {
    throw new HttpError(415, 'Неподдерживаемый тип запроса');
  }

  const chunks = [];
  let total = 0;

  return await new Promise((resolve, reject) => {
    let settled = false;

    function cleanup() {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
    }

    function fail(err) {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    }

    function onData(chunk) {
      if (settled) {
        return;
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        fail(new HttpError(413, 'Слишком большой запрос'));
        // Не destroy(): он уничтожает сокет, и ответ 413 не дойдёт до клиента.
        req.on('error', () => {});
        req.resume();
        return;
      }
      chunks.push(buf);
    }

    function onEnd() {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
    }

    function onError(err) {
      fail(err);
    }

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

export function sendHtml(res, status, html) {
  const body = String(html);
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

export function sendText(res, status, text) {
  const body = String(text);
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

export function sendRedirect(res, location) {
  res.writeHead(303, { Location: location, 'Content-Length': '0' });
  res.end();
}

const MAX_XFF_VALUE_LENGTH = 255;

export function clientIp(req) {
  const header = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(header) ? header[0] : header;
  const first = typeof raw === 'string' ? raw.split(',')[0].trim() : '';
  if (first.length > MAX_XFF_VALUE_LENGTH) {
    return req.socket?.remoteAddress || '';
  }
  return first || req.socket?.remoteAddress || '';
}
