import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import * as files from 'node:fs/promises';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import childProcess from 'node:child_process';
import { promisify } from 'node:util';
import timers from 'node:timers/promises';

const directory = process.env['DEV_STACK_DIR'];
const recordFile = `${process.env.HOME}/operations`;
const running = new Map();
let nextPid = 900000;
let switchedOn = false;
let failureRaised = false;
const containers = new Set();
const webReadyMs = process.env['START_WEB_READY_MS'];
let elapsedMs = 0;
let webPid;
let routinesPid;

if (process.env['START_RESTORE_PROCESSES'] === '1') {
  for (const name of readdirSync(directory)) {
    if (!name.endsWith('.pid')) continue;
    const pid = Number(readFileSync(`${directory}/${name}`, 'utf8').split(' ')[0]);
    running.set(pid, name.slice(0, -4));
  }
  const previous = JSON.parse(readFileSync(`${process.env.HOME}/services.json`, 'utf8'));
  switchedOn = previous.switchedOn;
  for (const name of previous.containers) containers.add(name);
}

if (webReadyMs) {
  async function advanceClock(milliseconds) {
    elapsedMs += milliseconds;
  }
  function clockNow() {
    return elapsedMs;
  }
  timers.setTimeout = advanceClock;
  Object.defineProperty(performance, 'now', { value: clockNow });
}

function record(message) {
  appendFileSync(recordFile, `${message}\n`);
}
function snapshot() {
  const state = { processes: [...running.values()], containers: [...containers], switchedOn };
  writeFileSync(`${process.env.HOME}/services.json`, JSON.stringify(state));
}
function failureAt(stage) {
  record(stage);
  if (process.env['START_FAILURE'] === stage && !failureRaised) {
    failureRaised = true;
    throw new Error(`Fixture failure: ${stage}`);
  }
}

