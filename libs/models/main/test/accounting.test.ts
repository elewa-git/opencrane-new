/** @file Verify spending holds and settlement against the original budget history. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { jetstream } from '@nats-io/jetstream';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { z } from 'zod';

import {
  budgets, readCurrentEffects, readSpendingCalls, readSpendingEffects,
} from '@opencrane/budgets-accounting';
import {
  initialiseBudgetProjection, rebuildBudgetProjection,
} from '@opencrane/budgets-accounting/rebuild';
import type { CurrentEffect, SpendingCall } from '@opencrane/budgets-accounting/types';
import { readBudget } from '@opencrane/budgets-pages';
import { budgetSummary, totals } from '@opencrane/budgets-replay/totals';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { wireSubject } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { data } from '@opencrane/events-envelope/fields';
import { priceTableId } from '@opencrane/models-pricing';
import { createLogger } from '@opencrane/observability';
import { sameBudgetRows, sameRows } from '@opencrane/projections/budgets/compare';
import type { Query } from '@opencrane/projections/db';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { database } from '@opencrane/projections/testing';

import { BudgetActor } from '../src/budgets/actor.ts';
import { readEffect } from '../src/budgets/settlement/reconciliation.ts';

/** Use separate teams and silos to catch missing ownership filters. */
const Account = {
  Silo: 'test',
  Sales: 'sales',
  SalesAssistant: 'sales-assistant',
  Support: 'support',
  SupportAssistant: 'support-assistant',
  OtherSilo: 'foreign',
  Permit: 'permit',
  OtherPermit: 'other-permit',
} as const;

/** Exercise the principal, group and budget scopes supplied by the event writer. */
const Authority = {
  Human: 'human',
  System: 'system',
  Team: 'team',
  Global: 'global',
} as const;

/** Keep the wire examples independent of the production event catalogue. */
const Report = {
  Observed: 'effect.observed',
  Uncertain: 'effect.uncertain',
  Resolved: 'effect.resolved',
} as const;
type Report = typeof Report[keyof typeof Report];

/** Check the final charge separately from the progress of a dispatch. */
const Outcome = {
  Success: 'success',
  MissingUsage: 'missing_usage',
  Unconfirmed: 'outcome_unknown',
  Pending: 'resolution_pending',
  Settled: 'settled',
  Released: 'released',
} as const;

/** Distinguish proof of payment from proof that no request was sent. */
const Proof = {
  Receipt: 'provider_receipt',
  NotSent: 'dispatch_record',
} as const;

/** Exercise both the read-only comparison and replacement of the stored pages. */
const ReplayMode = {
  Verify: 'verify',
  Replace: 'replace',
} as const;
type ReplayMode = typeof ReplayMode[keyof typeof ReplayMode];

/** Check both the saved reports and the current result of each permit. */
const EffectTable = {
  Saved: 'model_budget_effects',
  Current: 'model_current_effects',
} as const;

let nats: Awaited<ReturnType<typeof natsFixture>>;
let postgres: Awaited<ReturnType<typeof database>>;
let actor: BudgetActor;
let runner: ProjectionRunner;
let clock: Date;

/** Let the read expire while PostgreSQL still holds the table lock. */
const blockedReadMs = 150;
/** Stop waiting for a refused query if the database misses the deadline. */
const readWatchdogMs = 3_000;
/** Give every query for one report page the same deadline. */
const pageDeadlineMs = 2_000;
/** Bound the test cases that replay hundreds of entries on a real store. */
const largeReplayMs = 60_000;
const logger = createLogger('accounting-test', { level: 'silent' });
function now()
{
  return clock;
}

function call(payingGroupId: string = Account.Sales, assistantId: string = Account.SalesAssistant)
{
  return { model: 'gpt-6-luna', priceTableId, payingGroupId, assistantId,
    computerId: 'computer', requesterId: 'alice', conversationId: 'conversation',
    turnId: 'turn', threadId: 'thread', contextDigest: '0'.repeat(64) };
}

async function seed(subject: string, type: string, payload: EventPayload, silo: string = Account.Silo)
{
  const saved = envelope(silo, subject, type, payload);
  await nats.seed([saved]);
}

async function initialise()
{
  nats = await natsFixture();
  postgres = await database('pg');
  clock = new Date('2026-10-31T23:59:00.000Z');
  for (const group of [Account.Sales, Account.Support]) {
    await seed(`team-${group}`, 'team.created',
      { teamId: group, name: group, createdBy: 'alice' });
    await seed(`assistant-${group}-assistant`, 'assistant.created',
      { assistantId: `${group}-assistant`, ownerId: group, kind: Authority.Team, payingGroupId: group });
  }
  actor = new BudgetActor(nats.store, Account.Silo, now);
  await actor.start(20_000, 20_000, Account.Sales);
  runner = new ProjectionRunner(postgres.db, nats.reader, logger);
  await initialiseBudgetProjection(postgres.db, nats.reader, logger);
}

async function close()
{
  await postgres?.close();
  await nats?.close();
}
beforeEach(initialise);
afterEach(close);

/** Filter the fixture's call history independently of the paging position. */
type SpendingFilters = { payingGroupId?: string; assistantId?: string; month?: string };

async function allPages(filters: SpendingFilters = {},
  db: Query = postgres.db)
{
  const rows: SpendingCall[] = [];
  let after = 0;
  for (let page = 0; page < 150; page += 1) {
    const result = await readSpendingCalls(db, Account.Silo, { ...filters, after, limit: 2 });
    assert.ok(result.rows.length <= 2);
    rows.push(...result.rows);
    if (result.next === null) {
      return rows;
    }
    assert.ok(result.next > after);
    after = result.next;
  }
  throw new Error('Paging did not finish');
}

function reservationId(row: SpendingCall)
{
  return row.reservationId;
}

async function currentTotals()
{
  const state = await readBudget(postgres.db, Account.Silo, nats.reader);
  return budgetSummary(state, clock);
}

/** Keep the month total and the zero pending amount visible after each delivery. */
async function checkMonthlyCharge(monthCents: number)
{
  const balance = expect(await currentTotals());
  balance.toMatchObject({ monthCents, reservedCents: 0 });
}

