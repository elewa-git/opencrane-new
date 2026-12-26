/** @file Set up saved member choices for the personal tool checks on Kubernetes. */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { openfga } from '@opencrane/authz/testing';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/event-store/testing';
import { mcpInstanceObservedSchema, mcpInstanceStopSchema }
  from '@opencrane/events-tools-instances';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { mcpInstanceCommand, mcpInstanceStatus, mcpAdminInstanceStop }
  from '@opencrane/tools-catalogue/instances/commands';
import { stopMcpInstanceHandler } from '@opencrane/tools-catalogue/instances/stop';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { mcpInstanceId, mcpInstances } from '@opencrane/projections/mcp-instances';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { database } from '@opencrane/projections/testing';
import { McpKubernetes } from '@opencrane/isolation/workloads/mcp-kubernetes';
import { dispatcherHandlerNames } from '@opencrane/handlers/dispatcher/handlers';
import { kubectl } from '../../../src/worker/mcp-kubectl.ts';

// A live test may use either secondary slot after verifying the worktree that claimed it.
const liveFlag = '1';
const secondarySlots = ['1', '2'];
const live = process.env['MCP_PERSONAL_K3D'] === liveFlag;
const clusterTest = it.skipIf(!live);
const owner = 'alice';
const administrator = 'admin';
const Membership = { Member: 'member', Admin: 'admin' } as const;
const statefulSet = 'StatefulSet';
const operationFailed = /^MCP Kubernetes operation failed$/u;
const controllerSettleMs = 1_500;
const clusterTestTimeoutMs = 90_000;

// Keep the expected wire values independent of the handler under test.
const StopReason = { Owner: 'owner_stop', Admin: 'admin_stop' } as const;
type StopReason = typeof StopReason[keyof typeof StopReason];
const InstanceAction = { Stop: 'stop', Wake: 'wake' } as const;
const InstanceState = { Starting: 'starting', Sleeping: 'sleeping', Absent: 'absent' } as const;
const InstanceEvent = {
  Observed: 'mcp.instance_observed',
  Requested: 'mcp.instance_start_requested',
} as const;
const LostReply = { Patch: 'patch', Delete: 'delete' } as const;
const WorkloadChange = {
  Foreign: 'foreign',
  Relabelled: 'relabelled',
  Recreated: 'recreated',
  ReplacedAfterPatch: 'recreated-after-patch',
  Extra: 'extra',
} as const;

let namespace: string;
let nats: Awaited<ReturnType<typeof natsFixture>>;
let storage: Awaited<ReturnType<typeof database>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let binding: Awaited<ReturnType<typeof createStore>>;
const key = { siloId: 'test', userId: owner, serverId: 'server', startupAccessGeneration: 1 };

function testNamespace()
{
  const stackId = process.env['DEV_STACK_ID'];
  if (!stackId || !secondarySlots.includes(stackId)) {
    throw new Error('Claim a secondary dev-stack slot and set DEV_STACK_ID to 1 or 2');
  }
  const path = join(homedir(), '.config/opencrane', `dev-stack-${stackId}`, 'stack-owner');
  const ownership = readFileSync(path, 'utf8');
  const root = resolve(import.meta.dirname, '../../../../..');
  if (!ownership.startsWith(`worktree=${root}\n`)) {
    throw new Error('The secondary slot belongs to another worktree');
  }
  const id = randomUUID();
  return `opencrane-dev-${stackId}-mcp-${id.slice(0, 8)}`;
}
function run(args: string[], input?: string)
{
  return kubectl(['--context=k3d-ocn', '-n', namespace, ...args], input);
}
async function setup()
{
  if (!live)
    return;
  namespace = testNamespace();
  await run(['create', 'namespace', namespace]);
  nats = await natsFixture();
  storage = await database('pg');
  fga = await openfga();
  binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding);
  for (const memberId of [owner, administrator]) {
    const role = memberId === administrator ? Membership.Admin : Membership.Member;
    const joined = envelope('test', `member-${memberId}`, 'member.joined',
      { memberId, role, email: `${memberId}@example.test`, displayName: memberId });
    await nats.store.append({ event: joined, expectedSequence: 0 });
    await auth.handler.handle(joined, storage.db);
  }
}
beforeAll(setup, 120_000);
async function cleanup()
{
  await nats?.close();
  await storage?.close();
  await fga?.close();
  if (namespace)
    await run(['delete', 'namespace', namespace, '--wait=false']);
}
afterAll(cleanup, clusterTestTimeoutMs);

