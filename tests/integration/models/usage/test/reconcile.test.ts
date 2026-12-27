/** @file Verify settlement and manual resolution when usage arrives late or disagrees. */
import { rejects } from 'node:assert/strict';
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { afterEach, assert, beforeEach, expect, it, vi } from 'vitest';
import { localUsageReporter } from '@opencrane/budgets-settlement/usage';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { readBudget } from '@opencrane/budgets-pages';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { GatewayUsageReporter } from '@opencrane/models-gateway-runtime/types';
import { ingestUsage } from '@opencrane/models-gateway-runtime';
import { gatewayUsage } from '@opencrane/models-gateway-runtime/gateway-log';
import { BudgetActor } from '@opencrane/budgets-actor';
import { resolveEffect, readEffect } from '@opencrane/budgets-reconciliation';
import { totals } from '@opencrane/budgets-replay/totals';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let actor: BudgetActor;
let clock = new Date('2026-09-30T23:59:59.999Z');
beforeEach(async () => {
  nats = await natsFixture();
  clock = new Date('2026-09-30T23:59:59.999Z');
  actor = new BudgetActor(nats.store, 'test', () => clock);
  await actor.start(20000, 20000, 'group');
});
afterEach(async () => { await nats.close(); });
async function beginCall() {
  return actor.beginCall({ model: 'gpt-6-astra', priceTableId, computerId: 'computer', assistantId: 'assistant',
    requesterId: 'alice', conversationId: 'private-conversation', turnId: 'turn', threadId: 'thread',
    payingGroupId: 'group', contextDigest: '0'.repeat(64) });
}
async function collect(id: string) {
  for (const row of await history(nats.store, `effect-${id}`, 'test')) {
    if (isObservation(row))
      await actor.settleRecorded(id, row.event.id);
  }
}
it('records conflicting late usage and counts the larger reported amount once', async () => {
  const id = await beginCall();
  await actor.effect(id, { inputTokens: 100_000, outputTokens: 100_000 }); await collect(id);
  clock = new Date('2026-10-01T00:00:00Z');
  await actor.effect(id, { inputTokens: 100_000, outputTokens: 200_000 }); await collect(id);
  await actor.effect(id, { inputTokens: 100_000, outputTokens: 100_000 }); await collect(id);
  expect(totals(actor.state, new Date('2026-09-30T23:59:59Z'))).toMatchObject({ monthCents: 1045, reservedCents: 0 });
  expect(totals(actor.state, clock)).toMatchObject({ monthCents: 0, reservedCents: 0 });
});

// Keep these wire examples independent of the production settlement code.
const replayExample = {
  Owner: 'owner',
  BudgetStream: 'budget-test',
  Observed: 'effect.observed',
  Resolved: 'effect.resolved',
  Uncertain: 'outcome_unknown',
  Pending: 'resolution_pending',
  Released: 'released',
  Error: 'error',
  Denied: 'dispatch_denied',
  MissingUsage: 'missing_usage',
  TransportFailure: 'transport_failure',
  Dispatch: 'dispatch_record',
  Evidence: 'provider_receipt',
  Settled: 'settled',
  Accepted: 'appended',
  Conflict: 'conflict',
} as const;

