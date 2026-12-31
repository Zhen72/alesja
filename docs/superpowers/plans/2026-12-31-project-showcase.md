# План реализации витрины проектов

> **Для агентов-исполнителей:** ОБЯЗАТЕЛЬНЫЙ СКИЛЛ: используйте `superpowers:subagent-driven-development` или `superpowers:executing-plans`, чтобы выполнить план задача за задачей. Шаги отмечайте чекбоксами (`- [ ]`).

**Goal:** Сделать сайт-витрину: защищённый паролем список проектов из папок репозитория, с админкой пользователей, и подготовить конфигурацию для прода на Ubuntu/Apache/MariaDB.

**Architecture:** Node.js 24 без фреймворка (встроенные `node:http`, `node:crypto`, `node:fs`, ESM), единственная зависимость — `mysql2`. Apache на проде терминирует HTTPS и проксирует в Node на `127.0.0.1:3000`; Node отдаёт вход, список проектов и статику проектов только после проверки сессии в MariaDB. Проекты — папки в корне с `index.html` и `project.json`, без реестра в БД.

**Tech Stack:** Node.js 24 (совместимость с 24.24), ESM, `node:test` + `node:assert/strict`, `mysql2`, MariaDB 10.11, Apache 2.4, systemd.

**Spec:** `docs/specs/2026-12-31-showcase.md`

## Глобальные ограничения

- Node.js >= 24 (прод 24.24), ESM (`"type": "module"`), без фреймворков; runtime-зависимость только `mysql2`.
- Тесты — только встроенный `node --test` и `node:assert/strict`; новые тесты запускаются командой `node --test <file>`.
- Весь пользовательский текст и сообщения об ошибках — на русском; имена функций/файлов — на английском.
- Сервер слушает `127.0.0.1`; секреты только в `.env` (`.env` в `.gitignore`), в репозитории `.env.example`.
- `SESSION_SECRET` — не короче 32 символов; сессия 7 дней; cookie `showcase_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, в продакшене `Secure`.
- Пароли — `scrypt` с параметрами `N=16384, r=8, p=1`, ключ 64 байта; минимум 8, максимум 128 символов.
- Логин: `^[A-Za-z0-9._-]{3,64}$`; slug проекта: `^[a-z0-9][a-z0-9_-]*$`; игнорируемые папки: `.git`, `node_modules`, `docs`, `src`, `test`, `deploy`, `coverage` и все скрытые.
- Ограничение входа: 5 неудачных попыток за 15 минут на IP; IP — первый адрес `X-Forwarded-For`, иначе `socket.remoteAddress`.
- В первой версии нет: поиска, тегов, обложек, загрузки проектов через сайт, самостоятельной регистрации и смены пароля пользователем, прав на отдельные проекты, других ролей.
- Коммиты после каждой задачи; сообщения коммитов на русском.

## Review Focus

- **XSS через `name`/`description` проекта и логины** — всё, что выводится в HTML, экранируется; тест в Task 5.
- **Обход пути при отдаче файлов проекта** (`%2e%2e`, `..`, закодированные слеши) — только файлы внутри папки проекта; тест в Task 9.
- **Подделанная/истёкшая cookie и заблокированный пользователь с активной сессией** — доступ закрывается, сессия удаляется; тест в Task 7.
- **Слишком большое или некорректное тело POST** — лимит 16 КБ, 413/400 без падения; тест в Task 5 и Task 8.
- **Битый или неполный `project.json`/`index.html`** — проект не показывается, ошибка в лог, сервер не падает; тест в Task 2.

---

## Task 1: Каркас проекта и конфиг

**Files:**
- Create: `package.json`, `.gitignore`, `.env.example`, `src/config.js`, `test/config.test.js`

**Interfaces:**
- Produces: `loadConfig(env = process.env) -> Config`, где `Config = { host: string, port: number, db: { host, port, user, password, database }, sessionSecret: string, sessionTtlMs: number, cookieSecure: boolean }`.

- [ ] **Step 1: Написать падающий тест**

```js
// test/config.test.js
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
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/config.test.js`
Expected: FAIL — не найден `../src/config.js`.

- [ ] **Step 3: Создать каркас и реализовать `loadConfig`**

- `package.json`: `"name": "alesja-showcase"`, `"private": true`, `"type": "module"`, `"engines": { "node": ">=24" }`, scripts: `"start": "node src/server.js"`, `"test": "node --test"`, `"create-admin": "node src/cli/createAdmin.js"`, зависимость `mysql2` (поставить через `npm install mysql2`).
- `.gitignore`: `.env`, `node_modules/`, `coverage/`.
- `.env.example`: `PORT=3000`, `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_USER=showcase`, `DB_PASSWORD=`, `DB_NAME=showcase`, `SESSION_SECRET=replace-with-at-least-32-characters`, `NODE_ENV=production`.
- `src/config.js`: `host` всегда `'127.0.0.1'`; `PORT` целое 0..65535 (по умолчанию 3000); обязательные непустые `DB_HOST`, `DB_USER`, `DB_NAME`; `DB_PASSWORD` по умолчанию пустая; `DB_PORT` по умолчанию 3306; `SESSION_SECRET` обязателен и не короче 32 символов; `sessionTtlMs = 7 * 24 * 60 * 60 * 1000`; `cookieSecure = env.NODE_ENV === 'production'`.

- [ ] **Step 4: Запустить тест**

Run: `node --test test/config.test.js`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add package.json package-lock.json .gitignore .env.example src/config.js test/config.test.js
git commit -m "добавить каркас проекта и загрузку конфига"
```

---

## Task 2: Сканирование проектов

**Files:**
- Create: `src/projectScanner.js`, `test/projectScanner.test.js`

**Interfaces:**
- Produces:
  - `scanProjects(rootDir: string, { logger = console } = {}) -> Promise<Project[]>`, `Project = { slug, name, description, projectDir }`, отсортировано по `name` через `Intl.Collator('ru')`.
  - `loadProject(rootDir: string, slug: string) -> Promise<Project | null>` — без записи в лог, `null` для невалидного slug/папки/метаданных.

- [ ] **Step 1: Написать падающий тест**