async function readsMoneyAfterProjectionStops()
{
  await checkMonthlyCharge(0);
  const normal = await actor.beginCall(call());
  await runner.run(budgets);
  const savedReservation = await readBudget(postgres.db, Account.Silo);
  const reservation = budgetSummary(savedReservation, clock);
  const stored = expect(reservation);
  stored.toMatchObject({
    monthCents: 0,
    reservedCents: 0,
  });
  await checkMonthlyCharge(0);
  const normalReceipt = await settle(normal, 1);
  await checkMonthlyCharge(1);
  await actor.settleRecorded(normal, normalReceipt);
  await checkMonthlyCharge(1);

  const interrupted = await actor.beginCall(call());
  await checkMonthlyCharge(1);
  await actor.effect(interrupted);
  const interruptedEffect = await readEffect(nats.reader, Account.Silo, interrupted);
  assert.equal(interruptedEffect?.state, Outcome.Unconfirmed);
  await checkMonthlyCharge(1);
  const receipt = await settle(interrupted, 1);
  await checkMonthlyCharge(2);
  await actor.settleRecorded(interrupted, receipt);
  await checkMonthlyCharge(2);

  await runner.run(budgets);
  const projected = await readBudget(postgres.db, Account.Silo);
  const snapshot = budgetSummary(projected, clock);
  assert.deepEqual(snapshot, await currentTotals());
  const finalCalls = expect(await allPages());
  finalCalls.toMatchObject([
    { reservationId: normal, heldCents: 0, settledCents: 1 },
    { reservationId: interrupted, heldCents: 0, settledCents: 1 },
  ]);
  await runner.rebuild(budgets);
  await checkMonthlyCharge(2);
}
it('counts charges once and keeps pending usage separate when the budget projection has stopped',
  readsMoneyAfterProjectionStops);

async function pagesMixedCalls()
{
  const sales: string[] = [];
  const shared: string[] = [];
  for (let index = 0; index < 71; index += 1) {
    sales.push(await actor.beginCall(call()));
    shared.push(await actor.beginCall(call(Account.Support, Account.SalesAssistant)));
    await actor.beginCall(call(Account.Support, Account.SupportAssistant));
  }
  const other = new BudgetActor(nats.store, Account.OtherSilo, now);
  await other.start(1000, 1000, Account.Sales);
  await other.beginCall(call());
  await runner.run(budgets);
  const all = await allPages();
  const ids = all.map(reservationId);
  assert.equal(new Set(ids).size, 213);
  assert.equal(all.length, 213);
  for (const row of all) {
    assert.equal(row.silo, Account.Silo);
  }
  const payerRows = await allPages({ payingGroupId: Account.Sales });
  assert.deepEqual(payerRows.map(reservationId), sales);
  const assistantRows = await allPages({ assistantId: Account.SalesAssistant });
  assert.equal(assistantRows.length, 142);
  const filters = { payingGroupId: Account.Support, assistantId: Account.SalesAssistant };
  const combined = await allPages(filters);
  assert.deepEqual(combined.map(reservationId), shared);
  assert.deepEqual(await allPages({ payingGroupId: 'absent' }), []);
  const defaultPage = await readSpendingCalls(postgres.db, Account.Silo);
  assert.equal(defaultPage.rows.length, 20);
  const rebuilt = await rebuildBudgetProjection(postgres.db, nats.reader, logger, { verify: true });
  assert.equal(rebuilt.changed, false);
  assert.deepEqual(await allPages(), all);
  await assert.rejects(readSpendingCalls(postgres.db, Account.Silo, { limit: 51 }), Error);
  await assert.rejects(readSpendingCalls(postgres.db, Account.Silo, { after: -1 }), Error);
}
it('pages real payers and assistants across mixed data without duplicates or foreign rows',
  pagesMixedCalls);

async function boundsReservationProjectionQueries()
{
  const permitId = 'early-evidence';
  await nats.seed([effectEvent(3, permitId)]);
  await runner.run(budgets);
  const modelCall = call(Account.Support, Account.SalesAssistant);
  const payload = { reservationId: permitId, permitId, amountCents: 120,
    payingGroupId: modelCall.payingGroupId, assistantId: modelCall.assistantId, modelCall };
  const reservation = envelope(Account.Silo, 'budget-test', 'budget.reserved', payload,
    'reservation-with-early-evidence', clock);
  await nats.seed([reservation]);
  const position = await nats.store.head();
  let queries = 0;
  async function project(tx: Query)
  {
    async function query<
      Row extends Awaited<ReturnType<Query['query']>>['rows'][number],
      Values extends Parameters<Query['query']>[1],
    >(sql: string, values?: Values)
    {
      queries += 1;
      return tx.query<Row>(sql, values);
    }
    await budgets.apply({ query }, reservation, position);
  }
  await postgres.db.transaction(project);
  const current = await postgres.db.query<{ data: CurrentEffect }>(
    'SELECT data FROM model_current_effects WHERE silo = $1 AND permit_id = $2',
    [Account.Silo, permitId]);
  const permitCharge = expect(current.rows[0]?.data);
  permitCharge.toMatchObject({ permitId, position,
    payingGroupId: Account.Support, assistantId: Account.SalesAssistant, heldCents: 0,
    settledCents: null, amounts: [3, 3], budgetPosition: position,
    effectPosition: position - 1, reservedAt: clock.toISOString() });
  const singleReservation = expect(await allPages());
  singleReservation.toMatchObject([{ reservationId: permitId,
    payingGroupId: Account.Support, assistantId: Account.SalesAssistant, heldCents: 0 }]);
  const summary = await postgres.db.query<{ state: BudgetState }>(
    'SELECT state FROM model_budgets WHERE silo = $1', [Account.Silo]);
  const storedBalance = expect(summary.rows[0]?.state);
  storedBalance.toMatchObject({ reservations: [{ id: permitId,
    amountCents: 120, call: modelCall }] });
  // Keep the new index within the three round trips already needed for a reservation.
  assert.ok(queries <= 3);
}
it('projects a reservation in three queries while retaining earlier effect evidence',
  boundsReservationProjectionQueries);

async function settle(id: string, cents: number)
{
  const evidence = [{ kind: Proof.Receipt, reference: 'receipt',
    digest: '0'.repeat(64), amountCents: cents }];
  const payload = { reservationId: id, permitId: id, settledCents: cents,
    outcome: Outcome.Settled, resolvedBy: 'owner', evidence };
  const original = envelope(Account.Silo, `effect-${id}`, Report.Resolved, payload);
  const saved = { ...original, source: 'opencrane-server',
    principal: { kind: Authority.Human, id: 'owner' } };
  await nats.seed([saved]);
  await actor.settleRecorded(id, saved.id);
  return saved.id;
}

