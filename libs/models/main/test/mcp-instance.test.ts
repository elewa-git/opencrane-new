/** @file Check personal and administrator control of hosted tool runs against saved events. */
import assert from 'node:assert/strict';

import { afterAll, beforeAll, it, vi } from 'vitest';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import {
  applyMcpInstance, mcpInstanceId, mcpInstances, type McpInstanceState,
} from '@opencrane/projections/mcp-instances';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import {
  mcpInstanceCommand,
  mcpInstanceStatus,
  mcpInstanceChange,
  mcpAdminInstanceStop,
  mcpAdminInstanceChange,
} from '@opencrane/tools-catalogue/instances/commands';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof databases>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let counter = 0;

/** Use independent examples of the saved event names and public replies. */
const RunEvent = {
  Start: 'mcp.instance_start_requested',
  Observe: 'mcp.instance_observed',
  Stop: 'mcp.instance_stop_requested',
} as const;
const Phase = {
  Waking: 'waking',
  Starting: 'starting',
  Stopping: 'stopping',
  Absent: 'absent',
  Unavailable: 'unavailable',
  Unknown: 'unknown',
  Failed: 'failed',
  Callable: 'callable',
} as const;
const Member = { Alice: 'alice', Bob: 'bob', Carol: 'carol', Dave: 'dave' } as const;
const Role = { Member: 'member', Admin: 'admin', Owner: 'owner' } as const;
const AccessChange = {
  OtherOwner: 'other-owner',
  Demotion: 'demotion',
  StepDown: 'step-down',
} as const;
const silo = 'test';
const ownershipStream = 'ownership-test';
const appended = 'appended';
const Outcome = { Applied: 'applied', Unknown: 'unknown' } as const;
const Action = { Stop: 'stop', Wake: 'wake' } as const;
const StopReason = { Admin: 'admin_stop', Owner: 'owner_stop' } as const;
const missingChange = { status: Outcome.Unknown } as const;
const missingPod = 'not_found';
const wakeExpired = 'wake_deadline_exceeded';
const human = 'human';
const setupTimeoutMs = 120_000;
const wakeTimeoutMs = 20_000;
const writeWindowMs = 2_000;
const slowHistoryMs = 2_100;
const digestLength = 64;
const serverId = 'server-id';
const originalPod = 'original-pod';
const wrongRevision = /Instance revision or run mismatch/u;
const changedPayload = /Instance change payload mismatch/u;

/** Save membership in both the event store and the permission service. */
async function join(memberId: string, role: typeof Role[keyof typeof Role])
{
  const details = { memberId, role, email: `${memberId}@example.test`, displayName: memberId };
  const joined = envelope(silo, `member-${memberId}`, 'member.joined', details);
  await save(joined, 0);
  const auth = memberAuthorisation(binding);
  await auth.handler.handle(joined, pgDb(storage.queue));
}

/** Share one installation and keep a separate profile for each test. */
async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  storage = await databases();
  binding = await createStore(fga.apiUrl, silo);
  await join(Member.Alice, Role.Member);
  await join(Member.Bob, Role.Member);
  await join(Member.Carol, Role.Admin);
  await join(Member.Dave, Role.Owner);
}

beforeAll(initialise, setupTimeoutMs);

/** Release any services that started before setup failed or the suite finished. */
async function close()
{
  await storage?.close();
  await fga?.close();
  await nats?.close();
}

afterAll(close);

/** Fail immediately if a fixture did not advance the expected stream. */
async function save(event: EventEnvelope, expectedSequence: number)
{
  const command = { event, expectedSequence };
  const result = await nats.store.append(command);
  assert.strictEqual(result.status, appended);
  return result.sequence;
}