```js
// test/projectScanner.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanProjects, loadProject } from '../src/projectScanner.js';

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'showcase-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
async function makeProject(root, slug, meta = { name: slug, description: 'Описание' }) {
  const p = path.join(root, slug);
  await fs.mkdir(p, { recursive: true });
  await fs.writeFile(path.join(p, 'project.json'), JSON.stringify(meta), 'utf8');
  await fs.writeFile(path.join(p, 'index.html'), '<h1>' + slug + '</h1>', 'utf8');
}

test('scanProjects: возвращает валидные проекты, сортирует и игнорирует служебные папки', async (t) => {
  const root = await setup(t);
  await makeProject(root, 'beta', { name: 'Бета', description: 'Второй' });
  await makeProject(root, 'alpha', { name: 'Альфа', description: 'Первый' });
  await fs.mkdir(path.join(root, 'docs'));
  await fs.mkdir(path.join(root, '.hidden'));
  await makeProject(root, 'BadName');
  const projects = await scanProjects(root, { logger: { warn() {} } });
  assert.deepEqual(projects.map((p) => p.slug), ['alpha', 'beta']);
  assert.equal(projects[0].name, 'Альфа');
});

test('scanProjects: битый project.json или нет index.html — пропуск и предупреждение в лог', async (t) => {
  const root = await setup(t);
  await fs.mkdir(path.join(root, 'broken'));
  await fs.writeFile(path.join(root, 'broken', 'project.json'), '{bad json', 'utf8');
  await fs.writeFile(path.join(root, 'broken', 'index.html'), 'x');
  await fs.mkdir(path.join(root, 'noindex'));
  await fs.writeFile(path.join(root, 'noindex', 'project.json'), JSON.stringify({ name: 'A', description: 'B' }));
  const warnings = [];
  const projects = await scanProjects(root, { logger: { warn: (m) => warnings.push(m) } });
  assert.deepEqual(projects, []);
  assert.equal(warnings.length, 2);
});

test('scanProjects: папка без обоих файлов игнорируется молча', async (t) => {
  const root = await setup(t);
  await fs.mkdir(path.join(root, 'assets'));
  const warnings = [];
  assert.deepEqual(await scanProjects(root, { logger: { warn: (m) => warnings.push(m) } }), []);
  assert.equal(warnings.length, 0);
});

test('loadProject: валидный проект и защита от недопустимого slug', async (t) => {
  const root = await setup(t);
  await makeProject(root, 'demo');
  assert.equal((await loadProject(root, 'demo')).slug, 'demo');
  assert.equal(await loadProject(root, '../demo'), null);
  assert.equal(await loadProject(root, 'BadName'), null);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/projectScanner.test.js`
Expected: FAIL — нет модуля `projectScanner.js`.

- [ ] **Step 3: Реализовать `src/projectScanner.js`**

Валидация: `SLUG_RE = /^[a-z0-9][a-z0-9_-]*$/`; `IGNORED = new Set(['node_modules','docs','src','test','deploy','coverage'])`; скрытые (`name.startsWith('.')`) и `IGNORED` пропускаются. Для каждой подходящей папки: если нет ни `project.json`, ни `index.html` — молча пропустить; иначе проверить оба файла, JSON-объект с непустыми строками `name` и `description` после `trim()`, `index.html` — обычный файл; при любой ошибке вызвать `logger.warn` с сообщением, содержащим slug, и пропустить. `loadProject` использует ту же проверку без логирования и без проверки списка игнорируемых имён (только `SLUG_RE` и наличие файлов).

- [ ] **Step 4: Запустить тест**

Run: `node --test test/projectScanner.test.js`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/projectScanner.js test/projectScanner.test.js
git commit -m "добавить сканирование проектов"
```

---

## Task 3: Пароли, токены сессий и ограничение попыток

**Files:**
- Create: `src/passwords.js`, `src/sessionTokens.js`, `src/rateLimiter.js`, `test/authPrimitives.test.js`

**Interfaces:**
- Produces:
  - `hashPassword(password: string) -> Promise<string>`, `verifyPassword(password: string, storedHash: string) -> Promise<boolean>`, `validatePassword(password: string) -> string | null`.
  - `createSessionToken() -> { token: string, tokenHash: string }`, `hashSessionToken(token: string) -> string`, `signSessionToken(token: string, secret: string) -> string`, `verifySessionToken(cookieValue: string, secret: string) -> string | null`.
  - `createLoginRateLimiter({ maxAttempts = 5, windowMs = 15 * 60 * 1000, now = Date.now } = {}) -> { isBlocked(key), recordFailure(key), reset(key) }`.

- [ ] **Step 1: Написать падающий тест**

```js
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
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/authPrimitives.test.js`
Expected: FAIL — модули не найдены.

- [ ] **Step 3: Реализовать три модуля**

- `passwords.js`: `crypto.scrypt` (promisify), соль 16 байт hex, формат `scrypt$16384$8$1$<salt>$<hash>`, сравнение через `timingSafeEqual`; любой нераспознанный формат → `false`; `validatePassword` возвращает русский текст ошибки или `null`.
- `sessionTokens.js`: токен 32 случайных байта hex; `hashSessionToken` — SHA-256 hex; подпись — HMAC-SHA256 hex от токена, cookie = `<token>.<signature>`; проверка через `timingSafeEqual` и проверку форматов (64 hex + 64 hex).
- `rateLimiter.js`: хранить массив временных меток на ключ, при проверке отбрасывать старше `now() - windowMs`; блокировка при `length >= maxAttempts`; `reset` удаляет ключ.

- [ ] **Step 4: Запустить тест**

Run: `node --test test/authPrimitives.test.js`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/passwords.js src/sessionTokens.js src/rateLimiter.js test/authPrimitives.test.js
git commit -m "добавить пароли, токены сессий и rate limiter"
```

---

## Task 4: База данных и хранилища пользователей/сессий

**Files:**
- Create: `src/db.js`, `src/userStore.js`, `src/sessionStore.js`, `test/integration/stores.test.js`

