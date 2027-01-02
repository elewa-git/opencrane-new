import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';

const fixture = JSON.parse(readFileSync('fixture.json', 'utf8'));
function load(url, context, nextLoad) {
  if (!url.endsWith('/infra/dev-stack/config.ts')) return nextLoad(url, context);
  const source = `
    import { access } from 'node:fs/promises';
    export const root = process.cwd();
    export const directory = root;
    export async function exists(file) {
      try { await access(file); return true; } catch { return false; }
    }
  `;
  return { format: 'module', source, shortCircuit: true };
}
const hooks = { load };
registerHooks(hooks);
const original = childProcess.execFile;
let installed = false;
let checkedRollout = false;
function mentionsLogin(argument) {
  return argument.includes('http://127.0.0.1:8080/auth/login');
}
/** Check the target cluster and simulate its responses during installation and recovery. */
function kubernetes(args, options) {
  const context = fixture.cluster ? 'k3d-opencrane-target-1' : 'k3d-ocn';
  assert(args.includes(`--context=${context}`) || args[args.indexOf('--context') + 1] === context);
  if (args.includes('infra/package/scheduled-backup-checkpoints.ts')) {
    if (fixture.warmUpFailure === 'catch-up') throw new Error(fixture.canary);
    return '';
  }
  if (args.some(mentionsLogin)) {
    if (fixture.warmUpFailure === 'sign-in') throw new Error(fixture.canary);
    return '';
  }
  if (args.includes('--from=cronjob/pilot-backup')) {
    if (fixture.warmUpFailure === 'backup') throw new Error(fixture.canary);
    return '';
  }
  if (args.includes('deployment/backup-catalogue') && args.includes('exec')) {
    return args.includes('-e') ? 'idle' : '';
  }
  if (args.includes('jobs')) return { items: [] };
  if (args.includes('logs') && args.includes('-c')) {
    return { backupId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' };
  }
  if (args.includes('nodes')) {
    if (checkedRollout && fixture.nodesAtReadiness) {
      return fixture.nodesAtReadiness;
    }
    return fixture.nodes ?? { items: [
      { metadata: { name: 'fixture-node', uid: 'fixture-node-uid' } },
    ] };
  }
  if (args.includes('run') || args.includes('wait') || args.includes('delete')) return '';
  if (args.includes('logs')) return { swaps: 'Filename Type Size Used Priority\n',
    corePattern: '\n', coreUsesPid: '0\n', crypttab: '', mappings: [] };
  if (args.includes('namespace')) {
    if (fixture.loseTarget) rmSync('target-owner.json', { force: true });
    return fixture.namespace;
  }
  if (args.includes('--raw')) {
    if (fixture.dependencyFailure === 'api') throw new Error(fixture.canary);
    return fixture.api;
  }
  if (args.includes('deployments')) {
    if (fixture.dependencyFailure === 'operator') throw new Error(fixture.canary);
    return fixture.operators;
  }
  if (fixture.install && args.includes('api-resources')) {
    return '';
  }
  assert.equal(args[args.indexOf('-n') + 1], 'opencrane-package-1');
  if (fixture.install) {
    if (args.includes('rollout')) {
      checkedRollout = true;
      return '';
    }
    if (args.includes('configmap')) {
      return '';
    }
    if (args.includes('job')) {
      return { status: { conditions: [{ type: 'Complete', status: 'True' }] } };
    }
    if (args.includes('services,ingresses')) {
      return { items: [] };
    }
    if (args.includes('service')) {
      return { spec: { type: 'ClusterIP', clusterIP: '10.43.0.27' } };
    }
  }
  if (args.includes('create') && args.includes('secret.json')) {
    assert(!installed);
    const file = readFileSync(`${options.cwd}/secret.json`, 'utf8');
    const secret = JSON.parse(file);
    const name = secret.metadata.name;
    const submission = /^gateway-key-check-(server|agent-gateway)$/u;
    const approval = /^personal-key-approval-(agent-gateway|approver)$/u;
    assert(submission.test(name) || approval.test(name));
    assert.equal(secret.immutable, true);
    assert.equal(fixture.secrets[name], undefined);
    fixture.secrets[name] = secret;
    return '';
  }
  const name = args[args.indexOf('secret') + 1];
  if (name.startsWith('sh.helm.')) {
    if (!fixture.install) {
      return { metadata: { uid: 'next-step' } };
    }
    if (!installed) {
      return '';
    }
    const owner = JSON.parse(readFileSync('package-owner.json', 'utf8'));
    return { metadata: { uid: 'installed', labels: {
      'opencrane.dev/install-id': owner.installId,
    } } };
  }
  if (fixture.loseRouteTarget && name === 'route-trust') rmSync('target-owner.json');
  if (fixture.dependencyFailure === name) throw new Error(fixture.canary);
  if (fixture.invalidJson === name) return fixture.canary;
  return fixture.secrets[name] ?? '';
}
function failHelmInstall(callback) {
  const error = new Error(fixture.canary);
  error.stderr = fixture.helmStderr;
  callback(error, '', error.stderr);
}

function renderInstallHooks(args, options, callback) {
  // Use the real template error for an empty node list without creating a live namespace.
  const chart = args[2];
  const setting = args.indexOf('--set-json');
  const values = args.indexOf('--values');
  const render = ['template', args[1], chart, '--set-json', args[setting + 1],
    '--values', args[values + 1]];
  function rendered(error, stdout, stderr) {
    if (error) {
      error.stderr = stderr;
    }
    callback(error, stdout, stderr);
  }
  return original('helm', render, options, rendered);
}

/** Record installer commands and keep tests away from real clusters and registries. */
function execute(program, args, options, callback) {
  appendFileSync('calls.jsonl', JSON.stringify({ program, args }) + '\n');
  if (program === 'node' || program === process.execPath || program === 'openssl') return original(program, args, options, callback);
  if (program === 'docker') {
    const record = JSON.parse(readFileSync('target-owner.json', 'utf8'));
    const labels = { 'opencrane.dev/target-id': record.id };
    let output = record.containers.join('\n');
    if (args[0] === 'network') {
      output = record.network;
      if (args[1] === 'inspect') output = JSON.stringify([{ Id: record.network, Labels: labels }]);
    } else if (args[0] === 'inspect') {
      const containers = [];
      for (const Id of record.containers) containers.push({ Id, Config: { Labels: labels }, Mounts: [] });
      output = JSON.stringify(containers);
    }
    callback(null, output, '');
    return;
  }
  if (program === 'helm' && args[0] === 'get') {
    callback(null, JSON.stringify(fixture.values), '');
    return;
  }
  if (program === 'helm') {
    const owner = JSON.parse(readFileSync('package-owner.json', 'utf8'));
    assert.ok(owner.hostPreflight?.checkedAt, 'Record host checks before any Helm command');
    if (fixture.install) {
      const valuesName = args[args.indexOf('--values') + 1];
      const valuesPath = new URL(valuesName, 'file://' + options.cwd + '/');
      assert.deepEqual(JSON.parse(readFileSync(valuesPath, 'utf8')), fixture.values);
      if (args[0] === 'install') {
        installed = true;
        if (fixture.pullElapsedMs > options.timeout) {
          callback(new Error('The installer stopped before all pull Jobs could finish'), '', '');
          return;
        }
        if (fixture.renderInstall) {
          return renderInstallHooks(args, options, callback);
        }
        if (fixture.helmStderr) {
          failHelmInstall(callback);
          return;
        }
        callback(null, '', '');
        return;
      }
    }
    assert.equal(args[0], 'template', 'A refusal fixture must never apply resources');
    function rendered(error, stdout, stderr) {
      if (fixture.hiddenImage) {
        stdout += `\n---\napiVersion: postgresql.cnpg.io/v1\nkind: Cluster\n` +
          `metadata:\n  name: injected\nspec:\n  imageName: "${fixture.hiddenImage}"\n`;
      }
      writeFileSync('rendered.yaml', stdout);
      callback(error, stdout, stderr);
    }
    return original(program, args, options, rendered);
  }
  assert.equal(program, 'kubectl');
  try {
    const result = kubernetes(args, options);
    let stdout = result;
    if (typeof result !== 'string') stdout = JSON.stringify(result);
    callback(null, stdout, '');
  } catch (error) {
    error.stdout = fixture.canary;
    error.stderr = fixture.canary;
    callback(error, fixture.canary, fixture.canary);
  }
}
function executePromise(program, args, options) {
  function start(resolve, reject) {
    function finished(error, stdout, stderr) {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    }
    execute(program, args, options, finished);
  }
  return new Promise(start);
}
execute[promisify.custom] = executePromise;
childProcess.execFile = execute;
syncBuiltinESMExports();