async function keepsOriginalMoney()
{
  const oldCall = await actor.beginCall(call());
  const late = await actor.beginCall(call(Account.Support, Account.SupportAssistant));
  const conflict = await actor.beginCall(call());
  await runner.run(budgets);
  const initial = await allPages();
  clock = new Date('2026-11-01T00:01:00.000Z');
  actor = new BudgetActor(nats.store, Account.Silo, now);
  await actor.start();
  await actor.configure({ scope: Authority.Global, ceilingCents: 20_000, setBy: 'owner',
    defaultPayingGroupId: Account.Support });
  const receipt = await settle(late, 70);
  await settle(conflict, 80);
  await settle(conflict, 180);
  await runner.run(budgets);
  const before = await allPages();
  for (let index = 0; index < before.length; index += 1) {
    assert.equal(before[index]?.position, initial[index]?.position);
  }
  const position = await nats.store.head();
  await actor.settleRecorded(late, receipt);
  assert.equal(await nats.store.head(), position);
  await runner.run(budgets);
  assert.deepEqual(await allPages(), before);
  assert.deepEqual(await allPages({ month: '2026-10' }), before);
  assert.deepEqual(await allPages({ month: '2026-11' }), []);
  const priorCharges = expect(before);
  priorCharges.toMatchObject([
    { reservationId: oldCall, permitId: oldCall, payingGroupId: Account.Sales,
      heldCents: 0, settledCents: null, evidence: 'held', day: '2026-10-31', month: '2026-10' },
    { reservationId: late, payingGroupId: Account.Support, assistantId: Account.SupportAssistant,
      heldCents: 0, settledCents: 70, evidence: Outcome.Settled, month: '2026-10' },
    { reservationId: conflict, heldCents: 0, settledCents: 180, evidence: 'unknown' },
  ]);
  let held = 0;
  let settled = 0;
  for (const row of before) {
    held += row.heldCents;
    settled += row.settledCents ?? 0;
  }
  assert.deepEqual({ held, settled }, { held: 0, settled: 250 });
  const novemberTotals = expect(totals(actor.state, clock));
  novemberTotals.toMatchObject({ reservedCents: held, monthCents: 0 });
  const octoberTotals = expect(totals(actor.state, new Date('2026-10-31')));
  octoberTotals.toMatchObject({ monthCents: settled });
  const actorBefore = structuredClone(actor.state);
  const result = await rebuildBudgetProjection(postgres.db, nats.reader, logger, { verify: true });
  assert.equal(result.changed, false);
  assert.deepEqual(await allPages(), before);
  assert.equal(await nats.store.head(), position);
  assert.deepEqual(actor.state, actorBefore);
}
it('keeps original periods for late and conflicting charges through replay',
  keepsOriginalMoney);

/** Check the reason for refusing a rebuild before inspecting the original rows. */
async function checkReplayDifference()
{
  const comparison = rebuildBudgetProjection(postgres.db, nats.reader, logger, { verify: true });
  await assert.rejects(comparison, { message: /differs/u });
}

async function upgradesInstalledRows()
{
  await actor.beginCall(call());
  await runner.run(budgets);
  const before = await allPages();
  await postgres.db.query('DROP TABLE model_budget_calls');
  await postgres.db.query('UPDATE projection_versions SET version = 2 WHERE name = $1',
    [budgets.name]);
  await assert.rejects(readSpendingCalls(postgres.db, Account.Silo), Error);
  const position = await nats.store.head();
  await initialiseBudgetProjection(postgres.db, nats.reader, logger);
  assert.deepEqual(await allPages(), before);
  assert.equal(await nats.store.head(), position);
  await postgres.db.query('DELETE FROM model_budget_calls');
  await checkReplayDifference();
  await rebuildBudgetProjection(postgres.db, nats.reader, logger);
  assert.deepEqual(await allPages(), before);
}
it('upgrades installed budgets and verifies call rows as well as existing totals', upgradesInstalledRows);

async function removesLegacyHolds()
{
  const permitId = 'pre-upgrade-call';
  await seed('budget-test', 'budget.reserved', {
    permitId, reservationId: permitId, amountCents: 120, modelCall: call(),
    payingGroupId: Account.Sales, assistantId: Account.SalesAssistant,
  });
  await runner.run(budgets);
  await postgres.db.query('UPDATE model_budget_calls SET held_cents = 120');
  await postgres.db.query(`UPDATE model_current_effects
    SET data = jsonb_set(data, '{heldCents}', '120')`);
  await postgres.db.query('UPDATE projection_versions SET version = 6 WHERE name = $1',
    [budgets.name]);
  await assert.rejects(currentPage(), { message: /unavailable/u });
  await initialiseBudgetProjection(postgres.db, nats.reader, logger);
  const legacyCalls = expect(await allPages());
  legacyCalls.toMatchObject([{ permitId, heldCents: 0, settledCents: null }]);
  const legacyCharges = expect((await currentPage()).rows);
  legacyCharges.toMatchObject([{
    permitId, heldCents: 0, settledCents: null, state: Outcome.Unconfirmed,
  }]);
  const legacyEffect = await readEffect(nats.reader, Account.Silo, permitId);
  const result = expect(legacyEffect);
  result.toMatchObject({
    reservedCents: 0, settledCents: null, state: Outcome.Unconfirmed,
  });
}
it('keeps legacy calls visible after clearing projected holds', removesLegacyHolds);

async function refusesMissingLegacyAttribution()
{
  await seed('budget-test', 'budget.reserved',
    { reservationId: 'legacy', permitId: 'legacy', amountCents: 120,
      payingGroupId: Account.Sales, assistantId: Account.SalesAssistant });
  await postgres.db.query('UPDATE projection_versions SET version = 2 WHERE name = $1',
    [budgets.name]);
  await assert.rejects(initialiseBudgetProjection(postgres.db, nats.reader, logger), Error);
  await assert.rejects(readSpendingCalls(postgres.db, Account.Silo), Error);
}
it('keeps incomplete legacy history unavailable rather than inventing call attribution',
  refusesMissingLegacyAttribution);

/** Only positions, page limits, months and identifiers belong in a spending page query. */
const reportParameters = z.array(z.union([z.string(), z.number()]));

/** The PostgreSQL driver returns a separate row for each line of a text plan. */
const planLines = z.array(z.object({ 'QUERY PLAN': z.string() }));

/** Read the plan from the same database connection that will serve the page. */
async function explain(db: Query, sql: string, values: (number | string)[])
{
  const plan = await db.query(`EXPLAIN ${sql}`, values);
  const lines = planLines.parse(plan.rows);
  const text: string[] = [];
  for (const line of lines) {
    text.push(line['QUERY PLAN']);
  }
  return text.join('\n');
}

/** Check that PostgreSQL can serve the next page in index order without filtering rows. */
async function orderedPlan(db: Query, sql: string, values: (number | string)[], limit: number)
{
  assert.equal(values.at(-1), limit);
  const details = await explain(db, sql, values);
  assert.match(details, /Index Cond/u);
  assert.doesNotMatch(details, /Filter:|Sort/u);
  return details;
}