**Interfaces:**
- Produces:
  - `createPool(dbConfig) -> mysql2 pool`; `ensureSchema(pool) -> Promise<void>`.
  - `UserAlreadyExistsError` (класс); `createUserStore(pool) -> { findByLogin(login), findById(id), createUser({ login, passwordHash, isAdmin }), listUsers(), setBlocked(id, blocked), updatePassword(id, passwordHash) }`. Пользователь: `{ id, login, passwordHash, isAdmin, isBlocked }`; `listUsers()` возвращает `{ id, login, isAdmin, isBlocked }` без хеша, сортировка по `login`.
  - `createSessionStore(pool) -> { create({ tokenHash, userId, expiresAt }), findByTokenHash(tokenHash), deleteByTokenHash(tokenHash), deleteByUserId(userId), deleteExpired(now) }`; `findByTokenHash` возвращает `{ userId, expiresAt } | null`.

- [ ] **Step 1: Написать интеграционный тест (пропускается без `TEST_DB_HOST`)**

```js
// test/integration/stores.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, ensureSchema } from '../../src/db.js';
import { createUserStore, UserAlreadyExistsError } from '../../src/userStore.js';
import { createSessionStore } from '../../src/sessionStore.js';

const enabled = Boolean(process.env.TEST_DB_HOST);

test('stores: пользователи, дубликат, блокировка, пароль', { skip: !enabled }, async () => {
  const pool = createPool({
    host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD || '',
    database: process.env.TEST_DB_NAME,
  });
  await ensureSchema(pool);
  const users = createUserStore(pool);
  const login = 'test_' + Date.now();
  const created = await users.createUser({ login, passwordHash: 'h1', isAdmin: false });
  assert.equal(created.login, login);
  await assert.rejects(() => users.createUser({ login, passwordHash: 'h2', isAdmin: false }), UserAlreadyExistsError);
  await users.setBlocked(created.id, true);
  assert.equal((await users.findById(created.id)).isBlocked, true);
  await users.updatePassword(created.id, 'h3');
  assert.equal((await users.findByLogin(login)).passwordHash, 'h3');
  await users.setBlocked(created.id, false);
  assert.equal((await users.listUsers()).some((u) => u.login === login && !('passwordHash' in u)), true);
  await pool.end();
});

test('stores: сессии создаются, находятся, удаляются по токену и пользователю', { skip: !enabled }, async () => {
  const pool = createPool({
    host: process.env.TEST_DB_HOST, port: Number(process.env.TEST_DB_PORT || 3306),
    user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD || '',
    database: process.env.TEST_DB_NAME,
  });
  await ensureSchema(pool);
  const users = createUserStore(pool);
  const sessions = createSessionStore(pool);
  const user = await users.createUser({ login: 'sess_' + Date.now(), passwordHash: 'h', isAdmin: false });
  const h1 = 'a'.repeat(64), h2 = 'b'.repeat(64);
  await sessions.create({ tokenHash: h1, userId: user.id, expiresAt: Date.now() + 60000 });
  assert.equal((await sessions.findByTokenHash(h1)).userId, user.id);
  await sessions.create({ tokenHash: h2, userId: user.id, expiresAt: Date.now() - 1 });
  await sessions.deleteExpired(Date.now());
  assert.equal(await sessions.findByTokenHash(h2), null);
  await sessions.deleteByUserId(user.id);
  assert.equal(await sessions.findByTokenHash(h1), null);
  await pool.end();
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/integration/stores.test.js`
Expected: FAIL — модули не найдены (после реализации без env тесты будут `SKIP`; это нормально локально, где нет MariaDB).

- [ ] **Step 3: Реализовать `db.js` и хранилища**

Схема в `ensureSchema` (оба `CREATE TABLE IF NOT EXISTS`):
- `users`: `id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY`, `login VARCHAR(64) NOT NULL UNIQUE`, `password_hash VARCHAR(255) NOT NULL`, `is_admin TINYINT(1) NOT NULL DEFAULT 0`, `is_blocked TINYINT(1) NOT NULL DEFAULT 0`, `created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- `sessions`: `token_hash CHAR(64) PRIMARY KEY`, `user_id INT UNSIGNED NOT NULL`, `expires_at BIGINT NOT NULL`, `created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`, `INDEX idx_sessions_user_id (user_id)`, `CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.

`createPool` использует `mysql2/promise`, `connectionLimit: 10`, `timezone: 'Z'`. `createUser` ловит `err.code === 'ER_DUP_ENTRY'` и бросает `UserAlreadyExistsError`. Все SQL-запросы — через `pool.execute` с `?`-параметрами. `deleteExpired(now)` удаляет `WHERE expires_at <= ?`. Булевы поля преобразуются в `Boolean`.

- [ ] **Step 4: Запустить тест**

Run: `node --test test/integration/stores.test.js`
Expected: без `TEST_DB_*` — все тесты SKIP, код загружается без ошибок. На стенде с MariaDB (отдельная тестовая БД) — PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/db.js src/userStore.js src/sessionStore.js test/integration/stores.test.js
git commit -m "добавить схему БД и хранилища пользователей и сессий"
```

---

## Task 5: HTTP-утилиты и HTML-шаблоны

**Files:**
- Create: `src/httpUtils.js`, `src/views.js`, `test/httpUtils.test.js`, `test/views.test.js`

**Interfaces:**
- Produces:
  - `HttpError extends Error` с `status`; `parseCookies(header) -> Record<string,string>`; `serializeCookie(name, value, { maxAgeSeconds, secure }) -> string`; `clearCookie(name, { secure }) -> string`; `readFormBody(req, { maxBytes = 16384 } = {}) -> Promise<URLSearchParams>`; `sendHtml(res, status, html)`; `sendText(res, status, text)`; `sendRedirect(res, location)`; `clientIp(req) -> string`.
  - `escapeHtml(value)`, `renderLoginPage({ error = '' } = {})`, `renderProjectsPage({ user, projects, isAdmin })`, `renderAdminPage({ currentUser, users, error = '', notice = '' })`.

- [ ] **Step 1: Написать падающие тесты**

```js
// test/httpUtils.test.js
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
```

```js
// test/views.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, renderLoginPage, renderProjectsPage, renderAdminPage } from '../src/views.js';

