# Витрина проектов

Небольшой сайт, который показывает список самостоятельных проектов и открывает каждый из них по ссылке.
Доступ к стартовой странице и файлам проектов — только после входа по логину и паролю; администратор управляет пользователями в админке.

Подробности: [дизайн](docs/specs/2026-12-31-showcase.md), [глоссарий](GLOSSARY.md) и ADR:

- [Apache как reverse proxy перед Node.js](docs/adr/0001-apache-reverse-proxy-for-node.md)
- [Папка проекта на диске как источник списка проектов](docs/adr/0002-filesystem-as-project-registry.md)
- [MariaDB для пользователей и сессий](docs/adr/0003-mariadb-for-users-and-sessions.md)

## Требования

- Node.js 24 (проверено на 24.24), ESM. На сервере Node и npm должны быть установлены системно (например, из NodeSource) и доступны пользователю `showcase`: установка через `nvm` в домашнем каталоге другого пользователя не подходит, иначе `sudo -u showcase ... npm` и systemd (`/usr/bin/node`) не найдут Node. Проверка: `sudo -u showcase -H node --version` и `sudo -u showcase -H npm --version`.
- MariaDB 10.11
- Для прода: Ubuntu 24.04, Apache 2.4, systemd

## Локальная установка

1. Создайте базу и пользователя MariaDB:

```sql
CREATE DATABASE showcase CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'showcase'@'localhost' IDENTIFIED BY 'надёжный-пароль';
GRANT ALL PRIVILEGES ON showcase.* TO 'showcase'@'localhost';
FLUSH PRIVILEGES;
```

2. Скопируйте `.env.example` в `.env` и заполните значения. Оставьте `NODE_ENV=development` для локального запуска по HTTP: при `NODE_ENV=production` cookie получает флаг `Secure`, и браузер не отправит её по HTTP. Секрет для подписи cookie сгенерируйте командой:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Результат впишите в `SESSION_SECRET` (не короче 32 символов; значение-заглушку `change-me` сервер отклонит). Файл `.env` в git не попадает. Команды `npm start` и `npm run create-admin` загружают `.env` автоматически (`node --env-file-if-exists=.env`); переменные окружения, заданные в оболочке явно, имеют приоритет над файлом.

3. Установите зависимости и прогоните тесты:

```bash
npm install
npm test
```

Интеграционные тесты БД пропускаются, если не заданы переменные `TEST_DB_*` (см. `test/integration/stores.test.js`).

4. Создайте первого администратора (пароль вводится интерактивно):

```bash
npm run create-admin -- admin
```

5. Запустите сервер:

```bash
npm start
```

Сервер слушает `127.0.0.1:3000` и создаёт таблицы в базе автоматически при старте (повторный запуск безопасен).

## Как добавить проект

Проект — это папка внутри `projects/` в корне репозитория. Имя папки становится адресом `/<имя>/` и должно подходить под `^[a-z0-9][a-z0-9_-]*$`.
Имена `login`, `logout`, `admin` зарезервированы за сайтом.

1. Создайте папку, например `projects/my-project`.
2. Положите в неё `index.html` и `project.json`.
3. В `project.json` укажите непустые строковые поля `name` и `description`:

```json
{
  "name": "Мой проект",
  "description": "Краткое описание того, что делает проект"
}
```

Список проектов пересобирается при каждом открытии стартовой страницы, без кеша.
Папки без `project.json` и `index.html` молча пропускаются; папки с неполными или некорректными файлами не показываются, а ошибка пишется в лог сервера.
Служебные папки (`.git`, `node_modules`, `docs`, `src`, `test`, `deploy`, `coverage` и все скрытые) игнорируются.

Папки проектов не отдаются Apache напрямую — все файлы отдаёт Node после проверки сессии.

## Пользователи, сессии и блокировка

- Пользователи и сессии хранятся в MariaDB; пароли — только в виде хеша `scrypt` (N=16384, r=8, p=1, ключ 64 байта).
- Логин: `^[A-Za-z0-9._-]{3,64}$`, пароль: от 8 до 128 символов.
- После входа выдаётся подписанная cookie `showcase_session` с флагами `HttpOnly`, `SameSite=Lax`, `Path=/`; в продакшене (`NODE_ENV=production`) — ещё и `Secure`. Срок жизни сессии — 7 дней.
- Самостоятельной регистрации нет: пользователей создаёт администратор в веб-админке `/admin` (создание, блокировка/разблокировка, смена пароля). Первый администратор создаётся командой `npm run create-admin -- <логин>`.
- Блокировка сразу завершает активные сессии пользователя, а сервер проверяет состояние пользователя при каждом запросе, поэтому заблокированный пользователь теряет доступ немедленно. Администратор не может заблокировать сам себя.
- Вход ограничен: 5 неудачных попыток за 15 минут с одного IP (берётся первый адрес из `X-Forwarded-For`, иначе адрес соединения; слишком длинный заголовок игнорируется), после чего ответ `429`. Apache в примере конфигурации перезаписывает `X-Forwarded-For` адресом соединения через `RequestHeader set X-Forwarded-For "expr=%{REMOTE_ADDR}"` (модуль `headers`), поэтому клиент не может подделать IP.
- Вход и выход доступны по адресам `/login` и `POST /logout`.

## Деплой на сервер (Ubuntu, systemd, Apache)

### Подготовка каталога, пользователя и клонирование

1. Создайте системного пользователя `showcase` (без интерактивного входа) и каталог `/var/www/showcase`:

```bash
sudo useradd --system --user-group --home-dir /var/www/showcase --shell /usr/sbin/nologin showcase
sudo mkdir -p /var/www/showcase
sudo chown -R showcase:showcase /var/www/showcase
```