/** Start an independent run and prepare an owner stop at its original position. */
async function start()
{
  counter += 1;
  const profileId = `profile-${counter}`;
  const identity = {
    siloId: silo, userId: Member.Alice, profileId, serverId, startupAccessGeneration: 1,
  };
  const instanceId = mcpInstanceId(identity);
  const reference = { instanceId, profileId, serverId };
  const now = new Date();
  const requestedAt = now.toISOString();
  const expires = new Date(Date.parse(requestedAt) + wakeTimeoutMs);
  const deadline = expires.toISOString();
  const data = {
    ...identity, instanceId, connectionId: 'connection-id',
    imageDigest: 'a'.repeat(digestLength), installGeneration: 1,
    upstreamBindingDigest: 'b'.repeat(digestLength), workloadSpecDigest: 'c'.repeat(digestLength),
    runGeneration: 1, changeRef: `start-${counter}`, requestedAt, deadline,
  };
  const event = envelope(silo, `mcp-instance-${instanceId}`, RunEvent.Start, data);
  const sequence = await save(event, 0);
  const stop = {
    action: Action.Stop, changeRef: `stop-${counter}`, expectedSequence: sequence, runGeneration: 1,
  } as const;
  return { reference, data, event, sequence, stop };
}

type Run = Awaited<ReturnType<typeof start>>;

/** Describe an observation that belongs to the original workload and generation. */
function starting(run: Run, podUid: string)
{
  return {
    instanceId: run.reference.instanceId, runGeneration: 1, startChangeRef: run.data.changeRef,
    podUid, workloadSpecDigest: run.data.workloadSpecDigest, state: Phase.Starting,
  };
}

/** Remove the original Pod before requesting the next generation on the same stream. */
async function recordAbsence(run: Run, podUid: string, sequence: number)
{
  const observation = starting(run, podUid);
  const data = { ...observation, state: Phase.Absent };
  const absent = envelope(silo, run.event.subject, RunEvent.Observe, data);
  return save(absent, sequence);
}

/** Start a later run so the tests can distinguish its receipt from the old one. */
async function restart(run: Run, changeRef: string, sequence: number)
{
  const data = { ...run.data, runGeneration: 2, changeRef };
  const next = envelope(silo, run.event.subject, RunEvent.Start, data);
  await save(next, sequence);
}

/** Check that no command has changed the instance since it started. */
async function assertUnchanged(run: Run)
{
  const head = await nats.store.head(run.event.subject);
  assert.strictEqual(head, run.sequence);
}

/** Compare an instance history length with the expected number of saved events. */
async function assertHistoryLength(run: Run, count: number)
{
  const rows = await history(nats.store, run.event.subject, silo);
  assert.strictEqual(rows.length, count);
}

const foreignSilo = 'foreign';
const foreignReferences = [
  { field: 'silo', silo: foreignSilo, member: Member.Alice, overrides: {} },
  { field: 'user', silo, member: Member.Bob, overrides: {} },
  { field: 'profile', silo, member: Member.Alice, overrides: { profileId: 'foreign' } },
  { field: 'server', silo, member: Member.Alice, overrides: { serverId: 'foreign' } },
  { field: 'renamed profile label', silo, member: Member.Alice,
    overrides: { profileId: 'My renamed account' } },
];

/** Reject an incorrect identity consistently for status, command and receipt reads. */
async function refusesForeign(testCase: (typeof foreignReferences)[number])
{
  const run = await start();
  const reference = { ...run.reference, ...testCase.overrides };
  const caller = { ...binding, silo: testCase.silo };
  const member = testCase.member;
  const status = mcpInstanceStatus(nats.store, caller, member, reference);
  await assert.rejects(status, Error);
  const command = mcpInstanceCommand(nats.store, caller, member, reference, run.stop);
  await assert.rejects(command, Error);
  const change = mcpInstanceChange(nats.store, caller, member, reference, run.data.changeRef);
  await assert.rejects(change, Error);
  await assertUnchanged(run);
}

it.each(foreignReferences)('refuses foreign $field for commands and reads', refusesForeign);

/** Exercise both independent stale values before checking that neither was saved. */
async function refusesStale()
{
  const run = await start();
  const stale = [{ expectedSequence: 0 }, { runGeneration: 2 }];
  for (const overrides of stale) {
    const command = { ...run.stop, ...overrides };
    const result = mcpInstanceCommand(nats.store, binding, Member.Alice, run.reference, command);
    await assert.rejects(result, wrongRevision);
  }
  await assertUnchanged(run);
}

it('refuses stale revisions and runs without saving an event', refusesStale);

