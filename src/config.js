const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_SECRET_PLACEHOLDERS = new Set(['change-me', 'replace-with-at-least-32-characters']);

function requireNonEmpty(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Не задана обязательная переменная окружения ${name}`);
  }
  return value;
}

function parsePort(value, name, defaultValue, { allowZero }) {
  if (value === undefined) {
    return defaultValue;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new Error(`Некорректное значение ${name}: ожидается целое число`);
  }
  const port = Number(value);
  const min = allowZero ? 0 : 1;
  if (!Number.isInteger(port) || port < min || port > 65535) {
    throw new Error(`Некорректное значение ${name}: допустимый диапазон ${min}..65535`);
  }
  return port;
}

export function loadConfig(env = process.env) {
  const port = parsePort(env.PORT, 'PORT', 3000, { allowZero: true });
  const dbPort = parsePort(env.DB_PORT, 'DB_PORT', 3306, { allowZero: false });

  const dbHost = requireNonEmpty(env, 'DB_HOST');
  const dbUser = requireNonEmpty(env, 'DB_USER');
  const dbName = requireNonEmpty(env, 'DB_NAME');
  const dbPassword = env.DB_PASSWORD ?? '';

  const sessionSecret = env.SESSION_SECRET;
  if (
    typeof sessionSecret !== 'string' ||
    sessionSecret.length < 32 ||
    SESSION_SECRET_PLACEHOLDERS.has(sessionSecret.trim())
  ) {
    throw new Error('SESSION_SECRET должен быть строкой не короче 32 символов и не значением-заглушкой');
  }

  return {
    host: '127.0.0.1',
    port,
    db: {
      host: dbHost,
      port: dbPort,
      user: dbUser,
      password: dbPassword,
      database: dbName,
    },
    sessionSecret,
    sessionTtlMs: SESSION_TTL_MS,
    cookieSecure: env.NODE_ENV === 'production',
  };
}