const realExec = promisify(childProcess.execFile);
async function execute(command, args, options) {
  if (command === 'openssl')
    return realExec(command, args, { ...options, env: { PATH: process.env.TEST_OPENSSL_PATH } });
  record(`exec ${command} ${args.join(' ')}`);
  if (args.includes('infra/dev-stack/journey.ts')) {
    throw new Error('Automated journey reached');
  }
  if (args.includes('upgrade-handlers')) {
    const operation = args.at(-1);
    record(`budget-upgrade ${operation} ${options.env.BUDGET_SETTLEMENT_URL}`);
    record(`upgrade-custody ${Boolean(options?.env?.CONNECTION_CUSTODY_FILE)}`);
    if (process.env.START_UPGRADE_FAILURE === '1' && args.includes('--dry-run')) {
      throw new Error('private database URL: postgres://secret@fixture.invalid');
    }
    if (process.env.START_APPLY_FAILURE === '1' &&
        args.includes('--confirm-writers-stopped')) {
      throw new Error('private database URL: postgres://secret@fixture.invalid');
    }
    const unsafe = process.env.START_UPGRADE_REPORT === 'unsafe';
    const changed = unsafe || process.env.START_UPGRADE_REPORT === 'safe';
    const plan = changed ? [{ handler: 'example', addedTypes: [],
      removedTypes: ['old'], eventCount: unsafe ? 2 : 0 }] : [];
    const report = { dryRun: true, manifestChanged: changed, plan, failedJobs: [] };
    return { stdout: `${JSON.stringify(report)}\n`, stderr: '' };
  }
  let stdout = '';
  if (command === 'tailscale') {
    if (args[0] === 'serve' && switchedOn) failureAt('after-switch-on');
    if (args[0] === 'status') {
      const tailscaleIPs = ['100.121.102.47', 'fd7a:115c:a1e0::1234'];
      stdout = JSON.stringify({ Self: {
        DNSName: 'owner.example.test.', TailscaleIPs: tailscaleIPs,
      } });
    } else {
      stdout = '{}';
    }
  }
  if (command === 'ss') {
    stdout = process.env['START_LISTENER'] ?? '';
  }
  if (command === 'kubectl') {
    if (args.includes('view')) stdout = '{"clusters":[{"cluster":{}}]}';
    else if (args.includes('namespace')) stdout = 'fixture-namespace';
    else stdout = 'fixture';
  }
  if (command === 'docker' && args.includes('compose')) {
    const services = ['postgres', 'nats', 'minio', 'clamav', 'scanner', 'openfga', 'models'];
    if (args.includes('ps')) stdout = [...containers].join('\n');
    for (const service of services) {
      if (args.includes('up') && args.includes(service)) containers.add(service);
      if (args.includes('stop') && args.includes(service)) containers.delete(service);
    }
    if (args.includes('down')) containers.clear();
    snapshot();
  }
  return { stdout, stderr: '' };
}
function execFixture() { throw new Error('Use the asynchronous command fixture'); }
execFixture[promisify.custom] = execute;
childProcess.execFile = execFixture;
let modelMemoryGeneration;
function checkKeyFiles(args, env)
{
  const gateway = args.includes('infra/dev-stack/private-services.ts');
  const server = args.includes('apps/server/src/main.ts');
  if (!server)
    assert.equal(env.GATEWAY_KEY_CHECK_URL, undefined);
  if (!gateway)
    assert.equal(env.GATEWAY_KEY_CHECK_PORT, undefined);
  if (!gateway && !server) {
    assert.equal(env.GATEWAY_KEY_CHECK_CA_FILE, undefined);
    assert.equal(env.GATEWAY_KEY_CHECK_CERT_FILE, undefined);
    assert.equal(env.GATEWAY_KEY_CHECK_KEY_FILE, undefined);
    return;
  }
  const root = `${directory}/gateway-key-check`;
  const name = gateway ? 'gateway' : 'server';
  assert.equal(env.GATEWAY_KEY_CHECK_CA_FILE, `${root}/ca.crt`);
  assert.equal(env.GATEWAY_KEY_CHECK_CERT_FILE, `${root}/${name}.crt`);
  assert.equal(env.GATEWAY_KEY_CHECK_KEY_FILE, `${root}/${name}.key`);
  record(`key-check ${name} ${env.GATEWAY_KEY_CHECK_URL ?? env.GATEWAY_KEY_CHECK_PORT}`);
}
function spawnFixture(_command, args, options) {
  checkKeyFiles(args, options.env);
  record(`spawn ${args.join(' ')}`);
  assert.equal(options.env.MODEL_DECISION_URL, undefined);
  if (!args.includes('apps/server/src/main.ts'))
    assert.equal(options.env.GATEWAY_COMMAND_URL, undefined);
  if (args.includes('dispatcher'))
  {
    record(`maintenance-url ${options.env.GATEWAY_MAINTENANCE_URL}`);
    record(`budget-url ${options.env.BUDGET_SETTLEMENT_URL}`);
  }
  else
    assert.equal(options.env.BUDGET_SETTLEMENT_URL, undefined);

  if (!args.includes('infra/dev-stack/private-services.ts')) {
    assert.equal(options.env.BUDGET_SETTLEMENT_PORT, undefined);
    assert.equal(options.env.TOOL_DISPATCH_PORT, undefined);
    assert.equal(options.env.GATEWAY_COMMAND_PORT, undefined);
    assert.equal(options.env.GATEWAY_MAINTENANCE_PORT, undefined);
  }

  if (args.includes('infra/dev-stack/private-services.ts')) {
    record(`command-port ${options.env.GATEWAY_COMMAND_PORT}`);
    record(`maintenance-port ${options.env.GATEWAY_MAINTENANCE_PORT}`);
    record(`budget-port ${options.env.BUDGET_SETTLEMENT_PORT}`);
    record(`dispatch-port ${options.env.TOOL_DISPATCH_PORT}`);
    assert.equal(options.env.MEMORY_MCP_UPSTREAM, '127.0.0.1:48000');
    assert(options.env.TOKEN_SIGNING_KEY_FILE.endsWith('/token-signing-key.pem'));
    modelMemoryGeneration = options.env.MEMORY_MCP_GENERATION;
    assert(modelMemoryGeneration);
    record('memory-route-configured');
  }
  if (args.includes('dispatcher') || args.includes('memory')) {
    const role = args.includes('dispatcher') ? 'dispatcher' : 'memory';
    const memorySetting = options.env.MEMORY_KEY_DIRECTORY ?? 'absent';
    record(`memory-setting ${role} ${memorySetting}`);
  }
  if (args.includes('dispatcher')) {
    record(`dispatcher-custody ${Boolean(options.env.CONNECTION_CUSTODY_FILE)}`);
    assert.equal(options.env.CONTENT_DATABASE_URL, 'postgres://fixture.invalid/server');
    assert.equal(options.env.DATABASE_URL, 'postgres://fixture.invalid/dispatcher');
  }
  if (args.includes('apps/server/src/main.ts')) {
    record(`command-url ${options.env.GATEWAY_COMMAND_URL}`);
    assert.equal(options.env.MEMORY_MCP_GENERATION, modelMemoryGeneration);
    const scannerConfigured = Boolean(options.env.SCANNER_URL && options.env.SCANNER_CA_FILE);
    record(`scanner-configured ${scannerConfigured}`);
  }
  const child = new EventEmitter();
  child.pid = nextPid++;
  child.unref = function unref() {};
  running.set(child.pid, args.join(' '));
  if (args.includes('dispatcher') && options.env.DEV_DISPATCHER_READY_FILE &&
      process.env.START_MARKER_MISSING !== '1') {
    writeFileSync(options.env.DEV_DISPATCHER_READY_FILE, String(child.pid));
  }
  if (args.includes('serve') || args.some((argument) => argument.endsWith('/web-server.mjs'))) {
    webPid = child.pid;
  }
  if (args.includes('routines')) routinesPid = child.pid;
  snapshot();
  function spawned() { child.emit('spawn'); }
  queueMicrotask(spawned);
  return child;
}
childProcess.spawn = spawnFixture;
const originalRead = files.readFile;
async function readFixture(path, ...args) {
  const match = /^\/proc\/(\d+)\/stat$/u.exec(String(path));
  if (!match) return originalRead(path, ...args);
  const webExitMs = process.env['START_WEB_EXIT_MS'];
  if (webExitMs && elapsedMs >= Number(webExitMs)) running.delete(webPid);
  if (process.env['START_ROUTINES_EXIT'] === '1' && switchedOn) running.delete(routinesPid);
  if (!running.has(Number(match[1]))) {
    const error = new Error('Fixture process stopped');
    error.code = 'ENOENT';
    throw error;
  }
  const fields = Array(22).fill('0');
  fields[0] = 'S';
  fields[16] = '10';
  fields[19] = 'fixture-start';
  return `${match[1]} (fixture) ${fields.join(' ')}`;
}
const fsDefault = (await import('node:fs/promises')).default;
fsDefault.readFile = readFixture;
process.kill = function killFixture(pid) {
  assert(pid < 0, 'Only fake process groups may be stopped');
  record(`stop ${running.get(-pid)}`);
  running.delete(-pid);
  snapshot();
  return true;
};
syncBuiltinESMExports();
Object.defineProperty(process.stdin, 'isTTY', { value: true });

