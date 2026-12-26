import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import { test } from 'node:test';
import { parseAllDocuments } from 'yaml';
import { certificates, issueCertificate } from '../../libs/event-store/main/test/certificates.ts';
import { prepareNatsFixture } from './nats-install-fixture.mjs';
import { applicationApprovalFixture } from './application-approval-fixture.mjs';
import { scannerApprovalFixture } from '../clamav/approval-fixture.mjs';
import { expireCertificate } from './expired-certificate-fixture.mjs';

const source = resolve('.');
const applicationImage = 'k3d-ocn-registry:5000/opencrane/package@sha256:' + 'a'.repeat(64);
const canary = 'private-canary:%/?@';
const generatedPassword = '0123456789abcdef'.repeat(4);
const refusal = 'CNPG installation inputs are incomplete or incompatible';
const nextStep = 'A Helm release already uses this namespace';
function encoded(value) {
  const bytes = Buffer.from(value);
  return bytes.toString('base64');
}
function secret(fields, type = 'Opaque') {
  const data = {};
  for (const [name, value] of Object.entries(fields)) data[name] = encoded(value);
  return { type, data };
}
function database(user, name, password = generatedPassword) {
  return `postgres://${user}:${encodeURIComponent(password)}@postgres:5432/${name}`;
}
function validFixture() {
  const secrets = {};
  const runtime = {
    NATS_REPLICAS: '1', COMMAND_NATS_REPLICAS: '1',
    NATS_URL: 'tls://nats:4222', DATABASE_URL: database('server', 'projections'),
    PROJECTION_DATABASE_URL: database('projection', 'projections'),
    HANDLER_DATABASE_URL: database('dispatcher', 'handlers'),
    OPENFGA_API_URL: 'http://openfga:8080',
    MODEL_UPSTREAM: '127.0.0.1:43003', OIDC_CLIENT_SECRET_ENV_VAR: 'CLIENT_SECRET',
    MINIO_URL: 'http://objects:9000', MINIO_CREDENTIALS_FILE: '/run/storage/lease.json',
    SCANNER_URL: 'https://scanner:8443/scan/upload',
    SCANNER_CA_FILE: '/run/opencrane/files/scanner-ca.crt',
  };
  const fields = `SILO_ID OIDC_ISSUER_URL OIDC_CLIENT_ID OIDC_REDIRECT_URI OIDC_COOKIE_SECRET
    OIDC_EXPECTED_ORG_ID OPENFGA_STORE_ID OPENFGA_MODEL_ID OWNER_BOOTSTRAP_READY
    MODEL_KEY_FILE MODEL_JWKS_FILE
    PACKAGE_OWNER_SUBJECT DEV_OWNER_EMAIL CLIENT_SECRET`;
  for (const key of fields.split(/\s+/u)) runtime[key] = canary;
  secrets.runtime = secret(runtime);
  const files = {};
  const fileNames = `token-signing-key.pem zitadel-client-secret
    model-jwks.json model-stub-key scanner-ca.crt`;
  for (const key of fileNames.split(/\s+/u)) files[key] = canary;
  secrets.runtimefiles = secret(files);
  secrets.nats = secret({});
  secrets.objects = secret({ MINIO_ROOT_USER: canary, MINIO_ROOT_PASSWORD: canary });
  secrets.scanner = secret({ 'signatures.json': canary, 'release.json': canary,
    'server.key': canary, 'server.crt': canary, 'trust.json': canary });
  secrets.postgres = secret({ POSTGRES_PASSWORD: canary });
  secrets.openfga = secret({ OPENFGA_DATASTORE_ENGINE: 'postgres',
    OPENFGA_DATASTORE_URI: database('openfga', 'openfga') });
  secrets.bootstrap = secret({ POSTGRES_ADMIN_URL: database('postgres', 'postgres'),
    PROJECTION_PASSWORD: generatedPassword, SERVER_PASSWORD: generatedPassword,
    DISPATCHER_PASSWORD: generatedPassword, OPENFGA_PASSWORD: generatedPassword });
  secrets.superuser = secret({ username: 'postgres', password: generatedPassword }, 'kubernetes.io/basic-auth');
  secrets.application = secret({ username: 'projection', password: generatedPassword }, 'kubernetes.io/basic-auth');
  const images = {};
  for (const role of ['server', 'web', 'postgres', 'nats', 'openfga', 'computer', 'objects', 'scanner']) {
    images[role] = `example.invalid/${role}:17.6@sha256:${'a'.repeat(64)}`;
  }
  images.scanner = 'k3d-ocn-registry:5000/opencrane/scanner@sha256:' + 'a'.repeat(64);
  images.server = applicationImage;
  images.web = applicationImage;
  const references = { runtime: 'runtime', runtimeFiles: 'runtimefiles', postgres: 'postgres',
    nats: 'nats', openfga: 'openfga', bootstrap: 'bootstrap', objects: 'objects', scanner: 'scanner' };
  const values = { chartVersion: '0.1.0', images, secrets: references,
    scanner: { approvedSha: 'c'.repeat(64) },
    exposure: { ingress: false, loadBalancer: false, funnel: false },
    postgres: { mode: 'cnpg', operatorContract: '1.30',
      superuserSecret: 'superuser', applicationSecret: 'application' } };
  const review = { chartVersion: '0.1.0', images, requiredSecrets: Object.keys(references),
    cnpg: { operatorContract: '1.30', image: images.postgres }, scanner: values.scanner };
  const api = { groupVersion: 'postgresql.cnpg.io/v1',
    resources: [{ name: 'clusters', kind: 'Cluster', namespaced: true, verbs: ['create'] }] };
  const manager = { name: 'manager', image: 'ghcr.io/cloudnative-pg/cloudnative-pg:1.30.0' };
  const operators = { items: [{ spec: { template: { spec: { containers: [manager] } } } }] };
  return { values, review, secrets, api, operators, canary };
}
async function fixtureInputFiles(directory, fixture) {
  const privateDirectory = `${directory}/private-values`;
  await mkdir(privateDirectory, { mode: 0o700 });
  const bin = `${directory}/bin`;
  await scannerApprovalFixture(bin, fixture.review);
  fixture.values.scanner = { ...fixture.review.scanner };
  await writeFile(`${directory}/fixture.json`, JSON.stringify(fixture));
  if (fixture.publicSettings) {
    await writeFile(`${directory}/public-settings.json`, JSON.stringify(fixture.publicSettings),
      { mode: 0o600 });
  }
  const valuesFile = `${privateDirectory}/values.json`;
  await writeFile(valuesFile, JSON.stringify(fixture.values), { mode: 0o600 });
  await writeFile(`${directory}/infra/package/reviewed-images.json`, JSON.stringify(fixture.review));
  const approved = fixture.applicationImage ?? applicationImage;
  const application = applicationApprovalFixture(directory, approved, { scanner: true });
  return { valuesFile, bin: application.bin, privateDirectory };
}

function patchesComputerGateway(call) {
  return call.program === 'kubectl' && call.args.includes('patch') &&
    call.args.includes('computer-runtime');
}

function usesBootstrapJob(call) {
  return call.program === 'kubectl' && call.args.includes('job') &&
    call.args.includes('bootstrap');
}

function readsBootstrapJob(call) {
  return usesBootstrapJob(call) && call.args.includes('get');
}

