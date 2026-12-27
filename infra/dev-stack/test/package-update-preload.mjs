import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { parseAllDocuments, stringify } from 'yaml';
import { updateScannerFixture } from './update-scanner-fixture.mjs';

const calls = [];
const effects = [];
globalThis.packageUpdateEffects = effects;
const condition = process.env.UPDATE_FIXTURE_CONDITION;
const slot = process.env.DEV_STACK_ID;
const directory = process.env.UPDATE_FIXTURE_DIRECTORY;
const oldImage = `registry.invalid/package@sha256:${'a'.repeat(64)}`;
const newImage = `registry.invalid/package@sha256:${'b'.repeat(64)}`;
const reviewText = readFileSync('infra/package/reviewed-images.json', 'utf8');
const review = JSON.parse(reviewText);
const advancesClockDuringUpdate = condition === 'expired-after-upgrade' ||
  condition === 'expired-target-after-build';
const expiredInstalled = condition.startsWith('expired-') && !advancesClockDuringUpdate &&
  condition !== 'expired-target-stale';
function installedScannerAge() {
  if (expiredInstalled) {
    return 90_000_000;
  }
  if (condition === 'scanner-margin') {
    return 84_000_000;
  }
  return 0;
}
const installedAge = installedScannerAge();
const invalidUpdateEvidence = condition === 'expired-malformed-database';
const installedScanner = await updateScannerFixture(directory, oldImage, installedAge,
  invalidUpdateEvidence);
function targetScannerAge() {
  if (condition === 'expired-target-stale') {
    return 90_000_000;
  }
  if (condition === 'expired-target-after-build') {
    return 83_000_000;
  }
  return 0;
}
const targetAge = targetScannerAge();
const targetScanner = await updateScannerFixture(directory, newImage, targetAge);
if (condition === 'expired-malformed-release') {
  const release = JSON.parse(installedScanner.files['release.json']);
  release.imageDigest = `sha256:${'c'.repeat(64)}`;
  installedScanner.files['release.json'] = JSON.stringify(release);
}
if (condition === 'expired-malformed-manifest') {
  installedScanner.files['signatures.json'] += ' ';
}
const targetSecret = `package-scanner-${targetScanner.approvedSha}`;
const targetSettings = [`images.server=${newImage}`, `images.scanner=${newImage}`,
  `scanner.approvedSha=${targetScanner.approvedSha}`, `secrets.scanner=${targetSecret}`];
if (condition === 'expired-target-missing') {
  targetSettings.pop();
}
const secretReferences = {};
for (const role of review.requiredSecrets) {
  secretReferences[role] = `fixture-${role.toLowerCase()}`;
}
const providerMode = condition === 'provider' || condition === 'qualification';
const modelMode = providerMode ? 'provider' : 'stub';
const previousValues = {
  chartVersion: review.chartVersion,
  exposure: { public: { enabled: true, host: 'fixture.invalid', tlsSecret: 'public-tls' } },
  images: { ...review.images, server: oldImage, web: oldImage, scanner: oldImage, computer: oldImage },
  scanner: { approvedSha: installedScanner.approvedSha },
  secrets: { ...secretReferences, scanner: 'scanner-original' },
  models: { mode: modelMode, qualification: condition === 'qualification' },
};
const originalRuntimeData = {};
const suppliedRuntime = process.env.UPDATE_FIXTURE_RUNTIME;
const runtime = suppliedRuntime ? JSON.parse(suppliedRuntime) : {
  OIDC_COOKIE_SECRET: 'synthetic-cookie-value',
};
for (const [name, value] of Object.entries(runtime)) {
  const bytes = Buffer.from(value);
  originalRuntimeData[name] = bytes.toString('base64');
}
if (previousValues.models.mode === 'stub') {
  const upstreamBytes = Buffer.from('127.0.0.1:43003');
  originalRuntimeData.MODEL_UPSTREAM = upstreamBytes.toString('base64');
}