/** Preserve a single authorised resolution when two administrators attempt to settle a hold. */
async function checksResolutionReplay()
{
  const { budgets } = await import('@opencrane/budgets-accounting');
  const { databases } = await import('@opencrane/authz-fixture');
  const { ProjectionRunner } = await import('@opencrane/projections/runner');
  const { pgDb } = await import('@opencrane/projections-database/postgres');
  const { createLogger } = await import('@opencrane/observability');
  const silo = 'test';
  const administrators = ['owner', 'admin'];
  for (const memberId of administrators)
  {
    const member = {
      memberId, email: `${memberId}@example.test`, displayName: memberId, role: memberId,
    };
    const event = envelope(silo, `member-${memberId}`, 'member.joined', member);
    const command = { expectedSequence: 0, event };
    await nats.store.append(command);
  }
  const id = await beginCall();
  await actor.effect(id);
  const status = await readEffect(nats.store, silo, id);
  assert.isOk(status);
  const amountCents = 600;
  const receipt = {
    kind: replayExample.Evidence, reference: 'receipt-1', digest: 'a'.repeat(64), amountCents,
  };
  const input = {
    commandId: 'resolution', expectedSequence: status.sequence, outcome: replayExample.Settled,
    settledCents: amountCents, evidence: [receipt],
  };

  /** Submit both commands against the same revision before waiting for either result. */
  function resolveFor(memberId: string)
  {
    return resolveEffect(nats.store, silo, id, memberId, input);
  }

  const requests = administrators.map(resolveFor);
  const results = await Promise.all(requests);
  const outcomes: string[] = [];
  for (const result of results)
    outcomes.push(result.status);
  outcomes.sort();
  const expected = [replayExample.Accepted, replayExample.Conflict];
  assert.deepStrictEqual(outcomes, expected);
  const records = await history(nats.store, `effect-${id}`, silo);
  const resolution = records.at(-1);
  assert.isDefined(resolution);

  /** Keep the recovered writer on the original billing date. */
  function currentTime()
  {
    return clock;
  }

  actor = new BudgetActor(nats.store, silo, currentTime);
  await actor.start();
  await actor.settleRecorded(id, resolution.event.id);
  await actor.settleRecorded(id, resolution.event.id);
  const storage = await databases();
  const db = pgDb(storage.queue);
  try
  {
    const logger = createLogger('test', { level: 'silent' });
    const runner = new ProjectionRunner(db, nats.store, logger);
    await runner.initialise(budgets);
    await runner.run(budgets);
    await runner.rebuild(budgets);
    const state = await readBudget(db, silo);
    const spending = totals(state, clock);
    assert.strictEqual(spending.monthCents, amountCents);
    const saved = await readEffect(nats.store, silo, id);
    assert.strictEqual(saved?.state, replayExample.Settled);
  }
  finally
  {
    await storage.close();
  }
}

it('records one evidence-backed resolution across competing operators, restart and projection replay',
  checksResolutionReplay);

async function resolvesMissingUsageWithReceipt() {
  await nats.seed([envelope('test', 'member-owner', 'member.joined', {
    memberId: 'owner', email: 'owner@example.test', displayName: 'Owner', role: replayExample.Owner,
  })]);
  const permitId = await beginCall();
  await actor.releaseUndispatched(permitId);
  await actor.uncertain(permitId, 'transport_failure');
  const status = await readEffect(nats.store, 'test', permitId);
  expect(status).toMatchObject({
    state: replayExample.Uncertain, conflict: false, settledCents: null, reservedCents: 0,
  });
  const command = {
    commandId: 'receipt-after-transport-failure', expectedSequence: status!.sequence,
    outcome: replayExample.Settled, settledCents: 12,
    evidence: [{ kind: replayExample.Evidence, reference: 'receipt-1',
      digest: 'a'.repeat(64), amountCents: 12 }],
  };
  const result = await resolveEffect(nats.store, 'test', permitId, 'owner', command);
  expect(result.status).toBe('appended');
  expect(await readEffect(nats.store, 'test', permitId)).toMatchObject({
    state: replayExample.Pending, settledCents: null, reservedCents: 0,
  });
  expect(totals(actor.state, clock).monthCents).toBe(0);
  const resolution = (await history(nats.store, `effect-${permitId}`, 'test')).at(-1)!.event;
  await actor.settleRecorded(permitId, resolution.id);
  await actor.settleRecorded(permitId, resolution.id);
  expect(await readEffect(nats.store, 'test', permitId)).toMatchObject({
    state: replayExample.Settled, conflict: false, settledCents: 12, reservedCents: 0,
  });
  expect(totals(actor.state, clock).monthCents).toBe(12);
}
it('accepts one receipt when a previously unsent call becomes uncertain',
  resolvesMissingUsageWithReceipt);

function checkCollectedUsage()
{
  const balance = totals(actor.state, clock);
  assert.strictEqual(balance.monthCents, 570);
  assert.strictEqual(balance.reservedCents, 0);
}