/** Retain the original receipt for exact retries even after a later start. */
async function bindsOriginalPayload()
{
  const run = await start();
  const observation = starting(run, originalPod);
  const started = envelope(silo, run.event.subject, RunEvent.Observe, observation);
  const observed = await save(started, run.sequence);
  const stop = { ...run.stop, expectedSequence: observed };
  const receipt = await mcpInstanceCommand(nats.store, binding, Member.Alice, run.reference, stop);
  assert.strictEqual(receipt.status, Outcome.Applied);
  const retry = await mcpInstanceCommand(nats.store, binding, Member.Alice, run.reference, stop);
  assert.deepStrictEqual(retry, receipt);
  const changed = { ...stop, expectedSequence: receipt.sequence };
  const altered = mcpInstanceCommand(nats.store, binding, Member.Alice, run.reference, changed);
  await assert.rejects(altered, changedPayload);

  const stopped = await recordAbsence(run, originalPod, receipt.sequence);
  await restart(run, 'next-run', stopped);
  const retried = await mcpInstanceCommand(nats.store, binding, Member.Alice, run.reference, stop);
  assert.deepStrictEqual(retried, receipt);
  const saved = await mcpInstanceChange(nats.store, binding, Member.Alice,
    run.reference, stop.changeRef);
  assert.deepStrictEqual(saved, receipt);
  const original = await mcpInstanceChange(nats.store, binding, Member.Alice,
    run.reference, run.data.changeRef);
  const expected = {
    status: Outcome.Applied, operation: RunEvent.Start, changeRef: run.data.changeRef,
    sequence: run.sequence, runGeneration: 1,
  };
  assert.deepStrictEqual(original, expected);
  await assertHistoryLength(run, 5);
}

it('retains the original operation and refuses duplicate ids with changed payloads',
  bindsOriginalPayload);

/** Refuse a duplicate recovered at another position while preserving the competing change. */
async function refusesConcurrentChangedPayload()
{
  const run = await start();
  const originalAppend = nats.store.append.bind(nats.store);
  let competingSequence: number | undefined;

  /** Advance the instance between the first stop read and its append. */
  async function saveCompetingStop(command: AppendCommand)
  {
    const data = starting(run, originalPod);
    const event = envelope(silo, run.event.subject, RunEvent.Observe, data);
    const observation = { event, expectedSequence: run.sequence };
    const observed = await originalAppend(observation);
    assert.strictEqual(observed.status, appended);
    const changed = { ...run.stop, expectedSequence: observed.sequence };
    const competing = await mcpInstanceCommand(nats.store, binding, Member.Alice,
      run.reference, changed);
    competingSequence = competing.sequence;
    const recovered = await originalAppend(command);
    const expected = { status: appended, sequence: competingSequence };
    assert.deepStrictEqual(recovered, expected);
    return recovered;
  }

  const append = vi.spyOn(nats.store, 'append');
  append.mockImplementationOnce(saveCompetingStop);
  try {
    const first = mcpInstanceCommand(nats.store, binding, Member.Alice, run.reference, run.stop);
    await assert.rejects(first, changedPayload);
    const rows = await history(nats.store, run.event.subject, silo);
    assert.strictEqual(rows.length, 3);
    const observation = rows[1];
    const saved = rows[2];
    assert.ok(observation);
    assert.ok(saved);
    assert.ok(competingSequence);
    assert.strictEqual(saved.sequence, competingSequence);
    assert.strictEqual(saved.event.commandId, run.stop.changeRef);
    const payload = saved.event.data;
    assert.ok(payload && typeof payload === 'object' && 'expectedSequence' in payload);
    assert.strictEqual(payload['expectedSequence'], observation.sequence);
    assert.notStrictEqual(payload['expectedSequence'], run.sequence);
  } finally {
    append.mockRestore();
  }
}

it('refuses concurrent duplicate recovery with a changed payload', refusesConcurrentChangedPayload);

/** Use the same PostgreSQL projection as the worker while isolating the test logger. */
function projectionRunner(name: string)
{
  const options = { level: 'silent' as const };
  const logger = createLogger(name, options);
  const db = pgDb(storage.queue);
  return new ProjectionRunner(db, nats.reader, logger);
}