test('escapeHtml и страницы экранируют пользовательский HTML', () => {
  assert.equal(escapeHtml('<b>&"'), '&lt;b&gt;&amp;&quot;');
  const projectsHtml = renderProjectsPage({
    user: { login: 'anya' }, isAdmin: false,
    projects: [{ slug: 'demo', name: '<img src=x onerror=alert(1)>', description: '<script>x</script>' }],
  });
  assert.match(projectsHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(projectsHtml, /<img src=x/);
  assert.match(projectsHtml, /href="\/demo\/"/);
  assert.doesNotMatch(projectsHtml, /Проектов пока нет/);
});

test('renderProjectsPage: пустое состояние и админка', () => {
  assert.match(renderProjectsPage({ user: { login: 'anya' }, isAdmin: false, projects: [] }), /Проектов пока нет/);
  assert.match(renderProjectsPage({ user: { login: 'anya' }, isAdmin: true, projects: [] }), /href="\/admin"/);
  const adminHtml = renderAdminPage({
    currentUser: { id: 1, login: 'admin' },
    users: [{ id: 1, login: '<b>admin</b>', isAdmin: true, isBlocked: false }],
  });
  assert.match(adminHtml, /&lt;b&gt;admin&lt;\/b&gt;/);
  assert.match(adminHtml, /Создать пользователя/);
});

test('renderLoginPage экранирует ошибку', () => {
  assert.match(renderLoginPage({ error: '<b>x</b>' }), /&lt;b&gt;x&lt;\/b&gt;/);
});
```

- [ ] **Step 2: Запустить тесты и убедиться, что они падают**

Run: `node --test test/httpUtils.test.js test/views.test.js`
Expected: FAIL — модули не найдены.

- [ ] **Step 3: Реализовать модули**

- `httpUtils.js`: `readFormBody` проверяет `content-type` (иначе `HttpError(415, ...)`), читает поток чанками, при превышении лимита уничтожает поток и бросает `HttpError(413, 'Слишком большой запрос')`; `sendRedirect` — статус 303 и `Location`; `sendHtml`/`sendText` ставят `Content-Type` с `charset=utf-8` и `X-Content-Type-Options: nosniff`; `serializeCookie` формирует `name=value; Path=/; HttpOnly; SameSite=Lax; Max-Age=...` (+ `Secure`); `clientIp` берёт первый элемент `x-forwarded-for` (обрезанный), иначе `socket.remoteAddress` или `''`.
- `views.js`: полные HTML-документы с `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, встроенным `<style>` (адаптивная сетка карточек); все динамические значения через `escapeHtml`. Тексты: «Вход», «Логин», «Пароль», «Войти», «Проекты», «Выйти», «Управление пользователями», «Создать пользователя», «Заблокировать», «Разблокировать», «Сменить пароль», «Проектов пока нет.». Ссылка на админку видна только при `isAdmin`; форма выхода — `POST /logout`. В админке для собственной строки `currentUser.id === user.id` кнопка блокировки не рисуется.

- [ ] **Step 4: Запустить тесты**

Run: `node --test test/httpUtils.test.js test/views.test.js`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/httpUtils.js src/views.js test/httpUtils.test.js test/views.test.js
git commit -m "добавить HTTP-утилиты и HTML-шаблоны"
```

---

## Task 6: Команда создания администратора и тестовые фейки

**Files:**
- Create: `src/cli/createAdmin.js`, `test/createAdmin.test.js`, `test/support/fakes.js`

**Interfaces:**
- Produces:
  - `createAdmin({ login, password, userStore }) -> Promise<User>` — проверяет логин/пароль, хеширует пароль, отклоняет существующий логин ошибкой с текстом «Пользователь с таким логином уже существует».
  - `test/support/fakes.js`: `createFakeUserStore(initialUsers = []) -> UserStore`, `createFakeSessionStore() -> SessionStore` с тем же интерфейсом, что Task 4 (без SQL).

- [ ] **Step 1: Написать падающий тест**

```js
// test/createAdmin.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdmin } from '../src/cli/createAdmin.js';
import { verifyPassword } from '../src/passwords.js';
import { createFakeUserStore } from './support/fakes.js';

test('createAdmin: создаёт админа с хешем пароля', async () => {
  const store = createFakeUserStore();
  const user = await createAdmin({ login: 'boss', password: 'secret123', userStore: store });
  assert.equal(user.isAdmin, true);
  assert.equal(user.login, 'boss');
  assert.equal(await verifyPassword('secret123', (await store.findByLogin('boss')).passwordHash), true);
});

test('createAdmin: дубликат, плохой логин и короткий пароль отклоняются', async () => {
  const store = createFakeUserStore();
  await createAdmin({ login: 'boss', password: 'secret123', userStore: store });
  await assert.rejects(() => createAdmin({ login: 'boss', password: 'secret123', userStore: store }), /уже существует/);
  await assert.rejects(() => createAdmin({ login: 'x', password: 'secret123', userStore: store }), /логин/i);
  await assert.rejects(() => createAdmin({ login: 'newbie', password: 'short', userStore: store }), /8/);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/createAdmin.test.js`
Expected: FAIL — модули не найдены.

- [ ] **Step 3: Реализовать `fakes.js` и `createAdmin.js`**

- `fakes.js`: in-memory массивы; методы с теми же именами и формами, что в Task 4; `createUser` присваивает `id` по возрастанию, проверяет дубликат и бросает `UserAlreadyExistsError`; `setBlocked`, `updatePassword`, `listUsers` (без `passwordHash`), `findByLogin`, `findById`; сессии в `Map` по `tokenHash`, `deleteExpired` удаляет `expiresAt <= now`.
- `createAdmin.js`: `createAdmin` валидирует логин `/^[A-Za-z0-9._-]{3,64}$/` (ошибка содержит «логин»), вызывает `validatePassword`, проверяет `findByLogin`, затем `hashPassword` и `userStore.createUser({ login, passwordHash, isAdmin: true })`. CLI-часть (при запуске файла напрямую): читает логин из `process.argv[2]` (иначе печатает `Использование: npm run create-admin -- <логин>` и `process.exitCode = 1`), запрашивает пароль через `node:readline` интерактивно (не аргументом) с подтверждением, подключается через `loadConfig`/`createPool`/`ensureSchema`/`createUserStore`, печатает «Администратор <логин> создан», закрывает pool; при ошибке печатает сообщение и выставляет `process.exitCode = 1`.

- [ ] **Step 4: Запустить тест**

Run: `node --test test/createAdmin.test.js`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/cli/createAdmin.js test/createAdmin.test.js test/support/fakes.js
git commit -m "добавить команду создания администратора"
```

---

## Task 7: Основное приложение — вход, выход, стартовая страница

**Files:**
- Create: `src/app.js`, `test/support/testServer.js`, `test/appAuth.test.js`

**Interfaces:**
- Consumes: `loadConfig`-совместимый объект, `UserStore`, `SessionStore`, `scanProjects`/`loadProject`, пароли/токены/rate limiter/views/httpUtils.
- Produces:
  - `createApp({ config, userStore, sessionStore, projectRoot, logger = console, now = Date.now, rateLimiter = createLoginRateLimiter() }) -> (req, res) => Promise<void>`.
  - `SESSION_COOKIE_NAME = 'showcase_session'`.
  - `test/support/testServer.js`: `startTestServer(handler) -> Promise<{ baseUrl, server, close }>`, `loginAs(baseUrl, login, password, ip = '1.2.3.4') -> Promise<string>` (возвращает значение cookie `showcase_session`, бросает при неуспехе).

- [ ] **Step 1: Написать падающий тест**

```js
// test/appAuth.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/passwords.js';
import { createSessionToken, hashSessionToken, signSessionToken } from '../src/sessionTokens.js';
import { createFakeUserStore, createFakeSessionStore } from './support/fakes.js';
import { startTestServer, loginAs } from './support/testServer.js';

async function setup(t, { cookieSecure = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'showcase-app-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const p = path.join(root, 'demo');
  await fs.mkdir(p);
  await fs.writeFile(path.join(p, 'project.json'), JSON.stringify({ name: 'Демо', description: 'Описание демо' }));
  await fs.writeFile(path.join(p, 'index.html'), '<h1>demo</h1>');
  const userStore = createFakeUserStore();
  await userStore.createUser({ login: 'anya', passwordHash: await hashPassword('secret123'), isAdmin: false });
  const sessionStore = createFakeSessionStore();
  const config = { sessionSecret: 's'.repeat(64), sessionTtlMs: 7 * 24 * 3600 * 1000, cookieSecure };
  const app = createApp({ config, userStore, sessionStore, projectRoot: root, logger: { warn() {} } });
  const server = await startTestServer(app);
  t.after(() => server.close());
  return { ...server, userStore, sessionStore, config };
}

test('GET / без сессии перенаправляет на /login', async (t) => {
  const { baseUrl } = await setup(t);
  const res = await fetch(baseUrl + '/', { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login');
});

test('вход: ставит защищённую cookie и показывает проект', async (t) => {
  const { baseUrl } = await setup(t);
  const login = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'login=anya&password=secret123',
  });
  assert.equal(login.status, 303);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /showcase_session=.*HttpOnly.*SameSite=Lax/);
  const cookie = setCookie.split(';')[0];
  const home = await fetch(baseUrl + '/', { headers: { cookie } });
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /Демо/);
  assert.match(html, /Описание демо/);
});

test('вход: 5 ошибок включают ограничение, заблокированный пользователь получает 403', async (t) => {
  const { baseUrl, userStore } = await setup(t);
  for (let i = 0; i < 5; i++) {
    const r = await fetch(baseUrl + '/login', {
      method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '9.9.9.9' },
      body: 'login=anya&password=wrong',
    });
    assert.equal(r.status, 401);
  }
  const limited = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '9.9.9.9' },
    body: 'login=anya&password=secret123',
  });
  assert.equal(limited.status, 429);
  const blocked = await userStore.createUser({ login: 'blocked', passwordHash: await hashPassword('secret123'), isAdmin: false });
  await userStore.setBlocked(blocked.id, true);
  const r = await fetch(baseUrl + '/login', {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '8.8.8.8' },
    body: 'login=blocked&password=secret123',
  });
  assert.equal(r.status, 403);
  assert.match(await r.text(), /заблокирована/);
});

test('сессия: подделанная, истёкшая и заблокированная cookie отклоняются', async (t) => {
  const { baseUrl, sessionStore, userStore, config } = await setup(t);
  const anya = await userStore.findByLogin('anya');
  const { token, tokenHash } = createSessionToken();
  await sessionStore.create({ tokenHash, userId: anya.id, expiresAt: Date.now() + 60000 });
  const signed = signSessionToken(token, config.sessionSecret);
  const bad = await fetch(baseUrl + '/', { redirect: 'manual', headers: { cookie: 'showcase_session=' + signed + 'x' } });
  assert.equal(bad.status, 303);
  await sessionStore.deleteByTokenHash(tokenHash);
  await sessionStore.create({ tokenHash, userId: anya.id, expiresAt: Date.now() - 1 });
  const expired = await fetch(baseUrl + '/', { redirect: 'manual', headers: { cookie: 'showcase_session=' + signed } });
  assert.equal(expired.status, 303);
  await sessionStore.create({ tokenHash, userId: anya.id, expiresAt: Date.now() + 60000 });
  await userStore.setBlocked(anya.id, true);
  const blocked = await fetch(baseUrl + '/', { redirect: 'manual', headers: { cookie: 'showcase_session=' + signed } });
  assert.equal(blocked.status, 303);
  assert.equal(await sessionStore.findByTokenHash(tokenHash), null);
});

test('выход: удаляет сессию и очищает cookie', async (t) => {
  const { baseUrl, sessionStore, userStore, config } = await setup(t);
  const cookie = await loginAs(baseUrl, 'anya', 'secret123');
  const tokenValue = cookie.split('=')[1];
  const token = tokenValue.split('.')[0];
  const res = await fetch(baseUrl + '/logout', { method: 'POST', redirect: 'manual', headers: { cookie } });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(await sessionStore.findByTokenHash(hashSessionToken(token)), null);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/appAuth.test.js`
Expected: FAIL — модули не найдены.

- [ ] **Step 3: Реализовать `testServer.js` и `src/app.js`**

- `testServer.js`: создаёт `http.createServer(handler)`, слушает `0` на `127.0.0.1`, возвращает `baseUrl = http://127.0.0.1:<port>`, `server`, `close()`; `loginAs` делает POST `/login` с указанным IP и возвращает пару `showcase_session=...` из `set-cookie`.
- `src/app.js`: внутри `createApp` создаёт обработчик с маршрутами:
  - `GET /login` — если уже вошёл, 303 на `/`; иначе 200 `renderLoginPage`.
  - `POST /login` — если IP заблокирован rate limiter → 429 и страница входа с текстом «Слишком много попыток входа. Попробуйте позже.»; читает форму (`login` триммится); ищет пользователя; неверный логин/пароль → `recordFailure`, 401 с текстом «Неверный логин или пароль»; заблокированный пользователь с верным паролем → `recordFailure`, 403 с текстом «Учётная запись заблокирована»; успех → `reset(ip)`, `createSessionToken()`, `sessionStore.create({ tokenHash, userId: user.id, expiresAt: now() + config.sessionTtlMs })`, cookie `signSessionToken(token, config.sessionSecret)`, `Max-Age = sessionTtlMs / 1000`, `secure: config.cookieSecure`, 303 `/`.
  - `POST /logout` — если есть валидная cookie, удалить сессию по `tokenHash`; всегда `clearCookie` и 303 `/login`.
  - `GET /` — проверка сессии: cookie → `verifySessionToken` → `hashSessionToken` → `sessionStore.findByTokenHash`; если сессии нет, `expiresAt <= now()`, пользователь отсутствует или заблокирован — удалить сессию при наличии (для заблокированного/истёкшей) и 303 `/login`; иначе `scanProjects(projectRoot, { logger })` и 200 `renderProjectsPage({ user, projects, isAdmin: user.isAdmin })`.
  - Остальные `GET` → 404 `sendText` «Страница не найдена»; неизвестные методы → 404.
  - Любой `HttpError` из утилит превращается в соответствующий статус с русским текстом; непойманные ошибки → лог и 500 «Внутренняя ошибка сервера».

- [ ] **Step 4: Запустить тест**

Run: `node --test test/appAuth.test.js`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/app.js test/support/testServer.js test/appAuth.test.js
git commit -m "добавить вход, выход и стартовую страницу"
```

---

## Task 8: Админка пользователей

**Files:**
- Modify: `src/app.js`
- Create: `test/appAdmin.test.js`

**Interfaces:**
- Consumes: методы `UserStore` (`listUsers`, `createUser`, `findById`, `setBlocked`, `updatePassword`), `SessionStore.deleteByUserId`, `UserAlreadyExistsError`.
- Produces: маршруты `GET /admin`, `POST /admin/users`, `POST /admin/users/:id/block`, `POST /admin/users/:id/unblock`, `POST /admin/users/:id/password` (все требуют администратора).

- [ ] **Step 1: Написать падающий тест**

```js
// test/appAdmin.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/passwords.js';
import { createFakeUserStore, createFakeSessionStore } from './support/fakes.js';
import { startTestServer, loginAs } from './support/testServer.js';

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'showcase-admin-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const userStore = createFakeUserStore();
  const admin = await userStore.createUser({ login: 'admin', passwordHash: await hashPassword('secret123'), isAdmin: true });
  const sessionStore = createFakeSessionStore();
  const config = { sessionSecret: 's'.repeat(64), sessionTtlMs: 7 * 24 * 3600 * 1000, cookieSecure: false };
  const app = createApp({ config, userStore, sessionStore, projectRoot: root, logger: { warn() {} } });
  const server = await startTestServer(app);
  t.after(() => server.close());
  return { ...server, userStore, sessionStore, admin };
}
function post(baseUrl, url, body, cookie, ip = '1.1.1.1') {
  return fetch(baseUrl + url, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie, 'x-forwarded-for': ip }, body,
  });
}