let values = structuredClone(previousValues);
const servingScanner = { image: oldImage, approvedSha: installedScanner.approvedSha };
if (condition === 'expired-refreshed-scanner') {
  // Model a refresh of the Deployment and ConfigMap; keep Helm and its Secret unchanged.
  servingScanner.image = newImage;
  servingScanner.approvedSha = targetScanner.approvedSha;
}
let rendered = '';
if (condition === 'recovery') {
  values.pilotRestore = { enabled: true };
}
const chartText = readFileSync('infra/package/chart/templates/computer.yaml', 'utf8');
const chartDocuments = chartText.split('\n---');
const firstChartDocument = chartDocuments[0];
const templateText = firstChartDocument.replace(/\{\{.*?\}\}/gu, 'fixture');
const template = JSON.parse(templateText);
const targetPod = template.spec.podTemplate.spec;
const originalPod = structuredClone(targetPod);
function withoutWeb(entry) {
  return entry.name !== 'web';
}
originalPod.volumes = originalPod.volumes.filter(withoutWeb);
originalPod.containers[0].volumeMounts = originalPod.containers[0].volumeMounts.filter(withoutWeb);
const oldReleasePod = structuredClone(originalPod);
const home = { name: 'home', persistentVolumeClaim: { claimName: 'home-computer-one' } };
originalPod.volumes[0] = home;
const homeMount = { name: 'home', mountPath: '/home/agent', subPath: 'member-home' };
originalPod.containers[0].volumeMounts[0] = homeMount;
const retiredVolume = { name: 'retired', emptyDir: {} };
const retiredMount = { name: 'retired', mountPath: '/run/retired' };
const stalePod = structuredClone(originalPod);
stalePod.volumes.push(retiredVolume);
stalePod.containers[0].volumeMounts.push(retiredMount);
stalePod.containers[0].image = oldImage;
let installedPod = oldReleasePod;
const initialMode = condition === 'suspended-computer' ? 'Suspended' : 'Running';
const computer = {
  metadata: { name: 'computer-one', uid: 'computer-id', resourceVersion: '1', generation: 1 },
  spec: {
    volumeClaimTemplates: [{ metadata: { name: 'home' }, spec: { retained: true } }],
    operatingMode: initialMode,
    podTemplate: {
      metadata: { labels: {
        'sandbox.users.io/computer': 'computer-one',
        'sandbox.users.io/assistant': 'assistant-one',
      } },
      spec: stalePod,
    },
  },
  status: { conditions: [] },
};
const computers = [computer];
const pvc = { metadata: {
  name: 'home-computer-one', uid: 'home-id',
  labels: { 'sandbox.users.io/computer': 'computer-one' },
  ownerReferences: [{ kind: 'Sandbox', name: 'computer-one', uid: 'computer-id', controller: true }],
} };
const volumes = [pvc];
const owner = {
  worktree: process.cwd(), slot, context: 'fixture', namespace: `opencrane-package-${slot}`,
  namespaceUid: 'namespace-id', release: `opencrane-package-${slot}`, installId: 'install-id',
  releaseSecretUid: 'release-id',
};
let gateway = 'http://10.0.0.8:43000';
let revision = '2';
let failed = false;
let rollbackFailed = false;
let sourceReads = 0;
let lockPod = '';
let desiredComputerMode = initialMode;
const fixtureTime = Date.now();

function expiredClock() {
  if (condition === 'expired-target-after-build') {
    return fixtureTime + 7_200_000;
  }
  return fixtureTime + 90_000_000;
}

function computerPod(current) {
  return current.spec.podTemplate.spec;
}

function resumeComputers() {
  for (const current of computers) {
    current.spec.operatingMode = desiredComputerMode;
  }
}

function modelData() {
  // Match Kubernetes: explicit environment values override defaults from the unchanged Secret.
  const data = { ...originalRuntimeData };
  for (const [key, value] of Object.entries(values.runtimeSettings ?? {})) {
    const bytes = Buffer.from(value);
    data[key] = bytes.toString('base64');
  }
  return data;
}