/** Verify the persisted phase, independently of the time-sensitive status response. */
async function assertProjectedStart(instanceId: string)
{
  const parameters = [instanceId];
  const saved = await storage.queue.query<{ state: McpInstanceState }>(
    'SELECT state FROM mcp_instances WHERE instance_id=$1', parameters);
  assert.strictEqual(saved.rows.length, 1);
  assert.strictEqual(saved.rows[0]?.state.phase, Phase.Waking);
}

/** A replay and expired wake must both leave the recorded instance alone. */
async function replayAndReadsHaveNoEffects()
{
  const run = await start();
  const append = vi.spyOn(nats.store, 'append');
  const clock = vi.spyOn(Date, 'now');
  const runner = projectionRunner('instances');
  try {
    await runner.initialise(mcpInstances);
    await runner.run(mcpInstances);
    await runner.rebuild(mcpInstances);
    const status = await mcpInstanceStatus(nats.store, binding, Member.Alice, run.reference);
    assert.strictEqual(status.state, Phase.Waking);
    assert.strictEqual(status.runGeneration, 1);
    const afterDeadline = Date.parse(run.data.deadline) + 1;
    clock.mockReturnValue(afterDeadline);
    const expired = await mcpInstanceStatus(nats.store, binding, Member.Alice, run.reference);
    assert.strictEqual(expired.state, Phase.Unavailable);
    assert.strictEqual(expired.reason, wakeExpired);
    const missing = await mcpInstanceChange(nats.store, binding, Member.Alice,
      run.reference, 'missing-change');
    assert.deepStrictEqual(missing, missingChange);
    await assertProjectedStart(run.reference.instanceId);
    assert.strictEqual(append.mock.calls.length, 0);
  } finally {
    append.mockRestore();
    clock.mockRestore();
  }
}

it('replay and own status reads cannot wake, release material or make a 404 terminal',
  replayAndReadsHaveNoEffects);

/** Do not wake a run without the required personal profile and hosted admission. */
async function refusesWake()
{
  const run = await start();
  const wake = { ...run.stop, action: Action.Wake } as const;
  const request = mcpInstanceCommand(nats.store, binding, Member.Alice, run.reference, wake);
  await assert.rejects(request, /profile_or_admission_unavailable/u);
  await assertUnchanged(run);
}

it('refuses wake while usable profiles and hosted admission are missing', refusesWake);

/** Require the starting state explicitly before testing a later observation or stop. */
function startedState(run: Run)
{
  const state = applyMcpInstance(undefined, run.event, run.sequence);
  assert.ok(state);
  return state;
}

/** Check each invalid observation directly against the public event definition. */
function rejectsInvalidStates(data: ReturnType<typeof starting>)
{
  const definition = getEventDefinition(RunEvent.Observe);
  assert.ok(definition);
  const terminal = { ...data, state: Phase.Failed, reason: missingPod };
  const rejected = definition.dataSchema.safeParse(terminal);
  assert.strictEqual(rejected.success, false);
  const callable = { ...data, state: Phase.Callable };
  const claimed = definition.dataSchema.safeParse(callable);
  assert.strictEqual(claimed.success, false);
}

/** Reject mismatched owners, revisions, runs and Pods without treating absence as terminal. */
async function rejectsUnmatchedObservations()
{
  const run = await start();
  const current = startedState(run);
  const foreignKey = { ...run.event, data: { ...run.data, userId: Member.Bob } };
  /** Apply the original instance id to another member. */
  function applyForeignStart()
  {
    return applyMcpInstance(undefined, foreignKey, run.sequence);
  }
  assert.throws(applyForeignStart, /Instance identity or deadline mismatch/u);

  const data = starting(run, 'pod-uid');
  const observation = envelope(silo, run.event.subject, RunEvent.Observe, data);
  const observed = applyMcpInstance(current, observation, run.sequence + 1);
  assert.ok(observed);
  const stale = { ...observation, data: { ...data, expectedSequence: 0 } };
  /** Check the earlier revision against the original starting state. */
  function applyStaleRevision()
  {
    return applyMcpInstance(current, stale, run.sequence + 1);
  }
  assert.throws(applyStaleRevision, /Instance observation revision mismatch/u);

  const mismatches = [
    { runGeneration: 2 }, { startChangeRef: 'foreign' },
    { podUid: 'replacement' }, { workloadSpecDigest: 'd'.repeat(digestLength) },
  ];
  for (const overrides of mismatches) {
    const changed = { ...observation, data: { ...data, ...overrides } };
    /** Change one identity field after the original Pod has been observed. */
    function applyMismatch()
    {
      return applyMcpInstance(observed, changed, run.sequence + 2);
    }
    assert.throws(applyMismatch, /Instance (run|workload) mismatch/u);
  }
  const report = { ...data, state: Phase.Unknown, reason: missingPod };
  const missing = { ...observation, data: report };
  const state = applyMcpInstance(observed, missing, run.sequence + 2);
  assert.strictEqual(state?.phase, Phase.Unknown);
  rejectsInvalidStates(data);
}

