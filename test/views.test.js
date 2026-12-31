import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, renderLoginPage, renderProjectsPage, renderAdminPage, isNewYear2027 } from '../src/views.js';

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

test('новогодний баннер показывается до 07.01.2027 включительно', () => {
  assert.equal(isNewYear2027(new Date(2026, 11, 31, 12)), true);
  assert.equal(isNewYear2027(new Date(2027, 0, 7, 23, 59, 59)), true);
  assert.equal(isNewYear2027(new Date(2027, 0, 8, 0, 0, 0)), false);
  assert.match(renderLoginPage({ error: '', now: new Date(2026, 11, 31) }), /С Новым 2027 годом/);
  assert.doesNotMatch(
    renderProjectsPage({ user: { login: 'anya' }, projects: [], isAdmin: false, now: new Date(2027, 0, 8) }),
    /С Новым 2027 годом/,
  );
});