async function fixture(reason: StopReason = StopReason.Owner, recordPod = true)
{
  const identity = { ...key, profileId: randomUUID() };
  const instanceId = mcpInstanceId(identity);
  const name = `mcp-${instanceId.slice(0, 32)}-1`;
  const labels = { 'opencrane.ai/mcp-instance': instanceId.slice(0, 32),
    'opencrane.ai/mcp-run': '1' };
  const annotations = { 'opencrane.ai/mcp-instance': instanceId,
    'opencrane.ai/mcp-spec': 'c'.repeat(64) };
  // Use the node's pause image because this fixture only needs a running Pod.
  const container = { name: 'fixture', image: 'docker.io/rancher/mirrored-pause:3.10.2',
    imagePullPolicy: 'Never', command: ['/pause'],
    resources: { requests: { cpu: '10m', memory: '16Mi' },
      limits: { cpu: '20m', memory: '32Mi' } } };
  const workload = { apiVersion: 'apps/v1', kind: statefulSet,
    metadata: { name, labels, annotations }, spec: { replicas: 1, serviceName: name,
      selector: { matchLabels: labels }, template: { metadata: { labels },
        spec: { terminationGracePeriodSeconds: 0, containers: [container] } } } };
  await run(['create', '-f', '-'], JSON.stringify(workload));
  let podUid = '';
  for (let attempt = 0; attempt < 100 && !podUid; attempt++) {
    podUid = await run(['get', `pod/${name}-0`, '--ignore-not-found',
      '-o', 'jsonpath={.metadata.uid}']);
    if (!podUid)
      await delay(100);
  }
  const podUidCheck = expect(podUid);
  podUidCheck.not.toBe('');
  await run(['wait', `pod/${name}-0`, '--for=condition=Ready', '--timeout=8s']);
  const subject = `mcp-instance-${instanceId}`;
  const requestedAt = new Date().toISOString();
  const start = { ...identity, instanceId, connectionId: 'connection', imageDigest: 'a'.repeat(64),
    installGeneration: 1, upstreamBindingDigest: 'b'.repeat(64), workloadSpecDigest: 'c'.repeat(64),
    runGeneration: 1, changeRef: randomUUID(), requestedAt,
    deadline: new Date(Date.parse(requestedAt) + 20_000).toISOString() };
  async function save(type: string, data: EventPayload)
  {
    const event = envelope('test', subject, type, data);
    const result = await nats.store.append({ event, expectedSequence: await nats.store.head(subject) });
    const appendCheck = expect(result.status);
    appendCheck.toBe('appended');
    return event;
  }
  await save(InstanceEvent.Requested, start);
  const observation = { instanceId, runGeneration: 1, startChangeRef: start.changeRef,
    podUid, workloadSpecDigest: start.workloadSpecDigest, state: InstanceState.Starting };
  if (recordPod)
    await save(InstanceEvent.Observed, observation);
  const reference = { instanceId, profileId: identity.profileId, serverId: identity.serverId };
  const command = { changeRef: randomUUID(), expectedSequence: await nats.store.head(subject) };
  if (reason === StopReason.Admin) {
    await mcpAdminInstanceStop(nats.store, binding, administrator, reference, command);
  } else {
    const stopRequest = { ...command, action: InstanceAction.Stop };
    await mcpInstanceCommand(nats.store, binding, owner, reference, stopRequest);
  }
  const rows = await history(nats.store, subject, 'test');
  const stop = rows.at(-1)!.event;
  const calls: string[][] = [];
  let lose = '';
  let paused: (() => Promise<void>) | undefined;
  async function runner(args: string[], input?: string)
  {
    calls.push(args);
    const pause = paused;
    paused = undefined;
    await pause?.();
    const output = await run(args, input);
    if (lose && args.includes(lose)) {
      lose = '';
      throw new Error('Private kubectl output must not escape');
    }
    return output;
  }
  const kube = new McpKubernetes(namespace, runner);
  const handler = stopMcpInstanceHandler(nats.store, 'test', kube);
  function deliver(event: EventEnvelope = stop)
  {
    return handler.handle(event, storage.db);
  }
  async function absentCount()
  {
    const events = await history(nats.store, subject, 'test');
    function absent(row: (typeof events)[number])
    {
      if (row.event.type !== InstanceEvent.Observed)
        return false;
      const observed = mcpInstanceObservedSchema.parse(row.event.data);
      return observed.state === InstanceState.Absent;
    }
    return events.filter(absent).length;
  }
  function pauseNext(pause: () => Promise<void>)
  {
    paused = pause;
  }
  function loseReply(operation: string)
  {
    lose = operation;
  }
  async function version()
  {
    return run(['get', `statefulset/${name}`, '-o',
      'jsonpath={.metadata.uid}:{.metadata.resourceVersion}']);
  }
  return { name, subject, start, observation, reference, stop, calls, workload,
    deliver, absentCount, loseReply, pauseNext, save, version };
}