test('админка: обычный пользователь получает 403, админ видит список', async (t) => {
  const { baseUrl, userStore } = await setup(t);
  await userStore.createUser({ login: 'anya', passwordHash: await hashPassword('secret123'), isAdmin: false });
  const userCookie = 'showcase_session=' + await loginAs(baseUrl, 'anya', 'secret123');
  assert.equal((await fetch(baseUrl + '/admin', { headers: { cookie: userCookie } })).status, 403);
  const adminCookie = 'showcase_session=' + await loginAs(baseUrl, 'admin', 'secret123', '2.2.2.2');
  const res = await fetch(baseUrl + '/admin', { headers: { cookie: adminCookie } });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /anya/);
});

test('админка: создание, дубликат, блокировка с удалением сессии, разблокировка, смена пароля', async (t) => {
  const { baseUrl, userStore, sessionStore, admin } = await setup(t);
  const adminCookie = 'showcase_session=' + await loginAs(baseUrl, 'admin', 'secret123');
  const created = await post(baseUrl, '/admin/users', 'login=newuser&password=password1', adminCookie);
  assert.equal(created.status, 303);
  const newUser = await userStore.findByLogin('newuser');
  assert.equal(newUser.isAdmin, false);
  assert.equal(await verifyPassword('password1', newUser.passwordHash), true);
  const dup = await post(baseUrl, '/admin/users', 'login=newuser&password=password1', adminCookie);
  assert.equal(dup.status, 400);
  assert.match(await dup.text(), /уже существует/);
  const weak = await post(baseUrl, '/admin/users', 'login=weakuser&password=short', adminCookie);
  assert.equal(weak.status, 400);
  const userCookie = 'showcase_session=' + await loginAs(baseUrl, 'newuser', 'password1', '3.3.3.3');
  const block = await post(baseUrl, '/admin/users/' + newUser.id + '/block', '', adminCookie);
  assert.equal(block.status, 303);
  assert.equal((await userStore.findById(newUser.id)).isBlocked, true);
  assert.equal((await fetch(baseUrl + '/', { redirect: 'manual', headers: { cookie: userCookie } })).status, 303);
  assert.equal((await post(baseUrl, '/admin/users/' + newUser.id + '/unblock', '', adminCookie)).status, 303);
  assert.equal((await userStore.findById(newUser.id)).isBlocked, false);
  assert.equal((await post(baseUrl, '/admin/users/' + newUser.id + '/password', 'password=password2', adminCookie)).status, 303);
  assert.equal(await verifyPassword('password2', (await userStore.findById(newUser.id)).passwordHash), true);
  assert.equal((await post(baseUrl, '/admin/users/' + admin.id + '/block', '', adminCookie)).status, 400);
  assert.equal((await userStore.findById(admin.id)).isBlocked, false);
});