function snapshot() {
  const result = { calls, effects, gateway, revision, rendered, values, servingScanner,
    savedScanner: previousValues.scanner,
    refusal: globalThis.packageUpdateFailure,
    runtimeData: modelData(), originalRuntimeData,
    computerImage: computer.spec.podTemplate.spec.containers[0].image,
    computerMode: computer.spec.operatingMode, volumes,
    computerPod: computer.spec.podTemplate.spec,
    computerPods: computers.map(computerPod),
    volumeClaimTemplates: computer.spec.volumeClaimTemplates,
    expectedPod: {
      volumes: [home, ...targetPod.volumes.slice(1)],
      containers: [{ volumeMounts: [homeMount, ...targetPod.containers[0].volumeMounts.slice(1)] }],
    },
    originalPod,
    locked: existsSync(`${directory}/backup.lock`) };
  writeFileSync(`${directory}/result.json`, JSON.stringify(result));
}

function addHome() {
  if (volumes.length === 1) {
    const home = { metadata: { name: 'home-computer-two', uid: 'new-home-id' } };
    volumes.push(home);
  }
}

function unsplitScannerChart(output) {
  const documents = parseAllDocuments(output);
  const changed = [];
  function evidenceSource(volume) {
    return volume.name === 'evidence-source';
  }
  for (const document of documents) {
    const resource = document.toJS();
    if (resource?.kind === 'Deployment' && resource.metadata.name === 'scanner') {
      const volume = resource.spec.template.spec.volumes.find(evidenceSource);
      volume.secret = { secretName: targetSecret };
      delete volume.projected;
    }
    changed.push(stringify(resource));
  }
  return changed.join('\n---\n');
}

function renderTemplate(args) {
  const options = { encoding: 'utf8' };
  const output = childProcess.execFileSync('helm', args, options);
  if (condition === 'expired-old-layout') {
    return output.replace('SCANNER_APPROVED_MANIFEST_FILE', 'OLD_SCANNER_APPROVAL');
  }
  if (condition === 'expired-unsplit-layout') {
    return unsplitScannerChart(output);
  }
  return output;
}

function checkReleaseChange(args) {
  if (args[0] === 'upgrade' && condition === 'pull-failed') {
    const error = new Error('Fixture image pull failed');
    error.stderr = 'Error: UPGRADE FAILED: failed pre-upgrade: resource ' +
      `Job/${owner.namespace}/computer-image-prepull-0123456789ab not ready. ` +
      'status: Failed, message: Job Failed. failed: 1/1\n';
    throw error;
  }
  if (args[0] === 'rollback' && condition === 'rollback-error' && !rollbackFailed) {
    rollbackFailed = true;
    throw new Error('Fixture connection interrupted before rollback');
  }
}

function applyRuntimeSettings(args) {
  values.images.computer = newImage;
  for (const argument of args) {
    if (argument.startsWith('keyCheckRevision='))
      values.keyCheckRevision = argument.slice('keyCheckRevision='.length);
    if (argument.startsWith('keyCheckFingerprint='))
      values.keyCheckFingerprint = argument.slice('keyCheckFingerprint='.length);
    if (argument.startsWith('personalApprovalRevision='))
      values.personalApprovalRevision = argument.slice('personalApprovalRevision='.length);
    if (argument.startsWith('personalApprovalFingerprint='))
      values.personalApprovalFingerprint = argument.slice('personalApprovalFingerprint='.length);
    if (argument.startsWith('runtimeSettings=')) {
      values.runtimeSettings = JSON.parse(argument.slice('runtimeSettings='.length));
    }
  }
  installedPod = targetPod;
}

function changeRelease(args) {
  checkReleaseChange(args);
  if (condition === 'expired-after-upgrade' && args[0] === 'upgrade') {
    Date.now = expiredClock;
  }
  gateway = 'http://127.0.0.1:1';
  revision = args[0] === 'rollback' ? args[2] : '3';
  if (args[0] === 'rollback') {
    values = structuredClone(previousValues);
    installedPod = oldReleasePod;
  } else {
    applyRuntimeSettings(args);
  }
  const renderOptions = { encoding: 'utf8', input: JSON.stringify(values) };
  const renderArgs = ['template', 'chart-test', 'infra/package/chart', '--values', '-',
    '--namespace', 'cluster-test', '--is-upgrade'];
  rendered = childProcess.execFileSync('helm', renderArgs, renderOptions);
  if (args.includes('pilotUpdatePaused=false')) {
    if (condition !== 'worker-does-not-resume') {
      resumeComputers();
    }
    if (condition === 'added-home' || condition === 'added-home-failed-update') {
      addHome();
    }
  }
  return '';
}

