import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkProviderArtifacts, providerLogHistory } from './provider-disclosure.ts';

const marker = 'synthetic-disclosure-fixture';
const sources = ['local values', 'installed values', 'manifests', 'server log', 'stand-in log',
  'previous server log', 'previous stand-in log'] as const;
type Source = typeof sources[number];
type Fault = 'marked' | 'missing';
type QuietLog = 'models' | 'storage-credentials';
type RequiredApp = 'server' | 'model-qualification';
type RestartingContainer = 'server' | 'setup';
type PodFixture = {
  count?: number;
  oldestLog?: { container: RestartingContainer; body: string | undefined };
  previousReads?: string[];
  missingApp?: RequiredApp;
  serverUid?: string;
  standInUid?: string;
  restartDuringCurrentRead?: boolean;
  restartBeforeDelete?: boolean;
};

function fixturePod(app: RequiredApp, name: string, containers: string[], fixture?: PodFixture) {
  const observedRestarts = app === 'server' ? fixture?.count : undefined;
  function spec(container: string) {
    return { name: container };
  }
  function status(container: string) {
    let restartCount = container === 'server' || container === 'stand-in' ? 1 : 0;
    if (observedRestarts !== undefined && (container === 'server' || container === 'setup')) {
      restartCount = observedRestarts;
    }
    return { name: container, restartCount, containerID: `containerd://${container}-${restartCount}` };
  }
  const init = observedRestarts === undefined ? [] : ['setup'];
  const podSpec = { containers: containers.map(spec), initContainers: init.map(spec) };
  const podStatus = { containerStatuses: containers.map(status),
    initContainerStatuses: init.map(status) };
  const uid = app === 'server' ? fixture?.serverUid : fixture?.standInUid;
  const resourceVersion = String(42 + (observedRestarts ?? 0));
  const metadata = { name, uid: uid ?? `${name}-uid`, resourceVersion, labels: { app } };
  return { metadata, spec: podSpec, status: podStatus };
}

function fixtureReader(source?: Source, fault?: Fault, unavailable?: QuietLog,
  fixture?: PodFixture) {
  function content(label: Source, safe: string): string {
    if (label === source && fault === 'marked') {
      return safe.replace('safe', marker);
    }
    if (label === source && fault === 'missing') {
      return '';
    }
    return safe;
  }
  async function readLocalValues(): Promise<string> {
    return content('local values', '{"note":"safe"}');
  }
  async function readInstalledValues(): Promise<string> {
    return content('installed values', '{"note":"safe"}');
  }
  function podEvidence(): string {
    const containers = ['server', 'storage-credentials', 'models'];
    const server = fixturePod('server', 'server-fixture', containers, fixture);
    const standIn = fixturePod('model-qualification', 'stand-in-fixture', ['stand-in'], fixture);
    const items = [];
    if (fixture?.missingApp !== 'server') items.push(server);
    if (fixture?.missingApp !== 'model-qualification') items.push(standIn);
    return JSON.stringify({ items });
  }
  function logEvidence(args: string[]): string {
    assert.equal(args[0], 'logs');
    const container = args[args.indexOf('-c') + 1];
    const previous = args.includes('--previous');
    if (container === 'stand-in') {
      const label = previous ? 'previous stand-in log' : 'stand-in log';
      return content(label, 'safe stand-in log');
    }
    if (container === 'models' || container === 'storage-credentials') {
      assert.equal(previous, false, 'Collect previous logs only when the container restarted');
      if (container === unavailable) {
        throw new Error('The log request failed');
      }
      return '';
    }
    if (fixture?.count !== undefined && (container === 'server' || container === 'setup')) {
      if (previous) return previousRestartLog(fixture, container);
      if (container === 'server' && fixture.restartDuringCurrentRead) fixture.count++;
    }
    if (container === 'setup') return '';
    const label = previous ? 'previous server log' : 'server log';
    return content(label, 'safe server log');
  }
  let deletionAccepted = false;
  async function kube(args: string[], input?: string): Promise<string> {
    if (args[0] === 'delete') {
      assert(fixture && input);
      const endpoint = `/api/v1/namespaces/${testNamespace}/pods/server-fixture`;
      assert.deepEqual(args, ['delete', '--raw=' + endpoint, '-f', '-']);
      const options = JSON.parse(input);
      assert.deepEqual(options, { apiVersion: 'v1', kind: 'DeleteOptions',
        preconditions: { uid: fixture.serverUid, resourceVersion: '42' } });
      if (fixture.restartBeforeDelete) fixture.count = 2;
      const current = String(42 + (fixture.count ?? 0));
      if (options.preconditions.resourceVersion !== current) {
        throw new Error('Resource version conflict');
      }
      deletionAccepted = true;
      return '{}';
    }
    if (args[0] === 'wait') {
      assert(deletionAccepted && fixture);
      assert.deepEqual(args, ['wait', '--for=delete', 'pod/server-fixture', '--timeout=180s']);
      fixture.serverUid = 'replacement-server';
      return '';
    }
    if (args[0] === 'get' && args[1] === 'pods') return podEvidence();
    if (args[0] === 'get') return content('manifests', '{"items":[{"note":"safe"}]}');
    return logEvidence(args);
  }
  return { readLocalValues, readInstalledValues, kube };
}

