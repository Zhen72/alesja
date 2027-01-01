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

test('scanProjects: отсутствие папки проектов даёт пустой список', async (t) => {
  const root = await setup(t);
  assert.deepEqual(await scanProjects(path.join(root, 'projects')), []);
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
test('зарезервированные имена login, logout, admin не считаются проектами', async (t) => {
  const root = await setup(t);
  for (const slug of ['login', 'logout', 'admin']) {
    await makeProject(root, slug);
  }
  await makeProject(root, 'demo');
  const projects = await scanProjects(root, { logger: { warn() {} } });
  assert.deepEqual(projects.map((p) => p.slug), ['demo']);
  assert.equal(await loadProject(root, 'login'), null);
  assert.equal(await loadProject(root, 'logout'), null);
  assert.equal(await loadProject(root, 'admin'), null);
});

test('loadProject: служебные и скрытые папки не отдаются как проекты', async (t) => {
  const root = await setup(t);
  const excluded = ['node_modules', 'docs', 'src', 'test', 'deploy', 'coverage', '.hidden'];
  for (const slug of excluded) {
    await makeProject(root, slug);
  }
  await makeProject(root, 'demo');
  for (const slug of excluded) {
    assert.equal(await loadProject(root, slug), null, slug);
  }
  assert.equal((await loadProject(root, 'demo')).slug, 'demo');
});