function helm(args) {
  if (args[0] === 'template') {
    return renderTemplate(args);
  }
  if (args[0] === 'history') {
    const history = [{ revision: Number(revision), status: 'deployed' }];
    return JSON.stringify(history);
  }
  if (args[0] === 'get') {
    if (condition === 'malformed-release')
    {
      const invalid = { ...values, exposure: { public: { enabled: 'private-value-canary' } } };
      return JSON.stringify(invalid);
    }
    return JSON.stringify(args.includes('--revision') ? previousValues : values);
  }
  if (args[0] === 'upgrade' || args[0] === 'rollback') {
    return changeRelease(args);
  }
  return '';
}

const privateSecrets = new Map();
let rollbackFiles;
function secret(args) {
  const name = args[args.indexOf('secret') + 1];
  if (name.startsWith('gateway-key-check-') || name.startsWith('personal-key-approval-'))
    return privateSecrets.get(name) ?? '';
  if (name === secretReferences.runtime)
    return JSON.stringify({ data: originalRuntimeData });
  if (name === secretReferences.runtimeFiles && rollbackFiles)
    return JSON.stringify({ data: rollbackFiles });
  if (condition === 'expired-valid-target' && args.includes(targetSecret) &&
      args.includes('--ignore-not-found')) {
    return '';
  }
  const evidence = args.includes(targetSecret) ? targetScanner : installedScanner;
  const data = {};
  for (const name of ['signatures.json', 'release.json', 'server.key', 'server.crt', 'trust.json']) {
    const bytes = Buffer.from(evidence.files[name] ?? '{}');
    data[name] = bytes.toString('base64');
  }
  const metadata = { uid: owner.releaseSecretUid,
    labels: { 'opencrane.dev/install-id': owner.installId } };
  const result = { data, metadata, immutable: true };
  return JSON.stringify(result);
}

function sandbox(args) {
  const name = args[args.indexOf('sandbox') + 1];
  function hasName(current) {
    return current.metadata.name === name;
  }
  const selected = computers.find(hasName);
  if (!selected) {
    throw new Error('Fixture Sandbox missing');
  }
  if (args.includes('patch')) {
    const patch = JSON.parse(args[args.indexOf('-p') + 1]);
    Object.assign(selected.spec, patch.spec);
    const suspended = { type: 'Suspended', status: 'True', reason: 'PodTerminated',
      observedGeneration: selected.metadata.generation };
    selected.status.conditions = [suspended];
  }
  if (condition === 'computer-uid' && lockPod) {
    const changed = structuredClone(selected);
    changed.metadata.uid = 'replacement-computer';
    return JSON.stringify(changed);
  }
  return JSON.stringify(selected);
}

function jobs() {
  const items = [];
  if (condition === 'manual-backup' || condition === 'expired-backup' || (condition === 'backup-during-update' && revision === '3')) {
    const backup = { metadata: { name: 'manual-backup' }, spec: { template: { spec: {
      containers: [{ command: ['node', 'infra/package/scheduled-backup-run.ts', 'run'] }],
    } } }, status: { active: 1 } };
    items.push(backup);
  }
  return JSON.stringify({ items });
}

function runLockScript(args) {
  const file = `${directory}/backup.lock`;
  function exists() {
    return existsSync(file);
  }
  function read() {
    return readFileSync(file, 'utf8');
  }
  function write(_path, contents, options) {
    writeFileSync(file, contents, options);
  }
  function unlink() {
    unlinkSync(file);
  }
  const fs = { existsSync: exists, readFileSync: read, writeFileSync: write, unlinkSync: unlink };
  function requireFixture(name) {
    if (name !== 'node:fs') {
      throw new Error('Unexpected lock script import');
    }
    return fs;
  }
  let output = '';
  function capture(text) {
    output += text;
  }
  const index = args.indexOf('-e');
  const argv = ['node', ...args.slice(index + 2)];
  const context = { require: requireFixture, process: { argv, stdout: { write: capture } } };
  runInNewContext(args[index + 1], context);
  return output;
}

