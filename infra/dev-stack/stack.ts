/** @file Start and stop the local silo and keep each service on the ports assigned to its stack. */

import { prepareConnectionCustody, prepareConnectionCustodyFile } from './connection-custody-setup.ts';
import './stack-entry.ts';
import { fleetProviderRefusal, requireAutomatedJourney, requireFleetStandInProvider,
  runsCoreAtStartup } from './journey-guard.ts';
import { issueMinioLease } from './minio-tokens.ts';
import { ensureKeyCheckCredentials, keyCheckFiles } from './key-check-certificates.ts';
import { memoryGatewayGeneration } from './memory-generation.ts';
import { Client } from 'minio';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmod, copyFile, mkdir, open, readFile, readdir, realpath, rm, stat } from 'node:fs/promises';
import { isIP } from 'node:net';
import { setPriority } from 'node:os';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { tokenIssuer } from '@opencrane/auth-tokens';
import { stackId, secondary, project, namespace, ports as defaultPorts, localOrigin } from './identity.ts';
import { checkPorts } from './ports.ts';
import { modelFirewall } from './model-network.ts';
import { createStore } from '@opencrane/authz/client';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { managedProviderCallsEnabled } from '@opencrane/models-providers-turns';
import { envelope } from '@opencrane/event-store/model-event';
import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { base, directory, exists, generate, readEnv, root, save, writeEnv, prepareDirectory, authEnv } from './config.ts';
import { checkProviderMode, modelsEnvironment, startupCeilings } from './models-environment.ts';
import { scannerReady, scannerSettings } from './scanner-settings.ts';
import { setupDevProvider } from './provider-setup.ts';
import { ownerRunRefusal, requireOwnerRun } from './owner-run.ts';
import { approvalJourneyTool } from './journey-tool-policy.ts';
import { monitorJourneyProgress, type CommandProgressMonitor } from './journey-progress.ts';
import { installPackage, packagedSlotIsBusy, preparePackage, removePackage,
  rollbackPackage, upgradePackage,
  requireOwner, verifyPackageOwner } from './packaged.ts';
import { packageCommandMessage } from './package-error.ts';
import { createTarget, removeTarget, targetConnection, targetRecorded } from './target.ts';
import { upgradeBeforeApps } from './handler-upgrade.ts';
import { dispatcherReady } from './dispatcher-ready.ts';

const exec = promisify(execFile);
const dispatcherRecoveryFile = `${directory}/dispatcher-recovery`;
// Keep a claim for 15 minutes because claim.sh exits before stack startup can finish.
const CLAIM_GRACE_PERIOD_MS = 15 * 60 * 1000;
const memoryKeyDirectory = process.env['MEMORY_KEY_DIRECTORY']?.trim();
const ownerMemorySettings = !secondary && memoryKeyDirectory
  ? { MEMORY_KEY_DIRECTORY: memoryKeyDirectory }
  : {};
const publicUpgradeMessages = new Set([
  'Handler upgrade preview failed. Run npm run ops -- upgrade-handlers --dry-run ' +
    'with data services up.',
  'Handler subscriptions need maintenance. Run npm run ops -- upgrade-handlers --dry-run, ' +
    'then npm run ops -- upgrade-handlers --confirm-writers-stopped after checking the plan.',
  'Handler upgrade failed. Run npm run ops -- upgrade-handlers --dry-run ' +
    'and check stopped services.',
  'Dispatcher is not consuming events. Run npm run ops -- upgrade-handlers --dry-run ' +
    'with data services up, then check the dispatcher log.',
]);

function includedProcess(name: string) {
  return !secondary || (name !== 'models' && name !== 'model-stub');
}

const names = ['members', 'mcp-catalogue', 'computers', 'conversations', 'files', 'budgets',
  'audit', 'routines', 'minio-tokens', 'model-stub', 'models', 'dispatcher', 'server',
  'web', 'connection-custody'].filter(includedProcess);
if (secondary) {
  names.push('memory-mcp-proxy');
}
if (secondary || ownerMemorySettings.MEMORY_KEY_DIRECTORY) {
  names.push('memory');
}
type OwnerStartup = {
  abort: AbortController;
  processes: Map<number, string | undefined>;
  containers: Set<string>;
  namespaces: Set<string>;
  serveStarted: boolean;
};
let ownerStartup: OwnerStartup | undefined;

function checkStartupInterruption() {
  ownerStartup?.abort.signal.throwIfAborted();
}

async function restoreProviderMode(previousMode: string | undefined) {
  if (!await exists(`${directory}/settings.env`)) return;
  const settings = await readEnv('settings');
  if (previousMode === undefined) {
    delete settings['DEV_REAL_PROVIDER'];
  } else {
    settings['DEV_REAL_PROVIDER'] = previousMode;
  }
  await writeEnv('settings', settings);
}

async function stopLaunchedProcesses(startup: OwnerStartup) {
  for (const [pid, started] of startup.processes) {
    const current = await fingerprint(pid);
    if (!current || (started !== undefined && current !== started)) continue;
    process.kill(-pid, 'SIGTERM');
    async function stopped() {
      return await fingerprint(pid) !== current;
    }
    await wait(stopped, 'started process');
  }
}

async function rollbackOwnerStart(startup: OwnerStartup, previousMode: string | undefined) {
  const failures: unknown[] = [];
  async function attempt(operation: () => Promise<unknown>) {
    try {
      await operation();
    } catch (error) {
      failures.push(error);
    }
  }
  async function processes() {
    await stopLaunchedProcesses(startup);
  }
  async function containers() {
    if (startup.containers.size) await compose('stop', ...startup.containers);
  }
  async function namespaces() {
    if (startup.namespaces.size) {
      await run('kubectl', ['delete', 'namespace', ...startup.namespaces,
        '--ignore-not-found', '--wait=true', '--timeout=180s']);
    }
  }
  async function serve() {
    if (startup.serveStarted) {
      await run('sudo', ['-n', 'tailscale', 'serve', '--https=443', 'off']);
    }
  }
  async function mode() {
    await restoreProviderMode(previousMode);
  }
  // Attempt every cleanup step, including restoration when another stop fails.
  await attempt(processes);
  await attempt(containers);
  await attempt(namespaces);
  await attempt(serve);
  await attempt(mode);
  if (failures.length) throw new AggregateError(failures, 'Owner startup cleanup incomplete');
}

/** Track every process started for the owner so an interrupted setup can release it. */
async function startOwnerReal(fresh: boolean) {
  let previousMode: string | undefined;
  if (await exists(`${directory}/settings.env`)) {
    previousMode = (await readEnv('settings'))['DEV_REAL_PROVIDER'];
  }
  const startup: OwnerStartup = {
    abort: new AbortController(), processes: new Map<number, string | undefined>(), containers: new Set(),
    namespaces: new Set(), serveStarted: false,
  };
  function interrupt() {
    startup.abort.abort(new Error('Owner startup interrupted'));
  }
  ownerStartup = startup;
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    await up(fresh);
    checkStartupInterruption();
  } catch (error) {
    // Finish startup before cleanup so an interrupted operation cannot restart a service.
    ownerStartup = undefined;
    await rollbackOwnerStart(startup, previousMode);
    throw error;
  } finally {
    ownerStartup = undefined;
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}
async function run(command: string, args: string[],
  env: Record<string, string> = base, timeout = 180_000,
  progress?: CommandProgressMonitor) {
  checkStartupInterruption();
  let commandArguments = args;
  if (command === 'kubectl') commandArguments = ['--context=k3d-ocn', ...args];
  const options = {
    cwd: root, env, timeout, signal: ownerStartup?.abort.signal,
    maxBuffer: 8 * 1024 * 1024,
  };
  if (progress) {
    options.timeout = 0;
  }
  let disposeProgress: (() => void) | undefined;
  // Capture output in private files: database URLs and provider errors can contain secrets.
  try {
    const pending = exec(command, commandArguments, options);
    disposeProgress = progress?.(pending.child, timeout);
    const result = await pending;
    return result.stdout;
  } catch (error) {
    await save('last-error.log', String(error));
    throw new Error(`${command} failed; see the private last-error.log`, { cause: error });
  } finally {
    disposeProgress?.();
  }
}