async function boundedReads()
{
  await actor.beginCall(call());
  await runner.run(budgets);
  // Deny access to the old JSON table and retain only the read port.
  await postgres.db.query('ALTER TABLE model_budgets RENAME TO inaccessible_budgets');
  const statements: string[] = [];
  async function query<
    Row extends Awaited<ReturnType<Query['query']>>['rows'][number],
    Values extends Parameters<Query['query']>[1],
  >(sql: string, parameters?: Values, options?: Parameters<Query['query']>[2])
  {
    statements.push(sql);
    assert.ok(options);
    assert.ok(options.deadline > performance.now());
    return postgres.db.query<Row>(sql, parameters, options);
  }
  assert.equal((await allPages({}, { query })).length, 1);
  assert.equal(statements.length, 2);
  const pageQuery = statements[1];
  assert.ok(pageQuery);
  assert.match(pageQuery, /LIMIT/u);
  await postgres.db.query('SET enable_seqscan = off');
  const statement = `SELECT position FROM model_budget_calls
    WHERE silo = $1 AND paying_group_id = $2 AND assistant_id = $3 AND position > $4
    ORDER BY position LIMIT 3`;
  const inputs = [Account.Silo, Account.Sales, Account.SalesAssistant, 0];
  const details = await explain(postgres.db, statement, inputs);
  assert.match(details, /Index/u);
  assert.doesNotMatch(details, /Sort/u);
}
it('reads only bounded indexed rows with a database deadline and no event history', boundedReads);

async function boundsLockedReads()
{
  const held = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  async function lock(tx: Query)
  {
    await tx.query('LOCK TABLE model_budget_calls IN ACCESS EXCLUSIVE MODE');
    ready.resolve();
    await held.promise;
  }
  const locked = postgres.db.transaction(lock);
  await ready.promise;
  try {
    const read = readSpendingCalls(postgres.db, Account.Silo,
      { month: '2026-10' }, performance.now() + blockedReadMs);
    const watchdog = delay(readWatchdogMs, 'read did not expire');
    await assert.rejects(Promise.race([read, watchdog]), { message: /Database read expired/u });
  } finally {
    held.resolve();
    await locked;
  }
  assert.deepEqual(await allPages(), []);
}
it('expires a blocked database read while the lock remains held and recovers afterwards',
  boundsLockedReads);

async function upgradesMonthSelection()
{
  await actor.beginCall(call());
  clock = new Date('2026-11-01T00:00:00.000Z');
  await actor.beginCall(call(Account.Support, Account.SupportAssistant));
  await runner.run(budgets);
  const before = await allPages();
  await postgres.db.query(`DROP INDEX model_budget_calls_month, model_budget_calls_month_payer,
    model_budget_calls_month_assistant, model_budget_calls_month_scopes`);
  await postgres.db.query('UPDATE projection_versions SET version = 3 WHERE name = $1',
    [budgets.name]);
  await assert.rejects(readSpendingCalls(postgres.db, Account.Silo), { message: /unavailable/u });
  const position = await nats.store.head();
  await initialiseBudgetProjection(postgres.db, nats.reader, logger);
  assert.deepEqual(await allPages(), before);
  assert.deepEqual(await allPages({ month: '2026-10' }), [before[0]]);
  assert.deepEqual(await allPages({ month: '2026-11' }), [before[1]]);
  await rebuildBudgetProjection(postgres.db, nats.reader, logger, { verify: true });
  assert.deepEqual(await allPages(), before);
  assert.equal(await nats.store.head(), position);
}
it('upgrades installed call rows for month selection without changing their order',
  upgradesMonthSelection);

async function indexedMonthReads()
{
  await actor.beginCall(call());
  await runner.run(budgets);
  await postgres.db.query('ALTER TABLE model_budgets RENAME TO inaccessible_budgets');
  await postgres.db.query('SET enable_seqscan = off');
  for (const filters of [{}, { payingGroupId: Account.Sales }, { assistantId: Account.SalesAssistant },
    { payingGroupId: Account.Sales, assistantId: Account.SalesAssistant }]) {
    async function query<
      Row extends Awaited<ReturnType<Query['query']>>['rows'][number],
      Values extends Parameters<Query['query']>[1],
    >(sql: string, values?: Values, options?: Parameters<Query['query']>[2])
    {
      assert.ok(options);
      assert.ok(options.deadline > performance.now());
      if (sql.includes('FROM model_budget_calls')) {
        const inputs = reportParameters.parse(values);
        const details = await orderedPlan(postgres.db, sql, inputs, 3);
        assert.match(details, /2026-10/u);
      }
      return postgres.db.query<Row>(sql, values, options);
    }
    assert.equal((await allPages({ ...filters, month: '2026-10' }, { query })).length, 1);
  }
}
it('selects each month and scope combination through an ordered index without scanning other rows',
  indexedMonthReads);

function effectEvent(index: number, permitId: string = Account.Permit, silo: string = Account.Silo)
{
  const observed = { permitId, computerId: 'private-computer', tool: 'private-tool',
    destination: 'private-destination', costCents: index, outcome: Outcome.Success,
    usage: { inputTokens: 100, outputTokens: 10, priceTableId: 'private-tariff' } };
  let type: Report = Report.Observed;
  let payload: EventPayload = observed;
  if (index % 3 === 1) {
    type = Report.Uncertain;
    payload = { permitId, computerId: 'private-computer', reason: Outcome.MissingUsage };
  } else if (index % 3 === 2) {
    type = Report.Resolved;
    payload = { permitId, reservationId: permitId, resolvedBy: 'owner',
      outcome: Outcome.Settled, settledCents: 0, evidence: [{ kind: Proof.Receipt,
        reference: 'private-receipt', digest: '0'.repeat(64), amountCents: 0 }] };
  }
  const saved = envelope(silo, `effect-${permitId}`, type, payload);
  return { ...saved, source: 'opencrane-server',
    principal: { kind: Authority.Human, id: 'owner' } };
}

async function effectPages(permitId?: string)
{
  const rows: Awaited<ReturnType<typeof readSpendingEffects>>['rows'] = [];
  let after = 0;
  while (true) {
    const page = await readSpendingEffects(postgres.db, Account.Silo, { permitId, after, limit: 50 });
    assert.ok(page.rows.length <= 50);
    rows.push(...page.rows);
    if (page.next === null) {
      return rows;
    }
    assert.ok(page.next > after);
    after = page.next;
  }
}

