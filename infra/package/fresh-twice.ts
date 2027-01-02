import './fresh-twice-entry.ts';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { directory, readOwnerEmail, root } from '../dev-stack/config.ts';
import { targetConnection } from '../dev-stack/target.ts';
import { checkCollectorOwner, checkJourney, type JourneyBinding } from './journey-check.ts';
import { secondary, stackId } from '../dev-stack/identity.ts';
import { requireOwner, verifyPackageOwner } from '../dev-stack/packaged.ts';

import { retainedBrowserFailure } from './browser-capture.ts';

const execute = promisify(execFile);
const namespace = `opencrane-package-${stackId}`;
const installLabel = 'opencrane.dev/install-id';

type DatedObject = { uid?: string; createdAt: string };
type FreshState = {
  journey?: { binding: JourneyBinding; outcomes: ReturnType<typeof checkJourney> };
  installId: string; previousInstallId?: string | undefined; startedAt: string;
  previousPvcUids: readonly string[]; previousStoreId?: string | undefined;
  pvClaims: readonly string[]; previousPvUids?: readonly string[] | undefined;
  pvs?: readonly (DatedObject & { uid: string })[] | undefined;
  installedAt?: string | undefined;
  pvcs: readonly (DatedObject & { uid: string })[];
  events: readonly DatedObject[]; storeId: string; memberIds: readonly string[];
  siloEvents: readonly { type: string; time: string }[];
  rowCounts: Record<string, number>;
};
type OwnerState = {
  issuer: string; expectedIssuer: string; subject: string; expectedSubject: string;
  expectedEmail: string;
  identityRows: readonly { memberId: string; issuer: string; subject: string }[];
  providerEmailVerified: boolean; role: string; status: string;
  memberEmail: string; eventTypes: readonly string[];
  ownerEvents: readonly { email: string; role: string; subject: string }[];
  openFgaOwner: boolean;
  authenticated: boolean; authenticatedSubject: string;
};
type KubernetesList = { items: Array<{ metadata?: { uid?: string; creationTimestamp?: string;
  labels?: Record<string, string> }; spec?: { claimRef?: { namespace?: string } } }> };

function pvcUid(pvc: DatedObject) {
  return pvc.uid ?? '';
}

function objectTime(item: KubernetesList['items'][number]): DatedObject {
  return { createdAt: item.metadata?.creationTimestamp ?? '' };
}

function pvcTime(item: KubernetesList['items'][number]): DatedObject & { uid: string } {
  return { uid: item.metadata?.uid ?? '', createdAt: item.metadata?.creationTimestamp ?? '' };
}

function claimedByPackage(volume: KubernetesList['items'][number]) {
  return volume.spec?.claimRef?.namespace === namespace;
}

function signInWidth(signIn: { width: number }) {
  return signIn.width;
}

function requireNewer(time: string, startedAt: string, message: string) {
  const created = Date.parse(time);
  assert(Number.isFinite(created) && created >= Date.parse(startedAt), message);
}

export function checkInstallId(current: string | undefined, previous?: string) {
  assert(current, 'Helm install ID is missing');
  assert(current !== previous, 'Helm install ID was reused');
}

export function checkFresh(state: FreshState) {
  checkInstallId(state.installId, state.previousInstallId);
  assert.equal(state.pvClaims.length, 0, 'A PV remains claimed for this namespace');
  if (state.pvs) {
    assert(state.pvs.length > 0, 'The package has no PVs');
    for (const volume of state.pvs) {
      assert(volume.uid, 'A PV has no UID');
      assert(!state.previousPvUids?.includes(volume.uid), 'A PV UID was reused');
      requireNewer(volume.createdAt, state.startedAt, 'A PV predates this run');
    }
  }
  if (state.installedAt) {
    requireNewer(state.installedAt, state.startedAt, 'The release predates this run');
  }
  assert(state.pvcs.length > 0, 'The package has no PVCs');
  for (const pvc of state.pvcs) {
    assert(pvc.uid, 'A PVC has no UID');
    assert(!state.previousPvcUids.includes(pvc.uid), 'A PVC UID was reused');
    requireNewer(pvc.createdAt, state.startedAt, 'A PVC predates this run');
  }
  for (const event of state.events) {
    requireNewer(event.createdAt, state.startedAt, 'A Kubernetes event predates this run');
  }
  for (const event of state.siloEvents) {
    requireNewer(event.time, state.startedAt, 'A silo event predates this run');
    assert(!/^(conversation|file|memory)\./u.test(event.type),
      'A conversation, file or memory event exists before chat');
  }
  assert(state.storeId, 'OpenFGA store ID is missing');
  assert(state.storeId !== state.previousStoreId, 'OpenFGA store ID was reused');
  assert.deepEqual(state.memberIds, ['jente-rosseel'], 'Unexpected member rows');
  for (const table of ['conversations', 'conversation_files', 'memory_facts',
    'memory_changes', 'memory_dependencies', 'memory_maintenance_runs',
    'memory_maintenance_bindings']) {
    const count = state.rowCounts[table];
    assert.equal(count, 0, `${table} contains old silo data`);
  }
}