/** Remember which services this startup owns so a failure leaves earlier containers alone. */
async function compose(...args: string[]) {
  if (ownerStartup && args[0] === 'up') {
    const current = await compose('ps', '--services', '--status', 'running');
    const trimmed = current.trim();
    const running = new Set(trimmed.split('\n'));
    for (const service of args.slice(1)) {
      if (!service.startsWith('-') &&
          (!running.has(service) || args.includes('--force-recreate'))) {
        ownerStartup.containers.add(service);
      }
    }
  }
  const composeEnvironment = { ...base, DEV_STACK_ROOT: root,
    DEV_STACK_UID: String(process.getuid!()), DEV_STACK_GID: String(process.getgid!()),
    // Older settings can lack private ports when Compose first stops the previous stack.
    GATEWAY_KEY_CHECK_PORT: defaultPorts['GATEWAY_KEY_CHECK_PORT']!,
    GATEWAY_COMMAND_PORT: defaultPorts['GATEWAY_COMMAND_PORT']!,
    GATEWAY_MAINTENANCE_PORT: defaultPorts['GATEWAY_MAINTENANCE_PORT']!,
    BUDGET_SETTLEMENT_PORT: defaultPorts['BUDGET_SETTLEMENT_PORT']!,
    SCANNER_PORT: defaultPorts['SCANNER_PORT']! };
  return run('docker', ['compose', '--project-name', project,
    '--env-file', `${directory}/settings.env`, '-f', 'infra/dev-stack/compose.yaml',
    ...(secondary ? ['-f', 'infra/dev-stack/compose.secondary.yaml'] : []), ...args],
  composeEnvironment);
}
async function wait(check: () => Promise<boolean>, name: string,
  timeoutMs = secondary ? 120_000 : 60_000) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    checkStartupInterruption();
    if (await check()) {
      checkStartupInterruption();
      return;
    }
    await delay(500);
  }
  throw new Error(`Timed out waiting for ${name}`);
}
async function healthy(url: string) {
  try { return (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; }
}
async function fingerprint(pid: number) {
  try {
    const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return fields[0] === 'Z' ? undefined : fields[19];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}
async function processNiceValue(pid: number): Promise<number> {
  const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return Number(fields[16]);
}
async function processId(name: string) {
  const file = `${directory}/${name}.pid`;
  if (!(await exists(file))) return undefined;
  const [pid, start] = (await readFile(file, 'utf8')).split(' ');
  return start && await fingerprint(Number(pid)) === start ? Number(pid) : undefined;
}
type StackOwner = {
  worktree: string;
  startedAt: number;
  pid?: number;
  processStart?: string;
};
/** Keep the owner file's key and value paired when building the lookup by name. */
function ownerField(line: string): [string, string] {
  const separator = line.indexOf('=');
  return [line.slice(0, separator), line.slice(separator + 1)];
}
async function readStackOwner(): Promise<StackOwner | undefined> {
  const ownerFile = `${directory}/stack-owner`;
  if (!await exists(ownerFile)) return undefined;
  const contents = await readFile(ownerFile, 'utf8');
  if (!contents.startsWith('worktree=')) {
    return { worktree: contents, startedAt: 0 };
  }
  const trimmedContents = contents.trim();
  const lines = trimmedContents.split('\n');
  const entries = lines.map(ownerField);
  const fields = Object.fromEntries(entries);
  if (!fields['worktree']) throw new Error('Invalid secondary stack owner file');
  let startedAt = 0;
  if (fields['startedAt']) {
    startedAt = Date.parse(fields['startedAt']);
    if (!Number.isFinite(startedAt)) {
      throw new Error('Invalid secondary stack owner file');
    }
  }
  const pid = Number(fields['pid']);
  const processStart = fields['processStart'];
  return {
    worktree: fields['worktree']!,
    startedAt,
    ...(Number.isInteger(pid) && pid > 0 ? { pid } : {}),
    ...(processStart ? { processStart } : {}),
  };
}
async function stackOwnerRecord(pid: number) {
  const processStart = await fingerprint(pid);
  const startRecord = processStart ? `processStart=${processStart}\n` : '';
  return `worktree=${root}\npid=${pid}\nstartedAt=${new Date().toISOString()}\n${startRecord}`;
}
async function ownerProcessIsRunning(owner: StackOwner | undefined) {
  if (!owner?.pid) return false;
  if (owner.processStart) return await fingerprint(owner.pid) === owner.processStart;
  try {
    process.kill(owner.pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return true;
    throw error;
  }
}
async function stackProcessIsRunning() {
  const pids = await Promise.all(names.map(processId));
  if (pids.some((pid) => pid !== undefined)) return true;
  try {
    const dockerArguments = [
      'ps', '--filter', `label=com.docker.compose.project=${project}`,
      '--filter', 'status=running', '--quiet',
    ];
    const result = await exec('docker', dockerArguments, { env: base, timeout: 10_000 });
    return result.stdout.trim().length > 0;
  } catch {
    // Treat an unavailable Docker daemon as busy; reclaim only when containers are checked.
    return true;
  }
}
async function slotIsFree() {
  const owner = await readStackOwner();
  if (!owner && await stat(directory).then(() => true, () => false)) return false;
  if (owner && Date.now() - owner.startedAt < CLAIM_GRACE_PERIOD_MS) {
    return false;
  }
  if (await ownerProcessIsRunning(owner)) return false;
  if (await packagedSlotIsBusy()) return false;
  return !await stackProcessIsRunning();
}
async function start(name: string, args: string[], env: Record<string, string>) {
  checkStartupInterruption();
  if (await processId(name)) return;
  const log = await open(`${directory}/${name}.log`, 'a', 0o600);
  try {
    const child = spawn(process.execPath, args, { cwd: name === 'web' ? `${root}/apps/web` : root, env: { ...base, ...(secondary ? { NODE_OPTIONS: `--max-old-space-size=${name === 'web' ? 768 : 256}` } : {}), ...env }, detached: true,
      stdio: ['ignore', log.fd, log.fd] });
    if (child.pid) ownerStartup?.processes.set(child.pid, undefined);
    await once(child, 'spawn');
    const pid = child.pid!;
    ownerStartup?.processes.set(pid, await fingerprint(pid));
    if (name === 'web') {
      const niceValue = await processNiceValue(pid);
      // Avoid changing a priority the parent already lowered for this web process.
      if (niceValue < 10) setPriority(pid, 10);
    }
    await save(`${name}.pid`, `${pid} ${await fingerprint(pid)}`);
    child.unref();
  } finally { await log.close(); }
}
type ServeStatus = { TCP?: Record<string, unknown>, Web?: Record<string, { Handlers?: Record<string, unknown> }> };
async function serveOwnership(settings: Record<string, string>) {
  const status = JSON.parse(await run('tailscale', ['serve', 'status', '--json'])) as ServeStatus;
  const web = Object.entries(status.Web ?? {}).filter(([address]) => address.endsWith(':443'));
  if (status.TCP?.['443'] === undefined && !web.length) return 'absent';
  const expected = `http://127.0.0.1:${settings['WEB_PORT']}`;
  const tcp = status.TCP?.['443'] as { HTTPS?: boolean } | undefined;
  const handlers = web[0]?.[1].Handlers;
  const handler = handlers?.['/'] as { Proxy?: string } | undefined;
  return tcp?.HTTPS === true && Object.keys(tcp).length === 1
    && web.length === 1 && web[0]?.[0] === `${new URL(settings['ORIGIN']!).hostname}:443`
    && handlers && Object.keys(handlers).length === 1
    && handler?.Proxy === expected && Object.keys(handler).length === 1 ? 'owned' : 'foreign';
}
async function stop() {
  if (!secondary && await exists(`${directory}/settings.env`)) {
    const settings = await readEnv('settings');
    const ownership = await serveOwnership(settings);
    if (ownership === 'foreign') throw new Error(`Refusing to remove HTTPS :443 Serve handler: expected ${settings['ORIGIN']} to map to 127.0.0.1:${settings['WEB_PORT']}`);
    if (ownership === 'owned') await run('sudo', ['-n', 'tailscale', 'serve', '--https=443', 'off']);
  }
  await rm(`${directory}/serve-owned`, { force: true });
  await stopSavedProcesses();
  if (!secondary) await modelFirewall(false);
  if (await exists(`${directory}/settings.env`)) await compose('down', '--remove-orphans');
}
async function stopProcesses(processes: string[]) {
  for (const name of processes) {
    const pid = await processId(name);
    if (pid) {
      process.kill(-pid, 'SIGTERM');
      await wait(async () => !(await processId(name)), name);
    }
    await rm(`${directory}/${name}.pid`, { force: true });
  }
}
async function stopSavedProcesses() {
  const files = await readdir(directory);
  function isProcessRecord(file: string) {
    return file.endsWith('.pid');
  }
  function processName(file: string) {
    return file.slice(0, -4);
  }
  // Stop processes from this stack's saved records, even when current settings omit a worker.
  const records = files.filter(isProcessRecord);
  const processes = records.map(processName);
  await stopProcesses(processes.reverse());
}
async function initialiseDatabase() {
  if (await exists(`${directory}/database-ready`)) return;
  const env = await readEnv('admin');
  const pool = new Pool({ connectionString: env['DATABASE_URL'] });
  try {
    const passwords = JSON.parse(await readFile(`${directory}/passwords.json`, 'utf8')) as Record<string, string>;
    for (const role of ['projection', 'server', 'dispatcher', 'openfga']) {
      if (!(await pool.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role])).rows.length) {
        const password = passwords[role];
        if (!password || !/^[a-f0-9]{64}$/u.test(password)) throw new Error('Invalid generated password');
        await pool.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
      }
    }
    for (const [db, owner] of [['projections', 'projection'], ['handlers', 'dispatcher'], ['openfga', 'openfga']]) {
      if (!(await pool.query('SELECT 1 FROM pg_database WHERE datname=$1', [db])).rows.length) {
        await pool.query(`CREATE DATABASE ${db} OWNER ${owner}`);
      }
      await pool.query(`REVOKE CONNECT ON DATABASE ${db} FROM PUBLIC`);
      await pool.query(`GRANT CONNECT ON DATABASE ${db} TO ${owner}${db === 'projections' ? ', server' : ''}`);
    }
  } finally { await pool.end(); }
  const projection = new Pool({ connectionString: (await readEnv('projection'))['DATABASE_URL'] });
  try {
    await projection.query('GRANT USAGE ON SCHEMA public TO server');
    await projection.query('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO server');
  } finally { await projection.end(); }
  await save('database-ready', 'ready');
}
function prefixed(values: Record<string, string>, prefix: string) {
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [`${prefix}${name}`, value]));
}