function clusterResource(args) {
  if (args.includes('nodes')) {
    const result = { items: [{ metadata: { name: 'fixture-node', uid: 'node-id' } }] };
    return JSON.stringify(result);
  }
  if (args.includes('namespace')) {
    if (condition === 'truncated-namespace')
      return 'private-value-canary';
    const recordedSlot = condition === 'expired-wrong-slot' ? 'other' : slot;
    const annotations = { 'opencrane.dev/worktree': owner.worktree, 'opencrane.dev/slot': recordedSlot };
    const result = { metadata: { uid: owner.namespaceUid, annotations } };
    return JSON.stringify(result);
  }
  if (args.includes('service') && args.includes('server')) {
    const result = { spec: { type: 'ClusterIP', clusterIP: '10.0.0.8' } };
    return JSON.stringify(result);
  }
  if (args.includes('services,ingresses')) {
    return '{"items":[]}';
  }
  if (args.includes('secret')) {
    return secret(args);
  }
  return undefined;
}

function kubectlRead(args) {
  const cluster = clusterResource(args);
  if (cluster !== undefined) {
    return cluster;
  }
  if (args.includes('sandboxtemplate')) {
    const result = { spec: { podTemplate: { spec: installedPod } } };
    return JSON.stringify(result);
  }
  if (args.includes('sandboxes')) {
    if (condition === 'computer-labels') {
      computer.spec.podTemplate.metadata.labels['sandbox.users.io/computer'] = 'someone-else';
    }
    const result = { items: computers };
    return JSON.stringify(result);
  }
  if (args.includes('sandbox')) {
    return sandbox(args);
  }
  if (args.includes('pvc')) {
    function requestedHome(volume) {
      return args.includes(volume.metadata.name);
    }
    const home = volumes.find(requestedHome);
    const result = home ?? { items: volumes };
    if (condition === 'home-owner' && args.includes('home-computer-one')) {
      pvc.metadata.ownerReferences[0].uid = 'another-computer';
    }
    return JSON.stringify(result);
  }
  return workloadRead(args);
}

function computerRead(args, current) {
  if (!args.includes('pod') || !args.includes(current.metadata.name)) {
    return undefined;
  }
  if (args.includes('jsonpath={.status.containerStatuses[0].imageID}')) {
    if (condition === 'running-image' && current === computer) {
      return oldImage;
    }
    return current.spec.podTemplate.spec.containers[0].image;
  }
  if (current.spec.operatingMode !== 'Suspended') {
    return `pod/${current.metadata.name}`;
  }
  return undefined;
}