async function collectsAfterComputerLoss()
{
  const id = await beginCall();
  const lost = { assistantId: 'assistant', computerId: 'computer' };
  const event = envelope('test', 'computer-assistant', 'computer.lost', lost);
  const append = await nats.store.append({ event, expectedSequence: 0 });
  assert.strictEqual(append.status, 'appended');
  await actor.computerLostRecorded(event.subject, event.id);

  const pending = await readEffect(nats.store, 'test', id);
  assert.strictEqual(pending?.state, 'outcome_unknown');
  assert.deepEqual(pending?.reasons, ['computer_lost']);
  await actor.effect(id, { inputTokens: 100_000, outputTokens: 100_000 });
  await collect(id);
  checkCollectedUsage();
}
it('collects late usage after the computer is lost',
  collectsAfterComputerLoss);

function isObservation(row: StoredEvent)
{
  return row.event.type === replayExample.Observed;
}

async function usesReservationTime(timestamp: string)
{
  const directory = await mkdtemp(`${tmpdir()}/usage-vectors-`);
  try
  {
    const id = await beginCall();
    clock = new Date('2026-10-01T00:00:00Z');
    const header = `${timestamp} reservation="${id}" http.status=200`;
    const counts = 'inputTokens=100000 outputTokens=100000 cachedInputTokens=50000 cacheWriteTokens=25000';
    const usage = gatewayUsage(`${header} ${counts}`);
    const repeated = JSON.stringify(usage);
    const path = `${directory}/usage.jsonl`;
    await writeFile(path, `${repeated}\n${repeated}\n`);
    const usageReporter = localUsageReporter(actor);
    await ingestUsage(usageReporter, path);
    await collect(id);
    const previousMonth = new Date('2026-09-30T23:59:59Z');
    const previous = totals(actor.state, previousMonth);
    assert.strictEqual(previous.monthCents, 534);
    assert.strictEqual(previous.reservedCents, 0);
    assert.strictEqual(totals(actor.state, clock).monthCents, 0);
    const rows = await history(nats.store, `effect-${id}`, 'test');
    const observations = rows.filter(isObservation);
    assert.lengthOf(observations, 1);
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}
it.each(['2026-10-01T00:00:00.1Z', 'not-a-timestamp'])(
  'attributes native gateway usage to the reservation, ignoring log time %s', usesReservationTime);

/** Save a provider report completed at shutdown once, including after a reader restart. */
async function settlesFinalReport()
{
  const directory = await mkdtemp(`${tmpdir()}/final-usage-`);
  try
  {
    const path = `${directory}/usage.jsonl`;
    const cursor = { offset: 0 };
    const usageReporter = localUsageReporter(actor);
    await ingestUsage(usageReporter, path, cursor, true);
    const id = await beginCall();
    const report = JSON.stringify({ id, inputTokens: 100_000, outputTokens: 100_000 });
    await writeFile(path, report);
    await ingestUsage(usageReporter, path, cursor);
    assert.strictEqual(cursor.offset, 0);

    await appendFile(path, '\n');
    await ingestUsage(usageReporter, path, cursor, true);
    await collect(id);
    const charged = totals(actor.state, clock);
    assert.isAbove(charged.monthCents, 0);
    assert.strictEqual(charged.reservedCents, 0);

    const replay = { offset: 0 };
    await ingestUsage(usageReporter, path, replay, true);
    await collect(id);
    assert.strictEqual(totals(actor.state, clock).monthCents, charged.monthCents);
    const rows = await history(nats.store, `effect-${id}`, 'test');
    const observations = rows.filter(isObservation);
    assert.lengthOf(observations, 1);

    await writeFile(path, '');
    await rejects(ingestUsage(usageReporter, path, cursor, true), /truncated/u);
    await rm(path);
    await rejects(ingestUsage(usageReporter, path, cursor, true), /ENOENT/u);
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}
it('settles a final provider report once and refuses a lost file', settlesFinalReport);

/** Keep the failed line and its successors pending without resending a saved usage report. */
async function resumesFailedUsage()
{
  const directory = await mkdtemp(`${tmpdir()}/failed-usage-`);
  const path = `${directory}/usage.jsonl`;
  const writer = localUsageReporter(actor);
  const effects = vi.spyOn(actor, 'effect');
  const uncertain = vi.spyOn(actor, 'uncertain');
  try
  {
    assert.hasAllKeys(writer, ['silo', 'store', 'reportUsage']);
    assert.strictEqual(writer.silo, actor.silo);
    assert.strictEqual(writer.store, actor.store);
    const first = { id: await beginCall(), inputTokens: 5, outputTokens: 2 };
    const interrupted = { id: await beginCall(), uncertainReason: replayExample.TransportFailure };
    const last = { id: await beginCall(), inputTokens: 7, outputTokens: 3 };
    const start = JSON.stringify(first) + '\n';
    const rest = JSON.stringify(interrupted) + '\n' + JSON.stringify(last) + '\n';
    const file = start + rest;
    await writeFile(path, file);
    const cursor = { offset: 0 };
    const failure = new Error('Uncertainty could not be recorded');
    uncertain.mockRejectedValueOnce(failure);
    await rejects(ingestUsage(writer, path, cursor), failure);
    assert.strictEqual(cursor.offset, Buffer.byteLength(start));
    assert.lengthOf(effects.mock.calls, 1);
    assert.strictEqual(effects.mock.calls[0]?.[0], first.id);
    assert.lengthOf(uncertain.mock.calls, 1);

    await ingestUsage(writer, path, cursor, true);
    assert.strictEqual(cursor.offset, Buffer.byteLength(file));
    assert.lengthOf(effects.mock.calls, 2);
    assert.strictEqual(effects.mock.calls[1]?.[0], last.id);
    const expected = [interrupted.id, interrupted.uncertainReason];
    assert.deepEqual(uncertain.mock.calls, [expected, expected]);
    const savedReports = effects.mock.invocationCallOrder;
    const retries = uncertain.mock.invocationCallOrder;
    assert.isBelow(savedReports[0]!, retries[0]!);
    assert.isBelow(retries[1]!, savedReports[1]!);
  }
  finally
  {
    effects.mockRestore();
    uncertain.mockRestore();
    await rm(directory, { recursive: true, force: true });
  }
}

it('resumes at the failed line and processes later usage in order', resumesFailedUsage);

async function holdsInvalidEvidence(fields: string, reason: string)
{
  const directory = await mkdtemp(`${tmpdir()}/missing-usage-`);
  try
  {
    const id = await beginCall();
    const usage = gatewayUsage(`bad-time reservation="${id}" ${fields}`);
    const path = `${directory}/usage.jsonl`;
    await writeFile(path, `${JSON.stringify(usage)}\n`);
    const usageReporter = localUsageReporter(actor);
    await ingestUsage(usageReporter, path);
    const effect = await readEffect(nats.store, 'test', id);
    assert.isDefined(effect);
    assert.strictEqual(effect.state, replayExample.Uncertain);
    assert.deepEqual(effect.reasons, [reason]);
    const spending = totals(actor.state, clock);
    assert.strictEqual(spending.monthCents, 0);
    assert.strictEqual(spending.reservedCents, 0);
    const afterExpiryMs = 181_000;
    clock = new Date(clock.getTime() + afterExpiryMs);
    await actor.expire();
    const rows = await history(nats.store, `effect-${id}`, 'test');
    const types = rows.map(eventType);
    assert.deepEqual(types, ['effect.uncertain']);
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}
it.each([
  ['http.status=200', 'missing_usage'],
  ['http.status=502 error="upstream connection closed"', 'transport_failure'],
  ['http.status=504', 'transport_failure'],
  ['http.status=200 inputTokens=1.5 outputTokens=2', 'missing_usage'],
  ['http.status=200 inputTokens=9007199254740992 outputTokens=2', 'missing_usage'],
  ['http.status=200 inputTokens=1 outputTokens=2 cachedInputTokens=oops', 'missing_usage'],
])('holds incomplete or invalid gateway evidence %s', holdsInvalidEvidence);

function currentTime()
{
  return clock;
}

async function continuesAfterMissingPrice()
{
  const invalid = await beginCall();
  const valid = await beginCall();
  await actor.effect(invalid, { inputTokens: 1, outputTokens: 1, cachedInputTokens: 2 });
  const invalidCall = await readEffect(nats.store, 'test', invalid);
  assert.strictEqual(invalidCall?.state, 'outcome_unknown');
  await actor.effect(valid, { inputTokens: 100_000, outputTokens: 100_000 });
  await collect(valid);

  const missingTariffId = 'unknown-tariff';
  const reservation = {
    reservationId: missingTariffId,
    permitId: missingTariffId,
    amountCents: 1000,
    payingGroupId: 'group',
    assistantId: 'assistant',
    modelCall: { ...actor.state.reservations[0]!.call, priceTableId: 'missing-table' },
  };
  const event = envelope('test', replayExample.BudgetStream, 'budget.reserved', reservation);
  const expectedSequence = await nats.store.head(replayExample.BudgetStream);
  await nats.store.append({ event, expectedSequence });
  actor = new BudgetActor(nats.store, 'test', currentTime);
  await actor.start();
  await actor.effect(missingTariffId, { inputTokens: 100_000, outputTokens: 100_000 });
  const missingPrice = await readEffect(nats.store, 'test', missingTariffId);
  assert.deepEqual(missingPrice?.reasons, ['unknown_tariff']);
  assert.strictEqual(missingPrice?.state, 'outcome_unknown');
  checkCollectedUsage();
}
it('flags unpriceable usage and continues collecting other calls',
  continuesAfterMissingPrice);

function isResolution(row: StoredEvent)
{
  return row.event.type === replayExample.Resolved;
}

function receipt(amountCents: number)
{
  return { kind: replayExample.Evidence, reference: 'receipt', digest: 'a'.repeat(64), amountCents };
}

async function flagsPendingConflict()
{
  const owner = { memberId: 'owner', email: 'owner@example.test', displayName: 'Owner', role: replayExample.Owner };
  const event = envelope('test', 'member-owner', 'member.joined', owner);
  await nats.store.append({ expectedSequence: 0, event });
  const id = await beginCall();
  await actor.effect(id);
  const effect = await readEffect(nats.store, 'test', id);
  assert.isDefined(effect);
  const input = {
    commandId: 'resolve-before-final',
    expectedSequence: effect.sequence,
    outcome: replayExample.Settled,
    settledCents: 400,
    evidence: [receipt(400)],
  };
  const result = await resolveEffect(nats.store, 'test', id, 'owner', input);
  assert.strictEqual(result.status, 'appended');
  await actor.effect(id, { inputTokens: 100_000, outputTokens: 100_000 });
  await collect(id);
  checkCollectedUsage();
  const events = await history(nats.store, `effect-${id}`, 'test');
  const resolved = events.find(isResolution);
  assert.isDefined(resolved);
  await actor.settleRecorded(id, resolved.event.id);
  checkCollectedUsage();
}
it('flags conflicting usage before a pending manual resolution is settled',
  flagsPendingConflict);

function eventType(row: StoredEvent)
{
  return row.event.type;
}

async function rejectsInvalidResolution()
{
  for (const [memberId, role] of [['owner', 'owner'], ['person', 'member']] as const)
  {
    const member = { memberId, email: `${memberId}@example.test`, displayName: memberId, role };
    const event = envelope('test', `member-${memberId}`, 'member.joined', member);
    await nats.store.append({ expectedSequence: 0, event });
  }
  const id = await beginCall();
  await actor.effect(id);
  const effect = await readEffect(nats.store, 'test', id);
  assert.isDefined(effect);
  const input = {
    commandId: 'resolve-refused',
    expectedSequence: effect.sequence,
    outcome: replayExample.Settled,
    settledCents: 400,
    evidence: [receipt(500)],
  };
  const held = await resolveEffect(nats.store, 'test', id, 'owner', input);
  assert.strictEqual(held.status, 'held');
  await rejects(resolveEffect(nats.store, 'test', id, 'person', input), /Access changed/u);
  for (const settledCents of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1])
  {
    const invalid = { ...input, settledCents };
    await rejects(resolveEffect(nats.store, 'test', id, 'owner', invalid));
  }
  const missing = { ...input, evidence: [] };
  await rejects(resolveEffect(nats.store, 'test', id, 'owner', missing));
  const stale = { ...input, expectedSequence: 0 };
  const conflict = await resolveEffect(nats.store, 'test', id, 'owner', stale);
  assert.strictEqual(conflict.status, 'conflict');
  const release = { ...input, outcome: replayExample.Released, settledCents: 0 };
  const refused = await resolveEffect(nats.store, 'test', id, 'owner', release);
  assert.strictEqual(refused.status, 'held');
  const rows = await history(nats.store, `effect-${id}`, 'test');
  assert.deepEqual(rows.map(eventType), ['effect.uncertain']);
  assert.strictEqual(totals(actor.state, clock).reservedCents, 0);
}
it('refuses insufficient, conflicting, stale and non-admin resolution without charging the budget',
  rejectsInvalidResolution);

async function readsResolutionHistoryBeforeAccessCheck() {
  const owner = envelope('test', 'member-owner', 'member.joined', {
    memberId: 'owner', role: replayExample.Owner, email: 'owner@example.test', displayName: 'Owner',
  });
  await nats.seed([owner]);
  const permitId = await beginCall();
  await actor.effect(permitId);
  const current = await readEffect(nats.store, 'test', permitId);
  const input = {
    commandId: 'history-before-access', expectedSequence: current!.sequence,
    outcome: replayExample.Released, settledCents: 0,
    evidence: [{ kind: replayExample.Dispatch, reference: 'dispatch-check',
      digest: 'a'.repeat(64), notDispatched: true }],
  };
  const head = nats.store.head.bind(nats.store);
  const read = nats.store.readStream.bind(nats.store);
  const started = performance.now();
  let accessStarted = false;
  async function watchedHead(...args: Parameters<typeof head>) {
    accessStarted = true;
    return head(...args);
  }
  async function* watchedRead(...args: Parameters<typeof read>) {
    if (args[0] === replayExample.BudgetStream) {
      expect(accessStarted).toBe(false);
      expect(args[2]).toBeGreaterThanOrEqual(started + 10_000);
    }
    yield* read(...args);
  }
  nats.store.head = watchedHead;
  nats.store.readStream = watchedRead;
  expect(await resolveEffect(nats.store, 'test', permitId, 'owner', input))
    .toMatchObject({ status: replayExample.Accepted });
  expect(accessStarted).toBe(true);
}
it('reads an unresolved call with its own history limit before starting the resolution access check',
  readsResolutionHistoryBeforeAccessCheck);

const authorityChange = { Removal: 'removal', Expiry: 'expiry', Race: 'race' } as const;
const changes = Object.values(authorityChange);
async function keepsFinalResolutionChecks(change: typeof changes[number])
{
  await nats.seed([envelope('test', 'member-owner', 'member.joined', {
    memberId: 'owner', role: replayExample.Owner, email: 'owner@example.test', displayName: 'Owner',
  })]);
  const permitId = await beginCall();
  await actor.effect(permitId);
  const current = await readEffect(nats.store, 'test', permitId);
  const input = {
    commandId: 'final-check', expectedSequence: current!.sequence,
    outcome: replayExample.Released, settledCents: 0,
    evidence: [{ kind: replayExample.Dispatch, reference: 'dispatch-check',
      digest: 'a'.repeat(64), notDispatched: true }],
  };
  const realNow = performance.now.bind(performance);
  let offset = 0;
  function now() {
    return realNow() + offset;
  }
  const clock = vi.spyOn(performance, 'now').mockImplementation(now);
  let checks = 0;
  async function fresh() {
    checks++;
    if (checks !== 2) return;
    if (change === authorityChange.Removal) {
      await nats.seed([envelope('test', 'member-owner', 'member.removed', {
        memberId: 'owner', removedBy: 'admin',
      })]);
    } else if (change === authorityChange.Expiry) {
      offset += 2001;
    } else {
      await nats.seed([envelope('test', `effect-${permitId}`, 'effect.uncertain', {
        permitId, computerId: 'computer', reason: replayExample.MissingUsage,
      })]);
    }
  }
  try {
    const result = resolveEffect(nats.store, 'test', permitId, 'owner', input, fresh);
    if (change === authorityChange.Removal) {
      await expect(result).rejects.toThrow('Authority changed');
    } else if (change === authorityChange.Expiry) {
      await expect(result).rejects.toThrow('Authority snapshot expired');
    } else {
      expect(await result).toEqual({ status: replayExample.Conflict });
    }
    const rows = await history(nats.store, `effect-${permitId}`, 'test');
    expect(rows.filter(isResolution)).toHaveLength(0);
    expect(totals(actor.state, new Date('2026-09-30T23:59:59.999Z')))
      .toMatchObject({ reservedCents: 0 });
  } finally {
    clock.mockRestore();
  }
}
it.each(changes)(
  'keeps the final resolution access check and conditional append strong (%s)',
  keepsFinalResolutionChecks);

/** Keep denial evidence local and stop at the first report the remote writer did not acknowledge. */
async function sendsOnlyProviderReports()
{
  const directory = await mkdtemp(tmpdir() + '/remote-usage-');
  const reportUsage = vi.fn<GatewayUsageReporter['reportUsage']>();
  const writer = { silo: actor.silo, store: actor.store, reportUsage };
  try
  {
    const path = directory + '/usage.jsonl';
    const denial = {
      id: await beginCall(), outcome: replayExample.Error, reason: replayExample.Denied,
    };
    const measured = { id: await beginCall(), inputTokens: 4, outputTokens: 1, cachedInputTokens: 2 };
    const failed = { id: await beginCall(), outcome: replayExample.Error };
    const pending = { id: await beginCall(), uncertainReason: replayExample.MissingUsage };
    const saved = JSON.stringify(denial) + '\n' + JSON.stringify(measured) + '\n';
    const rest = JSON.stringify(failed) + '\n' + JSON.stringify(pending) + '\n';
    await writeFile(path, saved + rest);
    const cursor = { offset: 0 };
    const error = new Error('Writer disconnected');
    reportUsage.mockResolvedValueOnce();
    reportUsage.mockRejectedValueOnce(error);
    await rejects(ingestUsage(writer, path, cursor), error);
    assert.equal(cursor.offset, Buffer.byteLength(saved));
    assert.deepEqual(reportUsage.mock.calls, [[measured], [failed]]);
    const subject = 'gateway-' + denial.id;
    const position = await actor.store.head(subject);
    const record = await actor.store.readEvent(position);
    assert.equal(record.event.type, 'gateway.observation_recorded');
    reportUsage.mockResolvedValue();
    await ingestUsage(writer, path, cursor, true);
    assert.equal(cursor.offset, Buffer.byteLength(saved + rest));
    assert.deepEqual(reportUsage.mock.calls, [[measured], [failed], [failed], [pending]]);

    // Replay the same bytes locally. Retry from the same unsuccessful provider line.
    const local = localUsageReporter(actor);
    assert.hasAllKeys(local, ['silo', 'store', 'reportUsage']);
    const measuredReport = local.reportUsage;
    const delivery = vi.spyOn(local, 'reportUsage');
    delivery.mockImplementationOnce(measuredReport);
    delivery.mockRejectedValueOnce(error);
    const retry = { offset: 0 };
    await rejects(ingestUsage(local, path, retry), error);
    assert.equal(retry.offset, Buffer.byteLength(saved));
    assert.deepEqual(delivery.mock.calls, [[measured], [failed]]);
    await ingestUsage(local, path, retry, true);
    assert.equal(retry.offset, cursor.offset);
    assert.deepEqual(delivery.mock.calls, reportUsage.mock.calls);
    assert.equal(await actor.store.head(subject), position);
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}

it('reports provider usage and keeps ordinary denials local', sendsOnlyProviderReports);