async function prepareMemoryGateway(serverPort: string): Promise<Record<string, string>> {
  const generation = await memoryGatewayGeneration(directory);
  const memory = { MEMORY_MCP_GENERATION: generation,
    MEMORY_MCP_UPSTREAM: `127.0.0.1:${serverPort}`,
    TOKEN_SIGNING_KEY_FILE: `${directory}/token-signing-key.pem` };
  if (!secondary) {
    return memory;
  }
  await mkdir(`${directory}/models`, { recursive: true, mode: 0o700 });
  const proxy = { MEMORY_MCP_SOCKET: `${directory}/models/memory.sock`, SERVER_PORT: serverPort };
  const args = ['--experimental-strip-types', 'infra/dev-stack/memory-proxy-main.ts'];
  await start('memory-mcp-proxy', args, proxy);
  return { ...memory, ...proxy };
}

async function provisionComputers(settings: Record<string, string>) {
  if (secondary) {
    // Keep one extra disk so a repeat can retain saved data and start a new shared assistant.
    const quota = {
      apiVersion: 'v1',
      kind: 'ResourceQuota',
      metadata: { name: 'journey-limit', namespace },
      spec: {
        hard: {
          pods: '6',
          'limits.memory': '3Gi',
          persistentvolumeclaims: '6',
          'requests.storage': '6Gi',
        },
      },
    };
    // Record the planned computer resources before creating anything in Kubernetes.
    await save('quota.json', JSON.stringify(quota));
  }
  if (!(await run('kubectl', ['get', 'namespace', namespace, '--ignore-not-found', '-o', 'name'])).trim()) {
    ownerStartup?.namespaces.add(namespace);
    await run('kubectl', ['create', 'namespace', namespace]);
  }
  if (secondary) {
    await run('kubectl', ['apply', '-f', `${directory}/quota.json`]);
  }
  await run('node', ['infra/dev-stack/computer-admission.mjs', namespace]);
  await run('kubectl', ['-n', namespace, 'apply', '-f', 'infra/dev-stack/computer-worker-rbac.yaml']);
  await run('kubectl', ['-n', namespace, 'apply', '-f', 'apps/computer/sandbox-template.json']);
  await run('kubectl', ['-n', namespace, 'apply', '-f', 'apps/computer/network-policy.json']);
  await run('kubectl', ['-n', namespace, 'apply', '-f', 'infra/dev-stack/computer-pool.json']);
  // Keep service Pods, such as the model gateway, outside the namespace whose admission policy
  // only accepts Pods that match the computer template.
  const gatewayNamespace = `${namespace}-gateway`;
  if (!(await run('kubectl', ['get', 'namespace', gatewayNamespace, '--ignore-not-found', '-o', 'name'])).trim()) {
    ownerStartup?.namespaces.add(gatewayNamespace);
    await run('kubectl', ['create', 'namespace', gatewayNamespace]);
  }
  let modelHost = `host.k3d.internal:${settings['MODEL_GATEWAY_PORT'] ?? '43000'}`;
  if (secondary) {
    const container = (await compose('ps', '-q', 'nats')).trim();
    const address = (await run('docker', ['inspect', '--format', '{{(index .NetworkSettings.Networks "k3d-ocn").IPAddress}}', container])).trim();
    if (!/^\d+\.\d+\.\d+\.\d+$/u.test(address)) throw new Error('Missing private model address');
    modelHost = `${address}:${settings['MODEL_GATEWAY_PORT']}`;
  }
  await save('gateway.yaml', (await readFile(`${root}/infra/dev-stack/gateway.yaml`, 'utf8'))
    .replace('host.k3d.internal:43000', modelHost));
  await run('kubectl', ['-n', gatewayNamespace, 'apply', '-f', `${directory}/gateway.yaml`]);
  await run('kubectl', ['-n', gatewayNamespace, 'rollout', 'status', 'deployment/gateway', '--timeout=120s']);
  const address = (await run('kubectl', ['-n', gatewayNamespace, 'get', 'service/gateway', '-o', 'jsonpath={.spec.clusterIP}'])).trim();
  await save('computer-runtime.json', JSON.stringify({ apiVersion: 'v1', kind: 'ConfigMap',
    metadata: { name: 'computer-runtime', namespace }, data: { gateway: `http://${address}:3000` } }));
  await run('kubectl', ['apply', '-f', `${directory}/computer-runtime.json`]);
  await save('model-egress.json', JSON.stringify({ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name: 'model-gateway', namespace }, spec: { podSelector: { matchLabels: { app: 'computer' } },
      policyTypes: ['Egress'], egress: [{ to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': gatewayNamespace } },
        podSelector: { matchLabels: { app: 'opencrane-gateway' } } }], ports: [{ protocol: 'TCP', port: 3000 }] }] } }));
  await run('kubectl', ['apply', '-f', `${directory}/model-egress.json`]);
  const raw = JSON.parse(await run('kubectl', ['config', 'view', '--raw', '--minify', '-o', 'json'])) as {
    clusters: Array<{ cluster: unknown }>;
  };
  const token = (await run('kubectl', ['-n', namespace, 'create', 'token', 'computer-lifecycle', '--duration=24h'])).trim();
  await save('computer-kubeconfig.json', JSON.stringify({ apiVersion: 'v1', kind: 'Config',
    clusters: [{ name: 'ocn', cluster: raw.clusters[0]?.cluster }], users: [{ name: 'lifecycle', user: { token } }],
    contexts: [{ name: 'ocn', context: { cluster: 'ocn', user: 'lifecycle', namespace } }], 'current-context': 'ocn' }));
  return { namespace, kubeconfig: `${directory}/computer-kubeconfig.json` };
}
async function removeComputers() {
  await run('kubectl', ['delete', 'namespace', namespace, `${namespace}-gateway`, `${namespace}-connections`, '--ignore-not-found', '--wait=true', '--timeout=180s']);
  if (secondary) for (const kind of ['validatingadmissionpolicybindings', 'validatingadmissionpolicies']) {
    await run('kubectl', ['delete', kind, ...['sandbox', 'pod', 'claim'].map(suffix => `${namespace}-computer-${suffix}`), '--ignore-not-found']);
  }
}
async function prepareMemoryPolicyAndBudget(
  silo: string, ceilings: ReturnType<typeof startupCeilings>,
) {
  const events = await connectEventStore(await readEnv('command'));
  try {
    const subject = `budget-${silo}`;
    await installMemoryPolicy(events.store, silo);
    // Set the test budget before its writer starts. Stop keeps uncertain reservations, so leave
    // enough room for both fresh and repeat runs.
    if (!await events.store.head(subject)) {
      const event = envelope(silo, subject, 'budget.ceiling_set', {
        scope: 'global', ...ceilings, setBy: 'dev-stack',
      });
      const result = await events.store.append({ event, expectedSequence: 0 });
      if (result.status !== 'appended') {
        throw new Error('Stub budget seed failed');
      }
    }
  } finally {
    await events.close();
  }
}

