import fs from 'node:fs/promises';
import path from 'node:path';

const SLUG_RE = /^[a-z0-9][a-z0-9_-]*$/;
const IGNORED = new Set(['node_modules', 'docs', 'src', 'test', 'deploy', 'coverage']);
export const RESERVED_SLUGS = new Set(['login', 'logout', 'admin']);
const collator = new Intl.Collator('ru');

function isExcludedSlug(slug) {
  return slug.startsWith('.') || IGNORED.has(slug) || RESERVED_SLUGS.has(slug) || !SLUG_RE.test(slug);
}

async function lstatOrNull(filePath) {
  try {
    return await fs.lstat(filePath);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
      return null;
    }
    throw err;
  }
}

async function readProject(projectDir, slug) {
  const jsonStat = await lstatOrNull(path.join(projectDir, 'project.json'));
  const indexStat = await lstatOrNull(path.join(projectDir, 'index.html'));

  if (!jsonStat && !indexStat) {
    return null;
  }
  if (!jsonStat || !jsonStat.isFile()) {
    throw new Error('нет обычного файла project.json');
  }
  if (!indexStat || !indexStat.isFile()) {
    throw new Error('нет обычного файла index.html');
  }

  const raw = await fs.readFile(path.join(projectDir, 'project.json'), 'utf8');
  let meta;
  try {
    meta = JSON.parse(raw);
  } catch {
    throw new Error('некорректный JSON в project.json');
  }
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
    throw new Error('project.json должен содержать JSON-объект');
  }

  const { name, description } = meta;
  if (typeof name !== 'string' || name.trim() === '') {
    throw new Error('в project.json не задано непустое поле name');
  }
  if (typeof description !== 'string' || description.trim() === '') {
    throw new Error('в project.json не задано непустое поле description');
  }

  return {
    slug,
    name: name.trim(),
    description: description.trim(),
    projectDir,
  };
}

export async function scanProjects(rootDir, { logger = console } = {}) {
  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
  const projects = [];

  for (const entry of entries) {
    const slug = entry.name;
    if (!entry.isDirectory() || isExcludedSlug(slug)) {
      continue;
    }

    const projectDir = path.join(rootDir, slug);
    try {
      const project = await readProject(projectDir, slug);
      if (project) {
        projects.push(project);
      }
    } catch (err) {
      logger.warn(`Проект «${slug}» пропущен: ${err.message}`);
    }
  }

  return projects.sort((a, b) => collator.compare(a.name, b.name));
}

export async function loadProject(rootDir, slug) {
  if (typeof slug !== 'string' || isExcludedSlug(slug)) {
    return null;
  }

  const projectDir = path.join(rootDir, slug);
  try {
    const stat = await fs.lstat(projectDir);
    if (!stat.isDirectory()) {
      return null;
    }
    return await readProject(projectDir, slug);
  } catch {
    return null;
  }
}