function workloadRead(args) {
  for (const current of computers) {
    const output = computerRead(args, current);
    if (output !== undefined) {
      return output;
    }
  }
  if (args.includes('jobs')) {
    return jobs();
  }
  if (args.includes('job') && args.includes('bootstrap')) {
    const result = { status: { conditions: [{ type: 'Complete', status: 'True' }] } };
    return JSON.stringify(result);
  }
  if (args.includes('pod') && args.includes(lockPod) && args.includes('get')) {
    return `pod/${lockPod}`;
  }
  if (args.includes('pods')) {
    return 'catalogue-pod';
  }
  if (args.includes('logs')) {
    const result = { backupId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' };
    return JSON.stringify(result);
  }
  return '';
}

function kubectl(args) {
  if (args.includes('patch') && args.includes('computer-runtime')) {
    const patch = JSON.parse(args[args.indexOf('-p') + 1]);
    gateway = patch.data.gateway;
  }
  if (args.includes('run')) {
    if (lockPod) {
      throw new Error('Lock Pod already exists');
    }
    lockPod = args[args.indexOf('run') + 1];
  }
  if (args.includes('exec') && args.includes('-e') &&
      (args.includes('deployment/backup-catalogue') || args.includes(lockPod))) {
    return runLockScript(args);
  }
  if (args.includes('scale') && args.includes('deployment/worker-computers') &&
      args.includes('--replicas=1')) {
    resumeComputers();
  }
  checkWorkloadOutcome(args);
  if (args.includes('delete') && args.includes(lockPod)) {
    lockPod = '';
  }
  return kubectlRead(args);
}

function checkComputerReadiness(args) {
  if (condition === 'worker-does-not-resume' && args.includes('sandbox/computer-one') &&
      args.includes('--for=condition=Ready') && computer.spec.operatingMode === 'Suspended') {
    throw new Error('Fixture computer did not resume');
  }
  if (condition === 'computer-not-ready' && args.includes('pod/computer-one') &&
      args.includes('--for=condition=Ready') && !failed) {
    failed = true;
    throw new Error('Fixture computer did not become ready');
  }
  if (args.includes('--for=condition=Ready') && args.includes('pod/computer-one') &&
      computer.spec.operatingMode === 'Suspended') {
    throw new Error('An idle computer has no running Pod');
  }
}

function checkWorkloadOutcome(args) {
  checkComputerReadiness(args);
  if (condition === 'warm-up-catch-up' &&
      args.includes('infra/package/scheduled-backup-checkpoints.ts')) {
    throw new Error('Fixture catch-up failed');
  }
  if (args.includes('rollout') && process.env.UPDATE_FIXTURE_FAILURE === '1' && !failed) {
    failed = true;
    throw new Error('Fixture rollout failed');
  }
}

function git(args) {
  if (args[0] === 'rev-parse') {
    sourceReads += 1;
    if (condition === 'changed-source' ||
        (condition === 'source-changed-before-helm' && sourceReads > 1)) {
      return 'b'.repeat(40);
    }
    return 'a'.repeat(40);
  }
  if (args[0] === 'diff' && condition === 'tracked-chart') {
    throw new Error('Tracked chart changed');
  }
  if (args[0] === 'ls-files' && condition === 'untracked-chart') {
    return 'infra/package/chart/templates/untracked.yaml';
  }
  return '';
}

function addComputerDuringBuild() {
  const next = structuredClone(computer);
  next.metadata.name = 'computer-two';
  next.metadata.uid = 'computer-two-id';
  const labels = next.spec.podTemplate.metadata.labels;
  labels['sandbox.users.io/computer'] = 'computer-two';
  labels['sandbox.users.io/assistant'] = 'assistant-two';
  next.spec.podTemplate.spec.volumes[0].persistentVolumeClaim.claimName = 'home-computer-two';
  const nextHome = structuredClone(pvc);
  nextHome.metadata.name = 'home-computer-two';
  nextHome.metadata.uid = 'home-two-id';
  nextHome.metadata.labels['sandbox.users.io/computer'] = 'computer-two';
  nextHome.metadata.ownerReferences[0].name = 'computer-two';
  nextHome.metadata.ownerReferences[0].uid = 'computer-two-id';
  computers.push(next);
  volumes.push(nextHome);
}

function build(args) {
  if (condition === 'key-check-approval-target-lost') {
    for (const name of privateSecrets.keys()) {
      if (name.startsWith('personal-key-approval-approver-'))
        privateSecrets.delete(name);
    }
  }
  if (condition === 'key-check-target-lost') {
    for (const name of privateSecrets.keys()) {
      if (name.startsWith('gateway-key-check-server-'))
        privateSecrets.delete(name);
    }
  }
  if (condition === 'computer-created-during-build') {
    addComputerDuringBuild();
  }
  if (condition === 'expired-target-after-build') {
    Date.now = expiredClock;
  }
  if (condition === 'computer-idles-during-build') {
    desiredComputerMode = 'Suspended';
    computer.spec.operatingMode = 'Suspended';
  }
  const sourceRevision = condition === 'computer-source' ? 'b'.repeat(40) : 'a'.repeat(40);
  const computerImage = { archive: 'image.tar', manifestDigest: `sha256:${'b'.repeat(64)}` };
  const record = { sourceRevision, computer: computerImage };
  const recordFile = `${directory}/computer-build.json`;
  writeFileSync(recordFile, JSON.stringify(record));
  writeFileSync(args.at(-1), `${recordFile}\n`);
  return '';
}

const realExec = promisify(childProcess.execFile);
async function execute(program, args, options) {
  if (program === 'openssl') {
    if (seeding && condition !== 'key-check-healthy' && args.includes('365')) {
      const short = [...args];
      short[short.indexOf('365')] = '7';
      return realExec(program, short, options);
    }
    return realExec(program, args, options);
  }
  calls.push([program, ...args]);
  if (program === 'kubectl' && args.includes('create') && args.includes('secret.json')) {
    const text = readFileSync(`${options.cwd}/secret.json`, 'utf8');
    const secret = JSON.parse(text);
    const name = secret.metadata.name;
    if (name.startsWith('gateway-key-check-') || name.startsWith('personal-key-approval-')) {
      assert.equal(privateSecrets.has(name), false);
      assert.equal(secret.immutable, true);
      privateSecrets.set(name, text);
      return { stdout: '', stderr: '' };
    }
  }
  try {
    let stdout;
    if (program === 'helm') {
      stdout = helm(args);
    } else if (program === 'kubectl') {
      stdout = kubectl(args);
    } else if (program === 'git') {
      stdout = git(args);
    } else if (program === 'bash') {
      stdout = build(args);
    } else {
      throw new Error(`Unexpected fixture command: ${program}`);
    }
    return { stdout, stderr: '' };
  } finally {
    snapshot();
  }
}

function execFixture() {
  throw new Error('Use the promisified command fixture');
}
execFixture[promisify.custom] = execute;
childProcess.execFile = execFixture;
syncBuiltinESMExports();

let seeding = false;
if (condition.startsWith('key-check-')) {
  const { ensureKeyCheckSecrets, personalApprovalSecrets, upgradeKeyCheckSecrets } =
    await import('../../package/key-check-secrets.ts');
  async function readRole(name)
  {
    return privateSecrets.get(name) ?? '';
  }
  async function issueRole(role)
  {
    privateSecrets.set(role.metadata.name, JSON.stringify(role));
  }
  seeding = condition !== 'key-check-approval-only';
  const active = await ensureKeyCheckSecrets(directory, readRole, issueRole);
  seeding = condition !== 'key-check-renew';
  const approvals = personalApprovalSecrets(owner.namespace, owner.namespaceUid);
  const approval = await approvals.install(directory, readRole, issueRole);
  seeding = false;
  Object.assign(previousValues, active, approval);
  Object.assign(values, active, approval);
  if (condition === 'key-check-prepared') {
    await upgradeKeyCheckSecrets(directory, readRole, issueRole, active);
    await approvals.upgrade(directory, readRole, issueRole, approval);
  }
  if (condition === 'key-check-foreign-stage') {
    // A different installation has a valid, independent issuer with the same role names.
    const foreign = new Map();
    async function stage(role)
    {
      foreign.set(role.metadata.name, role);
    }
    async function readForeign(name)
    {
      const found = foreign.get(name);
      if (!found)
        return '';
      return JSON.stringify(found);
    }
    await ensureKeyCheckSecrets(directory, readForeign, stage);
    for (const role of foreign.values()) {
      role.metadata.name += '-' + active.keyCheckFingerprint.slice(0, 24);
      await issueRole(role);
    }
  }
}

function replacementModule(source) {
  return { format: 'module', source, shortCircuit: true };
}

function load(url, context, nextLoad) {
  if (condition === 'ownership-without-warm-up' &&
      url.endsWith('/infra/dev-stack/package-warm-up.ts')) {
    throw new Error('Warm-up dependencies are unavailable');
  }
  if (url.endsWith('/infra/package/publish-approved-images.mjs')) {
    return replacementModule(`
      export function publishComputerImage() {
        return ${JSON.stringify(newImage)};
      }
      export function publishApprovedApplication() {
        globalThis.packageUpdateEffects.push('application publication');
        if (process.env.UPDATE_FIXTURE_CONDITION === 'unapproved-application') {
          throw new Error('CI approval refused');
        }
        return { image: ${JSON.stringify(newImage)}, runId: 'fixture' };
      }
      export function publishApprovedScanner() {
        globalThis.packageUpdateEffects.push('scanner publication');
        return { image: ${JSON.stringify(newImage)}, approvedSha: '${targetScanner.approvedSha}',
          destination: ${JSON.stringify(directory)} };
      }`);
  }
  if (url.endsWith('/infra/dev-stack/package-hosts.ts')) {
    return replacementModule(`
      export async function checkPackageHosts() {
        globalThis.packageUpdateEffects.push('host preflight');
        const host = { name: 'fixture-node', uid: 'node-id', failures: [] };
        return { checkedAt: new Date().toISOString(), nodes: [host] };
      }
      export function publicHostRefusal() {
        return undefined;
      }`);
  }
  if (url.endsWith('/infra/package/scheduled-backup.ts')) {
    return replacementModule(`export async function showBackup() {
      if (process.env.UPDATE_FIXTURE_CONDITION === 'corrupt-backup') {
        throw new Error('Backup bytes differ');
      }
      const images = ${JSON.stringify(previousValues.images)};
      if (process.env.UPDATE_FIXTURE_CONDITION === 'backup-image') {
        images.server = 'wrong-image';
      }
      return { images };
    }`);
  }
  if (url.endsWith('/infra/dev-stack/config.ts')) {
    return replacementModule(`export const root = ${JSON.stringify(process.cwd())};
      export const directory = ${JSON.stringify(directory)};`);
  }
  if (url.endsWith('/infra/dev-stack/target.ts')) {
    return replacementModule(`
      export async function targetConnection() {
        return { context: process.env.UPDATE_FIXTURE_CONDITION === 'expired-wrong-context'
          ? 'other' : 'fixture' };
      }
      export async function targetRecorded() {
        return false;
      }`);
  }
  const result = nextLoad(url, context);
  if (url.endsWith('/infra/dev-stack/packaged.ts')) {
    result.source = `${result.source}\nexport { applyPilotUpdate };`;
  }
  return result;
}

function replaceUpdateIdentity(selected) {
  const filename = `${directory}/pilot-update.json`;
  const contents = readFileSync(filename, 'utf8');
  const record = JSON.parse(contents);
  if (selected === 'wrong-record') {
    record.namespaceUid = 'different-installation';
  }
  if (selected === 'wrong-release') {
    record.releaseSecretUid = 'different-release';
  }
  if (selected === 'wrong-context') {
    record.context = 'different-context';
  }
  if (selected === 'wrong-namespace') {
    record.namespace = 'different-namespace';
  }
  if (selected === 'wrong-volume') {
    record.volumes['home-computer-one'] = 'different-volume';
  }
  if (selected === 'wrong-revision') {
    record.revision = '1';
  }
  writeFileSync(filename, JSON.stringify(record));
}

function prepareRollback() {
  if (condition === 'wrong-custody-settings')
    previousValues.runtimeSettings = { CONNECTION_CUSTODY_FILE: '/private-custody-path' };
  if (condition === 'wrong-custody-runtime')
    originalRuntimeData.CONNECTION_CUSTODY_FILE = '';
  if (condition === 'wrong-custody-files')
    rollbackFiles = { 'connection-custody.json': '' };
  if (condition === 'key-check-approval-lost-before-rollback')
    privateSecrets.delete('personal-key-approval-agent-gateway');
  if (condition === 'key-check-lost-before-rollback')
    privateSecrets.delete('gateway-key-check-server');
  if (condition === 'rollback-recovery') {
    values.pilotRestore = { enabled: true };
  }
  if (condition === 'added-home-manual') {
    addHome();
  }
  if (condition === 'foreign-lock') {
    writeFileSync(`${directory}/backup.lock`, 'different-update');
  }
}

function currentRevision() {
  return revision;
}
writeFileSync(`${directory}/stack-owner`, `worktree=${owner.worktree}\n`);
writeFileSync(`${directory}/package-owner.json`, JSON.stringify(owner));
writeFileSync(`${directory}/signatures.json`, targetScanner.files['signatures.json']);
writeFileSync(`${directory}/release.json`, targetScanner.files['release.json']);
globalThis.snapshotPackageUpdate = snapshot;
globalThis.packageUpdateOwner = owner;
globalThis.packageUpdateSettings = targetSettings;
globalThis.replaceUpdateIdentity = replaceUpdateIdentity;
globalThis.prepareRollback = prepareRollback;
globalThis.packageUpdateRevision = currentRevision;
snapshot();
registerHooks({ load });