function checkBootstrapOrder(calls, restoring) {
  const gateway = calls.findIndex(patchesComputerGateway);
  assert.ok(gateway >= 0, 'Configure the private computer gateway');
  if (restoring) {
    assert.equal(calls.some(usesBootstrapJob), false,
      'An empty restore target must never run or wait for owner bootstrap');
    return;
  }
  const bootstrap = calls.findIndex(readsBootstrapJob);
  assert.ok(bootstrap > gateway, 'Configure the gateway before waiting for bootstrap');
}

function checkFixtureArguments(calls, fixture, privateDirectory, renders) {
  for (const call of calls) {
    if (call.program === 'kubectl' && call.args.includes('run')) {
      assert.equal(call.args[call.args.indexOf('--image') + 1], fixture.values.images.server,
        'Host probes must use the current CI-approved application image');
    }
    if (fixture.cluster) {
      assert.ok(!call.args.includes('--context=k3d-ocn') && !call.args.includes('k3d-ocn'),
        'Never fall back to the shared cluster');
    }
    for (const argument of call.args) {
      assert.ok(!argument.includes(privateDirectory),
        `${call.program} arguments must not include the private values directory`);
    }
    if (call.program === 'openssl') {
      for (const [index, argument] of call.args.entries()) {
        if (call.args[index - 1] === '-subj')
          assert.match(argument, /^\/CN=opencrane-(server|agent-gateway|key-check|personal-approval|approver)$/u);
        else
          assert.ok(!isAbsolute(argument), 'OpenSSL arguments must use relative filenames');
      }
    }
    if (call.program === 'helm') {
      assert.equal(renders, true, 'Helm must not run with incomplete inputs');
      if (fixture.install) {
        assert.ok(['template', 'install', 'get'].includes(call.args[0]));
      } else {
        assert.equal(call.args[0], 'template', 'Helm must never apply a refusal fixture');
      }
    }
  }
}

async function checkSuccessfulInstall(directory, fixture, calls, result) {
  const savedOwner = JSON.parse(await readFile(`${directory}/package-owner.json`, 'utf8'));
  assert.ok(savedOwner.hostPreflight.checkedAt);
  assert.equal(savedOwner.hostPreflight.nodes.length, fixture.nodes?.items.length ?? 1);
  assert.deepEqual(savedOwner.hostPreflight.nodes[0].failures, []);
  assert.equal(savedOwner.hostPreflight.override, undefined);
  const helmCommands = [];
  for (const call of calls) {
    if (call.program === 'helm') {
      helmCommands.push(call.args[0]);
    }
  }
  const expectedHelm = ['template', 'install'];
  if (!fixture.values.pilotRestore?.enabled) expectedHelm.push('get');
  assert.deepEqual(helmCommands, expectedHelm);
  if (fixture.expectModelFleetMarker) {
    await checkModelFleetMarker(directory, calls);
  }
  const writes = [];
  for (const [index, call] of calls.entries()) {
    if (call.args.includes('secret.json') && call.args.includes('create'))
      writes.push(index);
    if (call.program === 'helm' && call.args[0] === 'install') {
      const expected = fixture.values.pilotRestore?.enabled ? 0 : 4;
      assert.equal(writes.length, expected, 'Provision two separate TLS pairs before Helm');
      function pinned(argument)
      {
        return /^keyCheckFingerprint=[0-9a-f]{64}$/u.test(argument);
      }
      function approval(argument)
      {
        return /^personalApprovalFingerprint=[0-9a-f]{64}$/u.test(argument);
      }
      assert.equal(call.args.some(pinned), !fixture.values.pilotRestore?.enabled);
      assert.equal(call.args.some(approval), !fixture.values.pilotRestore?.enabled);
      assert.doesNotMatch(call.args.join(' '), /BEGIN .*PRIVATE KEY/u);
    }
  }
  checkBootstrapOrder(calls, fixture.values.pilotRestore?.enabled === true);
  if (fixture.values.pilotRestore?.enabled) {
    for (const name of ['nats', 'postgres']) {
      function waited(call) {
        return call.args.includes('rollout') && call.args.includes(`statefulset/${name}`);
      }
      assert.ok(calls.some(waited), 'Wait for core storage without owner bootstrap');
    }
  }
  if (!fixture.values.pilotRestore?.enabled) {
    const catchUp = calls.findIndex(catchesUpPackage);
    const backup = calls.findIndex(startsWarmUpBackup);
    const signIn = calls.findIndex(warmsSignIn);
    assert.ok(catchUp > 0, 'Wait for projections and dispatcher before readiness');
    assert.ok(backup > catchUp, 'Run the nightly backup once');
    assert.ok(signIn > backup, 'Warm the server that the backup restarted');
  }
  assert.equal(result.stderr, '');
}

function renderCall(call) {
  return call.program === 'helm' && call.args[0] === 'template';
}

function installCall(call) {
  return call.program === 'helm' && call.args[0] === 'install';
}

function modelsContainer(container) {
  return container.name === 'models';
}

function fleetMarker(entry) {
  return entry.name === 'OPENCRANE_FLEET_TASK';
}

async function checkModelFleetMarker(directory, calls) {
  const render = calls.find(renderCall);
  const install = calls.find(installCall);
  const renderSettings = render.args.slice(render.args.indexOf('--values') + 2);
  const setting = install.args.indexOf('--set');
  const installSettings = install.args.slice(setting, setting + renderSettings.length);
  assert.deepEqual(renderSettings, installSettings, 'Check the same model settings that are applied');
  const rendered = await readFile(`${directory}/rendered.yaml`, 'utf8');
  for (const document of parseAllDocuments(rendered)) {
    const resource = document.toJS();
    if (resource?.kind !== 'Deployment' || resource.metadata.name !== 'server') continue;
    const models = resource.spec.template.spec.containers.find(modelsContainer);
    assert.ok(models, 'The server Pod runs the models container');
    const marker = models.env.find(fleetMarker);
    assert.equal(marker?.value, 'package-qualification', 'Models receives the fleet marker directly');
    return;
  }
  assert.fail('The package renders a server Deployment');
}

function isPostgresResource(resource) {
  return resource.metadata.name === 'postgres';
}
function isClusterResource(resource) {
  return resource.kind === 'Cluster';
}
function isStatefulSetResource(resource) {
  return resource.kind === 'StatefulSet';
}
async function checkRenderedDatabase(directory, fixture, callText) {
  const rendered = await readFile(`${directory}/rendered.yaml`, 'utf8');
  const resources = [];
  for (const document of parseAllDocuments(rendered)) {
    assert.deepEqual(document.errors, []);
    resources.push(document.toJS());
  }
  const databaseResources = resources.filter(isPostgresResource);
  if (fixture.values.postgres.mode === 'cnpg') {
    const database = databaseResources.find(isClusterResource);
    assert.equal(database.spec.imageName, fixture.review.images.postgres);
  } else {
    const database = databaseResources.find(isStatefulSetResource);
    assert.equal(database.spec.replicas, 1);
    assert.ok(!callText.includes('postgresql.cnpg.io'));
    assert.ok(!callText.includes('deployments'));
  }
}

function fixtureInstallScript(valuesArgument, publicError) {
  const installer = JSON.stringify(`${source}/infra/dev-stack/packaged.ts`);
  const errors = JSON.stringify(`${source}/infra/dev-stack/package-error.ts`);
  const message = publicError ? "'Error: ' + packageCommandMessage(error)" : 'error';
  return `import { installPackage } from ${installer};
    import { packageCommandMessage } from ${errors};
    try { await installPackage(${valuesArgument}); }
    catch (error) { console.error(${message}); process.exitCode = 1; }`;
}