it('refuses stale runs, replacement Pods and callable claims; a 404 remains unknown',
  rejectsUnmatchedObservations);

/** An administrator stops the exact saved run using a change reference and position. */
function adminCommand(run: Run, expectedSequence = run.sequence)
{
  return { changeRef: run.stop.changeRef, expectedSequence };
}

/** Check a new stop, retries, cross-member visibility and every attempted change of payload. */
async function adminStopAndRead()
{
  const run = await start();
  const command = adminCommand(run);
  const saved = await mcpAdminInstanceStop(nats.store, binding, Member.Carol, run.reference, command);
  const expected = {
    status: Outcome.Applied, changeRef: command.changeRef, sequence: run.sequence + 1,
    runGeneration: 1, reason: StopReason.Admin,
  };
  assert.deepStrictEqual(saved, expected);
  const status = await mcpInstanceStatus(nats.store, binding, Member.Alice, run.reference);
  assert.strictEqual(status.state, Phase.Stopping);
  assert.strictEqual(status.reason, StopReason.Admin);
  const original = await mcpAdminInstanceChange(nats.store, binding, Member.Carol,
    run.reference, command.changeRef);
  assert.deepStrictEqual(original, saved);
  const ownerStart = await mcpAdminInstanceChange(nats.store, binding, Member.Carol,
    run.reference, run.data.changeRef);
  assert.deepStrictEqual(ownerStart, missingChange);
  const other = await mcpAdminInstanceChange(nats.store, binding, Member.Dave,
    run.reference, command.changeRef);
  assert.deepStrictEqual(other, missingChange);
  const retry = await mcpAdminInstanceStop(nats.store, binding, Member.Carol, run.reference, command);
  assert.deepStrictEqual(retry, saved);

  const attempted = mcpAdminInstanceStop(nats.store, binding, Member.Dave, run.reference, command);
  await assert.rejects(attempted, changedPayload);
  const changed = adminCommand(run, saved.sequence);
  const later = mcpAdminInstanceStop(nats.store, binding, Member.Carol, run.reference, changed);
  await assert.rejects(later, changedPayload);
  const startRef = { ...command, changeRef: run.data.changeRef };
  const reused = mcpAdminInstanceStop(nats.store, binding, Member.Carol, run.reference, startRef);
  await assert.rejects(reused, changedPayload);
  await assertHistoryLength(run, 2);
}

it('saves one admin stop and exposes only that admin’s original change', adminStopAndRead);

/** Refuse non-admins before reading instance history, then check the caller and revision. */
async function adminRefusals()
{
  const run = await start();
  const command = adminCommand(run);
  const read = vi.spyOn(nats.store, 'readStream');
  try {
    for (const memberId of [Member.Alice, Member.Bob]) {
      const attempt = mcpAdminInstanceStop(nats.store, binding, memberId, run.reference, command);
      await assert.rejects(attempt, Error);
    }
    for (const [subject] of read.mock.calls)
      assert.notStrictEqual(subject, run.event.subject);
  } finally {
    read.mockRestore();
  }
  const references = [
    { ...run.reference, profileId: 'foreign' },
    { ...run.reference, serverId: 'foreign' },
    { ...run.reference, profileId: 'My account' },
  ];
  for (const reference of references) {
    const attempt = mcpAdminInstanceStop(nats.store, binding, Member.Carol, reference, command);
    await assert.rejects(attempt, Error);
  }
  const foreign = { ...binding, silo: foreignSilo };
  const attempt = mcpAdminInstanceStop(nats.store, foreign, Member.Carol, run.reference, command);
  await assert.rejects(attempt, Error);
  const stale = adminCommand(run, 0);
  const outdated = mcpAdminInstanceStop(nats.store, binding, Member.Carol, run.reference, stale);
  await assert.rejects(outdated, wrongRevision);
  await assertUnchanged(run);
}

