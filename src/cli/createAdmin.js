import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Writable } from 'node:stream';
import { hashPassword, validatePassword } from '../passwords.js';
import { loadConfig } from '../config.js';
import { createPool, ensureSchema } from '../db.js';
import { createUserStore, UserAlreadyExistsError } from '../userStore.js';

const LOGIN_RE = /^[A-Za-z0-9._-]{3,64}$/;
const USAGE = 'Использование: npm run create-admin -- <логин>';

export async function createAdmin({ login, password, userStore }) {
  if (typeof login !== 'string' || !LOGIN_RE.test(login)) {
    throw new Error(
      'Некорректный логин: длина 3–64 символа, допустимы латинские буквы, цифры, точка, дефис и подчёркивание',
    );
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    throw new Error(passwordError);
  }

  if (await userStore.findByLogin(login)) {
    throw new UserAlreadyExistsError();
  }

  const passwordHash = await hashPassword(password);
  return userStore.createUser({ login, passwordHash, isAdmin: true });
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

function createPrompter() {
  const mutedOutput = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const rl = readline.createInterface({
    input: process.stdin,
    output: mutedOutput,
    terminal: Boolean(process.stdin.isTTY),
  });

  const lines = [];
  const waiters = [];
  let closed = false;

  rl.on('line', (line) => {
    const waiter = waiters.shift();
    if (waiter) {
      waiter.resolve(line);
    } else {
      lines.push(line);
    }
  });

  rl.on('close', () => {
    closed = true;
    while (waiters.length) {
      waiters.shift().reject(new Error('Ввод пароля прерван'));
    }
  });

  rl.on('SIGINT', () => {
    rl.close();
    process.exit(130);
  });

  return {
    async ask(question) {
      process.stdout.write(question);
      try {
        if (lines.length) {
          return lines.shift();
        }
        if (closed) {
          throw new Error('Ввод пароля прерван');
        }
        return await new Promise((resolve, reject) => {
          waiters.push({ resolve, reject });
        });
      } finally {
        process.stdout.write('\n');
      }
    },
    close() {
      rl.close();
    },
  };
}

async function runCli(argv) {
  const login = argv[0];
  if (!login) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const prompter = createPrompter();
  let password;
  try {
    password = await prompter.ask('Пароль: ');
    const confirmation = await prompter.ask('Повторите пароль: ');
    if (password !== confirmation) {
      throw new Error('Пароли не совпадают');
    }
  } finally {
    prompter.close();
  }

  const config = loadConfig();
  const pool = createPool(config.db);
  try {
    await ensureSchema(pool);
    const userStore = createUserStore(pool);
    await createAdmin({ login, password, userStore });
    console.log(`Администратор ${login} создан`);
  } finally {
    await pool.end();
  }
}

if (isMainModule()) {
  runCli(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