async function fetchFixture(url) {
  record(`health ${url}`);

  if (webPid && String(url).endsWith('/org/integrations') && webReadyMs) {
    if (elapsedMs < Number(webReadyMs)) return new Response('building', { status: 503 });
    record(`website-ready ${elapsedMs}`);
  }
  return new Response('ready');
}
globalThis.fetch = fetchFixture;

const configSource = `
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
export const directory = process.env.DEV_STACK_DIR;
export const root = process.cwd();
export const base = { PATH: '/nonexistent', HOME: process.env.HOME, DEV_STACK_ID: 'owner' };
export async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}
export async function save(name, value) { await writeFile(directory + '/' + name, value); }
export async function readEnv(name) {
  const text = await readFile(directory + '/' + name + '.env', 'utf8');
  const values = {};
  for (const line of text.split('\\n')) {
    const split = line.indexOf('=');
    if (split >= 0) values[line.slice(0, split)] = line.slice(split + 1);
  }
  return values;
}
export async function writeEnv(name, values) {
  const lines = [];
  for (const [key, value] of Object.entries(values)) lines.push(key + '=' + value);
  await save(name + '.env', lines.join('\\n') + '\\n');
  if (name === 'dispatcher' && values.CONNECTION_CUSTODY_FILE)
    globalThis.startFixture.record('budget-preparation ' + values.BUDGET_SETTLEMENT_URL);
  if (name === 'settings' && values.DEV_REAL_PROVIDER === '1') {
    globalThis.startFixture.failureAt('saved-real-mode');
  }
}
export async function prepareDirectory() { await mkdir(directory, { recursive: true }); }
export async function generate(origin) {
  if (await exists(directory + '/settings.env')) return;
  await writeEnv('settings', { ORIGIN: origin, SILO_ID: 'fixture',
    OPENFGA_API_URL: 'https://fga.invalid', SERVER_PORT: '48000', MODEL_GATEWAY_PORT: '43000' });
  for (const name of ['admin', 'projection', 'server', 'command', 'dispatcher', 'minio']) {
    await writeEnv(name, { DATABASE_URL: 'postgres://fixture.invalid/' + name });
  }
  await save('database-ready', 'ready');
}
export async function authEnv() { return {}; }
`;
const replacements = new Map([
  ['/infra/dev-stack/config.ts', configSource],
  ['/infra/dev-stack/ports.ts', 'export async function checkPorts() { globalThis.startFixture.failureAt("infrastructure-check"); }'],
  ['/infra/dev-stack/scanner-settings.ts', `export async function scannerSettings() {
    return { SCANNER_URL: 'https://127.0.0.1:25099/scan/upload',
      SCANNER_CA_FILE: '/fixture/scanner-ca.crt' };
  }
  export async function scannerReady() { return process.env.START_SCANNER_MISSING !== '1'; }`],
  ['/infra/dev-stack/model-network.ts', 'export async function modelFirewall() {}'],
  ['/infra/dev-stack/minio-tokens.ts', 'export async function issueMinioLease() {}'],
  ['/infra/dev-stack/provider-setup.ts', 'export async function setupDevProvider(settings, path) { await globalThis.startFixture.setup(path); }'],
]);
const packages = new Map([
  ['minio', 'export class Client { async bucketExists() { return true; } async setBucketLifecycle() {} }'],
  ['pg', 'export class Pool {}'],
  ['@opencrane/auth-tokens', 'export async function tokenIssuer() { return { jwks: {} }; }'],
  ['@opencrane/authz/client', 'export async function createStore() { return { silo: "fixture", apiUrl: "https://fga.invalid", storeId: "fixture", authorizationModelId: "fixture" }; }'],
  ['@opencrane/event-store/model-event', `export function envelope(silo, subject, type, data) {
      return { silo, subject, type, data };
    }`],
  ['@opencrane/event-store/jetstream', `export async function connectEventStore() {
    return { store: {
      async head(subject) { return subject?.startsWith('budget-') ? 0 : 1; },
      async append({ event }) {
        globalThis.startFixture.recordBudgetEvent(event);
        return { status: 'appended' };
      },
    }, async close() {} };
  }`],
  ['@opencrane/tools-catalogue/memory-policy', `export async function installMemoryPolicy(_store, silo) {
      globalThis.startFixture.failureAt('memory-policy-installation');
      globalThis.startFixture.record('memory-policy-installed ' + silo);
    }`],
  ['@opencrane/tools-review/choices', 'export function readToolPolicy() {}'],
  ['@opencrane/models-providers-turns', `export async function managedProviderCallsEnabled() {
      globalThis.startFixture.record('provider-verification');
      return globalThis.startFixture.isSwitchedOn();
    }`],
]);
async function setup(path) {
  assert.equal(path, '/synthetic-key-file');
  const settings = readFileSync(`${directory}/settings.env`, 'utf8');
  record(`mode-at-provider-check ${settings.includes('DEV_REAL_PROVIDER=1') ? 'real' : 'stub'}`);
  switchedOn = true;
  snapshot();
  const signal = process.env['START_SIGNAL'];
  if (signal) process.emit(signal);
}
function recordBudgetEvent(event) {
  record('initial-budget-event');
  writeFileSync(`${process.env.HOME}/budget-event.json`, JSON.stringify(event));
}
function isSwitchedOn() { return switchedOn; }
globalThis.startFixture = { failureAt, setup, record, recordBudgetEvent, isSwitchedOn };
function resolve(specifier, context, nextResolve) {
  if (packages.has(specifier)) return { url: `fixture:${specifier}`, shortCircuit: true };
  return nextResolve(specifier, context);
}
function load(url, context, nextLoad) {
  let source = packages.get(url.slice('fixture:'.length));
  for (const [suffix, replacement] of replacements) {
    if (url.endsWith(suffix)) source = replacement;
  }
  if (source !== undefined) return { format: 'module', source, shortCircuit: true };
  return nextLoad(url, context);
}
const hooks = { resolve, load };
registerHooks(hooks);
snapshot();