it('refuses member, foreign identity and stale admin commands without an event', adminRefusals);

/** Model the same demotion at different points in the admin access checks. */
function demotion(memberId: string)
{
  const data = {
    memberId, previousRole: Role.Admin, newRole: Role.Member, changedBy: Member.Dave,
  };
  return envelope(silo, `member-${memberId}`, 'member.role_changed', data);
}

/** Refuse an administrator whose role changes while loading the instance. */
async function refusesDemotedAdmin()
{
  const run = await start();
  const command = adminCommand(run);
  const originalRead = nats.store.readStream.bind(nats.store);
  let changed = false;
  /** Save the demotion once, immediately after the instance history. */
  async function* demoteDuringHistory(subject: string, from?: number, deadline?: number)
  {
    yield* originalRead(subject, from, deadline);
    if (subject !== run.event.subject || changed)
      return;
    changed = true;
    const event = demotion(Member.Carol);
    await nats.seed([event]);
  }
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(demoteDuringHistory);
  try {
    const result = mcpAdminInstanceStop(nats.store, binding, Member.Carol, run.reference, command);
    await assert.rejects(result, Error);
    assert.strictEqual(changed, true);
  } finally {
    read.mockRestore();
  }
  await assertUnchanged(run);
}

it('checks the admin role again after instance history is loaded', refusesDemotedAdmin);

/** Replay the saved events and show that a late observation cannot reverse an admin stop. */
async function checkLateObservation(run: Run, observation: EventEnvelope, sequence: number)
{
  let projected: McpInstanceState | undefined;
  const rows = await history(nats.store, run.event.subject, silo);
  for (const row of rows)
    projected = applyMcpInstance(projected, row.event, row.sequence);
  const late = applyMcpInstance(projected, observation, sequence + 1);
  assert.strictEqual(late?.phase, Phase.Stopping);
  assert.strictEqual(late.reason, StopReason.Admin);
}

/** Block second stops while stopping or sleeping and preserve the receipt across replay. */
async function adminRetryAfterLaterRun()
{
  const run = await start();
  const podUid = 'admin-pod';
  const observation = starting(run, podUid);
  const observed = envelope(silo, run.event.subject, RunEvent.Observe, observation);
  const sequence = await save(observed, run.sequence);
  const command = adminCommand(run, sequence);
  const saved = await mcpAdminInstanceStop(nats.store, binding, Member.Dave, run.reference, command);

  const late = envelope(silo, run.event.subject, RunEvent.Observe, observation);
  await checkLateObservation(run, late, saved.sequence);
  const stopping = { ...command, changeRef: 'while-stopping' };
  const second = mcpAdminInstanceStop(nats.store, binding, Member.Dave, run.reference, stopping);
  await assert.rejects(second, wrongRevision);

  const absent = await recordAbsence(run, podUid, saved.sequence);
  const sleeping = { ...command, changeRef: 'while-sleeping', expectedSequence: absent };
  const third = mcpAdminInstanceStop(nats.store, binding, Member.Dave, run.reference, sleeping);
  await assert.rejects(third, wrongRevision);

  await restart(run, 'later-run', absent);
  const retry = await mcpAdminInstanceStop(nats.store, binding, Member.Dave, run.reference, command);
  assert.deepStrictEqual(retry, saved);
  const append = vi.spyOn(nats.store, 'append');
  try {
    const runner = projectionRunner('admin-stops');
    await runner.initialise(mcpInstances);
    await runner.rebuild(mcpInstances);
    const receipt = await mcpAdminInstanceChange(nats.store, binding, Member.Dave,
      run.reference, command.changeRef);
    assert.deepStrictEqual(receipt, saved);
    const missing = await mcpAdminInstanceChange(nats.store, binding, Member.Dave,
      run.reference, 'missing-change');
    assert.deepStrictEqual(missing, missingChange);
    assert.strictEqual(append.mock.calls.length, 0);
  } finally {
    append.mockRestore();
  }
}