export type ModelsStartupOptions = {
  settings: Record<string, string>;
  custody: Record<string, string>;
  binding: Record<string, string>;
  approvalRoute: { generation: string };
  approvalRevision: string;
  gatewayBinary: string;
};

/** Give the private services their separate ports, credentials and event store settings. */
async function prepareModelsSettings(options: ModelsStartupOptions) {
  const { settings, custody, binding, approvalRoute, approvalRevision, gatewayBinary } = options;
  const memoryGateway = await prepareMemoryGateway(settings['SERVER_PORT']!);
  const command = await readEnv('command');
  const projection = await readEnv('projection');
  const modelSettings = {
    ...memoryGateway,
    ...custody,
    ...binding,
    ...command,
    DATABASE_URL: projection['DATABASE_URL']!,
    DEFAULT_PAYING_GROUP_ID: process.env['DEFAULT_PAYING_GROUP_ID'] ?? 'installation-default',
    MODEL_STATE_DIR: `${directory}/models`,
    MODEL_JWKS_FILE: `${directory}/model-jwks.json`,
    TOKEN_ISSUER: `${settings['ORIGIN']}/`,
    MODEL_GATEWAY_CONTROL_PORT: settings['MODEL_GATEWAY_CONTROL_PORT']!,
    MODEL_STUB_MCP_GENERATION: approvalRoute.generation,
    MODEL_STUB_MCP_REVISION: approvalRevision,
    MODEL_STUB_MANAGED_FILE: `${directory}/${secondary ? 'models/' : ''}model-managed-stub`,
    MODEL_UPSTREAM: `127.0.0.1:${settings['MODEL_STUB_PORT']}`,
    AGENTGATEWAY_BINARY: gatewayBinary,
    MODEL_DECISION_PORT: settings['MODEL_DECISION_PORT']!,
    GATEWAY_KEY_CHECK_PORT: settings['GATEWAY_KEY_CHECK_PORT']!,
    ...keyCheckFiles(directory).gateway,
    GATEWAY_COMMAND_PORT: settings['GATEWAY_COMMAND_PORT']!,
    TOOL_DISPATCH_PORT: settings['TOOL_DISPATCH_PORT']!,
    GATEWAY_MAINTENANCE_PORT: settings['GATEWAY_MAINTENANCE_PORT']!,
    BUDGET_SETTLEMENT_PORT: settings['BUDGET_SETTLEMENT_PORT']!,
    MODEL_GATEWAY_PORT: settings['MODEL_GATEWAY_PORT']!,
    MODEL_READINESS_PORT: settings['MODEL_READINESS_PORT']!,
    MODEL_STUB_PORT: settings['MODEL_STUB_PORT']!,
  };
  return { memoryGateway, modelSettings };
}

