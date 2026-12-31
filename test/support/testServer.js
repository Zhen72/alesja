import http from 'node:http';

export function startTestServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;
      resolve({
        baseUrl,
        server,
        close: () => new Promise((res, rej) => {
          server.close((err) => (err ? rej(err) : res()));
        }),
      });
    });
  });
}

export async function loginAs(baseUrl, login, password, ip = '1.2.3.4') {
  const body = new URLSearchParams({ login, password }).toString();
  const res = await fetch(baseUrl + '/login', {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': ip,
    },
    body,
  });
  if (res.status !== 303) {
    throw new Error(`Не удалось войти: статус ${res.status}`);
  }
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  if (!cookie.startsWith('showcase_session=')) {
    throw new Error('Сервер не выдал cookie showcase_session');
  }
  return cookie;
}
