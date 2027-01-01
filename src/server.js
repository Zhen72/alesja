import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { createPool, ensureSchema } from './db.js';
import { createUserStore } from './userStore.js';
import { createSessionStore } from './sessionStore.js';
import { createApp } from './app.js';

const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

export async function startServer({
  env = process.env,
  createPool: createPoolFn = createPool,
  ensureSchema: ensureSchemaFn = ensureSchema,
  appFactory = createApp,
  logger = console,
  now = Date.now,
  sessionCleanupIntervalMs = SESSION_CLEANUP_INTERVAL_MS,
} = {}) {
  const config = loadConfig(env);
  const pool = createPoolFn(config.db);

  try {
    await ensureSchemaFn(pool);

    const userStore = createUserStore(pool);
    const sessionStore = createSessionStore(pool);

    async function cleanupExpiredSessions() {
      try {
        await sessionStore.deleteExpired(now());
      } catch (err) {
        logger.warn?.('Не удалось удалить просроченные сессии:', err?.message ?? err);
      }
    }

    await cleanupExpiredSessions();

    const app = appFactory({
      config,
      userStore,
      sessionStore,
      projectRoot: path.join(process.cwd(), 'projects'),
      logger,
    });

    const server = http.createServer(app);
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(config.port, config.host);
    });

    const cleanupTimer = setInterval(() => {
      cleanupExpiredSessions();
    }, sessionCleanupIntervalMs);
    cleanupTimer.unref();
    server.once('close', () => clearInterval(cleanupTimer));

    return { server, pool, config };
  } catch (err) {
    try {
      await pool.end();
    } catch {
      // Ошибку закрытия pool не подменяем исходной ошибкой запуска.
    }
    throw err;
  }
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

async function stopServer(server, pool) {
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  await pool.end();
}

if (isMainModule()) {
  startServer()
    .then(({ server, pool, config }) => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : config.port;
      console.log(`Сервер запущен на http://${config.host}:${port}`);

      let stopping = false;
      const handleSignal = () => {
        if (stopping) {
          return;
        }
        stopping = true;
        stopServer(server, pool)
          .then(() => {
            process.exit(0);
          })
          .catch((err) => {
            console.error('Ошибка при остановке сервера:', err);
            process.exit(1);
          });
      };

      process.on('SIGTERM', handleSignal);
      process.on('SIGINT', handleSignal);
    })
    .catch((err) => {
      console.error('Ошибка запуска сервера:', err);
      process.exitCode = 1;
    });
}