it('keeps the admin receipt after a later run and refuses sleeping or stopping runs',
  adminRetryAfterLaterRun);

/** Confirm identical concurrent requests share one receipt and one saved stop. */
async function concurrentAdminStops()
{
  const run = await start();
  const command = adminCommand(run);
  const attempts = [
    mcpAdminInstanceStop(nats.store, binding, Member.Dave, run.reference, command),
    mcpAdminInstanceStop(nats.store, binding, Member.Dave, run.reference, command),
  ];
  const receipts = await Promise.all(attempts);
  assert.deepStrictEqual(receipts[1], receipts[0]);
  await assertHistoryLength(run, 2);
}

it('saves only one event for concurrent unchanged admin requests', concurrentAdminStops);

/** Keep an owner’s receipt private even if an administrator retries the same reference. */
async function ownerChangeCannotBecomeAdminChange()
{
  const run = await start();
  const ownerStop = await mcpInstanceCommand(nats.store, binding, Member.Alice,
    run.reference, run.stop);
  const command = adminCommand(run);
  const retry = mcpAdminInstanceStop(nats.store, binding, Member.Dave, run.reference, command);
  await assert.rejects(retry, changedPayload);
  const receipt = await mcpAdminInstanceChange(nats.store, binding, Member.Dave,
    run.reference, command.changeRef);
  assert.deepStrictEqual(receipt, missingChange);
  const head = await nats.store.head(run.event.subject);
  assert.strictEqual(head, ownerStop.sequence);
}

it('does not adopt an owner’s stop under the admin’s change reference',
  ownerChangeCannotBecomeAdminChange);

/** Reject a purported owner stop when the author is a different member. */
async function foldRejectsForeignOwnerStop()
{
  const run = await start();
  const current = startedState(run);
  const principal = { kind: human, id: Member.Carol } as const;
  const data = {
    instanceId: run.reference.instanceId, runGeneration: 1,
    startChangeRef: run.data.changeRef, changeRef: 'bad-owner',
    expectedSequence: run.sequence, requestedBy: Member.Carol, reason: StopReason.Owner,
  };
  const event = { ...run.event, type: RunEvent.Stop, principal, data };
  /** Replay the wrong caller's stop against the recorded owner. */
  function applyForeignStop()
  {
    return applyMcpInstance(current, event, run.sequence + 1);
  }
  assert.throws(applyForeignStop, /Instance stop mismatch/u);
}

it('refuses an owner stop requested by someone else', foldRejectsForeignOwnerStop);

const adminAccessChanges = [
  { name: 'allows an admin stop when another person gains ownership',
    role: Role.Admin, change: AccessChange.OtherOwner, allowed: true },
  { name: 'refuses an admin demoted after membership history was read',
    role: Role.Admin, change: AccessChange.Demotion, allowed: false },
  { name: 'refuses an Owner stop when their ownership changes after history was read',
    role: Role.Owner, change: AccessChange.StepDown, allowed: false },
] as const;
type AccessCase = (typeof adminAccessChanges)[number];

/** Transfer ownership from the original administrator to the named member. */
function transferOwnership(memberId: string)
{
  const transfer = { memberId, transferredBy: Member.Dave };
  return envelope(silo, ownershipStream, 'ownership.transferred', transfer);
}

/** Save and authorise an independent actor for each concurrent access change. */
async function adminAccessFixture(role: AccessCase['role'])
{
  const run = await start();
  const actorId = `stop-actor-${counter}`;
  const auth = memberAuthorisation(binding);
  const db = pgDb(storage.queue);
  const member = { memberId: actorId, role, email: `${actorId}@example.test`, displayName: actorId };
  const joined = envelope(silo, `member-${actorId}`, 'member.joined', member);
  await nats.seed([joined]);
  await auth.handler.handle(joined, db);
  const head = await nats.store.head(ownershipStream);
  if (head === 0) {
    const owners = { ownerIds: [Member.Dave] };
    const seeded = envelope(silo, ownershipStream, 'ownership.seeded', owners);
    await nats.seed([seeded]);
    await auth.handler.handle(seeded, db);
  }
  if (role === Role.Owner) {
    const appointed = transferOwnership(actorId);
    await nats.seed([appointed]);
    await auth.handler.handle(appointed, db);
  }
  const command = adminCommand(run);
  return { ...run, actorId, command };
}