async function stopsAndRecovers(operation: string)
{
  const reason = operation === StopReason.Admin ? StopReason.Admin : StopReason.Owner;
  const fixtureCase = await fixture(reason);
  if (operation === LostReply.Patch || operation === LostReply.Delete) {
    fixtureCase.loseReply(operation);
    const lostReplyCheck = expect(fixtureCase.deliver());
    await lostReplyCheck.rejects.toThrow(operationFailed);
  }
  await fixtureCase.deliver();
  const absentCheck = expect(await fixtureCase.absentCount());
  absentCheck.toBe(1);
  const instance = await mcpInstanceStatus(nats.store, binding, owner, fixtureCase.reference);
  const instanceCheck = expect(instance);
  instanceCheck.toMatchObject({ state: InstanceState.Sleeping });
  const query = ['get', `statefulset/${fixtureCase.name}`, '--ignore-not-found', '-o', 'name'];
  const remainingWorkloadCheck = expect(await run(query));
  remainingWorkloadCheck.toBe('');
  fixtureCase.calls.length = 0;
  await fixtureCase.deliver();
  const replayedCallsCheck = expect(fixtureCase.calls);
  replayedCallsCheck.toHaveLength(0);
  const replayedAbsenceCheck = expect(await fixtureCase.absentCount());
  replayedAbsenceCheck.toBe(1);
}
const stopCases = [StopReason.Owner, StopReason.Admin, LostReply.Patch, LostReply.Delete];
clusterTest.each(stopCases)(
  'stops the exact run and recovers a lost %s reply', stopsAndRecovers, clusterTestTimeoutMs);

