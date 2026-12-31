export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

const STYLES = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #1f2933; background: #f5f7fa; line-height: 1.5; }
  a { color: #1d4ed8; }
  .topbar { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; padding: 0.75rem 1.25rem; background: #fff; border-bottom: 1px solid #d9e2ec; }
  .topbar .brand { font-weight: 700; text-decoration: none; color: inherit; margin-right: auto; }
  .topbar .user { color: #52606d; }
  .topbar form { margin: 0; }
  main { max-width: 1000px; margin: 0 auto; padding: 1.5rem 1.25rem; }
  h1 { font-size: 1.5rem; margin: 0 0 1rem; }
  h2 { font-size: 1.15rem; margin: 0 0 0.5rem; }
  button { font: inherit; cursor: pointer; padding: 0.4rem 0.8rem; border: 1px solid #bcccdc; border-radius: 6px; background: #fff; color: inherit; }
  button.primary { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }
  input { font: inherit; width: 100%; padding: 0.45rem 0.6rem; border: 1px solid #bcccdc; border-radius: 6px; }
  label { display: block; margin-bottom: 0.75rem; }
  label span { display: block; margin-bottom: 0.25rem; font-size: 0.9rem; color: #52606d; }
  .error { padding: 0.6rem 0.8rem; border-radius: 6px; background: #fde8e8; color: #9b1c1c; }
  .notice { padding: 0.6rem 0.8rem; border-radius: 6px; background: #e3f9e5; color: #1f6f43; }
  .card-login { max-width: 360px; margin: 3rem auto; background: #fff; padding: 1.5rem; border-radius: 10px; box-shadow: 0 1px 4px rgba(0,0,0,0.08); }
  .grid { list-style: none; padding: 0; margin: 0; display: grid; gap: 1rem; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
  .card { background: #fff; padding: 1rem; border-radius: 10px; box-shadow: 0 1px 4px rgba(0,0,0,0.08); }
  .card p { margin: 0; color: #52606d; }
  .empty { color: #52606d; }
  .new-year { padding: 0.6rem 1rem; text-align: center; font-weight: 700; color: #fff; background: linear-gradient(90deg, #b91c1c, #d97706, #15803d); }
  .panel { background: #fff; padding: 1rem; border-radius: 10px; box-shadow: 0 1px 4px rgba(0,0,0,0.08); margin-bottom: 1.5rem; }
  .user-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.75rem; }
  .user-row { background: #fff; padding: 1rem; border-radius: 10px; box-shadow: 0 1px 4px rgba(0,0,0,0.08); display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; }
  .user-row .info { margin-right: auto; }
  .user-row .meta { color: #52606d; font-size: 0.9rem; }
  .user-row form { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0; align-items: center; }
  .user-row input { width: auto; min-width: 150px; }
  @media (max-width: 600px) { main { padding: 1rem; } .user-row input { width: 100%; } }
`;

export function isNewYear2027(now = new Date()) {
  return now >= new Date(2026, 11, 20) && now < new Date(2027, 0, 8);
}

function page(title, body, now = new Date()) {
  const newYearBanner = isNewYear2027(now)
    ? '<div class="new-year" role="status">🎄 С Новым 2027 годом! ✨</div>'
    : '';
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>${STYLES}</style>
</head>
<body>
${newYearBanner}
${body}
</body>
</html>
`;
}

function topbar(user, isAdmin) {
  const adminLink = isAdmin ? ' <a href="/admin">Управление пользователями</a>' : '';
  return `<header class="topbar">
    <a class="brand" href="/">Проекты</a>
    <span class="user">${escapeHtml(user?.login ?? '')}</span>${adminLink}
    <form method="post" action="/logout"><button type="submit">Выйти</button></form>
  </header>`;
}

export function renderLoginPage({ error = '', now = new Date() } = {}) {
  const errorHtml = error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : '';
  return page('Вход', `<main class="card-login">
    <h1>Вход</h1>
    ${errorHtml}
    <form method="post" action="/login">
      <label><span>Логин</span><input type="text" name="login" autocomplete="username" required autofocus></label>
      <label><span>Пароль</span><input type="password" name="password" autocomplete="current-password" required></label>
      <button class="primary" type="submit">Войти</button>
    </form>
  </main>`, now);
}

export function renderProjectsPage({ user, projects = [], isAdmin = false, now = new Date() }) {
  const content = projects.length === 0
    ? '<p class="empty">Проектов пока нет.</p>'
    : `<ul class="grid">${projects.map((project) => `
      <li class="card">
        <h2><a href="/${escapeHtml(project.slug)}/">${escapeHtml(project.name)}</a></h2>
        <p>${escapeHtml(project.description)}</p>
      </li>`).join('')}
    </ul>`;
  return page('Проекты', `${topbar(user, isAdmin)}
  <main>
    <h1>Проекты</h1>
    ${content}
  </main>`, now);
}

export function renderAdminPage({ currentUser, users = [], error = '', notice = '', now = new Date() }) {
  const errorHtml = error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : '';
  const noticeHtml = notice ? `<p class="notice">${escapeHtml(notice)}</p>` : '';
  const rows = users.map((user) => {
    const id = escapeHtml(user.id);
    const isSelf = currentUser?.id === user.id;
    const blockForm = isSelf
      ? ''
      : `<form method="post" action="/admin/users/${id}/${user.isBlocked ? 'unblock' : 'block'}"><button type="submit">${user.isBlocked ? 'Разблокировать' : 'Заблокировать'}</button></form>`;
    return `<li class="user-row">
      <div class="info">
        <strong>${escapeHtml(user.login)}</strong>
        <div class="meta">${user.isAdmin ? 'Администратор' : 'Пользователь'} · ${user.isBlocked ? 'Заблокирован' : 'Активен'}</div>
      </div>
      ${blockForm}
      <form method="post" action="/admin/users/${id}/password">
        <input type="password" name="password" placeholder="Новый пароль" aria-label="Новый пароль для ${escapeHtml(user.login)}" required>
        <button type="submit">Сменить пароль</button>
      </form>
    </li>`;
  }).join('');
  return page('Управление пользователями', `${topbar(currentUser, true)}
  <main>
    <h1>Управление пользователями</h1>
    ${errorHtml}
    ${noticeHtml}
    <section class="panel">
      <h2>Создать пользователя</h2>
      <form method="post" action="/admin/users">
        <label><span>Логин</span><input type="text" name="login" autocomplete="off" required></label>
        <label><span>Пароль</span><input type="password" name="password" autocomplete="new-password" required></label>
        <button class="primary" type="submit">Создать пользователя</button>
      </form>
    </section>
    <ul class="user-list">${rows}</ul>
  </main>`, now);
}