/** Choose the specific access stream that moves during a stop. */
function changeAccess(testCase: AccessCase, actorId: string)
{
  if (testCase.change === AccessChange.Demotion)
    return demotion(actorId);
  if (testCase.change === AccessChange.StepDown) {
    const member = { memberId: actorId };
    return envelope(silo, ownershipStream, 'ownership.stepped_down', member);
  }
  return transferOwnership(Member.Bob);
}

/** Check both the reply and the exact change written after concurrent membership updates. */
async function changesDuringAdminWrite(testCase: AccessCase)
{
  const run = await adminAccessFixture(testCase.role);
  const event = changeAccess(testCase, run.actorId);
  const originalHead = nats.store.head.bind(nats.store);
  let changed = false;

  /** Save the change between the first position check and the final access check. */
  async function changeAfterMemberPosition(subject?: string, deadline?: number)
  {
    const position = await originalHead(subject, deadline);
    if (subject === `member-${run.actorId}` && !changed) {
      changed = true;
      await nats.seed([event]);
    }
    return position;
  }

  const head = vi.spyOn(nats.store, 'head');
  head.mockImplementation(changeAfterMemberPosition);
  try {
    const result = mcpAdminInstanceStop(nats.store, binding, run.actorId, run.reference, run.command);
    if (testCase.allowed) {
      const receipt = await result;
      assert.strictEqual(receipt.status, Outcome.Applied);
      assert.strictEqual(receipt.reason, StopReason.Admin);
    } else {
      await assert.rejects(result, /Authority changed/u);
    }
    assert.strictEqual(changed, true);
  } finally {
    head.mockRestore();
  }

  const rows = await history(nats.store, run.event.subject, silo);
  if (!testCase.allowed) {
    assert.strictEqual(rows.length, 1);
    return;
  }
  assert.strictEqual(rows.length, 2);
  const stop = rows[1]?.event.data;
  assert.ok(stop && typeof stop === 'object');
  assert.ok('requestedBy' in stop && 'reason' in stop && 'changeRef' in stop);
  assert.strictEqual(stop['requestedBy'], run.actorId);
  assert.strictEqual(stop['reason'], StopReason.Admin);
  assert.strictEqual(stop['changeRef'], run.command.changeRef);
}

it.each(adminAccessChanges)('$name', changesDuringAdminWrite);

/** Keep a slow ownership read outside the two-second access window for the actual write. */
async function slowOwnershipHistoryBeforeAdminWrite()
{
  const run = await adminAccessFixture(Role.Admin);
  const originalRead = nats.store.readStream.bind(nats.store);
  const originalNow = performance.now.bind(performance);
  let elapsed = 0;

  /** Advance the clock only after the ownership history has been read. */
  function currentTime()
  {
    return originalNow() + elapsed;
  }

  /** Simulate the delay while retaining the actual saved rows and deadline. */
  async function* slowOwnershipRead(subject: string, from?: number, deadline?: number)
  {
    yield* originalRead(subject, from, deadline);
    if (subject === ownershipStream)
      elapsed += slowHistoryMs;
  }

  const clock = vi.spyOn(performance, 'now');
  const read = vi.spyOn(nats.store, 'readStream');
  clock.mockImplementation(currentTime);
  read.mockImplementation(slowOwnershipRead);
  try {
    const result = await mcpAdminInstanceStop(nats.store, binding, run.actorId,
      run.reference, run.command);
    assert.strictEqual(result.status, Outcome.Applied);
    assert.strictEqual(result.reason, StopReason.Admin);
    assert.ok(elapsed > writeWindowMs);
  } finally {
    read.mockRestore();
    clock.mockRestore();
  }
  await assertHistoryLength(run, 2);
}

it('loads slow ownership history before the admin write deadline',
  slowOwnershipHistoryBeforeAdminWrite);
