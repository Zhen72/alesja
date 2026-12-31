import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('package.json: start и create-admin загружают .env через Node', async () => {
  const pkg = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts.start, /--env-file-if-exists=\.env\b/);
  assert.match(pkg.scripts['create-admin'], /--env-file-if-exists=\.env\b/);
});

test('env-file: .env загружается, явные переменные окружения имеют приоритет, отсутствие файла не мешает', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'showcase-env-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const envFile = path.join(dir, '.env');
  await fs.writeFile(envFile, 'SHOWCASE_TEST_FROM_FILE=file\nSHOWCASE_TEST_OVERRIDE=file\n', 'utf8');

  const env = { ...process.env, SHOWCASE_TEST_OVERRIDE: 'env' };
  delete env.SHOWCASE_TEST_FROM_FILE;
  const result = spawnSync(
    process.execPath,
    [
      `--env-file-if-exists=${envFile}`,
      '-e',
      'console.log(JSON.stringify({ fromFile: process.env.SHOWCASE_TEST_FROM_FILE, override: process.env.SHOWCASE_TEST_OVERRIDE }))',
    ],
    { env, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { fromFile: 'file', override: 'env' });

  const missing = spawnSync(
    process.execPath,
    [`--env-file-if-exists=${path.join(dir, 'missing.env')}`, '-e', 'console.log("ok")'],
    { env, encoding: 'utf8' },
  );
  assert.equal(missing.status, 0, missing.stderr);
  assert.equal(missing.stdout.trim(), 'ok');
});