function checkOwnerBinding(state: OwnerState) {
  assert.equal(state.issuer, state.expectedIssuer, 'Untrusted owner issuer');
  assert.equal(state.subject, state.expectedSubject, 'Wrong owner subject');
  assert.deepEqual(state.identityRows, [{ memberId: 'jente-rosseel',
    issuer: state.issuer, subject: state.subject }], 'Owner identity row differs');
  assert(state.providerEmailVerified, 'Provider email is unverified');
  assert.equal(state.role, 'owner', 'Member is not an owner');
  assert.equal(state.status, 'joined', 'Owner has not joined');
  assert(state.expectedEmail, 'Expected owner email is missing');
  assert.equal(state.memberEmail, state.expectedEmail, 'Owner member email differs');
  assert.deepEqual(state.eventTypes, ['member.invited', 'member.joined'],
    'Owner invitation and join events differ');
  assert.deepEqual(state.ownerEvents, [
    { email: state.expectedEmail, role: 'owner', subject: state.subject },
    { email: state.expectedEmail, role: 'owner', subject: state.subject },
  ], 'Owner invitation or join differs');
  assert(state.openFgaOwner, 'OpenFGA owner check failed');
}

export function checkOwner(state: OwnerState) {
  checkOwnerBinding(state);
  assert(state.authenticated, 'Browser sign-in was not authenticated');
  assert.equal(state.authenticatedSubject, state.subject, 'Browser signed in as another user');
}

async function command(program: string, args: string[], timeout = 180_000,
    extraEnvironment: Record<string, string> = {}) {
  const env = { ...process.env, ...extraEnvironment };
  const result = await execute(program, args, { cwd: root, timeout, env });
  return result.stdout.trim();
}

export async function captureBrowser(index: number, binding?: JourneyBinding) {
  try {
    return await command('node', ['--experimental-strip-types', 'infra/package/capture.mjs',
      `fresh-${index}-`], 360_000, binding
        ? { PACKAGE_JOURNEY_BINDING: JSON.stringify(binding) } : {});
  } catch (error) {
    const failure = error as { stderr?: string };
    const reason = retainedBrowserFailure(failure.stderr ?? '');
    console.error(reason);
    throw new Error(reason);
  }
}

async function kubectl(args: string[], expectedContext?: string) {
  const connection = await targetConnection();
  assert(!expectedContext || connection.context === expectedContext, 'Package target changed');
  const env: Record<string, string> = {};
  if (connection.kubeconfig) env['KUBECONFIG'] = connection.kubeconfig;
  return command('kubectl', [`--context=${connection.context}`, ...args], 180_000, env);
}

async function list(args: string[], context?: string): Promise<KubernetesList> {
  const output = await kubectl([...args, '-o', 'json'], context);
  return JSON.parse(output) as KubernetesList;
}

async function claimedPvs(context?: string) {
  const volumes = await list(['get', 'pv'], context);
  return volumes.items.filter(claimedByPackage);
}