async function pagesSavedEffects(mode: ReplayMode)
{
  const expectedIds: string[] = [];
  const permitIds: string[] = [];
  for (let index = 0; index < 213; index += 1) {
    const permitId = index % 2 === 0 ? Account.Permit : Account.OtherPermit;
    const saved = effectEvent(index, permitId);
    await nats.seed([saved, effectEvent(index, permitId, Account.OtherSilo)]);
    expectedIds.push(saved.id);
    if (permitId === Account.Permit) {
      permitIds.push(saved.id);
    }
  }
  await runner.run(budgets);
  const all = await effectPages();
  function eventId(row: Awaited<ReturnType<typeof effectPages>>[number])
  {
    return row.eventId;
  }
  assert.deepEqual(all.map(eventId), expectedIds);
  const filtered = await effectPages(Account.Permit);
  assert.deepEqual(filtered.map(eventId), permitIds);
  assert.deepEqual(await effectPages('absent'), []);
  const first = await readSpendingEffects(postgres.db, Account.Silo);
  assert.equal(first.rows.length, 20);
  assert.equal(first.next, all[19]?.position);
  assert.equal(first.sequence, await nats.store.head());
  assert.ok(first.generation >= 0);
  const firstChanges = expect(all.slice(0, 3));
  firstChanges.toMatchObject([
    { type: Report.Observed, outcome: Outcome.Success, costCents: 0,
      settledCents: null, resolvedBy: null, changeRef: null },
    { type: Report.Uncertain, outcome: null, costCents: null, settledCents: null },
    { type: Report.Resolved, outcome: Outcome.Settled, costCents: null,
      settledCents: 0, resolvedBy: 'owner' },
  ]);
  assert.doesNotMatch(JSON.stringify(all), /private-/u);
  await assert.rejects(readSpendingEffects(postgres.db, Account.Silo, { limit: 51 }), Error);
  await assert.rejects(readSpendingEffects(postgres.db, Account.Silo, { after: -1 }), Error);
  await verifiesEffectReplay(all, mode);
}
const checkReplay = it.each([ReplayMode.Verify, ReplayMode.Replace] as const);
checkReplay(
  'pages mixed saved effect records without private or foreign data and can %s them',
  pagesSavedEffects, largeReplayMs);

// PostgreSQL keeps column names when packing the whole call row into JSON.
type StoredCall = {
  silo: string;
  reservation_id: string;
  permit_id: string;
  position: number;
  paying_group_id: string | null;
  assistant_id: string | null;
  reserved_at: string;
  held_cents: number;
  settled_cents: number | null;
  evidence: SpendingCall['evidence'];
};

// ROW(oid, relname, relacl) uses positional field names in the grant snapshot.
type SavedGrant = { f1: string; f2: string; f3: string[] | null };
type AccountingStorage = {
  budgets: { silo: string; state: BudgetState }[] | null;
  calls: StoredCall[] | null;
  receipts: { projection: string; event_id: string }[] | null;
  checkpoint: string | null;
  grants: SavedGrant[] | null;
};

async function accountingStorage()
{
  const result = await postgres.db.query<AccountingStorage>(`SELECT
    (SELECT jsonb_agg(row_data ORDER BY silo) FROM model_budgets row_data) AS budgets,
    (SELECT jsonb_agg(row_data ORDER BY silo, reservation_id)
      FROM model_budget_calls row_data) AS calls,
    (SELECT jsonb_agg(row_data ORDER BY event_id) FROM projection_events row_data
      WHERE projection = 'model-budgets') AS receipts,
    (SELECT sequence FROM projection_checkpoints WHERE name = 'model-budgets') AS checkpoint,
    (SELECT jsonb_agg(ROW(oid, relname, relacl) ORDER BY relname) FROM pg_class
      WHERE relname IN ('model_budgets', 'model_budget_calls', 'model_budget_effects',
        'model_current_effects')) AS grants`);
  return result.rows;
}

async function verifiesEffectReplay(all: Awaited<ReturnType<typeof effectPages>>,
  mode: ReplayMode)
{
  await postgres.db.query(`GRANT SELECT ON model_budgets, model_budget_calls,
    model_budget_effects TO PUBLIC`);
  const before = await accountingStorage();
  const actorBefore = structuredClone(actor.state);
  const head = await nats.store.head();
  const page = await readSpendingEffects(postgres.db, Account.Silo);
  if (mode === ReplayMode.Verify) {
    await rebuildBudgetProjection(postgres.db, nats.reader, logger, { verify: true });
    assert.deepEqual(await effectPages(), all);
    assert.deepEqual(await accountingStorage(), before);
  }
  // Corrupt a test-silo record after the 213 foreign-silo records in verification order.
  const last = all.at(-1);
  assert.ok(last);
  await postgres.db.query('UPDATE model_budget_effects SET cost_cents = 999 WHERE event_id = $1',
    [last.eventId]);
  if (mode === ReplayMode.Verify) {
    await checkReplayDifference();
    assert.deepEqual(await accountingStorage(), before);
  } else {
    await rebuildBudgetProjection(postgres.db, nats.reader, logger);
    assert.deepEqual(await effectPages(), all);
    const repaired = await readSpendingEffects(postgres.db, Account.Silo);
    assert.equal(repaired.generation, page.generation + 1);
    await postgres.db.query('TRUNCATE model_budget_effects');
    await postgres.db.query('UPDATE projection_versions SET version = 4 WHERE name = $1',
      [budgets.name]);
    const unavailable = readSpendingEffects(postgres.db, Account.Silo);
    await assert.rejects(unavailable, { message: /unavailable/u });
    await initialiseBudgetProjection(postgres.db, nats.reader, logger);
    assert.deepEqual(await effectPages(), all);
    assert.deepEqual(await accountingStorage(), before);
  }
  assert.equal(await nats.store.head(), head);
  assert.deepEqual(actor.state, actorBefore);
}

async function preservesSeparateEvidence()
{
  const permitId = await actor.beginCall(call());
  clock = new Date('2026-11-01T00:01:00.000Z');
  const resolution = effectEvent(2, permitId);
  const saved = { ...resolution, time: '2026-11-01T01:01:00+01:00' };
  await nats.seed([saved]);
  await runner.run(budgets);
  const resolved = await effectPages(permitId);
  const decisionEvidence = expect(resolved);
  decisionEvidence.toMatchObject([{ eventId: saved.id, time: saved.time,
    type: Report.Resolved, settledCents: 0, changeRef: saved.commandId, resolvedBy: 'owner' }]);
  const calls = await allPages();
  const originalCall = expect(calls);
  originalCall.toMatchObject([{ month: '2026-10', heldCents: 0, settledCents: null }]);
  const first = effectEvent(0, permitId);
  const conflict = effectEvent(3, permitId);
  await nats.seed([first, conflict]);
  await runner.run(budgets);
  const before = await effectPages(permitId);
  assert.equal(before.length, 3);
  const lateReports = expect(before.slice(1));
  lateReports.toMatchObject([{ costCents: 0 }, { costCents: 3 }]);
  // Deliver the same event again without the transport's temporary deduplication key.
  const stream = jetstream(nats.connection);
  await stream.publish(wireSubject(first.subject), JSON.stringify(first));
  await runner.run(budgets);
  assert.deepEqual(await effectPages(permitId), before);
  assert.deepEqual(await allPages(), calls);
  const head = await nats.store.head();
  const actorBefore = structuredClone(actor.state);
  await rebuildBudgetProjection(postgres.db, nats.reader, logger, { verify: true });
  assert.deepEqual(await effectPages(permitId), before);
  assert.deepEqual(await allPages(), calls);
  assert.equal(await nats.store.head(), head);
  assert.deepEqual(actor.state, actorBefore);
}
it('keeps duplicate and conflicting evidence distinct from settlement and the original call month',
  preservesSeparateEvidence);