2. Клонируйте репозиторий от имени `showcase` в этот каталог:

```bash
sudo -u showcase -H git clone https://github.com/Zhen72/alesja.git /var/www/showcase
```

Каталог до клонирования должен быть пустым. Если репозиторий станет приватным, заранее настройте для пользователя `showcase` доступ к нему (deploy key или токен).

3. Назначьте права на каталог и файлы:

```bash
sudo chown -R showcase:showcase /var/www/showcase
sudo chmod 750 /var/www/showcase
```

Сервис работает от имени `showcase`, поэтому у этого пользователя должны быть права на чтение кода и папок проектов. После создания `.env` закройте его от других пользователей: `sudo chmod 600 /var/www/showcase/.env`. Новые папки проектов на сервере создавайте от имени `showcase` или после копирования выполняйте `sudo chown -R showcase:showcase /var/www/showcase/projects/<папка-проекта>`.

### Настройка и запуск

4. Создайте базу и пользователя MariaDB, как описано выше.

5. Установите зависимости без dev-частей, создайте `.env` и заполните его:

```bash
sudo -u showcase -H sh -c 'cd /var/www/showcase && npm ci --omit=dev'
sudo -u showcase -H sh -c 'cd /var/www/showcase && cp .env.example .env'
sudo chmod 600 /var/www/showcase/.env
```

Отредактируйте `/var/www/showcase/.env` от имени `showcase` (например, `sudo -u showcase -H nano /var/www/showcase/.env`): обязательно замените `NODE_ENV=development` на `NODE_ENV=production` (иначе cookie не получит флаг `Secure`), заполните `DB_*` и сгенерируйте новый `SESSION_SECRET`. Файл `.env` читают и `npm run create-admin`, и systemd через `EnvironmentFile`; явно заданные переменные окружения имеют приоритет.

6. Создайте первого администратора (пароль вводится интерактивно):

```bash
sudo -u showcase -H sh -c 'cd /var/www/showcase && npm run create-admin -- admin'
```

7. Установите unit-файл по образцу `deploy/showcase.service.example`:

```bash
sudo cp deploy/showcase.service.example /etc/systemd/system/showcase.service
sudo systemctl daemon-reload
sudo systemctl enable --now showcase
sudo systemctl status showcase
```

Сервер слушает `127.0.0.1:3000`, перезапускается при падении (`Restart=always`, `RestartSec=5`), работает с `NoNewPrivileges=true` и корректно завершается по `SIGTERM`/`SIGINT`.

8. Настройте отдельный VirtualHost Apache для поддомена (например, `projects.example.ru`) по образцу `deploy/apache-showcase.conf.example`: порт 80 перенаправляет на HTTPS, порт 443 терминирует TLS и проксирует запросы в Node на `127.0.0.1:3000`. Существующие VirtualHost не изменяются — конфиг добавляется отдельным файлом:

```bash
sudo a2enmod ssl headers proxy proxy_http
sudo cp deploy/apache-showcase.conf.example /etc/apache2/sites-available/showcase.conf
# отредактируйте домен и пути к сертификатам в showcase.conf
sudo a2ensite showcase
sudo apache2ctl configtest
sudo systemctl reload apache2
```

Модуль `mod_headers` (уже включён в `a2enmod ... headers`) нужен не только для `X-Forwarded-Proto`, но и для перезаписи `X-Forwarded-For` адресом реального клиента: без него клиент мог бы подделать IP и обойти ограничение попыток входа.

Не используйте в новом VirtualHost сертификат существующего проекта (например, пути вида `/etc/letsencrypt/live/swl.devval.work.gd-0001/...`): сертификат Let's Encrypt выдан на конкретные имена доменов, и для нового поддомена браузер покажет ошибку. Новому поддомену нужен отдельный сертификат.

### Сертификат Let's Encrypt для нового поддомена

1. Создайте DNS-запись A для нового поддомена (например, `projects.example.ru`) на тот же IP сервера и дождитесь обновления DNS.
2. Временно подключите только HTTP-VirtualHost для этого поддомена: блок `<VirtualHost *:80>` с `ServerName` и `ProxyPass`, без блока `*:443`. Выполните `sudo apache2ctl configtest` и `sudo systemctl reload apache2`.
3. Получите отдельный сертификат через certbot (он уже установлен на сервере, если там есть другие Let's Encrypt-сайты):
```bash
sudo certbot certonly --apache -d projects.example.ru --deploy-hook "systemctl reload apache2"
```
4. Посмотрите, какие пути создал certbot: для нового поддомена обычно это `/etc/letsencrypt/live/projects.example.ru/fullchain.pem` и `privkey.pem`, но если имя уже занято, certbot добавит суффикс (например, `-0001`). Проверьте:
```bash
sudo certbot certificates
sudo ls -l /etc/letsencrypt/live/
```
5. Замените временный конфиг на полный вариант из `deploy/apache-showcase.conf.example`: укажите домен, реальные пути к `fullchain.pem`/`privkey.pem` и при необходимости `Include /etc/letsencrypt/options-ssl-apache.conf`. Затем:
```bash
sudo apache2ctl configtest
sudo systemctl reload apache2
curl -I https://projects.example.ru
```
Продление сертификата выполняет таймер certbot; `--deploy-hook` перезагрузит Apache после обновления.

Порт 3000 наружу не открывается — Node доступен только с локального адреса.
Папки проектов не должны быть доступны через другие VirtualHost Apache: их отдаёт только Node после проверки сессии.

### Обновление кода на сервере

```bash
sudo -u showcase -H git -C /var/www/showcase pull
sudo -u showcase -H sh -c 'cd /var/www/showcase && npm ci --omit=dev'
sudo systemctl restart showcase
```