test('админка: слишком большое тело формы даёт 413', async (t) => {
  const { baseUrl } = await setup(t);
  const adminCookie = 'showcase_session=' + await loginAs(baseUrl, 'admin', 'secret123');
  const res = await post(baseUrl, '/admin/users', 'x=' + 'a'.repeat(20000), adminCookie);
  assert.equal(res.status, 413);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/appAdmin.test.js`
Expected: FAIL — маршруты `/admin` возвращают 404/303.

- [ ] **Step 3: Добавить маршруты в `src/app.js`**

- Проверка «админ»: не вошёл → 303 `/login`; вошёл, но `!user.isAdmin` → 403 `sendText` «Доступ запрещён».
- `GET /admin` → `listUsers()` → `renderAdminPage({ currentUser: user, users })`.
- `POST /admin/users`: `login` (trim) и `password` из формы; проверить логин `/^[A-Za-z0-9._-]{3,64}$/` и `validatePassword`; ошибка → 400 с `renderAdminPage` и русским `error` (например, «Некорректный логин», текст из `validatePassword`); `hashPassword`; `createUser({ login, passwordHash, isAdmin: false })`; `UserAlreadyExistsError` → 400 «Пользователь с таким логином уже существует»; успех → 303 `/admin`.
- `POST /admin/users/:id/block`: если `id === user.id` → 400 с текстом «Нельзя заблокировать самому себе доступ»; иначе `setBlocked(id, true)` и `sessionStore.deleteByUserId(id)`; 303 `/admin`.
- `POST /admin/users/:id/unblock`: `setBlocked(id, false)`; 303 `/admin`.
- `POST /admin/users/:id/password`: `validatePassword`; ошибка → 400; `hashPassword` → `updatePassword(id, hash)`; 303 `/admin`.
- Для несуществующего `id` в block/unblock/password → 404 «Пользователь не найден».

- [ ] **Step 4: Запустить тест**

Run: `node --test test/appAdmin.test.js`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/app.js test/appAdmin.test.js
git commit -m "добавить админку управления пользователями"
```

---

## Task 9: Отдача файлов проектов после входа

**Files:**
- Modify: `src/app.js`
- Create: `test/appProjects.test.js`

**Interfaces:**
- Consumes: `loadProject(rootDir, slug)`, авторизацию из Task 7.
- Produces: `GET /<slug>/...` и `HEAD /<slug>/...` для валидного проекта после входа; отдача статических файлов из папки проекта с защитой от выхода за её пределы.

- [ ] **Step 1: Написать падающий тест**

```js
// test/appProjects.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/passwords.js';
import { createFakeUserStore, createFakeSessionStore } from './support/fakes.js';
import { startTestServer, loginAs } from './support/testServer.js';

async function setup(t) {
  const outer = await fs.mkdtemp(path.join(os.tmpdir(), 'showcase-static-'));
  t.after(() => fs.rm(outer, { recursive: true, force: true }));
  const root = path.join(outer, 'site');
  await fs.mkdir(root);
  const demo = path.join(root, 'demo');
  await fs.mkdir(path.join(demo, 'assets'), { recursive: true });
  await fs.writeFile(path.join(demo, 'project.json'), JSON.stringify({ name: 'Демо', description: 'Описание' }));
  await fs.writeFile(path.join(demo, 'index.html'), '<h1>demo page</h1>');
  await fs.writeFile(path.join(demo, 'assets', 'app.js'), 'console.log(1)');
  await fs.writeFile(path.join(outer, 'secret.txt'), 'TOP-SECRET');
  const userStore = createFakeUserStore();
  await userStore.createUser({ login: 'anya', passwordHash: await hashPassword('secret123'), isAdmin: false });
  const config = { sessionSecret: 's'.repeat(64), sessionTtlMs: 3600000, cookieSecure: false };
  const app = createApp({ config, userStore, sessionStore: createFakeSessionStore(), projectRoot: root, logger: { warn() {} } });
  const server = await startTestServer(app);
  t.after(() => server.close());
  return { ...server, root, outer };
}

test('файлы проекта: без входа 303, после входа index и вложенный файл', async (t) => {
  const { baseUrl } = await setup(t);
  assert.equal((await fetch(baseUrl + '/demo/', { redirect: 'manual' })).status, 303);
  const cookie = 'showcase_session=' + await loginAs(baseUrl, 'anya', 'secret123');
  const page = await fetch(baseUrl + '/demo/', { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /demo page/);
  const js = await fetch(baseUrl + '/demo/assets/app.js', { headers: { cookie } });
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.equal(js.headers.get('x-content-type-options'), 'nosniff');
});

test('файлы проекта: выход за папку и невалидный проект запрещены', async (t) => {
  const { baseUrl, root } = await setup(t);
  const cookie = 'showcase_session=' + await loginAs(baseUrl, 'anya', 'secret123');
  const raw = await new Promise((resolve, reject) => {
    const req = http.request(baseUrl + '/demo/%2e%2e/secret.txt', { headers: { cookie } }, (res) => {
      let body = ''; res.setEncoding('utf8'); res.on('data', (c) => body += c); res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject); req.end();
  });
  assert.ok([400, 404].includes(raw.status));
  assert.doesNotMatch(raw.body, /TOP-SECRET/);
  const bad = await fetch(baseUrl + '/BadName/', { headers: { cookie } });
  assert.equal(bad.status, 404);
  await fs.mkdir(path.join(root, 'nometa'));
  await fs.writeFile(path.join(root, 'nometa', 'index.html'), 'no meta');
  assert.equal((await fetch(baseUrl + '/nometa/', { headers: { cookie } })).status, 404);
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/appProjects.test.js`
Expected: FAIL — статика не отдаётся (404/303).

- [ ] **Step 3: Реализовать отдачу статики в `src/app.js`**

- Для `GET`/`HEAD` с путём, начинающимся с сегмента-кандидата: проверить сессию (иначе 303 `/login`); разобрать `new URL(req.url, 'http://localhost').pathname`; первый сегмент — slug, вызвать `loadProject(projectRoot, slug)`; `null` → 404.
- Остальные сегменты декодировать `decodeURIComponent` (битое кодирование → 400); отклонять сегменты с `/`, `\`, `..`, пустые (кроме завершающего слеша); пустой остаток → `index.html`; `path.resolve(project.dir, ...segments)` должен быть внутри `projectDir` (`=== projectDir` или начинается с `projectDir + path.sep`, иначе 400/404).
- `stat`: если директория — добавить `index.html` и проверить; если файла нет → 404; `HEAD` отдаёт заголовки без тела; `GET` — `fs.createReadStream`. Content-Type по расширению: `.html`, `.css`, `.js`/`.mjs`, `.json`, `.png`, `.jpg`/`.jpeg`, `.gif`, `.svg`, `.webp`, `.ico`, `.wasm`, `.txt`, `.xml`, `.woff`, `.woff2`, `.map`, иначе `application/octet-stream`; для HTML/CSS/JS/JSON добавлять `; charset=utf-8`. Заголовок `X-Content-Type-Options: nosniff`; `Cache-Control` для статики можно `no-cache` (не обязательно).
- Убедиться, что `/demo/` не конфликтует с маршрутами `/login`, `/logout`, `/admin` (сначала проверяются служебные маршруты, затем проектный slug; зарезервировать имена `login`, `logout`, `admin` как не-проекты в сканере или проверять их раньше — выберите первый вариант и добавьте `RESERVED_SLUGS = new Set(['login','logout','admin'])` в `projectScanner.js`, тест на это добавьте в `test/projectScanner.test.js`).

- [ ] **Step 4: Запустить тесты**

Run: `node --test test/appProjects.test.js test/projectScanner.test.js`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/app.js src/projectScanner.js test/appProjects.test.js test/projectScanner.test.js
git commit -m "добавить безопасную отдачу файлов проектов"
```

---

## Task 10: Сервер запуска, конфиги прода и README

**Files:**
- Create: `src/server.js`, `test/server.test.js`, `deploy/showcase.service.example`, `deploy/apache-showcase.conf.example`, `README.md`

**Interfaces:**
- Consumes: `loadConfig`, `createPool`, `ensureSchema`, `createUserStore`, `createSessionStore`, `createApp`.
- Produces: `startServer({ env = process.env, createPool: createPoolFn = createPool, ensureSchema: ensureSchemaFn = ensureSchema, appFactory = createApp } = {}) -> Promise<{ server, pool, config }>`, слушает `config.host:config.port`; при запуске как основной модуль обрабатывает `SIGTERM`/`SIGINT` и корректно закрывает сервер и pool.

- [ ] **Step 1: Написать падающий тест**

```js
// test/server.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server.js';

test('startServer: поднимает HTTP-сервер с внедрёнными зависимостями', async (t) => {
  let schemaCalls = 0;
  let poolEnded = false;
  const fakePool = { end: async () => { poolEnded = true; } };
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
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `node --test test/server.test.js`
Expected: FAIL — нет модуля `server.js`.

- [ ] **Step 3: Реализовать `src/server.js` и артефакты прода**

- `src/server.js`: создать pool и `ensureSchema`; `createUserStore(pool)`, `createSessionStore(pool)`; `appFactory({ config, userStore, sessionStore, projectRoot: process.cwd(), logger: console })`; `http.createServer(app)`; `server.listen(config.port, config.host)`; вернуть `{ server, pool, config }`. При запуске как основной модуль: `console.log('Сервер запущен на http://' + config.host + ':' + port)`; на `SIGTERM`/`SIGINT` закрыть сервер и pool и выйти; ошибку запуска залогировать и `process.exitCode = 1`.
- `deploy/showcase.service.example`: unit для systemd с `User=showcase`, `WorkingDirectory=/var/www/showcase`, `EnvironmentFile=/var/www/showcase/.env`, `ExecStart=/usr/bin/node src/server.js`, `Restart=always`, `RestartSec=5`, `NoNewPrivileges=true`; комментарий, что путь и пользователь меняются под сервер.
- `deploy/apache-showcase.conf.example`: VirtualHost для отдельного поддомена `projects.example.ru`: порт 80 редиректит на HTTPS; порт 443 с `SSLEngine on`, примерными путями к сертификатам, `ProxyPreserveHost On`, `RequestHeader set X-Forwarded-Proto "https"`, `ProxyRequests Off`, `ProxyPass / http://127.0.0.1:3000/ retry=0`, `ProxyPassReverse / http://127.0.0.1:3000/`; комментарии, что конфиг добавляется отдельным файлом и существующие VirtualHost не меняются.
- `README.md` (на русском): требования (Node 24, MariaDB 10.11), создание БД и пользователя MariaDB, копирование `.env.example` → `.env` и генерация `SESSION_SECRET` (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), `npm install`, `npm test`, `npm run create-admin -- admin`, `npm start`; как добавить проект (папка + `index.html` + `project.json`); как устроены сессии и блокировка; ссылки на `docs/specs/2026-12-31-showcase.md`, ADR и `GLOSSARY.md`; шаги деплоя (systemd + Apache vhost, ссылка на файлы-примеры).

- [ ] **Step 4: Запустить тесты и проверку синтаксиса**

Run: `node --test test/server.test.js && npm test`
Expected: PASS (интеграционные тесты БД — SKIP без `TEST_DB_*`).

- [ ] **Step 5: Коммит**

```bash
git add src/server.js test/server.test.js deploy README.md
git commit -m "добавить запуск сервера и конфигурацию деплоя"
```

---

## Финальная проверка после всех задач

- [ ] `npm test` — все тесты PASS (интеграционные БД-тесты SKIP, если нет `TEST_DB_*`).
- [ ] `node --check src/server.js` и `node --check src/cli/createAdmin.js` — без ошибок.
- [ ] Проверить вручную по чек-листу спецификации: русский интерфейс, карточки с сортировкой, пустое состояние, вход/выход, ограничение попыток, админка (создание/блокировка/разблокировка/пароль), запрет самоблокировки, файлы проекта после входа и недоступность без входа.
- [ ] Убедиться, что `.env` не попал в git (`git status`), а `.env.example` — в репозитории.