async function verifiesResolverIdentity()
{
  const valid = effectEvent(2);
  const validData = data(valid);
  const wrongReservation = { ...effectEvent(2), data: {
    ...validData, reservationId: 'another-permit' } };
  const records = [valid, { ...effectEvent(2), source: 'computer' },
    { ...effectEvent(2), principal: { kind: Authority.Human, id: 'another-person' } },
    { ...effectEvent(2), principal: { kind: Authority.System, id: 'owner' } },
    { ...effectEvent(2), subject: 'effect-another-permit' }, wrongReservation];
  await nats.seed(records);
  await runner.run(budgets);
  const rows = await effectPages();
  const confirmed = expect(rows[0]);
  confirmed.toMatchObject({ resolvedBy: 'owner', changeRef: valid.commandId });
  for (const row of rows.slice(1)) {
    const untrusted = expect(row);
    untrusted.toMatchObject({ resolvedBy: null, changeRef: null });
  }
}
it('exposes resolver details only for the matching server, human and permit binding',
  verifiesResolverIdentity);

async function boundedEffectReads()
{
  await nats.seed([effectEvent(0)]);
  await runner.run(budgets);
  await postgres.db.query('ALTER TABLE model_budgets RENAME TO inaccessible_budgets');
  await postgres.db.query('ALTER TABLE model_budget_calls RENAME TO inaccessible_calls');
  async function checkIndexes(tx: Query)
  {
    await tx.query('SET LOCAL enable_seqscan = off');
    for (const permitId of [undefined, Account.Permit]) {
      const deadline = performance.now() + pageDeadlineMs;
      const statements: string[] = [];
      async function query<
        Row extends Awaited<ReturnType<Query['query']>>['rows'][number],
        Values extends Parameters<Query['query']>[1],
      >(sql: string, values?: Values, options?: Parameters<Query['query']>[2])
      {
        statements.push(sql);
        assert.equal(options?.deadline, deadline);
        if (sql.includes('FROM model_budget_effects')) {
          const inputs = reportParameters.parse(values);
          await orderedPlan(tx, sql, inputs, 51);
        }
        return tx.query<Row>(sql, values, options);
      }
      const filters = { permitId, limit: 50 };
      const result = await readSpendingEffects({ query }, Account.Silo, filters, deadline);
      assert.equal(result.rows.length, 1);
      assert.equal(statements.length, 2);
    }
  }
  await postgres.db.transaction(checkIndexes);
}
it('reads effects through bounded ordered indexes without budget JSON, calls or stream scans',
  boundedEffectReads);

async function refusesUnavailableEffects(table: string)
{
  let read: typeof readSpendingEffects | typeof readCurrent = readSpendingEffects;
  function readCurrent(db: Query, silo: string, _input?: Parameters<typeof readSpendingEffects>[2],
    deadline?: number)
  {
    return readCurrentEffects(db, silo, 0, {}, deadline);
  }
  if (table === EffectTable.Current) {
    read = readCurrent;
  }
  const held = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  async function lock(tx: Query)
  {
    await tx.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
    ready.resolve();
    await held.promise;
  }
  const locked = postgres.db.transaction(lock);
  await ready.promise;
  try {
    const pending = read(postgres.db, Account.Silo, {}, performance.now() + blockedReadMs);
    const watchdog = delay(readWatchdogMs, 'read did not expire');
    await assert.rejects(Promise.race([pending, watchdog]), { message: /Database read expired/u });
  } finally {
    held.resolve();
    await locked;
  }
  assert.deepEqual(await effectPages(), []);
  await postgres.db.query('DELETE FROM projection_checkpoints WHERE name = $1', [budgets.name]);
  await assert.rejects(read(postgres.db, Account.Silo), { message: /unavailable/u });
  await runner.initialise(budgets);
  await postgres.db.query(`DROP TABLE ${table}`);
  await assert.rejects(read(postgres.db, Account.Silo), Error);
  const expired = read(postgres.db, Account.Silo, {}, performance.now() - 1);
  await assert.rejects(expired, { message: /Database read expired/u });
}
const checkTable = it.each([EffectTable.Saved, EffectTable.Current]);
checkTable(
  'refuses missing or locked %s within the read deadline', refusesUnavailableEffects);

async function rollsBackFailedReplacement()
{
  await actor.beginCall(call());
  await nats.seed([effectEvent(1)]);
  await runner.run(budgets);
  const before = await accountingStorage();
  const page = await readSpendingEffects(postgres.db, Account.Silo);
  await actor.beginCall(call());
  await nats.seed([effectEvent(3)]);
  await postgres.db.query(`ALTER TABLE model_budget_effects
    ADD CONSTRAINT refuse_new_observation CHECK (cost_cents IS NULL)`);
  const actorBefore = structuredClone(actor.state);
  const head = await nats.store.head();
  await assert.rejects(rebuildBudgetProjection(postgres.db, nats.reader, logger), Error);
  assert.deepEqual(await accountingStorage(), before);
  assert.deepEqual(await readSpendingEffects(postgres.db, Account.Silo), page);
  await postgres.db.query('ALTER TABLE model_budget_effects DROP CONSTRAINT refuse_new_observation');
  await rebuildBudgetProjection(postgres.db, nats.reader, logger);
  const rebuilt = await readSpendingEffects(postgres.db, Account.Silo);
  assert.equal(rebuilt.rows.length, 2);
  assert.equal(rebuilt.sequence, head);
  assert.equal((await allPages()).length, 2);
  assert.equal(await nats.store.head(), head);
  assert.deepEqual(actor.state, actorBefore);
}
it('rolls back rows, receipts and checkpoint together when replacement fails',
  rollsBackFailedReplacement);

async function currentPage()
{
  const sequence = await nats.store.head();
  return readCurrentEffects(postgres.db, Account.Silo, sequence);
}