async function refusesForeign(change: string)
{
  const current = await fixture();
  if (change === WorkloadChange.ReplacedAfterPatch) {
    current.loseReply(LostReply.Patch);
    const lostReplyCheck = expect(current.deliver());
    await lostReplyCheck.rejects.toThrow(operationFailed);
    const oldUid = await run(['get', `statefulset/${current.name}`,
      '-o', 'jsonpath={.metadata.uid}']);
    Reflect.set(current.workload.metadata.annotations, 'opencrane.ai/mcp-stop',
      JSON.stringify([current.stop.id, oldUid]));
  }
  if (change === WorkloadChange.Extra) {
    const extra = structuredClone(current.workload);
    extra.metadata.name = 'foreign-' + current.name;
    await run(['create', '-f', '-'], JSON.stringify(extra));
  } else if (change.startsWith(WorkloadChange.Recreated)) {
    await run(['delete', `statefulset/${current.name}`, '--wait=true']);
    await run(['create', '-f', '-'], JSON.stringify(current.workload));
  } else {
    const metadata = change === WorkloadChange.Relabelled ? { labels: { 'opencrane.ai/mcp-run': '9' } }
      : { annotations: { 'opencrane.ai/mcp-instance': 'foreign' } };
    const patch = JSON.stringify({ metadata });
    await run(['patch', `statefulset/${current.name}`, '--type=merge', '-p', patch]);
  }
  // Let the controller finish its own status updates before comparing versions.
  await delay(controllerSettleMs);
  const before = await current.version();
  const identityCheck = expect(current.deliver());
  await identityCheck.rejects.toThrow('MCP workload identity mismatch');
  const versionCheck = expect(await current.version());
  versionCheck.toBe(before);
  const unchangedHistoryCheck = expect(await current.absentCount());
  unchangedHistoryCheck.toBe(0);
}
const replacementCases = Object.values(WorkloadChange);
clusterTest.each(replacementCases)(
  'leaves a %s StatefulSet untouched', refusesForeign, clusterTestTimeoutMs);

async function alreadyGone()
{
  const current = await fixture();
  await run(['delete', `statefulset/${current.name}`, '--wait=true']);
  await current.deliver();
  function deletion(args: string[])
  {
    return args.includes('delete');
  }
  const deletionsCheck = expect(current.calls.filter(deletion));
  deletionsCheck.toHaveLength(0);
  const absenceCheck = expect(await current.absentCount());
  absenceCheck.toBe(1);
}
clusterTest('records already absent objects without deleting', alreadyGone, clusterTestTimeoutMs);

async function concurrentStops()
{
  const current = await fixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  async function pause()
  {
    entered.resolve();
    await released.promise;
  }
  current.pauseNext(pause);
  const lateDelivery = current.deliver();
  await entered.promise;
  await Promise.allSettled([current.deliver(), current.deliver()]);
  await current.deliver();
  const absenceCheck = expect(await current.absentCount());
  absenceCheck.toBe(1);
  const nextStart = { ...current.start, runGeneration: 2, changeRef: randomUUID() };
  await current.save(InstanceEvent.Requested, nextStart);
  const nextWorkload = structuredClone(current.workload);
  nextWorkload.metadata.name = `mcp-${current.start.instanceId.slice(0, 32)}-2`;
  nextWorkload.metadata.labels['opencrane.ai/mcp-run'] = '2';
  await run(['create', '-f', '-'], JSON.stringify(nextWorkload));
  await delay(controllerSettleMs);
  const versionArgs = ['get', `statefulset/${nextWorkload.metadata.name}`, '-o',
    'jsonpath={.metadata.uid}:{.metadata.resourceVersion}'];
  const nextVersion = await run(versionArgs);
  const before = await nats.store.head(current.subject);
  released.resolve();
  await lateDelivery;
  current.calls.length = 0;
  await Promise.all([current.deliver(), current.deliver()]);
  const staleCallsCheck = expect(current.calls);
  staleCallsCheck.toHaveLength(0);
  const historyCheck = expect(await nats.store.head(current.subject));
  historyCheck.toBe(before);
  const untouchedWorkloadCheck = expect(await run(versionArgs));
  untouchedWorkloadCheck.toBe(nextVersion);
}
clusterTest('saves one absent under concurrent delivery and ignores the old run',
  concurrentStops, clusterTestTimeoutMs);