/** Prepare the installation and start its services in the order their dependencies become ready. */
async function up(fresh: boolean) {
  const settingsPresent = await exists(`${directory}/settings.env`);
  const firstStart = fresh || !settingsPresent;
  const credentialFile = process.env['DEV_REAL_PROVIDER_FILE'];
  const real = credentialFile !== undefined;
  const ceilings = startupCeilings(real, process.env['DEMO_ALLOWANCE_CENTS']);
  if (real && (!credentialFile || process.env['DEV_OWNER_BOOTSTRAP'] === '0')) {
    throw new Error('Real provider setup requires a credential file and the dev Owner');
  }
  if (settingsPresent) {
    const settings = await readEnv('settings');
    requireFleetStandInProvider(settings['DEV_REAL_PROVIDER'] === '1');
    if (!fresh) checkProviderMode(settings, real);
  }
  const tail = secondary ? { Self: { DNSName: '', TailscaleIPs: [] } } : JSON.parse(await run('tailscale', ['status', '--json'])) as { Self: { DNSName: string, TailscaleIPs: string[] } };
  const origin = secondary ? localOrigin : `https://${tail.Self.DNSName.replace(/\.$/u, '')}`;
  await run('flock', ['--close', `/tmp/opencrane-dev-stack-zitadel-${process.getuid!()}.lock`,
    process.execPath, '--experimental-strip-types', 'infra/dev-stack/zitadel-setup.ts', ...(secondary ? [] : ['--restore-owner-app'])],
  { ...base, ...(process.env['ZITADEL_KEY_FILE'] ? { ZITADEL_KEY_FILE: process.env['ZITADEL_KEY_FILE'] } : {}) });
  await generate(origin);
  if (secondary && !await exists(`${directory}/models.env`)) await writeEnv('models', {});
  if (fresh) {
    await stop();
    // Rebuild local workspace packages after the daily checkout changes their exports.
    if (secondary) {
      await rm(`${root}/apps/web/.angular/cache`, { recursive: true, force: true });
    }
    await compose('down', '--volumes', '--remove-orphans');
    await removeComputers();
    // Use the owner record to make sure this worktree only removes its own stack directory.
    const files = await import('node:fs/promises').then((fs) => fs.readdir(directory));
    for (const file of files) if (file !== 'stack-owner' && !file.startsWith('zitadel-') && file !== 'zitadel.json') await rm(`${directory}/${file}`, { recursive: true });
    await generate(origin);
    if (secondary) await writeEnv('models', {});
  }
  const settings = { ...defaultPorts, ...await readEnv('settings') };
  await ensureKeyCheckCredentials(directory);
  const custodyNamespace = `${namespace}-connections`;
  const custodyFile = await prepareConnectionCustodyFile({ namespace: custodyNamespace, directory,
    port: settings['CUSTODY_PROXY_PORT'] ?? defaultPorts['CUSTODY_PROXY_PORT']!, save });
  // Registration, upgrades and the live worker must agree on which reactions are enabled.
  const configuredDispatcher = { ...await readEnv('dispatcher'),
    GATEWAY_MAINTENANCE_URL: `http://127.0.0.1:${settings['GATEWAY_MAINTENANCE_PORT']}`,
    BUDGET_SETTLEMENT_URL: `http://127.0.0.1:${settings['BUDGET_SETTLEMENT_PORT']}`,
    CONNECTION_CUSTODY_FILE: custodyFile };
  await writeEnv('dispatcher', configuredDispatcher);
  const scanner = await scannerSettings(process.env, directory, settings['SCANNER_PORT']);
  if (!real) await writeEnv('settings', settings);
  // Create custody before Docker can create this mount as root.
  try {
    await mkdir(`${directory}/provider-secrets`, { recursive: true, mode: 0o700 });
    await chmod(`${directory}/provider-secrets`, 0o700);
  } catch {
    throw new Error('Provider directory unavailable');
  }
  await checkPorts(settings, await Promise.all(names.map(processId)), project);
  if (settings['ORIGIN'] !== origin) throw new Error('Tailnet name changed; use --fresh');
  await compose('up', '-d', '--wait', 'postgres', 'nats');
  await initialiseDatabase();
  await compose('up', '-d', 'openfga');
  await wait(() => healthy(`${settings['OPENFGA_API_URL']}/healthz`), 'OpenFGA');
  // Stop every application database client before the upgrade command checks for other sessions.
  await stopSavedProcesses();
  if (secondary) await compose('stop', 'models');
  // Skip the preview until a first or fresh start has registered its dispatcher state.
  if (!firstStart) {
    const projectionSettings = await readEnv('projection');
    const dispatcherSettings = await readEnv('dispatcher');
    const upgradeEnvironment = {
      ...base, ...dispatcherSettings, ...projectionSettings,
      DATABASE_URL: dispatcherSettings['DATABASE_URL']!,
      SILO_ID: settings['SILO_ID']!,
    };
    async function executeUpgrade(flag: string) {
      return run(process.execPath,
        ['--experimental-strip-types', 'apps/ops/src/ops.ts', 'upgrade-handlers', flag],
        upgradeEnvironment);
    }
    await upgradeBeforeApps(executeUpgrade);
  }
  await compose('up', '-d', '--wait', 'minio', 'clamav');
  await wait(() => healthy(`http://127.0.0.1:${settings['MINIO_PORT']}/minio/health/live`), 'MinIO');
  const computer = await provisionComputers(settings);
  const minio = await readEnv('minio');
  const credentials = { accessKey: minio['MINIO_ROOT_USER']!, secretKey: minio['MINIO_ROOT_PASSWORD']! };
  const objects = new Client({ endPoint: '127.0.0.1', port: Number(settings['MINIO_PORT']), useSSL: false, ...credentials });
  for (const bucket of ['quarantine', 'files']) if (!await objects.bucketExists(bucket)) await objects.makeBucket(bucket);
  await issueMinioLease();
  await start('minio-tokens', ['--experimental-strip-types', 'infra/dev-stack/minio-tokens.ts'], { DEV_STACK_DIR: directory });
  await objects.setBucketLifecycle('quarantine', { Rule: [{ ID: 'abandoned-uploads', Status: 'Enabled', Filter: { Prefix: '' }, Expiration: { Days: 1 } }] });
  await run('npm', ['run', 'provision'], { ...base, ...await readEnv('command') });
  if (secondary) {
    const { preparePrivateDispatcher } = await import('./private-dispatcher.ts');
    const dispatcherSettings = { ...await readEnv('dispatcher'), SILO_ID: settings['SILO_ID']! };
    await preparePrivateDispatcher(dispatcherSettings);
  }
  if (secondary && !real) {
    // Stop keeps reservations whose outcome is unknown, so leave room for each stub journey.
    const events = await connectEventStore(await readEnv('command'));
    try {
      const subject = `budget-${settings['SILO_ID']!}`;
      let exists = false;
      for await (const _stored of events.store.readStream(subject)) { exists = true; break; }
      if (!exists) {
        const event = envelope(settings['SILO_ID']!, subject, 'budget.ceiling_set',
          { scope: 'global', ceilingCents: 100000, dailyCeilingCents: 100000, setBy: 'dev-only-stub-journey' });
        event.source = 'dev-stack-stub-fixture'; event.principal = { kind: 'system', id: 'dev-only-stub-journey' };
        if ((await events.store.append({ event, expectedSequence: 0 })).status !== 'appended') throw new Error('Stub budget seed conflict');
      }
    } finally { await events.close(); }
  }
  await run('npm', ['run', 'migrate:model-grants', '-w', 'apps/ops'],
    { ...base, ...await readEnv('command'), SILO_ID: settings['SILO_ID']! });
  await prepareMemoryPolicyAndBudget(settings['SILO_ID']!, ceilings);
  await run('npm', ['run', 'migrate:budget-default', '-w', 'apps/ops'],
    { ...base, ...await readEnv('command'), SILO_ID: settings['SILO_ID']!,
      DEFAULT_PAYING_GROUP_ID: process.env['DEFAULT_PAYING_GROUP_ID'] ?? 'installation-default' });
  if (!(await exists(`${directory}/binding.env`))) {
    const binding = await createStore(settings['OPENFGA_API_URL']!, settings['SILO_ID']!);
    await writeEnv('binding', { SILO_ID: binding.silo, OPENFGA_API_URL: binding.apiUrl,
      OPENFGA_STORE_ID: binding.storeId, OPENFGA_MODEL_ID: binding.authorizationModelId });
  }
  const binding = await readEnv('binding');
  for (const name of ['members', 'mcp-catalogue', 'computers', 'conversations', 'files', 'budgets',
    'audit', 'memory', 'routines']) {
    const projectionEnv = { ...await readEnv('projection'), ...ownerMemorySettings };
    await start(name, ['--experimental-strip-types', 'apps/ops/src/worker.ts', name], projectionEnv);
  }
  const issuer = await tokenIssuer({ privateKeyPath: `${directory}/token-signing-key.pem`, issuer: `${settings['ORIGIN']}/` });
  await save('model-jwks.json', JSON.stringify(issuer.jwks));
  if (!process.env['DEV_SCANNER_URL']) await compose('up', '-d', '--force-recreate', 'scanner');
  const scannerIdentity = { silo: settings['SILO_ID']!, issuer: `${settings['ORIGIN']}/`,
    privateKeyPath: `${directory}/token-signing-key.pem` };
  await wait(() => scannerReady(scanner, scannerIdentity), 'authenticated scanner scan');
  await save('model-stub-key', 'dev-stack-stub-only');
  const modeReader = await connectEventStore(await readEnv('command'));
  let managed: boolean;
  try {
    managed = await managedProviderCallsEnabled(modeReader.store,
      settings['SILO_ID']!, performance.now() + 10_000);
  } catch {
    throw new Error('Provider mode unavailable');
  } finally {
    await modeReader.close();
  }
  const approvalRoute = { serverId: 'approval-journey', connectionId: 'installed',
    upstream: `127.0.0.1:${settings['MODEL_STUB_PORT']}`, generation: randomUUID(),
    revisionHeader: 'x-opencrane-mcp-revision' };
  const approvalRevision = catalogueDigest([approvalJourneyTool()]);
  if (!secondary) await modelFirewall(true);
  if (!secondary && !real) {
    const stubEnvironment = { MODEL_STUB_PORT: settings['MODEL_STUB_PORT']!,
      MODEL_STUB_MANAGED_FILE: `${directory}/model-managed-stub`,
      MODEL_STUB_MCP_GENERATION: approvalRoute.generation,
      MODEL_STUB_MCP_REVISION: approvalRevision };
    await start('model-stub', ['--experimental-strip-types', 'infra/dev-stack/model-stub.ts'],
      stubEnvironment);
  }
  await run('flock', ['--close', `/tmp/opencrane-dev-stack-tools-${process.getuid!()}.lock`, 'bash', 'spikes/s0-1c-real-model-smoke/scripts/fetch-tools.sh']);
  let gatewayBinary = `${root}/spikes/s0-1c-real-model-smoke/.tools/agentgateway-linux-amd64`;
  if (secondary) {
    // Copy the checked binary because a host tool symlink may point outside the container mounts.
    await copyFile(gatewayBinary, `${directory}/agentgateway`);
    gatewayBinary = `${directory}/agentgateway`;
  }
  const custodyExists = await run('kubectl', ['get', 'namespace', custodyNamespace,
    '--ignore-not-found', '-o', 'name']);
  if (!custodyExists.trim()) ownerStartup?.namespaces.add(custodyNamespace);
  const custody = await prepareConnectionCustody({ namespace: custodyNamespace, directory,
    port: settings['CUSTODY_PROXY_PORT'] ?? defaultPorts['CUSTODY_PROXY_PORT']!, run, save });
  await start('connection-custody', ['--experimental-strip-types',
    'infra/dev-stack/connection-custody-proxy.ts'], custody);
  async function custodyReady() {
    const url = `http://127.0.0.1:${custody.CUSTODY_PROXY_PORT}` +
      `/api/v1/namespaces/${custodyNamespace}/secrets?limit=1`;
    return healthy(url);
  }
  await wait(custodyReady, 'connection custody');
  const modelsStartup = { settings, custody, binding, approvalRoute,
    approvalRevision, gatewayBinary };
  const { memoryGateway, modelSettings } = await prepareModelsSettings(modelsStartup);
  /** Wait for gateway readiness before allowing the rest of the stack to use the private services. */
  async function startModels() {
    const models = modelsEnvironment(modelSettings, directory, managed, real);
    if (secondary) {
      await mkdir(`${directory}/models`, { recursive: true, mode: 0o700 });
      const database = new URL(models['DATABASE_URL']!);
      database.hostname = 'postgres';
      database.port = '5432';
      await writeEnv('models', { ...base, ...models, DATABASE_URL: database.href,
        NATS_URL: 'tls://127.0.0.1:4222', OPENFGA_API_URL: 'http://openfga:8080',
        MODEL_STUB_PAUSE_ON_STOP: '1', NODE_OPTIONS: '--max-old-space-size=256' });
      await compose('up', '-d', 'models');
    } else {
      await start('models', ['--experimental-strip-types', 'infra/dev-stack/private-services.ts'], models);
    }
    function ready() {
      return healthy(`http://127.0.0.1:${settings['MODEL_READINESS_PORT']}/healthz/ready`);
    }
    await wait(ready, 'model gateway');
  }
  await startModels();
  await rm(`${directory}/dispatcher-ready`, { force: true });
  await rm(dispatcherRecoveryFile, { force: true });
  await start('dispatcher', ['--experimental-strip-types', 'apps/ops/src/worker.ts', 'dispatcher'],
    { ...await readEnv('dispatcher'), ...ownerMemorySettings, ...binding, ...custody,
      DEV_DISPATCHER_READY_FILE: `${directory}/dispatcher-ready`,
      DEV_JETSTREAM_RECOVERY_FILE: dispatcherRecoveryFile,
      ...prefixed(await readEnv('command'), 'COMMAND_'),
      CONTENT_DATABASE_URL: (await readEnv('server'))['DATABASE_URL']!,
      KUBECONFIG: computer.kubeconfig, KUBE_NAMESPACE: computer.namespace,
      TOKEN_SIGNING_KEY_FILE: `${directory}/token-signing-key.pem`, TOKEN_ISSUER: `${settings['ORIGIN']}/`,
      ...(secondary ? { COMPUTER_STORAGE: '1Gi' } : {}),
      COMPUTER_IDLE_MS: process.env['COMPUTER_IDLE_MS'] ?? '900000' });
  async function dispatcherConsuming() {
    const pid = await processId('dispatcher');
    return dispatcherReady(`${directory}/dispatcher-ready`, pid);
  }
  const dispatcherUnavailable = 'Dispatcher is not consuming events. Run ' +
    'npm run ops -- upgrade-handlers --dry-run with data services up, then check the dispatcher log.';
  try {
    await wait(dispatcherConsuming, 'dispatcher consuming events');
  } catch (error) {
    if (error instanceof Error && error.message ===
        'Timed out waiting for dispatcher consuming events') {
      throw new Error(dispatcherUnavailable);
    }
    throw error;
  }
  const tokenBootstrap = secondary && process.env['DEV_OWNER_BOOTSTRAP'] === '0';
  if (!tokenBootstrap) {
    const events = await connectEventStore(await readEnv('command'));
    let seedSequence: number;
    try {
      seedSequence = await events.store.head(`ownership-${settings['SILO_ID']!}`);
    } finally {
      await events.close();
    }
    if (seedSequence === 0) {
      const bootstrapArgs = [
        '--experimental-strip-types', 'infra/dev-stack/owner-bootstrap.ts',
      ];
      const bootstrapEnv = { ...base, DEV_STACK_DIR: directory };
      console.log((await run(process.execPath, bootstrapArgs, bootstrapEnv)).trim());
    }
  }
  await start('server', ['--experimental-strip-types', 'apps/server/src/main.ts'],
    { ...await readEnv('command'), ...await authEnv(), ...await readEnv('server'), ...binding,
      MEMORY_MCP_GENERATION: memoryGateway['MEMORY_MCP_GENERATION']!,
      ...scanner,
      ...(tokenBootstrap ? { BOOTSTRAP_TOKEN_FILE: `${directory}/bootstrap-token.json` } : {}),
      GATEWAY_KEY_CHECK_URL: `https://127.0.0.1:${settings['GATEWAY_KEY_CHECK_PORT']}`,
      ...keyCheckFiles(directory).server,
      GATEWAY_COMMAND_URL: `http://127.0.0.1:${settings['GATEWAY_COMMAND_PORT']}`,
      MINIO_URL: `http://127.0.0.1:${settings['MINIO_PORT']}`, MINIO_CREDENTIALS_FILE: `${directory}/minio-lease.json`, CLAMD_PORT: settings['CLAMD_PORT'] ?? '43310',
      ...ownerMemorySettings,
      DEV_DISPATCHER_READY_FILE: `${directory}/dispatcher-ready`,
      PROVIDER_SECRETS_DIR: `${directory}/provider-secrets`, ...custody,
      KUBECONFIG: computer.kubeconfig, KUBE_NAMESPACE: computer.namespace,
      TOKEN_SIGNING_KEY_FILE: `${directory}/token-signing-key.pem`, TOKEN_ISSUER: `${settings['ORIGIN']}/` });
  await wait(() => healthy(`http://127.0.0.1:${settings['SERVER_PORT']}/healthz`), 'server');
  if (!tokenBootstrap && !managed) {
    if (!firstStart) throw new Error('Provider setup switch-on: required');
    await setupDevProvider(settings, credentialFile);
    if (secondary) await compose('stop', 'models');
    else await stopProcesses(['models']);
    managed = true;
    await startModels();
    console.log('PASS provider setup: switched on managed calls');
  }
  checkStartupInterruption();
  if (real) {
    settings['DEV_REAL_PROVIDER'] = '1';
    await writeEnv('settings', settings);
  }
  const websiteStartedAt = performance.now();
  const webEnvironment = { ORGANISATION_NAME: settings['ORGANISATION_NAME'] ?? '' };
  if (secondary) {
    await start('web', [`${root}/infra/dev-stack/web-server.mjs`,
      `${root}/apps/web/dist/web/browser`, settings['WEB_PORT']!,
      new URL(origin).hostname, `${directory}/proxy.json`, '--development'], {
      ...webEnvironment, NG_BUILD_MAX_WORKERS: '2',
    });
  } else if (!await processId('web')) {
    await run('nice', ['-n', '10', 'npm', 'run', 'build', '-w', 'apps/web'], base, 300_000);
    await start('web', [`${root}/infra/dev-stack/web-server.mjs`,
      `${root}/apps/web/dist/web/browser`, settings['WEB_PORT']!,
      new URL(origin).hostname, `${directory}/proxy.json`], webEnvironment);
  }
  async function websiteReady() {
    if (!await processId('web')) {
      throw new Error('Website process stopped before readiness; inspect private web.log');
    }
    return healthy(`http://127.0.0.1:${settings['WEB_PORT']}/org/integrations`);
  }
  // Allow the cold Angular build to finish: a loaded shared host took 208 seconds.
  await wait(websiteReady, 'web', 300_000);
  const websiteReadyMs = Math.round(performance.now() - websiteStartedAt);
  console.log(`PASS website readiness: ${websiteReadyMs}ms`);
  if (!secondary) {
    const ownership = await serveOwnership(settings);
    if (ownership === 'foreign') throw new Error(`Refusing to replace HTTPS :443 Serve handler: expected ${origin} to map to 127.0.0.1:${settings['WEB_PORT']}`);
    if (ownership === 'absent') {
      if (ownerStartup) ownerStartup.serveStarted = true;
      await run('sudo', ['-n', 'tailscale', 'serve', '--bg', '--https=443', `http://127.0.0.1:${settings['WEB_PORT']}`]);
    }
  }
  await wait(() => healthy(`${origin}/org/integrations`), 'web origin');
  // Check owner readiness through health, process and listener checks below.
  // Start the guarded demo before running the focused browser checks separately.
  if (runsCoreAtStartup(secondary, tokenBootstrap, process.env['APPROVAL_JOURNEY_ONLY'])) {
    await journey();
  }
  const after = await run('ss', ['-H', '-ltnp']);
  await save('listeners-after.txt', after);
  const pids = await Promise.all(names.map(processId));
  for (let i = 0; i < names.length; i++) {
    if (real && names[i] === 'model-stub') {
      continue;
    }
    if (!pids[i]) {
      throw new Error(`${names[i]} stopped`);
    }
  }
  const ports = new Set(Object.entries(settings).filter(([name]) => name.endsWith('_PORT')).map(([, port]) => port));
  if (!secondary) ports.add('443');
  const allowed = new Set(['127.0.0.1', '::1', ...tail.Self.TailscaleIPs]);
  for (const line of after.trim().split('\n')) {
    const address = line.trim().split(/\s+/u)[3]!;
    // Read the port separately so a malformed address cannot bypass the check.
    const port = /:(\d+)$/u.exec(address)?.[1] ?? '';
    const ownedProcess = pids.some((pid) => line.includes(`pid=${pid},`));
    if (!ownedProcess && !ports.has(port)) {
      continue;
    }
    // Accept the interface suffix inside or after IPv6 brackets, but never both.
    const match = /^(?:\[([^\]%]+)(?:%([^\]%]+))?\]|([^:[\]%]+))(?:%([^%:[\]]+))?:(\d+)$/u.exec(address);
    if (!match || (match[2] !== undefined && match[4] !== undefined)) {
      throw new Error(`Cannot verify stack listener address: ${address}`);
    }
    const host = match[1] ?? match[3] ?? '';
    const zone = match[2] ?? match[4];
    const expectedFamily = match[1] === undefined ? 4 : 6;
    const wildcard = host === '*' && match[1] === undefined;
    if (!wildcard && isIP(host) !== expectedFamily) {
      throw new Error(`Cannot verify stack listener address: ${address}`);
    }
    if (zone !== undefined && (zone !== 'tailscale0' || !tail.Self.TailscaleIPs.includes(host))) {
      throw new Error(`Stack listener is not on loopback or Tailscale: ${address}`);
    }
    // The verified IPv4/IPv6 firewall restricts this wildcard listener to loopback, tailnet and k3d.
    if (!secondary && port === settings['MODEL_GATEWAY_PORT']) continue;
    if (!allowed.has(host)) {
      throw new Error(`Stack listener is not on loopback or Tailscale: ${address}`);
    }
  }
  if (!secondary) await modelFirewall(true);
  console.log(secondary ? 'PASS listener check: all secondary host ports on loopback'
    : 'PASS listener check: loopback/Tailscale; model port firewalled to loopback, tailnet and private k3d');
  if (!await dispatcherConsuming()) {
    throw new Error(dispatcherUnavailable);
  }
  console.log(`Stack ready: ${origin}/org/integrations (Zitadel sign-in)`);
}
async function journey() {
  requireAutomatedJourney();
  const settings = await readEnv('settings');
  requireFleetStandInProvider(settings['DEV_REAL_PROVIDER'] === '1');
  const environment: Record<string, string> = {
    ...base,
    DEV_STACK_DIR: directory,
    DEV_REAL_PROVIDER: settings['DEV_REAL_PROVIDER'] ?? '0',
  };
  for (const name of ['OPENCRANE_FLEET_TASK', 'P4_JOURNEY_ATTEMPT', 'APPROVAL_JOURNEY_ONLY']) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  const args = ['--experimental-strip-types', 'infra/dev-stack/journey.ts'];
  const output = await run(process.execPath, args, environment, 1_200_000,
    monitorJourneyProgress);
  console.log(output.trim());
}
async function printDispatcherRecovery() {
  try {
    const recovery = await readFile(dispatcherRecoveryFile, 'utf8');
    console.log(recovery.trim());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
async function status() {
  if (secondary && await slotIsFree()) {
    console.log('free');
    return;
  }
  let ok = true;
  let real = false;
  if (await exists(`${directory}/settings.env`)) {
    const settings = await readEnv('settings');
    real = settings['DEV_REAL_PROVIDER'] === '1';
  }
  for (const name of names) {
    if (real && name === 'model-stub') {
      continue;
    }
    const pid = await processId(name);
    console.log(`${name}: ${pid ? `running (${pid})` : 'stopped'}`);
    if (!pid) ok = false;
  }
  await printDispatcherRecovery();
  if (await exists(`${directory}/settings.env`)) {
    console.log(await compose('ps'));
    const settings = await readEnv('settings');
    for (const url of [`http://127.0.0.1:${settings['SERVER_PORT']}/healthz`,
      `${settings['OPENFGA_API_URL']}/healthz`, `http://127.0.0.1:${settings['MINIO_PORT']}/minio/health/live`,
      `${settings['ORIGIN']}/org/integrations`,
      ...(secondary ? [`http://127.0.0.1:${settings['MODEL_READINESS_PORT']}/healthz/ready`] : [])]) {
      const up = await healthy(url);
      console.log(`${up ? 'healthy' : 'unavailable'}: ${url}`);
      if (!up) ok = false;
    }
  }
  if (!secondary) console.log(await run('tailscale', ['serve', 'status']));
  if (!ok) process.exitCode = 1;
}
let prepared = false;
try {
  const [action, flag] = process.argv.slice(2);
  const flags = process.argv.slice(3);
  const ownerRun = flags.includes('--owner-run');
  if (action === 'up') {
    if (secondary) {
      requireFleetStandInProvider(process.env['DEV_REAL_PROVIDER'] === '1'
        || process.env['DEV_REAL_PROVIDER_FILE'] !== undefined);
    }
    for (const option of flags) {
      if (option !== '--fresh' && option !== '--owner-run') {
        throw new Error('Unknown startup option');
      }
    }
    if (new Set(flags).size !== flags.length || (ownerRun && secondary)) {
      throw new Error('Invalid startup options');
    }
    if (!secondary && (process.env['DEV_REAL_PROVIDER_FILE'] !== undefined || ownerRun ||
        !process.stdin.isTTY || process.env['OPENCRANE_FLEET_TASK'] !== undefined)) {
      requireOwnerRun(ownerRun);
    }
  } else if (flags.length > 1 ||
      (flag && action !== 'package-up' && action !== 'package-rollback' &&
        action !== 'package-refresh-scanner')) {
    throw new Error('Usage: up.sh [--fresh], down.sh, status.sh, journey.sh');
  }
  const directoryPresent = await stat(directory).then(() => true, () => false);
  if (secondary && directoryPresent && await realpath(directory) !== directory) {
    throw new Error('Secondary stack directory must not be a symlink');
  }
  if (action === 'claim') {
    if (!secondary) process.exit(1);
    const owner = await readStackOwner();
    if (directoryPresent && !owner) process.exit(1);
    const sameWorktree = owner?.worktree === root;
    let reclaimingStaleSlot = directoryPresent && !sameWorktree;
    if (directoryPresent && sameWorktree && !await slotIsFree()) {
      console.log(stackId);
      process.exit(0);
    }
    if (directoryPresent && !sameWorktree && !await slotIsFree()) process.exit(1);
    if (directoryPresent && sameWorktree) reclaimingStaleSlot = true;
    if (!directoryPresent && await stackProcessIsRunning()) process.exit(1);
    await checkPorts(defaultPorts);
    const ownerRecord = await stackOwnerRecord(
      Number(process.env['DEV_STACK_CLAIM_PID'] ?? process.pid),
    );
    await prepareDirectory(ownerRecord, reclaimingStaleSlot);
    await save('stack-owner', ownerRecord);
    if (reclaimingStaleSlot) console.error(`Reclaimed stale slot ${stackId}.`);
    console.log(stackId);
    process.exit(0);
  }
  if (action?.startsWith('target-')) {
    await requireOwner();
    if (action === 'target-up') {
      if (await stackProcessIsRunning() ||
          (!await targetRecorded() && await packagedSlotIsBusy())) {
        throw new Error('This slot already runs a stack or package');
      }
      await createTarget();
    } else if (action === 'target-check') {
      if (!await targetRecorded()) throw new Error('No target is recorded');
      await targetConnection();
    } else if (action === 'target-down') {
      await removePackage(false);
      await removeTarget();
    } else {
      throw new Error('Unknown target action');
    }
    process.exit(0);
  }
  if (action?.startsWith('package-')) {
    prepared = secondary && directoryPresent && (await readStackOwner())?.worktree === root;
    if (action === 'package-prepare') {
      if (await stackProcessIsRunning()) {
        throw new Error('A Compose stack already uses this secondary slot');
      }
      await preparePackage();
    }
    else if (action === 'package-up' && (flag || process.env['PACKAGE_VALUES_FILE'])) {
      await installPackage(flag ?? process.env['PACKAGE_VALUES_FILE']!);
    }
    else if (action === 'package-upgrade') await upgradePackage();
    else if (action === 'package-rollback' && flag) await rollbackPackage(flag);
    else if (action === 'package-down') await removePackage();
    else if (action === 'package-check') await verifyPackageOwner();
    else if (action === 'package-refresh-scanner') {
      const { refreshPackageScanner } = await import('./refresh-scanner.ts');
      await refreshPackageScanner(flag);
    }
    else throw new Error('Unknown package action');
    process.exit(0);
  }
  let packageRemovalFailed = false;
  if (action === 'down' && secondary && directoryPresent) {
    const owner = await readStackOwner();
    if (owner?.worktree !== root) throw new Error('This worktree does not own the slot');
    try {
      await removePackage(false);
      await removeTarget();
    } catch {
      packageRemovalFailed = true;
    }
  }
  if (action === 'up') {
    if (secondary && await packagedSlotIsBusy()) {
      throw new Error('A Helm package already uses this secondary slot');
    }
    const ownerRecord = secondary
      ? await stackOwnerRecord(Number(process.env['DEV_STACK_CLAIM_PID'] ?? process.pid))
      : undefined;
    await prepareDirectory(ownerRecord);
    if (ownerRecord) await save('stack-owner', ownerRecord);
    prepared = true;
  } else {
    prepared = directoryPresent;
  }
  switch (action) {
    case 'up':
      if (!secondary && process.env['DEV_REAL_PROVIDER_FILE'] !== undefined) {
        await startOwnerReal(flags.includes('--fresh'));
      } else {
        await up(flags.includes('--fresh'));
      }
      break;
    case 'down':
      if (!directoryPresent) {
        if (secondary) console.log('free');
        break;
      }
      await stop();
      if (secondary) {
        if (await exists(`${directory}/settings.env`)) await compose('down', '--volumes', '--remove-orphans');
        if (packageRemovalFailed) {
          throw new Error('Compose stopped, but the package was not removed; check ownership and Kubernetes access');
        }
        if (await exists(`${directory}/quota.json`)) {
          await removeComputers();
        }
        await rm(directory, { recursive: true });
      }
      break;
    case 'status': await status(); break;
    case 'journey': await journey(); break;
    default: throw new Error('Unknown stack action');
  }
} catch (error) {
  // Error causes may contain database passwords; never print raw dependency errors.
  if (prepared) await save('failure.log', String(error));
  const providerSetupFailure = error instanceof Error &&
    /^Provider setup [a-z-]+: [a-z0-9]+$/u.test(error.message);
  if (process.argv[2]?.startsWith('package-')) {
    console.error(packageCommandMessage(error));
  } else if (error instanceof Error &&
      (providerSetupFailure || error.message === ownerRunRefusal
        || error.message === fleetProviderRefusal)) {
    console.error(error.message);
  } else if (error instanceof Error && publicUpgradeMessages.has(error.message)) {
    console.error(error.message);
  } else {
    let message: string;
    if (error instanceof Error && error.message.startsWith('Compose stopped, but')) {
      message = error.message;
    } else if (error instanceof Error &&
        error.message === 'Timed out waiting for authenticated scanner scan') {
      // Show only this known timeout. Other errors may contain private values.
      message = `Dev stack failed: ${error.message}; inspect the stack's private log folder`;
    } else if (prepared) {
      message = "Dev stack failed; inspect the stack's private log folder";
    } else {
      message = 'DEV_STACK_DIR must be an empty dedicated directory outside the repository, or owned by this worktree';
    }
    console.error(message);
  }
  process.exitCode = 1;
}
