#!/usr/bin/env node
/**
 * Runs the Playwright E2E suite against a disposable local application.
 *
 * It starts `pnpm dev` with a temporary configuration of its own - a fresh
 * SQLite database, a generated administrator account and free ports - waits
 * until the API answers, runs Playwright with APP_URL, APP_USERNAME and
 * APP_PASSWORD set, then stops the application and deletes everything it
 * created. Arguments pass through, so one test file can be run alone:
 *
 *   pnpm test:e2e:app tests/playwright/crm-legal-deadline-risk.test.ts
 *
 * Nothing of a previous run is reused, so a test that creates records does not
 * change what the next run sees, and the developer's own config.yml and
 * database are never touched.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

/**
 * The command that runs pnpm with these arguments. On Windows pnpm is a .cmd
 * shim that child_process cannot start without a shell, so cmd.exe runs it
 * explicitly, with each argument quoted rather than just concatenated.
 */
function pnpmCommand(args) {
  if (process.platform !== 'win32') return ['pnpm', args];
  const quote = (arg) => {
    if (/^[\w@./:=+-]+$/.test(arg)) return arg;
    return `"${arg.replace(/"/g, '""')}"`;
  };
  const line = ['pnpm', ...args].map(quote).join(' ');
  return [process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', line]];
}

/** A free TCP port, so parallel runs on one machine do not collide. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForApp(url, child, readLog, timeoutMs = 300_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `The application stopped before it was ready.\n${readLog()}`,
      );
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`The application was not ready in time.\n${readLog()}`);
}

/** Stops the dev server, waiting for it to exit before the files are deleted. */
async function stop(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGINT');
  const stopped = await Promise.race([
    new Promise((resolve) => child.once('exit', () => resolve(true))),
    new Promise((resolve) => setTimeout(() => resolve(false), 30_000)),
  ]);
  if (!stopped) child.kill('SIGKILL');
}

// `pnpm test:e2e:app -- <args>` forwards the separator itself in some pnpm
// versions; Playwright would then treat every option after it as a file.
const forwarded = process.argv.slice(2);
if (forwarded[0] === '--') forwarded.shift();

const directory = await mkdtemp(path.join(tmpdir(), 'nocobase-crm-e2e-'));
const storage = path.join(directory, 'storage');
const configPath = path.join(directory, 'config.yml');
const credentials = {
  username: 'e2e',
  email: 'e2e@nocobase.test',
  password: randomBytes(18).toString('base64url'),
};
await mkdir(storage, { recursive: true });
await writeFile(
  configPath,
  JSON.stringify({
    database: {
      default: 'main',
      connections: {
        main: {
          dialect: 'sqlite',
          filename: path.join(storage, 'database.sqlite'),
          schemaManagement: 'managed',
          migrations: { autoRun: true },
          seeds: { autoRun: true },
        },
      },
    },
    users: { initialAdmin: credentials },
    secrets: { keys: [{ version: 1, key: randomBytes(32).toString('hex') }] },
    auth: {
      emailAndPassword: { enabled: true, autoSignIn: false },
      session: { storeSessionInDatabase: true },
      rateLimit: { enabled: false },
    },
  }),
  { mode: 0o600 },
);

const port = await freePort();
const baseUrl = `http://127.0.0.1:${port}/main`;
const appEnv = {
  ...process.env,
  APP_CONFIG_FILE: configPath,
  APP_STORAGE_DIR: storage,
  APP_SERVER_HOST: '127.0.0.1',
  APP_VITE_DEV_HOST: '127.0.0.1',
  APP_SERVER_PORT: String(port),
  NOCOBASE_DEV_ALLOW_MULTIPLE: 'true',
  NOCOBASE_STRICT_STARTUP: 'true',
  NOCOBASE_COLLECTIONS_REFRESH: '',
  INITIAL_ADMIN_USERNAME: credentials.username,
  INITIAL_ADMIN_EMAIL: credentials.email,
  INITIAL_ADMIN_PASSWORD: credentials.password,
  DB_DIALECT: 'sqlite',
  DB_FILENAME: path.join(storage, 'database.sqlite'),
};

// Migrations and seeds on a brand-new database take longer than the dev
// server waits for HTTP readiness, so they run first, without that limit.
console.log('Preparing the disposable database...');
const prepared = spawnSync(...pnpmCommand(['nocobase', 'db', 'apply']), {
  cwd: root,
  env: appEnv,
  stdio: 'inherit',
});
if (prepared.status !== 0) {
  await rm(directory, { recursive: true, force: true });
  process.exit(prepared.status ?? 1);
}

const log = [];
const app = spawn(...pnpmCommand(['dev']), {
  cwd: root,
  env: appEnv,
  stdio: ['ignore', 'pipe', 'pipe'],
});
app.stdout.on('data', (chunk) => log.push(String(chunk)));
app.stderr.on('data', (chunk) => log.push(String(chunk)));
const readLog = () => log.join('').split('\n').slice(-200).join('\n');

let exitCode = 1;
try {
  await waitForApp(`${baseUrl}/api/healthz`, app, readLog);
  console.log(`Application ready at ${baseUrl}`);
  const [testCommand, testArgs] = pnpmCommand([
    'exec',
    'playwright',
    'test',
    ...forwarded,
  ]);
  const tests = spawn(testCommand, testArgs, {
    cwd: root,
    env: {
      ...process.env,
      APP_URL: baseUrl,
      APP_USERNAME: credentials.username,
      APP_PASSWORD: credentials.password,
      // A test that must seed a technical table (one without a public create
      // API) opens this disposable database directly. It is deleted with the
      // directory when the run ends.
      E2E_DATABASE_FILE: path.join(storage, 'database.sqlite'),
    },
    stdio: 'inherit',
  });
  exitCode = await new Promise((resolve) => tests.once('exit', resolve));
} finally {
  await stop(app);
  await rm(directory, { recursive: true, force: true });
}
process.exit(exitCode ?? 1);