async function runFixture(fixture, expected, renders = false, environmentValues = false) {
  const directory = await mkdtemp(`${tmpdir()}/cnpg-install-`);
  try {
    await mkdir(`${directory}/infra/package`, { recursive: true });
    for (const name of ['preflight.mjs', 'chart']) {
      await symlink(`${source}/infra/package/${name}`, `${directory}/infra/package/${name}`);
    }
    const namespace = 'opencrane-package-1';
    fixture.namespace = { metadata: { uid: fixture.namespaceUid ?? 'owned', annotations: {
      'opencrane.dev/worktree': directory, 'opencrane.dev/slot': '1',
    } } };
    const owner = { worktree: directory, slot: '1', context: fixture.context ?? 'k3d-ocn',
      namespace, namespaceUid: 'owned', release: namespace };
    await writeFile(`${directory}/stack-owner`, `worktree=${directory}\n`);
    await writeFile(`${directory}/package-owner.json`, JSON.stringify(owner));
    await prepareNatsFixture(fixture, directory);
    if (fixture.cluster) await prepareClusterFixture(fixture, directory, owner);
    const { valuesFile, bin, privateDirectory } = await fixtureInputFiles(directory, fixture);
    let valuesArgument = JSON.stringify(valuesFile);
    if (environmentValues) {
      valuesArgument = 'process.env.PACKAGE_VALUES_FILE';
    }
    const script = fixtureInstallScript(valuesArgument, Boolean(fixture.publicError));
    const args = ['--experimental-strip-types', '--import',
      `${source}/infra/package/cnpg-install-preload.mjs`, '--input-type=module', '-e', script];
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, DEV_STACK_ID: '1',
      PACKAGE_VALUES_FILE: undefined, PACKAGE_PUBLIC_SETTINGS_FILE: undefined };
    if (fixture.values.models?.mode === 'provider') {
      // Set the environment of the simulated installer, which has no live cluster.
      env.OPENCRANE_FLEET_TASK = fixture.fleetTask;
    }
    if (fixture.publicSettings) env.PACKAGE_PUBLIC_SETTINGS_FILE = `${directory}/public-settings.json`;
    if (environmentValues) {
      env.PACKAGE_VALUES_FILE = valuesFile;
    }
    await writeFile(`${directory}/calls.jsonl`, '');
    const result = spawnSync(process.execPath, args, { cwd: directory, env, encoding: 'utf8' });
    const expectedStatus = fixture.install && !expected ? 0 : 1;
    assert.equal(result.status, expectedStatus, result.stderr);
    assert.ok(!result.stderr.includes(canary), 'Errors must discard private values and causes');
    assert.ok(!result.stdout.includes(canary), 'Standard output must discard private values');
    assert.ok(!result.stderr.includes(generatedPassword), 'Errors must discard generated passwords');
    assert.ok(!result.stdout.includes(generatedPassword), 'Output must discard generated passwords');
    const callText = await readFile(`${directory}/calls.jsonl`, 'utf8');
    assert.ok(!callText.includes(canary), 'Arguments must not include private values');
    assert.ok(!callText.includes(generatedPassword), 'Arguments must not include passwords');
    const trimmedCalls = callText.trim();
    const callLines = trimmedCalls ? trimmedCalls.split('\n') : [];
    const calls = callLines.map(JSON.parse);
    checkFixtureArguments(calls, fixture, privateDirectory, renders);
    if (fixture.install && !expected) {
      await checkSuccessfulInstall(directory, fixture, calls, result);
    } else {
      assert.ok(result.stderr.includes(`Error: ${expected}\n`), result.stderr);
    }
    if (fixture.helmStderr || fixture.renderInstall) {
      await checkComputerPullRefusal(directory, calls);
    }
    if (fixture.pullNodes) {
      checkPlannedComputerPulls(calls, fixture.pullNodes);
    }
    if (renders) await checkRenderedDatabase(directory, fixture, callText);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function checkComputerPullRefusal(directory, calls) {
  const installer = calls.find(installCall);
  assert.ok(installer, 'Helm runs the pre-install Job');
  assert.equal(installer.args.includes('--no-hooks'), false);
  assert.equal(calls.some(patchesComputerGateway), false);
  assert.equal(calls.some(usesBootstrapJob), false);
  for (const call of calls) {
    assert.equal(call.args.includes('rollout'), false);
  }
  const owner = JSON.parse(await readFile(`${directory}/package-owner.json`, 'utf8'));
  assert.equal(owner.releaseSecretUid, 'installed', 'Cleanup can remove the failed release');
}

function computerPullFixture() {
  const fixture = validFixture();
  fixture.values.postgres = { mode: 'standalone' };
  fixture.install = true;
  fixture.publicError = true;
  return fixture;
}

const pullJob = 'computer-image-prepull-0123456789ab';
const genericPackageRefusal = 'Package command refused; check pins, named secrets and slot ownership';
const noComputerNodes = 'Computer image pre-pull needs a node that accepts computer Pods';

function helm3Failure(name, reason) {
  return 'Error: INSTALLATION FAILED: failed pre-install: 1 error occurred:\n' +
    `\t* job ${name} failed: ${reason}\n`;
}

const pullFailures = [
  ['Helm 3 deadline', helm3Failure(pullJob, 'DeadlineExceeded'), 'DeadlineExceeded'],
  ['Helm 3 backoff', helm3Failure(pullJob, 'BackoffLimitExceeded'), 'BackoffLimitExceeded'],
  ['Helm 4 failure', 'Error: INSTALLATION FAILED: failed pre-install: resource ' +
    `Job/opencrane-package-1/${pullJob} not ready. status: Failed, message: Job Failed. failed: 1/1\n`,
  'JobFailed'],
  ['unrelated Job', helm3Failure('bootstrap', 'DeadlineExceeded')],
  ['malformed pull Job', helm3Failure('computer-image-prepull-wrong', 'DeadlineExceeded')],
  ['unrecognised reason', helm3Failure(pullJob, 'UnexpectedReason')],
  ['extra text in the failure line', helm3Failure(pullJob, `DeadlineExceeded ${canary}`)],
  ['unrelated Helm 4 namespace', 'Error: INSTALLATION FAILED: failed pre-install: resource ' +
    `Job/opencrane-package-2/${pullJob} not ready. status: Failed, ` +
    'message: Job Failed. failed: 1/1\n'],
];

for (const [name, output, reason] of pullFailures) {
  async function refusesPull() {
    const fixture = computerPullFixture();
    fixture.helmStderr = `${canary}\n${output}${canary}\n`;
    let message = genericPackageRefusal;
    if (reason) {
      message = `Computer image pre-pull failed for Job ${pullJob} (${reason}). Check its Pod events.`;
    }
    await runFixture(fixture, message, true);
  }
  test(`${name} stops installation and shows only checked details`, refusesPull);
}

async function showsNoComputerNodes() {
  const fixture = computerPullFixture();
  fixture.nodes = { items: [computerNode('node-a', { unschedulable: true })] };
  fixture.renderInstall = true;
  await runFixture(fixture, noComputerNodes, true);
}

test('the installer shows the real chart refusal when every node is cordoned',
  showsNoComputerNodes);

function computerNode(name, spec = {}) {
  return { metadata: { name, uid: `${name}-uid` }, spec };
}

function checkPlannedComputerPulls(calls, expectedNodes) {
  const install = calls.find(installCall);
  assert.ok(install);
  const setting = install.args.indexOf('--set-json');
  assert.notEqual(setting, -1, 'Helm receives the exact list counted by the installer');
  assert.equal(install.args[setting + 1], `computerImagePullNodes=${JSON.stringify(expectedNodes)}`);
}

async function allowsFourSerialPulls() {
  const fixture = computerPullFixture();
  fixture.pullNodes = ['node-a', 'node-b', 'node-c', 'node-d'];
  const items = fixture.pullNodes.map(computerNodeFromName);
  const cordonedNode = computerNode('cordoned', { unschedulable: true });
  const dedicatedNode = computerNode('dedicated', { taints: [{ effect: 'NoSchedule' }] });
  const evictedNode = computerNode('evicted', { taints: [{ effect: 'NoExecute' }] });
  items.push(cordonedNode, dedicatedNode, evictedNode);
  fixture.nodes = { items };
  fixture.pullElapsedMs = 4 * 110_000;
  await runFixture(fixture, undefined, true);
}

function computerNodeFromName(name) {
  return computerNode(name);
}

test('the install command allows four serial 110-second image pulls', allowsFourSerialPulls);

async function refusesUncordonedNodeAtReadiness() {
  const fixture = computerPullFixture();
  fixture.pullNodes = ['node-a'];
  const first = computerNode('node-a');
  const cordoned = computerNode('node-b', { unschedulable: true });
  fixture.nodes = { items: [first, cordoned] };
  fixture.nodesAtReadiness = { items: [first, computerNode('node-b')] };
  const message = 'A node began accepting computer Pods during installation. Start a fresh install.';
  await runFixture(fixture, message, true);
}

test('a node that becomes schedulable before readiness stops installation',
  refusesUncordonedNodeAtReadiness);

const cases = [
  ['missing API', ['api'], {}],
  ['wrong API', ['api', 'groupVersion'], 'postgresql.cnpg.io/v2'],
  ['missing Cluster API', ['api', 'resources'], []],
  ['API dependency output', ['dependencyFailure'], 'api'],
  ['operator dependency output', ['dependencyFailure'], 'operator'],
  ['invalid base64', ['secrets', 'application', 'data', 'password'], canary],
  ['empty password', ['secrets', 'application', 'data', 'password'], ''],
  ['absent operator', ['operators', 'items'], []],
  ['wrong operator', ['operators', 'items', 0, 'spec', 'template', 'spec', 'containers', 0, 'image'],
    'ghcr.io/cloudnative-pg/cloudnative-pg:1.29.0'],
  ['absent object', ['secrets', 'superuser'], ''],
  ['wrong admin password', ['secrets', 'bootstrap', 'data', 'POSTGRES_ADMIN_URL'],
    encoded('postgres://postgres:other@postgres:5432/postgres')],
  ['wrong bootstrap password', ['secrets', 'bootstrap', 'data', 'PROJECTION_PASSWORD'],
    encoded('b'.repeat(64))],
  ['wrong runtime password', ['secrets', 'runtime', 'data', 'PROJECTION_DATABASE_URL'],
    encoded('postgres://projection:other@postgres:5432/projections')],
  ['wrong server password', ['secrets', 'runtime', 'data', 'DATABASE_URL'],
    encoded(database('server', 'projections', 'b'.repeat(64)))],
  ['wrong runtime role', ['secrets', 'runtime', 'data', 'DATABASE_URL'],
    encoded(database('postgres', 'projections'))],
  ['wrong jobs password', ['secrets', 'runtime', 'data', 'HANDLER_DATABASE_URL'],
    encoded('postgres://dispatcher:other@postgres:5432/handlers')],
  ['wrong access password', ['secrets', 'openfga', 'data', 'OPENFGA_DATASTORE_URI'],
    encoded('postgres://openfga:other@postgres:5432/openfga')],
  ['malformed private JSON', ['invalidJson'], 'application'],
  ['dependency output', ['dependencyFailure'], 'application'],
];
const connections = [
  ['bootstrap', 'POSTGRES_ADMIN_URL', 'postgres', 'postgres'],
  ['runtime', 'PROJECTION_DATABASE_URL', 'projection', 'projections'],
  ['runtime', 'DATABASE_URL', 'server', 'projections'],
  ['runtime', 'HANDLER_DATABASE_URL', 'dispatcher', 'handlers'],
  ['openfga', 'OPENFGA_DATASTORE_URI', 'openfga', 'openfga'],
];
for (const [secretName, key, user, databaseName] of connections) {
  const validUrl = database(user, databaseName);
  const invalidParts = [
    ['protocol', 'mysql:'], ['hostname', 'foreign'], ['port', '5433'],
    ['pathname', '/other'], ['username', 'other'],
  ];
  for (const [part, value] of invalidParts) {
    const url = new URL(validUrl);
    url[part] = value;
    cases.push([`${key} ${part}`, ['secrets', secretName, 'data', key], encoded(url.href)]);
  }
  for (const parameter of ['user', 'password', 'host', 'port', 'dbname']) {
    const url = new URL(validUrl);
    url.searchParams.set(parameter, 'other');
    cases.push([`${key} ${parameter} override`,
      ['secrets', secretName, 'data', key], encoded(url.href)]);
  }
  const invalidFields = [
    ['missing', undefined], ['non-string', 42], ['empty', ''],
    ['non-canonical base64', `${encoded(validUrl)}\n`],
  ];
  for (const [reason, value] of invalidFields) {
    cases.push([`${key} ${reason}`, ['secrets', secretName, 'data', key], value]);
  }
  if (secretName === 'runtime') {
    cases.push([`bootstrap ${key} conflicting password`,
      ['secrets', 'bootstrap', 'data', key],
      encoded(database(user, databaseName, 'b'.repeat(64)))]);
  }
}
for (const role of ['superuser', 'application']) {
  cases.push([`${role} missing username`, ['secrets', role, 'data', 'username'], undefined]);
  cases.push([`${role} missing password`, ['secrets', role, 'data', 'password'], undefined]);
  cases.push([`${role} wrong type`, ['secrets', role, 'type'], 'Opaque']);
  cases.push([`${role} wrong username`, ['secrets', role, 'data', 'username'], encoded(canary)]);
}
for (const [name, path, value] of cases) {
  async function refusesInput() {
    const fixture = validFixture();
    let parent = fixture;
    for (const key of path.slice(0, -1)) parent = parent[key];
    parent[path.at(-1)] = value;
    await runFixture(fixture, refusal);
  }
  test(`CNPG installer refuses ${name} before Helm`, refusesInput);
}
async function refusesMalformedSecretData()
{
  const fixture = validFixture();
  fixture.secrets.scanner.data.other = [canary];
  await runFixture(fixture, 'Malformed package record');
}
test('malformed Secret data never reaches Helm or diagnostics', refusesMalformedSecretData);

async function completeInputs() {
  await runFixture(validFixture(), nextStep, true);
}
test('complete synthetic CNPG inputs reach the release check', completeInputs);
async function standalone() {
  const fixture = validFixture();
  fixture.values.postgres = { mode: 'standalone' };
  await runFixture(fixture, nextStep, true);
}
test('standalone still reaches the release check without an operator', standalone);

async function installsWithPrivateValuesPath() {
  const fixture = validFixture();
  fixture.values.postgres = { mode: 'standalone' };
  fixture.install = true;
  await runFixture(fixture, undefined, true);
}
test('installer entry point keeps an absolute private values path out of every child argument',
  installsWithPrivateValuesPath);

async function installsWithEnvironmentValues() {
  const fixture = validFixture();
  fixture.values.postgres = { mode: 'standalone' };
  fixture.install = true;
  await runFixture(fixture, undefined, true, true);
}
test('journey installer runs real preflight and Helm without private directories in arguments',
  installsWithEnvironmentValues);
for (const reference of ['superuser', 'postgres']) {
  async function reusedReference() {
    const fixture = validFixture();
    fixture.values.postgres.applicationSecret = reference;
    await runFixture(fixture, 'Package command failed');
  }
  test(`reused ${reference} reference refuses before Helm`, reusedReference);
}
for (const field of ['namespaceUid', 'context']) {
  async function foreignOwner() {
    const fixture = validFixture();
    fixture[field] = 'foreign';
    await runFixture(fixture, 'Package ownership differs from the recorded namespace');
  }
  test(`foreign ${field} refuses before Helm`, foreignOwner);
}
async function hiddenImage() {
  const fixture = validFixture();
  fixture.hiddenImage = `example.invalid/unreviewed@sha256:${'b'.repeat(64)}`;
  await runFixture(fixture, 'Rendered image is not reviewed', true);
}
test('unreviewed imageName cannot hide behind reviewed container images', hiddenImage);
async function shippedReview() {
  const fixture = validFixture();
  fixture.review = JSON.parse(await readFile('infra/package/reviewed-images.json', 'utf8'));
  fixture.values.images = fixture.review.images;
  await runFixture(fixture, 'Package command failed');
}
test('shipped image review still refuses CNPG before Helm', shippedReview);

async function wrongImageRole() {
  const fixture = validFixture();
  fixture.hiddenImage = fixture.review.images.server;
  await runFixture(fixture, 'Rendered image is not reviewed', true);
}
test('imageName must use the reviewed PostgreSQL image, not another reviewed role', wrongImageRole);

const roles = [
  ['PROJECTION_PASSWORD', 'runtime', 'PROJECTION_DATABASE_URL', 'projection', 'projections'],
  ['SERVER_PASSWORD', 'runtime', 'DATABASE_URL', 'server', 'projections'],
  ['DISPATCHER_PASSWORD', 'runtime', 'HANDLER_DATABASE_URL', 'dispatcher', 'handlers'],
  ['OPENFGA_PASSWORD', 'openfga', 'OPENFGA_DATASTORE_URI', 'openfga', 'openfga'],
];
const unsupportedPasswords = [
  ['non-hex', 'g'.repeat(64)], ['uppercase', 'A'.repeat(64)],
  ['short', 'a'.repeat(63)], ['long', 'a'.repeat(65)],
];
for (const [key, secretName, urlKey, user, databaseName] of roles) {
  for (const [reason, password] of unsupportedPasswords) {
    async function refusesUnsupportedPassword() {
      const fixture = validFixture();
      fixture.secrets.bootstrap.data[key] = encoded(password);
      fixture.secrets[secretName].data[urlKey] = encoded(database(user, databaseName, password));
      if (user === 'projection') {
        fixture.secrets.application.data.password = encoded(password);
      }
      await runFixture(fixture, refusal);
    }
    test(`CNPG installer refuses matching ${key} ${reason} password before Helm`,
      refusesUnsupportedPassword);
  }
}
async function matchingBootstrapConnections() {
  const fixture = validFixture();
  for (const key of ['DATABASE_URL', 'PROJECTION_DATABASE_URL', 'HANDLER_DATABASE_URL']) {
    fixture.secrets.bootstrap.data[key] = fixture.secrets.runtime.data[key];
  }
  await runFixture(fixture, nextStep, true);
}
test('matching bootstrap connection fields reach the release check', matchingBootstrapConnections);

const replicaCases = [
  ['unequal runtime settings', '1', '3', {}],
  ['three copies on a one-peer chart', '3', '3', {}],
  ['missing runtime settings', undefined, undefined, {}],
  ['missing runtime count', undefined, '1', {}],
  ['missing command count', '1', undefined, {}],
  ['unsupported settings', '2', '2', {}],
  ['non-strict settings', '01', '01', {}],
  ['private settings', canary, canary, {}],
  ['bootstrap runtime override', '1', '1', { NATS_REPLICAS: '3' }],
  ['bootstrap command override', '1', '1', { COMMAND_NATS_REPLICAS: '3' }],
  ['matching bootstrap overrides on a one-peer chart', '1', '1',
    { NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }],
  ['empty bootstrap override', '1', '1', { NATS_REPLICAS: '' }],
  ['bootstrap cannot supply missing runtime settings', undefined, undefined,
    { NATS_REPLICAS: '1', COMMAND_NATS_REPLICAS: '1' }],
];
for (const [name, runtime, command, overrides] of replicaCases) {
  async function refusesReplicaMismatch() {
    const fixture = validFixture();
    fixture.values.postgres = { mode: 'standalone' };
    delete fixture.secrets.runtime.data.NATS_REPLICAS;
    delete fixture.secrets.runtime.data.COMMAND_NATS_REPLICAS;
    if (runtime !== undefined) fixture.secrets.runtime.data.NATS_REPLICAS = encoded(runtime);
    if (command !== undefined) fixture.secrets.runtime.data.COMMAND_NATS_REPLICAS = encoded(command);
    Object.assign(fixture.secrets.bootstrap.data, secret(overrides).data);
    await runFixture(fixture, 'Invalid package NATS replica settings');
  }
  test(`packaged installer refuses ${name} before any Helm command`, refusesReplicaMismatch);
}

async function matchingBootstrapReplicas() {
  const fixture = validFixture();
  fixture.values.postgres = { mode: 'standalone' };
  fixture.secrets.bootstrap.data.NATS_REPLICAS = encoded('1');
  fixture.secrets.bootstrap.data.COMMAND_NATS_REPLICAS = encoded('1');
  await runFixture(fixture, nextStep, true);
}
test('matching bootstrap replica overrides reach the release check', matchingBootstrapReplicas);

for (const renderOnly of [false, true]) {
  async function refusesClusterInstallation() {
    const fixture = validFixture();
    fixture.values.postgres = { mode: 'standalone' };
    fixture.values.natsCluster = { enabled: true, renderOnly };
    fixture.secrets.runtime.data.NATS_REPLICAS = encoded('3');
    fixture.secrets.runtime.data.COMMAND_NATS_REPLICAS = encoded('3');
    await runFixture(fixture, 'Package command failed');
  }
  test(`packaged installer still refuses R3 with renderOnly=${renderOnly}`, refusesClusterInstallation);
}

async function prepareClusterFixture(fixture, directory, owner) {
  owner.context = 'k3d-opencrane-target-1';
  await writeFile(`${directory}/package-owner.json`, JSON.stringify(owner));
  const target = { worktree: directory, slot: '1', name: 'opencrane-target-1',
    context: owner.context, id: '12345678-1234-1234-1234-123456789abc',
    containers: ['zero', 'one', 'two'], network: 'network', nodes: {} };
  fixture.nodes = { items: [] };
  for (let index = 0; index < 3; index++) {
    const name = `node-${index}`;
    target.nodes[name] = `uid-${index}`;
    fixture.nodes.items.push({ metadata: { name, uid: target.nodes[name], labels: {
      'opencrane.dev/target-id': target.id, 'kubernetes.io/hostname': name,
    } }, status: { conditions: [{ type: 'Ready', status: 'True' }] } });
  }
  await writeFile(`${directory}/target-owner.json`, JSON.stringify(target));
  await prepareRouteFixture(fixture, directory, owner);
}

async function prepareRouteFixture(fixture, directory, owner) {
  const routes = `${directory}/nats-routes`;
  await mkdir(routes, { mode: 0o700 });
  await certificates(routes);
  fixture.secrets.nats.data['ca.crt'] = encoded(await readFile(`${directory}/ca.crt`));
  if (fixture.routeFault === 'client trust') {
    fixture.secrets.nats.data['ca.crt'] = encoded(await readFile(`${routes}/ca.crt`));
  }
  const references = ['route-trust', 'route-zero', 'route-one', 'route-two'];
  for (let index = 0; index < 3; index++) {
    const dns = `nats-${index}-0.nats-routes.${owner.namespace}.svc.cluster.local`;
    let extensions = `subjectAltName=DNS:${dns}\nextendedKeyUsage=serverAuth,clientAuth\n`;
    if (index === 0 && fixture.routeFault === 'DNS') extensions = extensions.replace(dns, 'foreign');
    if (index === 0 && fixture.routeFault === 'usage') extensions = extensions.replace(',clientAuth', '');
    await issueCertificate(routes, `peer-${index}`, '/CN=route', extensions);
  }
  if (fixture.routeFault === 'expired') {
    await expireCertificate(routes);
  }
  if (fixture.routeFault === 'issuer') {
    await writeFile(`${routes}/ca.crt`, await readFile(`${directory}/ca.crt`));
    await writeFile(`${routes}/ca.key`, await readFile(`${directory}/ca.key`));
  }
  if (fixture.routeFault === 'duplicate') {
    for (const suffix of ['crt', 'key']) {
      await writeFile(`${routes}/peer-1.${suffix}`, await readFile(`${routes}/peer-0.${suffix}`));
    }
  }
  for (const identity of ['ca', 'peer-0', 'peer-1', 'peer-2']) {
    for (const suffix of ['crt', 'key']) await chmod(`${routes}/${identity}.${suffix}`, 0o600);
  }
  const uids = [];
  for (let index = 0; index < references.length; index++) {
    const name = references[index];
    const data = {};
    const fields = index === 0 ? { 'ca.crt': 'ca.crt' } :
      { 'tls.crt': `peer-${index - 1}.crt`, 'tls.key': `peer-${index - 1}.key` };
    for (const [key, file] of Object.entries(fields)) {
      data[key] = encoded(await readFile(`${routes}/${file}`));
    }
    uids.push(`uid-${name}`);
    fixture.secrets[name] = { type: 'Opaque', immutable: true, data, metadata: {
      name, namespace: owner.namespace, uid: uids[index], annotations: {
        'opencrane.dev/namespace-uid': owner.namespaceUid, 'opencrane.dev/worktree': directory,
      },
    } };
  }
  const binding = { namespaceUid: owner.namespaceUid, context: owner.context,
    namespace: owner.namespace, worktree: directory, references };
  if (fixture.routeFault === 'binding') binding.context = 'foreign';
  await writeFile(`${routes}/prepared.json`, JSON.stringify({ binding, uids }), { mode: 0o600 });
  if (fixture.routeFault === 'missing') delete fixture.secrets['route-one'];
  if (fixture.routeFault === 'replaced') fixture.secrets['route-one'].metadata.uid = 'replacement';
  if (fixture.routeFault === 'foreign') fixture.secrets['route-one'].metadata.annotations = {};
  if (fixture.routeFault === 'mutable') fixture.secrets['route-one'].immutable = false;
  if (fixture.nodeFault === 'missing') fixture.nodes.items.pop();
  if (fixture.nodeFault === 'hostname') {
    fixture.nodes.items[1].metadata.labels['kubernetes.io/hostname'] = 'node-0';
  }
  if (fixture.nodeFault === 'uid') fixture.nodes.items[1].metadata.uid = 'uid-0';
  if (fixture.nodeFault === 'unready') fixture.nodes.items[1].status.conditions = [];
  if (fixture.nodeFault === 'cordoned') fixture.nodes.items[1].spec = { unschedulable: true };
  if (fixture.nodeFault === 'tainted') fixture.nodes.items[1].spec = { taints: [{ effect: 'NoSchedule' }] };
}

function clusterFixture() {
  const fixture = validFixture();
  fixture.cluster = true;
  fixture.install = true;
  fixture.values.natsCluster = { enabled: true, renderOnly: false, routeCASecret: 'route-trust',
    peerCertificateSecrets: ['route-zero', 'route-one', 'route-two'] };
  fixture.review.natsCluster = { replicas: 3, server: fixture.values.images.server,
    web: fixture.values.images.web, sourceRevision: 'a'.repeat(40) };
  fixture.secrets.runtime.data.NATS_REPLICAS = encoded('3');
  fixture.secrets.runtime.data.COMMAND_NATS_REPLICAS = encoded('3');
  return fixture;
}

async function installsPreparedCluster() {
  await runFixture(clusterFixture(), undefined, true);
}
test('prepared R3 reaches real Helm rendering and exactly one install', installsPreparedCluster);

for (const reason of ['missing', 'replaced', 'foreign', 'mutable', 'binding', 'DNS', 'issuer',
  'duplicate', 'usage', 'expired', 'lost target', 'client trust']) {
  async function refusesIdentity() {
    const fixture = clusterFixture();
    fixture.routeFault = reason;
    if (reason === 'lost target') fixture.loseRouteTarget = true;
    await runFixture(fixture, 'Prepared NATS routes are incomplete or incompatible');
  }
  test(`R3 identity refuses before Helm: ${reason}`, refusesIdentity);
}
for (const reason of ['missing', 'hostname', 'uid', 'unready', 'cordoned', 'tainted']) {
  async function refusesNodes() {
    const fixture = clusterFixture();
    fixture.nodeFault = reason;
    const expected = ['missing', 'uid'].includes(reason) ? 'Target node ownership changed' :
      'NATS cluster needs three eligible distinct nodes';
    await runFixture(fixture, reason === 'missing' ? 'Target needs three distinct nodes' : expected);
  }
  test(`R3 nodes refuse before Helm: ${reason}`, refusesNodes);
}
const clusterRefusals = ['review', 'server', 'web', 'setting', 'preview',
  'runtime', 'bootstrap', 'lost target'];
for (const reason of clusterRefusals) {
  async function refusesClusterInputs() {
    const fixture = clusterFixture();
    if (reason === 'review') delete fixture.review.natsCluster;
    if (reason === 'server' || reason === 'web') fixture.review.natsCluster[reason] = 'unreviewed';
    if (reason === 'setting') fixture.values.natsCluster.replicas = 3;
    if (reason === 'preview') fixture.values.natsCluster.renderOnly = true;
    if (reason === 'runtime') fixture.secrets.runtime.data.NATS_REPLICAS = encoded('1');
    if (reason === 'bootstrap') fixture.secrets.bootstrap.data.COMMAND_NATS_REPLICAS = encoded('1');
    if (reason === 'lost target') fixture.loseTarget = true;
    let expected = 'Package command failed';
    if (reason === 'runtime' || reason === 'bootstrap') expected = 'Invalid package NATS replica settings';
    if (reason === 'lost target') expected = 'Package ownership differs from the recorded namespace';
    await runFixture(fixture, expected);
  }
  test(`R3 inputs refuse before Helm: ${reason}`, refusesClusterInputs);
}

const natsRefusal = 'Package NATS inputs are incomplete or incompatible';
for (const role of ['server', 'command', 'projection', 'dispatcher']) {
  for (const fault of ['key', 'expired', 'future', 'name', 'SAN', 'usage', 'extra usage',
    'issuer', 'CA identity']) {
    async function refusesMountedIdentity() {
      const fixture = clusterFixture();
      fixture.identityFault = [role, fault];
      await runFixture(fixture, natsRefusal);
    }
    test(`mounted NATS ${role} refuses ${fault} before Helm`, refusesMountedIdentity);
  }
}
const configFaults = [
  ['store directory', '$NATS_STORE_DIR', '"/tmp"'],
  ['client verification', 'verify: true', 'verify: false'],
  ['client TLS', 'tls {', 'ignored_tls {'],
  ['TLS handshake', 'handshake_first: true', 'handshake_first: false'],
  ['TLS version', 'min_version: "1.2"', 'min_version: "1.0"'],
  ['account', 'EVENT_CORE {', 'FOREIGN {'],
  ['publish permissions', '"ev.>"', '">"'],
  ['subscribe permissions', '"_INBOX.projection.>"', '">"'],
  ['excluded permissions', 'deny: [">"]', 'allow: [">"]'],
  ['extra setting', '\nlisten:', '\ninclude foreign.conf\nlisten:'],
];
for (const [name, before, after] of configFaults) {
  async function refusesConfig() {
    const fixture = clusterFixture();
    fixture.configFault = [before, after];
    await runFixture(fixture, natsRefusal);
  }
  test(`NATS config refuses changed ${name} before Helm`, refusesConfig);
}
const connectionFaults = [
  ['nats', 'NATS_LISTEN', '127.0.0.1:4222'], ['nats', 'NATS_STORE_DIR', '/tmp'],
  ['nats', 'NATS_CA_FILE', '/foreign/ca.crt'], ['nats', 'NATS_CERT_FILE', '/foreign/server.crt'],
  ['nats', 'NATS_KEY_FILE', '/foreign/server.key'],
];
for (const prefix of ['', 'COMMAND_']) {
  for (const [name, value] of [
    ['NATS_URL', 'nats://nats:4223'], ['NATS_CA_FILE', '/foreign/ca.crt'],
    ['NATS_CERT_FILE', '/run/opencrane/files/projection.crt'],
    ['NATS_KEY_FILE', '/run/opencrane/files/projection.key'],
    ['NATS_NKEY_SEED_FILE', '/run/opencrane/files/projection.seed'],
    ['NATS_INBOX_PREFIX', '_INBOX.foreign'],
  ]) {
    connectionFaults.push(['runtime', `${prefix}${name}`, value]);
    connectionFaults.push(['bootstrap', `${prefix}${name}`, value]);
  }
}
for (const fault of connectionFaults) {
  async function refusesConnection() {
    const fixture = clusterFixture();
    fixture.settingFault = fault;
    await runFixture(fixture, natsRefusal);
  }
  test(`NATS connection refuses ${fault[0]} ${fault[1]} before Helm`, refusesConnection);
}
for (const role of ['command', 'projection', 'dispatcher', 'computer']) {
  for (const fault of ['invalid', 'duplicate', 'seed']) {
    if (role === 'computer' && fault === 'seed') continue;
    async function refusesRoleKey() {
      const fixture = clusterFixture();
      fixture.nkeyFault = [role, fault];
      await runFixture(fixture, natsRefusal);
    }
    test(`NATS ${role} refuses ${fault} role key before Helm`, refusesRoleKey);
  }
}
async function refusesDifferentRuntimeTrust() {
  const fixture = clusterFixture();
  fixture.caFault = 'runtime';
  await runFixture(fixture, natsRefusal);
}
test('NATS refuses different mounted runtime trust before Helm', refusesDifferentRuntimeTrust);

async function refusesStandaloneIdentity() {
  const fixture = validFixture();
  fixture.identityFault = ['command', 'expired'];
  await runFixture(fixture, natsRefusal);
}
test('R1 also refuses an expired mounted command certificate before Helm', refusesStandaloneIdentity);

async function refusesBackupWithOrdinaryImageApproval() {
  const fixture = validFixture();
  fixture.values.postgres.backup = {
    enabled: true, renderOnly: true, method: 'barmanObjectStore',
    destinationPath: 's3://database-backups/local-check',
    endpointURL: 'https://backup-store.opencrane-package-1.svc:9000',
    endpointCA: { name: 'backup-trust', key: 'ca.crt' },
    s3Credentials: {
      accessKeyId: { name: 'backup-identity', key: 'ACCESS_KEY_ID' },
      secretAccessKey: { name: 'backup-identity', key: 'ACCESS_SECRET_KEY' },
      sessionToken: { name: 'backup-identity', key: 'SESSION_TOKEN' },
    },
  };
  await runFixture(fixture, 'Package command failed');
}
test('backup refuses before Helm even with ordinary CNPG image approval',
  refusesBackupWithOrdinaryImageApproval);

async function refusesRecoveryWithOrdinaryImageApproval() {
  const fixture = validFixture();
  fixture.values.postgres.recovery = {
    enabled: true, renderOnly: true, method: 'barmanObjectStore',
    source: 'recorded-origin', serverName: 'postgres',
    recoveryTarget: { backupID: '20261026T120000', targetLSN: '0/7000028', targetTLI: '2' },
    destinationPath: 's3://database-backups/local-check',
    endpointURL: 'https://backup-store.opencrane-package-1.svc:9000',
    endpointCA: { name: 'backup-trust', key: 'ca.crt' },
    s3Credentials: {
      accessKeyId: { name: 'backup-identity', key: 'ACCESS_KEY_ID' },
      secretAccessKey: { name: 'backup-identity', key: 'ACCESS_SECRET_KEY' },
      sessionToken: { name: 'backup-identity', key: 'SESSION_TOKEN' },
    },
  };
  await runFixture(fixture, 'Package command failed');
}
test('recovery refuses before Helm even with ordinary CNPG image approval',
  refusesRecoveryWithOrdinaryImageApproval);

for (const property of ['backup', 'recovery']) {
  for (const value of [null, false, { enabled: false }, { renderOnly: true }]) {
    async function refusesClosedGate() {
      const fixture = validFixture();
      fixture.values.postgres[property] = value;
      await runFixture(fixture, 'Package command failed');
    }
    test(`${property} property stays refused before Helm: ${JSON.stringify(value)}`,
      refusesClosedGate);
  }
}

async function ciApplicationReachesRendering() {
  const fixture = validFixture();
  const approved = applicationImage.replace('a'.repeat(64), 'b'.repeat(64));
  fixture.applicationImage = approved;
  fixture.values.images = { ...fixture.values.images, server: approved, web: approved };
  await runFixture(fixture, nextStep, true);
}
test('an application approved by CI reaches rendering with historical baseline pins',
  ciApplicationReachesRendering);

async function localApplicationCannotReachRendering() {
  const fixture = validFixture();
  const forged = applicationImage.replace('a'.repeat(64), 'b'.repeat(64));
  fixture.review.images.server = forged;
  fixture.review.images.web = forged;
  await runFixture(fixture, 'Package command failed');
}
test('matching builder-written application pins refuse before Helm rendering',
  localApplicationCannotReachRendering);

async function installsEmptyRestoreTargetWithoutBootstrap() {
  const fixture = validFixture();
  fixture.values.postgres = { mode: 'standalone' };
  fixture.values.pilotRestore = { enabled: true, backupId: 'pilot-backup' };
  fixture.install = true;
  await runFixture(fixture, undefined, true);
}
test('restore package installation never waits for or runs owner bootstrap',
  installsEmptyRestoreTargetWithoutBootstrap);
function publicInstallFixture() {
  const fixture = validFixture();
  fixture.install = true;
  fixture.values.exposure.public = {
    enabled: true, host: 'pilot.example.test', tlsSecret: 'pilot-tls',
  };
  fixture.publicSettings = {
    NODE_ENV: 'production', OIDC_EXPECTED_ORG_ID: 'test-organisation',
    OIDC_COOKIE_SECURE: 'true', OIDC_REDIRECT_URI: 'https://pilot.example.test/auth/callback',
  };
  for (const [name, value] of Object.entries(fixture.publicSettings)) {
    fixture.secrets.runtime.data[name] = encoded(value);
  }
  delete fixture.secrets.runtime.data.DEV_OWNER_EMAIL;
  delete fixture.secrets.runtime.data.PACKAGE_OWNER_SUBJECT;
  delete fixture.secrets.runtime.data.CLIENT_SECRET;
  delete fixture.secrets.runtime.data.OIDC_CLIENT_SECRET_ENV_VAR;
  delete fixture.secrets.runtimefiles.data['zitadel-client-secret'];
  fixture.secrets['package-sign-in'] = secret({ credential: canary });
  fixture.secrets.runtimefiles.data['bootstrap-token.json'] = encoded('private-token-hash-record');
  return fixture;
}

async function installsTokenModePrivately() {
  await runFixture(publicInstallFixture(), undefined, true);
}
test('public settings reach the real Helm path with no development owner or exposed service',
  installsTokenModePrivately);

const publicRuntimeRefusals = [
  ['runtime', 'OIDC_EXPECTED_ORG_ID', '',
    'Required secret field is absent: runtime.OIDC_EXPECTED_ORG_ID'],
  ['runtime', 'NODE_ENV', 'development', 'Public address requires NODE_ENV=production'],
  ['runtime', 'OIDC_COOKIE_SECURE', 'false', 'Public address requires OIDC_COOKIE_SECURE=true'],
  ['runtime', 'OIDC_REDIRECT_URI', 'http://pilot.example.test/auth/callback',
    'Public address requires the exact HTTPS OIDC_REDIRECT_URI'],
  ['runtime', 'OIDC_EXTRA_IDENTITIES', canary, 'Public address refuses OIDC_EXTRA_IDENTITIES'],
  ['runtime', 'DEV_OWNER_EMAIL', canary, 'Public address refuses DEV_OWNER_EMAIL'],
  ['bootstrap', 'NODE_ENV', 'development', 'Public address requires NODE_ENV=production'],
  ['bootstrap', 'DEV_OWNER_EMAIL', canary, 'Public address refuses DEV_OWNER_EMAIL'],
  ['bootstrap', 'OIDC_EXTRA_IDENTITIES', canary, 'Public address refuses OIDC_EXTRA_IDENTITIES'],
];
for (const [role, name, value, expected] of publicRuntimeRefusals) {
  async function refusesStoredSettings() {
    const fixture = publicInstallFixture();
    fixture.secrets[role].data[name] = encoded(value);
    await runFixture(fixture, expected);
  }
  test(`public address rechecks stored ${role}.${name} before any Helm command`, refusesStoredSettings);
}

async function refusesAbsentTokenRecord() {
  const fixture = publicInstallFixture();
  delete fixture.secrets.runtimefiles.data['bootstrap-token.json'];
  await runFixture(fixture, 'Required secret field is absent: runtimeFiles.bootstrap-token.json');
}
test('public settings require the mounted token record before Helm', refusesAbsentTokenRecord);

function providerFixture() {
  const fixture = validFixture();
  fixture.values.postgres = { mode: 'standalone' };
  fixture.values.models = { mode: 'provider' };
  const runtime = fixture.secrets.runtime.data;
  delete runtime.MODEL_UPSTREAM;
  delete runtime.MODEL_KEY_FILE;
  delete fixture.secrets.runtimefiles.data['model-stub-key'];
  return fixture;
}

async function providerReachesHelm() {
  const fixture = providerFixture();
  fixture.install = true;
  await runFixture(fixture, undefined, true);
}
test('provider install reaches Helm without any stand-in key or upstream', providerReachesHelm);

async function fleetRefusesOrdinaryProvider() {
  const fixture = providerFixture();
  fixture.fleetTask = '';
  fixture.install = true;
  await runFixture(fixture, 'Fleet tasks require the stand-in model');
}
test('fleet installer refuses ordinary provider prepared without a marker before Helm',
  fleetRefusesOrdinaryProvider);

async function unmarkedRefusesFleetPreparation() {
  const fixture = providerFixture();
  fixture.secrets.runtime.data.OPENCRANE_FLEET_TASK = encoded('package-qualification');
  fixture.install = true;
  await runFixture(fixture, 'Package prepared by a fleet task requires a fleet installer');
}
test('unmarked installer refuses ordinary provider prepared by a fleet task before Helm',
  unmarkedRefusesFleetPreparation);

function fleetQualificationFixture() {
  const fixture = providerFixture();
  fixture.fleetTask = 'offline-install-fixture';
  fixture.values.models.qualification = true;
  fixture.secrets.runtime.data.MODEL_UPSTREAM = encoded('model-qualification:43003');
  fixture.secrets['model-qualification'] = secret({ credential: 'a'.repeat(64) });
  fixture.install = true;
  return fixture;
}

async function fleetQualificationWithoutUpstream() {
  const fixture = fleetQualificationFixture();
  delete fixture.secrets.runtime.data.MODEL_UPSTREAM;
  await runFixture(fixture, 'Package qualification requires its separate stand-in');
}
test('fleet installer refuses qualification without its stand-in upstream before Helm',
  fleetQualificationWithoutUpstream);

async function fleetQualificationWithoutSavedMarker() {
  const fixture = fleetQualificationFixture();
  fixture.expectModelFleetMarker = true;
  await runFixture(fixture, undefined, true);
}
test('fleet installer supplies the models marker when qualification was prepared without one',
  fleetQualificationWithoutSavedMarker);

for (const name of ['MODEL_KEY_FILE', 'MODEL_UPSTREAM', 'MODEL_STUB_PORT']) {
  async function refusesInheritedStandIn() {
    const fixture = providerFixture();
    fixture.secrets.runtime.data[name] = encoded(canary);
    await runFixture(fixture, 'Provider mode refuses stand-in settings');
  }
  test(`provider install refuses inherited ${name}`, refusesInheritedStandIn);
}

function catchesUpPackage(call) {
  return call.args.includes('infra/package/scheduled-backup-checkpoints.ts');
}
function startsWarmUpBackup(call) {
  return call.args.includes('create') && call.args.includes('--from=cronjob/pilot-backup');
}
function warmsSignIn(call) {
  return call.args.some(mentionsLogin);
}
function mentionsLogin(argument) {
  return argument.includes('http://127.0.0.1:8080/auth/login');
}

async function completesWarmUpBeforeReady() {
  const fixture = computerPullFixture();
  await runFixture(fixture, undefined, true);
}
test('a fresh package completes catch-up, backup and sign-in warm-up', completesWarmUpBeforeReady);

for (const step of ['catch-up', 'backup', 'sign-in']) {
  async function refusesFailedWarmUp() {
    const fixture = computerPullFixture();
    fixture.warmUpFailure = step;
    await runFixture(fixture, `Package warm-up failed during ${step}. Check the package services and warm-up Job.`, true);
  }
  test(`a failed ${step} stops package readiness with a safe reason`, refusesFailedWarmUp);
}