async function matchesCurrentEffectRules()
{
  const oldCall = await actor.beginCall(call());
  const released = await actor.beginCall(call(Account.Support, Account.SupportAssistant));
  const late = await actor.beginCall(call());
  const disputed = await actor.beginCall(call());
  await runner.run(budgets);
  const initial = await currentPage();
  clock = new Date('2026-11-01T00:01:00.000Z');
  const original = effectEvent(2, released);
  const resolution = { ...original, data: { ...data(original), outcome: Outcome.Released,
    evidence: [{ kind: Proof.NotSent, reference: 'private-unsent',
      digest: '0'.repeat(64), notDispatched: true }] } };
  await nats.seed([resolution, effectEvent(1, oldCall)]);
  await runner.run(budgets);
  const pending = (await currentPage()).rows[1];
  const detail = await readEffect(nats.store, Account.Silo, released);
  assert.ok(detail);
  const pendingDetail = expect(pending);
  pendingDetail.toMatchObject({ state: detail.state, effectPosition: detail.sequence });
  const pendingCharge = expect(pending);
  pendingCharge.toMatchObject({ state: Outcome.Pending, heldCents: 0, settledCents: null });
  await actor.settleRecorded(released, resolution.id);
  await settle(late, 70);
  const first = effectEvent(0, disputed);
  const conflicting = effectEvent(3, disputed);
  await nats.seed([first, conflicting]);
  await settle(disputed, 3);
  await runner.run(budgets);
  const result = await currentPage();
  const allCharges = expect(result.rows);
  allCharges.toMatchObject([
    { permitId: oldCall, payingGroupId: Account.Sales, assistantId: Account.SalesAssistant,
      state: Outcome.Unconfirmed, heldCents: 0, settledCents: null },
    { permitId: released, payingGroupId: Account.Support, assistantId: Account.SupportAssistant,
      state: Outcome.Released, heldCents: 0, settledCents: 0 },
    { permitId: late, state: Outcome.Settled, heldCents: 0, settledCents: 70 },
    { permitId: disputed, state: Outcome.Unconfirmed, conflict: true,
      heldCents: 0, settledCents: 3 },
  ]);
  for (let index = 0; index < result.rows.length; index += 1) {
    const row = result.rows[index];
    const originalRow = initial.rows[index];
    assert.ok(row);
    assert.ok(originalRow);
    const detail = await readEffect(nats.store, Account.Silo, row.permitId);
    assert.ok(detail);
    const chargeDetail = expect(row);
    chargeDetail.toMatchObject({ state: detail.state, conflict: detail.conflict,
      settledCents: detail.settledCents, effectPosition: detail.sequence });
    assert.equal(row.position, originalRow.position);
    assert.equal(row.reservedAt, '2026-10-31T23:59:00.000Z');
    assert.ok(row.budgetPosition >= row.position);
  }
  assert.doesNotMatch(JSON.stringify(result), /private-/u);
  const stream = jetstream(nats.connection);
  await stream.publish(wireSubject(first.subject), JSON.stringify(first));
  await runner.run(budgets);
  assert.deepEqual((await currentPage()).rows, result.rows);
  await nats.seed([effectEvent(1, late)]);
  await runner.run(budgets);
  const updated = await currentPage();
  assert.deepEqual(updated.rows[0], result.rows[0]);
  assert.deepEqual(updated.rows[1], result.rows[1]);
  assert.deepEqual(updated.rows[3], result.rows[3]);
  const newEvidence = expect(updated.rows[2]);
  newEvidence.toMatchObject({ ...result.rows[2],
    effectPosition: await nats.store.head() });
}
it('matches current effect rules while keeping original attribution without holding funds',
  matchesCurrentEffectRules);

async function currentPages()
{
  const rows: Awaited<ReturnType<typeof readCurrentEffects>>['rows'] = [];
  const sequence = await nats.store.head();
  let after = 0;
  while (true) {
    const page = await readCurrentEffects(postgres.db, Account.Silo, sequence, { after, limit: 50 });
    assert.ok(page.rows.length <= 50);
    rows.push(...page.rows);
    if (page.next === null) {
      return rows;
    }
    assert.ok(page.next > after);
    after = page.next;
  }
}

async function pagesAndRebuildsCurrentEffects()
{
  const expected: string[] = [];
  for (let index = 0; index < 205; index += 1) {
    const digits = String(index);
    const permitId = `permit-${digits.padStart(3, '0')}`;
    expected.push(permitId);
    const payload = { reservationId: permitId, permitId, amountCents: 120,
      payingGroupId: Account.Sales, assistantId: Account.SalesAssistant, modelCall: call() };
    await seed('budget-test', 'budget.reserved', payload);
    if (index < 2) {
      await seed('budget-foreign', 'budget.reserved', payload, Account.OtherSilo);
    }
  }
  await runner.run(budgets);
  const rows = await currentPages();
  function permitId(row: Awaited<ReturnType<typeof currentPages>>[number])
  {
    return row.permitId;
  }
  assert.deepEqual(rows.map(permitId), expected);
  for (const row of rows) {
    assert.equal(row.silo, Account.Silo);
  }
  const first = await currentPage();
  assert.equal(first.rows.length, 20);
  const lastInPage = rows[19];
  assert.ok(lastInPage);
  assert.equal(first.next, lastInPage.position);
  assert.equal(first.sequence, await nats.store.head());
  await postgres.db.query('GRANT SELECT ON model_current_effects TO PUBLIC');
  const before = await accountingStorage();
  const head = await nats.store.head();
  const actorBefore = structuredClone(actor.state);
  await rebuildBudgetProjection(postgres.db, nats.reader, logger, { verify: true });
  assert.deepEqual(await currentPages(), rows);
  assert.deepEqual(await accountingStorage(), before);
  await postgres.db.query(`UPDATE model_current_effects
    SET data = jsonb_set(data, '{heldCents}', '999') WHERE silo = 'test' AND permit_id = $1`,
  [expected.at(-1)]);
  await checkReplayDifference();
  await rebuildBudgetProjection(postgres.db, nats.reader, logger);
  assert.deepEqual(await currentPages(), rows);
  assert.equal((await currentPage()).generation, first.generation + 1);
  assert.deepEqual(await accountingStorage(), before);
  await postgres.db.query('DROP TABLE model_current_effects');
  await postgres.db.query('UPDATE projection_versions SET version = 5 WHERE name = $1',
    [budgets.name]);
  await assert.rejects(currentPage(), { message: /unavailable/u });
  await initialiseBudgetProjection(postgres.db, nats.reader, logger);
  assert.deepEqual(await currentPages(), rows);
  assert.equal(await nats.store.head(), head);
  assert.deepEqual(actor.state, actorBefore);
}
it('pages current effects and repairs corruption after 200 rows, then upgrades installed data',
  pagesAndRebuildsCurrentEffects, largeReplayMs);