async function ignoresInvalidTriggers()
{
  const current = await fixture(StopReason.Owner, false);
  await current.deliver();
  const other = await fixture();
  await other.deliver({ ...other.stop, id: randomUUID() });
  await other.deliver({ ...other.stop, silo: 'foreign' });
  const stop = mcpInstanceStopSchema.parse(other.stop.data);
  const changed = { ...other.stop, data: { ...stop, changeRef: 'changed' } };
  await other.deliver(changed);
  const missingPodCheck = expect(current.calls);
  missingPodCheck.toHaveLength(0);
  const invalidTriggersCheck = expect(other.calls);
  invalidTriggersCheck.toHaveLength(0);
  const missingHistoryCheck = expect(await current.absentCount());
  missingHistoryCheck.toBe(0);
  const otherHistoryCheck = expect(await other.absentCount());
  otherHistoryCheck.toBe(0);
  const logger = createLogger('mcp-rebuild', { level: 'silent' });
  const projection = new ProjectionRunner(storage.db, nats.reader, logger);
  const before = await nats.store.head(other.subject);
  await projection.initialise(mcpInstances);
  await projection.run(mcpInstances);
  await mcpInstances.drop(storage.db);
  await mcpInstances.create(storage.db);
  for (const row of await history(nats.store, other.subject, 'test')) {
    await mcpInstances.apply(storage.db, row.event, row.sequence);
  }
  const replayedCallsCheck = expect(other.calls);
  replayedCallsCheck.toHaveLength(0);
  const replayedHistoryCheck = expect(await nats.store.head(other.subject));
  replayedHistoryCheck.toBe(before);
  const wake = { action: InstanceAction.Wake, changeRef: randomUUID(), expectedSequence: before };
  const command = mcpInstanceCommand(nats.store, binding, owner, other.reference, wake);
  const wakeCheck = expect(command);
  await wakeCheck.rejects.toThrow('profile_or_admission_unavailable');
}
clusterTest('ignores missing Pods and unsaved triggers; replay and wake do no work',
  ignoresInvalidTriggers, clusterTestTimeoutMs);

async function retriesAppendConflict()
{
  const current = await fixture();
  const append = nats.store.append.bind(nats.store);
  async function advanceBeforeAppend(command: AppendCommand)
  {
    const observation = envelope('test', current.subject,
      InstanceEvent.Observed, current.observation);
    const competing = { event: observation, expectedSequence: command.expectedSequence };
    const competingWriteCheck = expect((await append(competing)).status);
    competingWriteCheck.toBe('appended');
    const result = await append(command);
    const conflictCheck = expect(result.status);
    conflictCheck.toBe('conflict');
    return result;
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementationOnce(advanceBeforeAppend);
  try {
    await current.deliver();
    const absenceCheck = expect(await current.absentCount());
    absenceCheck.toBe(1);
    const rows = await history(nats.store, current.subject, 'test');
    const saved = rows.at(-1)!.event;
    const principalCheck = expect(saved.principal?.kind);
    principalCheck.toBe('system');
    const observationCheck = expect(saved.data);
    observationCheck.toMatchObject({ ...current.observation, state: InstanceState.Absent,
      expectedSequence: rows.at(-2)!.sequence });
  } finally {
    spy.mockRestore();
  }
}
clusterTest('rereads a real append conflict before recording exact absence',
  retriesAppendConflict, clusterTestTimeoutMs);

function gatesHandler()
{
  const missingNamespaceCheck = expect(dispatcherHandlerNames({}));
  missingNamespaceCheck.not.toContain('stop-mcp-instance');
  const blankNamespaceCheck = expect(dispatcherHandlerNames({ MCP_KUBE_NAMESPACE: '  ' }));
  blankNamespaceCheck.not.toContain('stop-mcp-instance');
  const configuredNamespaceCheck = expect(dispatcherHandlerNames({ MCP_KUBE_NAMESPACE: 'personal' }));
  configuredNamespaceCheck.toContain('stop-mcp-instance');
}
it('enables MCP stop only with its namespace', gatesHandler);