function previousRestartLog(fixture: PodFixture, container: RestartingContainer): string {
  assert(fixture.count, 'The fixture only retains a previous log after a restart');
  fixture.previousReads?.push(`${container}/${fixture.count}`);
  if (fixture.count === 1 && fixture.oldestLog?.container === container) {
    if (fixture.oldestLog.body === undefined) throw new Error('The older log request failed');
    return fixture.oldestLog.body;
  }
  if (container === 'setup') return '';
  return 'safe previous server log';
}

async function scanFixture(source?: Source, fault?: Fault, unavailable?: QuietLog) {
  const reader = fixtureReader(source, fault, unavailable);
  return checkProviderArtifacts(reader, [marker]);
}

for (const source of sources) {
  async function refusesMarker(): Promise<void> {
    const scan = scanFixture(source, 'marked');
    await assert.rejects(scan, /artifact disclosed a key/u);
  }
  test(`the packaged scan refuses a marker in ${source}`, refusesMarker);

  async function refusesMissingSource(): Promise<void> {
    const scan = scanFixture(source, 'missing');
    await assert.rejects(scan, /Missing .+ evidence/u);
  }
  test(`the packaged scan refuses missing ${source}`, refusesMissingSource);
}

async function acceptsCleanEvidence(): Promise<void> {
  const checked = await scanFixture();
  assert.deepEqual(checked, { checkedCurrentLogs: 4, checkedPreviousLogs: 2 });
}

test('the packaged scan accepts a successful empty log read from a quiet sidecar',
  acceptsCleanEvidence);

async function refusesUnavailableSidecarLog(): Promise<void> {
  const scan = scanFixture(undefined, undefined, 'storage-credentials');
  await assert.rejects(scan, /The log request failed/u);
}

test('a failed log read from a quiet sidecar still fails the scan', refusesUnavailableSidecarLog);

async function refusesAnUnobservedRestart(): Promise<void> {
  const evidence = { count: 2 };
  const reader = fixtureReader(undefined, undefined, undefined, evidence);
  await assert.rejects(checkProviderArtifacts(reader, [marker]), /Missing older container log/u);
}

test('the packaged scan refuses when kubectl only retains the latest of two restarted containers',
  refusesAnUnobservedRestart);

async function scansTwoObservedRestartsOfRegularAndInitContainers(): Promise<void> {
  const previousReads: string[] = [];
  const fixture = { count: 0, previousReads };
  const reader = fixtureReader(undefined, undefined, undefined, fixture);
  const history = providerLogHistory(reader.kube, [marker]);
  await history.checkPrevious();
  fixture.count = 1;
  await history.checkPrevious();
  fixture.count = 2;
  await history.checkPrevious();
  const result = await checkProviderArtifacts(reader, [marker], history);
  assert.deepEqual(result, { checkedCurrentLogs: 5, checkedPreviousLogs: 5 });
  assert.deepEqual(previousReads, ['server/1', 'setup/1', 'server/2', 'setup/2']);
}

test('scans each distinct log from two observed restarts of a regular and init container',
  scansTwoObservedRestartsOfRegularAndInitContainers);

async function refusesRestartsBetweenInspections(): Promise<void> {
  const fixture = { count: 0 };
  const reader = fixtureReader(undefined, undefined, undefined, fixture);
  const history = providerLogHistory(reader.kube, [marker]);
  await history.checkPrevious();
  fixture.count = 2;
  await assert.rejects(checkProviderArtifacts(reader, [marker], history),
    /Missing older container log evidence/u);
}

test('refuses two restarts between inspections when the older log was missed',
  refusesRestartsBetweenInspections);

for (const container of ['server', 'setup'] as const) {
  async function refusesCredentialInFirstInstance(): Promise<void> {
    const fixture = { count: 0, oldestLog: { container, body: marker } };
    const reader = fixtureReader(undefined, undefined, undefined, fixture);
    const history = providerLogHistory(reader.kube, [marker]);
    await history.checkPrevious();
    fixture.count = 1;
    const rejection = { message: 'A public artifact disclosed a key' };
    await assert.rejects(history.checkPrevious(), rejection);
  }
  test(`refuses a credential in the earliest observed ${container} instance`,
    refusesCredentialInFirstInstance);
}