async function boundsCurrentReads()
{
  await actor.beginCall(call());
  await runner.run(budgets);
  const sequence = await nats.store.head();
  await postgres.db.query('ALTER TABLE model_budgets RENAME TO inaccessible_budgets');
  await postgres.db.query('ALTER TABLE model_budget_effects RENAME TO inaccessible_effects');
  await postgres.db.query('ALTER TABLE model_budget_calls RENAME TO inaccessible_calls');
  async function checkIndex(tx: Query)
  {
    await tx.query('SET LOCAL enable_seqscan = off');
    const deadline = performance.now() + pageDeadlineMs;
    async function query<
      Row extends Awaited<ReturnType<Query['query']>>['rows'][number],
      Values extends Parameters<Query['query']>[1],
    >(sql: string, values?: Values, options?: Parameters<Query['query']>[2])
    {
      assert.equal(options?.deadline, deadline);
      if (sql.includes('FROM model_current_effects')) {
        assert.doesNotMatch(sql, /SELECT \*/u);
        const inputs = reportParameters.parse(values);
        await orderedPlan(tx, sql, inputs, 51);
      }
      return tx.query<Row>(sql, values, options);
    }
    const page = await readCurrentEffects({ query }, Account.Silo, sequence, { limit: 50 }, deadline);
    assert.equal(page.rows.length, 1);
  }
  await postgres.db.transaction(checkIndex);
  const behind = readCurrentEffects(postgres.db, Account.Silo, sequence + 1);
  await assert.rejects(behind, { message: /unavailable/u });
  for (const limit of [0, 51, 1.5]) {
    await assert.rejects(readCurrentEffects(postgres.db, Account.Silo, sequence, { limit }), Error);
  }
  for (const table of ['projection_checkpoints', 'projection_generations', 'projection_versions']) {
    await postgres.db.query(`ALTER TABLE ${table} RENAME TO hidden_metadata`);
    await assert.rejects(currentPage(), Error);
    await postgres.db.query(`ALTER TABLE hidden_metadata RENAME TO ${table}`);
  }
  let changed = false;
  async function replacingQuery<
    Row extends Awaited<ReturnType<Query['query']>>['rows'][number],
    Values extends Parameters<Query['query']>[1],
  >(sql: string, values?: Values, options?: Parameters<Query['query']>[2])
  {
    const result = await postgres.db.query<Row>(sql, values, options);
    if (!changed && sql.includes('FROM model_current_effects')) {
      changed = true;
      await postgres.db.query('UPDATE projection_generations SET generation = generation + 1');
    }
    return result;
  }
  const replaced = readCurrentEffects({ query: replacingQuery }, Account.Silo, sequence);
  await assert.rejects(replaced, { message: /unavailable/u });
}
it('bounds current pages without history and refuses lagging or replaced indexes', boundsCurrentReads);

async function currentReplayRollback()
{
  const permitId = await actor.beginCall(call());
  await nats.seed([effectEvent(1, permitId)]);
  await runner.run(budgets);
  const before = await accountingStorage();
  const page = await currentPage();
  const saved = await effectPages();
  await actor.beginCall(call());
  await nats.seed([effectEvent(0, permitId)]);
  const actorBefore = structuredClone(actor.state);
  await postgres.db.query(`ALTER TABLE model_current_effects
    ADD CONSTRAINT refuse_new_call CHECK (permit_id = '${permitId}')`);
  const head = await nats.store.head();
  await assert.rejects(rebuildBudgetProjection(postgres.db, nats.reader, logger), Error);
  assert.deepEqual(await accountingStorage(), before);
  assert.deepEqual(await readCurrentEffects(postgres.db, Account.Silo, page.sequence), page);
  assert.deepEqual(await effectPages(), saved);
  assert.deepEqual(actor.state, actorBefore);
  await postgres.db.query('ALTER TABLE model_current_effects DROP CONSTRAINT refuse_new_call');
  await rebuildBudgetProjection(postgres.db, nats.reader, logger);
  assert.equal((await currentPage()).rows.length, 2);
  assert.equal(await nats.store.head(), head);
}
it('rolls back every accounting table and its receipts if current-effect replacement fails',
  currentReplayRollback);

/** Compare the same indexed charge after independently creating the two table layouts. */
async function checkIndexedReplay(db: Query)
{
  await db.query(`CREATE TEMP TABLE proof_calls (
    silo TEXT, reservation_id TEXT, reserved_at TEXT, held_cents BIGINT, settled_cents BIGINT
  ) ON COMMIT DROP`);
  await db.query(`CREATE TEMP TABLE proof_calls_replay (
    settled_cents BIGINT, reserved_at TEXT, reservation_id TEXT, held_cents BIGINT, silo TEXT
  ) ON COMMIT DROP`);
  await db.query(`INSERT INTO proof_calls VALUES
    ('test', 'first', '2026-10-31T23:59:00.000Z', 250, NULL),
    ('test', 'second', '2026-11-01T00:00:00.000Z', 0, 0)`);
  await db.query(`INSERT INTO proof_calls_replay VALUES
    (0, '2026-11-01T00:00:00.000Z', 'second', 0, 'test'),
    (NULL, '2026-10-31T23:59:00.000Z', 'first', 250, 'test')`);

  const equal = await sameRows(db, 'proof_calls', 'reservation_id');
  assert.equal(equal, true);
  await db.query("UPDATE proof_calls_replay SET settled_cents = 0 WHERE reservation_id = 'first'");
  const zero = await sameRows(db, 'proof_calls', 'reservation_id');
  assert.equal(zero, false);
  await db.query(`UPDATE proof_calls_replay SET settled_cents = NULL,
    reserved_at = '2026-10-31T23:59:00.001Z' WHERE reservation_id = 'first'`);
  const dateChanged = await sameRows(db, 'proof_calls', 'reservation_id');
  assert.equal(dateChanged, false);
  await db.query(`UPDATE proof_calls_replay SET reserved_at = '2026-10-31T23:59:00.000Z',
    held_cents = 251 WHERE reservation_id = 'first'`);
  const amountChanged = await sameRows(db, 'proof_calls', 'reservation_id');
  assert.equal(amountChanged, false);
}

/** Hold the temporary tables on one connection until every comparison finishes. */
async function indexedReplay()
{
  await postgres.db.transaction(checkIndexedReplay);
}

it('compares replayed call fields by name including null, UTC time and cents', indexedReplay);

/** Hide the fixture's normal tables only for the transaction that compares these saved balances. */
async function checkBudgetReplay(db: Query)
{
  await db.query('CREATE TEMP TABLE model_budgets (silo TEXT, state JSONB) ON COMMIT DROP');
  await db.query('CREATE TEMP TABLE model_budgets_replay (state JSONB, silo TEXT) ON COMMIT DROP');
  await db.query(`INSERT INTO model_budgets VALUES
    ('test', '{"limitCents":101,"charges":[0,7],"heldCents":null}')`);
  await db.query(`INSERT INTO model_budgets_replay VALUES
    ('{"heldCents":null,"charges":[0,7],"limitCents":101}', 'test')`);
  const equal = await sameBudgetRows(db);
  assert.equal(equal, true);
  await db.query(`UPDATE model_budgets_replay
    SET state = '{"heldCents":null,"charges":[0,7],"limitCents":102}'`);
  const changed = await sameBudgetRows(db);
  assert.equal(changed, false);
  await db.query(`UPDATE model_budgets_replay
    SET state = '{"heldCents":null,"charges":[7,0],"limitCents":101}'`);
  const reordered = await sameBudgetRows(db);
  assert.equal(reordered, false);
}

/** Discard both balance examples after checking their field values and array order. */
async function budgetReplay()
{
  await postgres.db.transaction(checkBudgetReplay);
}

it('compares replayed budget fields by name and retains array order', budgetReplay);