// Check the claim and old storage before the first namespace or Helm write.
export async function checkStart(context?: string) {
  await requireOwner();
  const ownerFile = `${directory}/package-owner.json`;
  try {
    await readFile(ownerFile, 'utf8');
    throw new Error('A package owner record still exists');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const existing = await kubectl(['get', 'namespace', namespace,
    '--ignore-not-found', '-o', 'json'], context);
  assert.equal(existing, '', 'The package namespace still exists');
  assert.equal((await claimedPvs(context)).length, 0, 'A PV remains claimed for this namespace');
}

const inspectScript = `
import { Pool } from 'pg';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { memberAuthorisation } from '@opencrane/authz/members';
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const events = await connectEventStore();
try {
  const query = await pool.query(\`SELECT
    (SELECT json_agg(member_id ORDER BY member_id) FROM members WHERE silo='dev') AS members,
    (SELECT json_agg(json_build_object('memberId', member_id, 'issuer', issuer,
      'subject', sub)) FROM member_identities WHERE silo='dev') AS identities,
    (SELECT role FROM members WHERE silo='dev' AND member_id='jente-rosseel') AS role,
    (SELECT email FROM members WHERE silo='dev' AND member_id='jente-rosseel') AS email,
    (SELECT status FROM members WHERE silo='dev' AND member_id='jente-rosseel') AS status\`);
  const rowCounts = {};
  for (const table of ['conversations', 'conversation_files', 'memory_facts',
    'memory_changes', 'memory_dependencies', 'memory_maintenance_runs',
    'memory_maintenance_bindings']) {
    const exists = await pool.query('SELECT to_regclass($1) AS name', [table]);
    rowCounts[table] = exists.rows[0].name
      ? Number((await pool.query('SELECT count(*)::int AS count FROM ' + table)).rows[0].count)
      : 0;
  }
  const history = [];
  const ownerEvents = [];
  for await (const stored of events.store.readStream('member-jente-rosseel')) {
    history.push(stored.event.type);
    const data = stored.event.data;
    const subject = stored.event.type === 'member.invited'
      ? data.invitedIdentity?.sub : stored.event.principal?.id;
    ownerEvents.push({ email: data.email, role: data.role, subject });
  }
  const siloEvents = [];
  const eventCount = await events.store.head();
  for (let position = 1; position <= eventCount; position++) {
    const stored = await events.store.readEvent(position);
    siloEvents.push({ type: stored.event.type, time: stored.event.time });
  }
  const authz = memberAuthorisation({ silo: 'dev', apiUrl: process.env.OPENFGA_API_URL,
    storeId: process.env.OPENFGA_STORE_ID,
    authorizationModelId: process.env.OPENFGA_MODEL_ID });
  const owner = await authz.check('jente-rosseel', 'owner');
  console.log(JSON.stringify({ ...query.rows[0], ...rowCounts,
    storeId: process.env.OPENFGA_STORE_ID,
    eventTypes: history, ownerEvents, siloEvents, openFgaOwner: owner.allowed }));
} finally { await pool.end(); await events.close(); }
`;

async function inspectData(context?: string) {
  const output = await kubectl(['-n', namespace, 'exec', 'deployment/server', '-c', 'server',
    '--', 'node', '--input-type=module', '-e', inspectScript], context);
  return JSON.parse(output) as {
    members: string[]; identities: OwnerState['identityRows']; role: string; status: string;
    email: string; ownerEvents: OwnerState['ownerEvents'];
    conversations: number; conversation_files: number; memory_facts: number;
    memory_changes: number; memory_dependencies: number; memory_maintenance_runs: number;
    memory_maintenance_bindings: number;
    storeId: string; eventTypes: string[]; siloEvents: FreshState['siloEvents'];
    openFgaOwner: boolean;
  };
}

async function providerVerified(issuer: string, orgId: string, subject: string) {
  const keyFile = process.env['ZITADEL_KEY_FILE'];
  assert(keyFile, 'ZITADEL_KEY_FILE is required');
  const token = (await readFile(keyFile, 'utf8')).trim();
  const response = await fetch(`${issuer}/management/v1/users/${subject}`, {
    headers: { authorization: `Bearer ${token}`, 'x-zitadel-orgid': orgId },
    signal: AbortSignal.timeout(30_000),
  });
  assert(response.ok, `Provider owner lookup returned ${response.status}`);
  const body = await response.json() as { user?: { id?: string; human?: {
    email?: { isEmailVerified?: boolean } } } };
  assert.equal(body.user?.id, subject, 'Provider returned another user');
  return body.user.human?.email?.isEmailVerified === true;
}

async function snapshot(startedAt: string, context: string, previous?: FreshState) {
  const owner = await verifyPackageOwner();
  console.log('Checking release label');
  const release = await kubectl(['-n', namespace, 'get', 'secret',
    `sh.helm.release.v1.${namespace}.v1`, '-o', 'json'], context);
  const releaseData = JSON.parse(release) as {
    metadata: { uid: string; creationTimestamp: string; labels?: Record<string, string> } };
  const installId = releaseData.metadata.labels?.[installLabel];
  assert(installId === owner.installId, 'Release label differs from the claim');
  assert(releaseData.metadata.uid === owner.releaseSecretUid, 'Release UID differs from the claim');
  console.log('Checking PVCs and Kubernetes events');
  const pvcs = await list(['-n', namespace, 'get', 'pvc'], context);
  const pvs = await claimedPvs(context);
  const events = await list(['-n', namespace, 'get', 'events'], context);
  console.log('Checking silo data and OpenFGA');
  const data = await inspectData(context);
  const state: FreshState = {
    installId: installId ?? '', previousInstallId: previous?.installId, startedAt,
    previousPvcUids: previous?.pvcs.map(pvcUid) ?? [],
    previousPvUids: previous?.pvs?.map(pvcUid) ?? [],
    previousStoreId: previous?.storeId,
    pvClaims: [],
    pvcs: pvcs.items.map(pvcTime),
    pvs: pvs.map(pvcTime),
    installedAt: releaseData.metadata.creationTimestamp,
    events: events.items.map(objectTime),
    storeId: data.storeId, memberIds: data.members ?? [], siloEvents: data.siloEvents,
    rowCounts: { conversations: data.conversations,
      conversation_files: data.conversation_files, memory_facts: data.memory_facts,
      memory_changes: data.memory_changes, memory_dependencies: data.memory_dependencies,
      memory_maintenance_runs: data.memory_maintenance_runs,
      memory_maintenance_bindings: data.memory_maintenance_bindings },
  };
  return { state, owner };
}

async function waitForForward(child: ChildProcess, port: number) {
  for (let attempt = 0; attempt < 60; attempt++) {
    assert(child.exitCode === null, 'Package forward stopped');
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`, {
        signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
    } catch { /* Wait until Kubernetes starts forwarding. */ }
    await delay(1000);
  }
  throw new Error('Package forward timed out');
}

async function journeyBinding(values: string, state: FreshState,
    owner: Awaited<ReturnType<typeof verifyPackageOwner>>): Promise<JourneyBinding> {
  const changes = await command('git', ['status', '--porcelain']);
  assert(changes === '', 'Source worktree has uncommitted changes');
  const source = await command('git', ['rev-parse', 'HEAD']);
  const settings = JSON.parse(await readFile(values, 'utf8')) as { images: { server: string } };
  assert(/^[a-f0-9]{40}$/u.test(source), 'Source revision is missing');
  const image = settings.images.server;
  assert(/@sha256:[a-f0-9]{64}$/u.test(image), 'Source image is missing');
  const deployment = await kubectl(['-n', namespace, 'get', 'deployment', 'server',
    '-o', 'json'], owner.context);
  const workload = JSON.parse(deployment) as { spec: { template: { spec: {
    containers: Array<{ name: string; image: string }> } } } };
  function server(container: { name: string }) {
    return container.name === 'server';
  }
  assert(workload.spec.template.spec.containers.find(server)?.image === image,
    'Running server image differs from the requested image');
  assert(owner.namespaceUid && owner.releaseSecretUid, 'Package UIDs are missing');
  assert(state.installedAt && state.pvs, 'Package target identity is missing');
  return { source, image, context: owner.context, namespace,
    namespaceUid: owner.namespaceUid, releaseUid: owner.releaseSecretUid,
    installId: state.installId, installedAt: state.installedAt,
    pvcUids: state.pvcs.map(pvcUid), pvUids: state.pvs.map(pvcUid), storeId: state.storeId,
    origin: `http://127.0.0.1:${25000 + Number(stackId) * 100 + 6}` };
}

export async function runOnce(index: number, values: string, previous?: FreshState,
    journey = false) {
  let stage = 'start ownership';
  const { context } = await targetConnection();
  await checkStart(context);
  const startedAt = new Date().toISOString();
  let prepared = false;
  let failed = false;
  let forward: ChildProcess | undefined;
  try {
    stage = 'package preparation';
    await command('infra/dev-stack/run.sh', ['package-prepare', '--id', stackId]);
    prepared = true;
    await verifyPackageOwner();
    stage = 'private settings';
    await command('node', ['--experimental-strip-types', 'infra/package/prepare.ts'],
      300_000, { PACKAGE_SKIP_PROVIDER_SETUP: '1', PACKAGE_VALUES_FILE: values });
    await verifyPackageOwner();
    stage = 'Helm install';
    await command('infra/dev-stack/run.sh', ['package-up', '--id', stackId],
      900_000, { PACKAGE_VALUES_FILE: values });
    stage = 'fresh state';
    const { state, owner: packageOwner } = await snapshot(startedAt, context, previous);
    checkFresh(state);
    stage = 'provider and owner';
    const settings = JSON.parse(await readFile(`${directory}/zitadel.json`, 'utf8')) as {
      issuer: string; orgId: string; users: { owner: { id: string } };
    };
    const data = await inspectData(context);
    const verified = await providerVerified(settings.issuer, settings.orgId,
      settings.users.owner.id);
    const pinned = JSON.parse(await readFile(`${root}/infra/dev-stack/zitadel.json`,
      'utf8')) as { issuer: string };
    const ownerEmail = await readOwnerEmail();
    const owner: OwnerState = {
      expectedEmail: ownerEmail,
      issuer: settings.issuer, expectedIssuer: pinned.issuer,
      subject: settings.users.owner.id, expectedSubject: settings.users.owner.id,
      identityRows: data.identities ?? [], providerEmailVerified: verified,
      role: data.role, status: data.status, memberEmail: data.email,
      eventTypes: data.eventTypes, ownerEvents: data.ownerEvents,
      openFgaOwner: data.openFgaOwner, authenticated: false,
      authenticatedSubject: '',
    };
    checkOwnerBinding(owner);
    stage = 'browser forward';
    forward = spawn('infra/package/forward.sh', [], {
      cwd: root, env: process.env, stdio: 'ignore' });
    await waitForForward(forward, 25000 + Number(stackId) * 100 + 6);
    stage = 'browser capture';
    let binding: JourneyBinding | undefined;
    if (journey) {
      binding = await journeyBinding(values, state, packageOwner);
      if (previous?.journey) {
        const earlier = previous.journey.binding;
        assert(binding.namespaceUid !== earlier.namespaceUid &&
          binding.releaseUid !== earlier.releaseUid, 'Package UIDs were reused');
        for (const volumeUid of binding.pvUids) {
          assert(!earlier.pvUids.includes(volumeUid), 'A PV UID was reused');
        }
        assert(binding.source === earlier.source && binding.image === earlier.image,
          'Source or image changed between runs');
      }
      const current = await verifyPackageOwner();
      checkCollectorOwner(binding, current);
      assert(forward.exitCode === null, 'Package forward stopped before collection');
    }
    const capture = await captureBrowser(index, binding);
    if (binding) {
      checkCollectorOwner(binding, await verifyPackageOwner());
      assert(forward.exitCode === null, 'Package forward stopped during collection');
    }
    const result: unknown = JSON.parse(capture.split('\n').at(-1) ?? 'null');
    if (binding) state.journey = { binding, outcomes: checkJourney(result, binding) };
    const signIns = (state.journey?.outcomes ?? result) as Array<{
      width: number; authenticated: boolean; subject: string;
    }>;
    assert.deepEqual(signIns.map(signInWidth), [1280, 390]);
    for (const signIn of signIns) {
      checkOwner({ ...owner, authenticated: signIn.authenticated,
        authenticatedSubject: signIn.subject });
    }
    console.log(`PASS fresh ${index}: install ${state.installId}, ` +
      `PVCs ${state.pvcs.map(pvcUid).join(', ')}, store ${state.storeId}`);
    return state;
  } catch (error) {
    failed = true;
    if (!journey && error instanceof assert.AssertionError) console.error(error.message);
    console.error(`FAIL fresh ${index} during ${stage}`);
    const message = `Fresh run ${index} failed during ${stage}`;
    if (journey) throw new Error(message);
    throw new Error(message, { cause: error });
  } finally {
    forward?.kill();
    if (prepared) {
      try {
        await command('infra/dev-stack/run.sh', ['package-down', '--id', stackId], 300_000);
      } catch {
        console.error('FAIL owned package cleanup; inspect the claimed slot');
        if (!failed) throw new Error('Owned package cleanup failed');
      }
    }
  }
}

async function main() {
  assert(secondary, 'Claim one secondary slot first');
  assert(process.argv.length === 3, 'Pass the private values file path');
  const values = process.argv[2]!;
  const first = await runOnce(1, values);
  await runOnce(2, values, first);
}

if (process.argv[1]?.endsWith('/fresh-twice.ts')) {
  const operation = process.argv[2];
  let task: Promise<unknown>;
  if (operation === '--check-start') task = checkStart();
  else if (operation === '--check-owner') task = verifyPackageOwner();
  else task = main();
  await task.catch(() => {
    console.error('FAIL two fresh packages; inspect the claimed slot before retrying');
    process.exitCode = 1;
  });
}