async function refusesUnavailableOlderInitLog(): Promise<void> {
  const fixture: PodFixture = { count: 0, oldestLog: { container: 'setup', body: undefined } };
  const reader = fixtureReader(undefined, undefined, undefined, fixture);
  const history = providerLogHistory(reader.kube, [marker]);
  await history.checkPrevious();
  fixture.count = 1;
  await assert.rejects(history.checkPrevious(), /older log request failed/u);
}

test('refuses an unavailable log from an earlier quiet init container instance',
  refusesUnavailableOlderInitLog);

for (const missingApp of ['server', 'model-qualification'] as const) {
  async function refusesMissingPod(): Promise<void> {
    const reader = fixtureReader(undefined, undefined, undefined, { missingApp });
    await assert.rejects(checkProviderArtifacts(reader, [marker]), /Missing expected pod evidence/u);
  }
  test(`refuses missing ${missingApp} pods even when the other required pods exist`, refusesMissingPod);
}

async function refusesRestartWhileReading(): Promise<void> {
  const fixture = { count: 0, restartDuringCurrentRead: true };
  const reader = fixtureReader(undefined, undefined, undefined, fixture);
  await assert.rejects(checkProviderArtifacts(reader, [marker]),
    /Container evidence changed during log inspection/u);
}

test('refuses a restart while the current log is being read', refusesRestartWhileReading);

const testNamespace = 'opencrane-package-1';

async function refusesRestartBeforeDeletion(): Promise<void> {
  const fixture = { serverUid: 'retiring-server', count: 0, restartBeforeDelete: true };
  const reader = fixtureReader(undefined, undefined, undefined, fixture);
  const history = providerLogHistory(reader.kube, [marker]);
  await history.checkPrevious();
  const replacing = history.checkAndDeleteServer('retiring-server', testNamespace);
  await assert.rejects(replacing, /Resource version conflict/u);
  assert.equal(fixture.count, 2);
  await assert.rejects(history.checkPrevious(), /Missing older container log evidence/u);
}

test('refuses replacement if the server restarted after the final log inspection',
  refusesRestartBeforeDeletion);

async function checksApprovedServerReplacement(): Promise<void> {
  const fixture = { serverUid: 'retiring-server' };
  const reader = fixtureReader(undefined, undefined, undefined, fixture);
  const history = providerLogHistory(reader.kube, [marker]);
  const before = await history.checkAndDeleteServer('retiring-server', testNamespace);
  assert.deepEqual(before, { checkedCurrentLogs: 4, checkedPreviousLogs: 2 });
  assert.equal(fixture.serverUid, 'replacement-server');
  const result = await checkProviderArtifacts(reader, [marker], history);
  assert.deepEqual(result, { checkedCurrentLogs: 4, checkedPreviousLogs: 3 });
}

test('retains checked restart counts when a fully scanned server pod is replaced',
  checksApprovedServerReplacement);

async function refusesCredentialInRetiringServer(): Promise<void> {
  const reader = fixtureReader('server log', 'marked');
  const history = providerLogHistory(reader.kube, [marker]);
  const rejection = { message: 'A public artifact disclosed a key' };
  await assert.rejects(history.checkAndDeleteServer('server-fixture-uid', testNamespace), rejection);
}

test('checks the retiring server current log before allowing its replacement',
  refusesCredentialInRetiringServer);

async function refusesToRetireTheStandIn(): Promise<void> {
  const reader = fixtureReader();
  const history = providerLogHistory(reader.kube, [marker]);
  await assert.rejects(history.checkAndDeleteServer('stand-in-fixture-uid', testNamespace),
    /Missing server pod to replace/u);
}

test('refuses to retire the stand-in pod from the log check', refusesToRetireTheStandIn);

async function refusesUnobservedPodReplacement(): Promise<void> {
  const fixture = { serverUid: 'retiring-server', standInUid: 'original-stand-in' };
  const reader = fixtureReader(undefined, undefined, undefined, fixture);
  const history = providerLogHistory(reader.kube, [marker]);
  await history.checkAndDeleteServer('retiring-server', testNamespace);
  fixture.standInUid = 'replacement-stand-in';
  await assert.rejects(checkProviderArtifacts(reader, [marker], history),
    /Pod evidence disappeared between log inspections/u);
}

test('refuses a disappearing stand-in during an approved server replacement',
  refusesUnobservedPodReplacement);
