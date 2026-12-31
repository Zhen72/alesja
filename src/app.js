import { scanProjects } from './projectScanner.js';
import { verifyPassword, hashPassword, validatePassword } from './passwords.js';
import { UserAlreadyExistsError } from './userStore.js';
import {
  createSessionToken,
  hashSessionToken,
  signSessionToken,
  verifySessionToken,
} from './sessionTokens.js';
import { createLoginRateLimiter } from './rateLimiter.js';
import {
  HttpError,
  parseCookies,
  serializeCookie,
  clearCookie,
  readFormBody,
  sendHtml,
  sendText,
  sendRedirect,
  clientIp,
} from './httpUtils.js';
import { renderLoginPage, renderProjectsPage, renderAdminPage } from './views.js';

export const SESSION_COOKIE_NAME = 'showcase_session';

export function createApp({
  config,
  userStore,
  sessionStore,
  projectRoot,
  logger = console,
  now = Date.now,
  rateLimiter = createLoginRateLimiter(),
}) {
  function redirect(res, location, headers = {}) {
    for (const [name, value] of Object.entries(headers)) {
      res.setHeader(name, value);
    }
    sendRedirect(res, location);
  }

  function cookieValue(req) {
    return parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
  }

  async function resolveSession(req) {
    const value = cookieValue(req);
    if (!value) {
      return null;
    }
    const token = verifySessionToken(value, config.sessionSecret);
    if (!token) {
      return null;
    }
    const tokenHash = hashSessionToken(token);
    const session = await sessionStore.findByTokenHash(tokenHash);
    if (!session) {
      return null;
    }
    if (session.expiresAt <= now()) {
      await sessionStore.deleteByTokenHash(tokenHash);
      return null;
    }
    const user = await userStore.findById(session.userId);
    if (!user || user.isBlocked) {
      await sessionStore.deleteByTokenHash(tokenHash);
      return null;
    }
    return { user, tokenHash };
  }

  async function requireAdmin(req, res) {
    const auth = await resolveSession(req);
    if (!auth) {
      redirect(res, '/login');
      return null;
    }
    if (!auth.user.isAdmin) {
      sendText(res, 403, 'Доступ запрещён');
      return null;
    }
    return auth.user;
  }

  async function sendAdminError(res, status, user, error) {
    const users = await userStore.listUsers();
    sendHtml(res, status, renderAdminPage({ currentUser: user, users, error }));
  }

  function logError(...args) {
    if (typeof logger.error === 'function') {
      logger.error(...args);
    } else if (typeof logger.warn === 'function') {
      logger.warn(...args);
    }
  }

  return async function handleRequest(req, res) {
    try {
      const method = req.method;
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');

      if (method === 'GET' && pathname === '/login') {
        if (await resolveSession(req)) {
          redirect(res, '/');
          return;
        }
        sendHtml(res, 200, renderLoginPage());
        return;
      }

      if (method === 'POST' && pathname === '/login') {
        const ip = clientIp(req);
        if (rateLimiter.isBlocked(ip)) {
          sendHtml(res, 429, renderLoginPage({ error: 'Слишком много попыток входа. Попробуйте позже.' }));
          return;
        }
        const form = await readFormBody(req);
        const login = (form.get('login') ?? '').trim();
        const password = form.get('password') ?? '';
        const user = login ? await userStore.findByLogin(login) : null;
        const passwordOk = user ? await verifyPassword(password, user.passwordHash) : false;
        if (!user || !passwordOk) {
          rateLimiter.recordFailure(ip);
          sendHtml(res, 401, renderLoginPage({ error: 'Неверный логин или пароль' }));
          return;
        }
        if (user.isBlocked) {
          rateLimiter.recordFailure(ip);
          sendHtml(res, 403, renderLoginPage({ error: 'Учётная запись заблокирована' }));
          return;
        }
        rateLimiter.reset(ip);
        const { token, tokenHash } = createSessionToken();
        await sessionStore.create({
          tokenHash,
          userId: user.id,
          expiresAt: now() + config.sessionTtlMs,
        });
        const cookie = serializeCookie(
          SESSION_COOKIE_NAME,
          signSessionToken(token, config.sessionSecret),
          { maxAgeSeconds: config.sessionTtlMs / 1000, secure: config.cookieSecure },
        );
        redirect(res, '/', { 'Set-Cookie': cookie });
        return;
      }

      if (method === 'POST' && pathname === '/logout') {
        const value = cookieValue(req);
        if (value) {
          const token = verifySessionToken(value, config.sessionSecret);
          if (token) {
            await sessionStore.deleteByTokenHash(hashSessionToken(token));
          }
        }
        redirect(res, '/login', {
          'Set-Cookie': clearCookie(SESSION_COOKIE_NAME, { secure: config.cookieSecure }),
        });
        return;
      }

      if (method === 'GET' && pathname === '/') {
        const auth = await resolveSession(req);
        if (!auth) {
          redirect(res, '/login');
          return;
        }
        const projects = await scanProjects(projectRoot, { logger });
        sendHtml(res, 200, renderProjectsPage({
          user: auth.user,
          projects,
          isAdmin: auth.user.isAdmin,
        }));
        return;
      }

      if (method === 'GET' && pathname === '/admin') {
        const user = await requireAdmin(req, res);
        if (!user) {
          return;
        }
        const users = await userStore.listUsers();
        sendHtml(res, 200, renderAdminPage({ currentUser: user, users }));
        return;
      }

      if (method === 'POST' && pathname === '/admin/users') {
        const user = await requireAdmin(req, res);
        if (!user) {
          return;
        }
        const form = await readFormBody(req);
        const login = (form.get('login') ?? '').trim();
        const password = form.get('password') ?? '';
        if (!/^[A-Za-z0-9._-]{3,64}$/.test(login)) {
          await sendAdminError(res, 400, user, 'Некорректный логин');
          return;
        }
        const passwordError = validatePassword(password);
        if (passwordError) {
          await sendAdminError(res, 400, user, passwordError);
          return;
        }
        const passwordHash = await hashPassword(password);
        try {
          await userStore.createUser({ login, passwordHash, isAdmin: false });
        } catch (err) {
          if (err instanceof UserAlreadyExistsError) {
            await sendAdminError(res, 400, user, 'Пользователь с таким логином уже существует');
            return;
          }
          throw err;
        }
        redirect(res, '/admin');
        return;
      }

      const userActionMatch = method === 'POST'
        ? pathname.match(/^\/admin\/users\/([^/]+)\/(block|unblock|password)$/)
        : null;
      if (userActionMatch) {
        const user = await requireAdmin(req, res);
        if (!user) {
          return;
        }
        const form = await readFormBody(req);
        const [, rawId, action] = userActionMatch;
        if (!/^\d+$/.test(rawId)) {
          sendText(res, 404, 'Пользователь не найден');
          return;
        }
        const id = Number(rawId);
        const target = await userStore.findById(id);
        if (!target) {
          sendText(res, 404, 'Пользователь не найден');
          return;
        }
        if (action === 'block') {
          if (id === user.id) {
            sendText(res, 400, 'Нельзя заблокировать самому себе доступ');
            return;
          }
          await userStore.setBlocked(id, true);
          await sessionStore.deleteByUserId(id);
          redirect(res, '/admin');
          return;
        }
        if (action === 'unblock') {
          await userStore.setBlocked(id, false);
          redirect(res, '/admin');
          return;
        }
        const password = form.get('password') ?? '';
        const passwordError = validatePassword(password);
        if (passwordError) {
          await sendAdminError(res, 400, user, passwordError);
          return;
        }
        const passwordHash = await hashPassword(password);
        await userStore.updatePassword(id, passwordHash);
        redirect(res, '/admin');
        return;
      }

      sendText(res, 404, 'Страница не найдена');
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof HttpError) {
        sendText(res, err.status, err.message);
        return;
      }
      logError('Ошибка при обработке запроса', err);
      sendText(res, 500, 'Внутренняя ошибка сервера');
    }
  };
}
