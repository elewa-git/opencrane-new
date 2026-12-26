/** @file Rebuild nested tasks and their spending from saved events alone. */
import { assert, expect, it } from 'vitest';
import type { z } from 'zod';
import { delegationStartedDataSchema } from '@opencrane/events-computers/delegation';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import { natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { budgets } from '../src/budgets/accounting/accounting.ts';
import { readBudget } from '@opencrane/budgets-pages';
import { totals } from '@opencrane/budgets-replay/totals';
import { delegations } from '@opencrane/projections/delegations';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { Query } from '@opencrane/projections/db';
import { database } from '@opencrane/projections/testing';

type SavedTask = {
  silo: string;
  delegation_id: string;
  root_id: string | null;
  parent_delegation_id: string | null;
  start: z.core.util.JSONType;
  start_event_id: string;
  start_position: string;
  outcome: z.core.util.JSONType;
  outcome_event_id: string | null;
  outcome_position: string | null;
};

type SavedTurn = {
  silo: string;
  assistant_id: string;
  generation: string;
  root_id: string;
  delegation_id: string;
  turn_id: string;
  start: z.core.util.JSONType;
  start_event_id: string;
  start_position: string;
  status: string | null;
  close_event_id: string | null;
  close_position: string | null;
};

type Append = (
  type: string,
  subject: string,
  data: EventPayload,
) => Promise<{ eventId: string; position: number }>;

const delegationStarted = 'delegation.started';
const delegationCompleted = 'delegation.completed';
const turnStarted = 'computer.turn_started';
const turnClosed = 'computer.turn_closed';
const budgetReserved = 'budget.reserved';
const budgetSettled = 'budget.settled';
const computerStream = 'computer-assistant';
const childStream = 'delegation-child';
const budgetStream = 'budget-test';
const system = 'system';
const server = 'opencrane-server';
const appended = 'appended';
const nativeTask = 'native_descendant';
const cancelled = 'cancelled';
const completed = 'completed';
const rootStopped = 'root_stopped';
const settledCents = 240;
const heldCents = 110;

function modernStart()
{
  const definition = getEventDefinition(delegationStarted);
  const start = delegationStartedDataSchema.parse(definition?.example);
  if (!('version' in start))
    throw new Error('Missing modern example');
  return start;
}

function nativeRequest(start: ReturnType<typeof modernStart>)
{
  const { version: _version, computerAdmission: _admission, ...binding } = start;
  return { ...binding, task: nativeTask };
}

async function recordDelegations(append: Append)
{
  const child = {
    ...modernStart(),
    delegationId: 'child', turnId: 'child-turn',
    threadId: 'child-thread', parentDelegationId: undefined,
  };
  const native = nativeRequest(child);
  const admission = await append(turnStarted, computerStream, native);
  const start = { ...child, computerAdmission: admission };
  await append(delegationStarted, childStream, start);

  const grandchild = {
    ...start, delegationId: 'grandchild', turnId: 'grandchild-turn',
    threadId: 'grandchild-thread', parentDelegationId: 'child', parentTurnId: 'child-turn',
    parentThreadId: 'child-thread',
  };
  const grandchildNative = nativeRequest(grandchild);
  const grandchildAdmission = await append(turnStarted, computerStream, grandchildNative);
  const grandchildStart = { ...grandchild, computerAdmission: grandchildAdmission };
  await append(delegationStarted, 'delegation-grandchild', grandchildStart);

  const closed = { ...native, status: cancelled };
  const terminalEvidence = await append(turnClosed, computerStream, closed);
  const outcome = {
    version: 1, delegationId: 'child', outcome: cancelled, reason: rootStopped, terminalEvidence,
  };
  await append(delegationCompleted, childStream, outcome);
  const laterOutcome = { ...outcome, outcome: completed };
  await append(delegationCompleted, childStream, laterOutcome);
  const legacy = {
    delegationId: 'legacy', parentComputerId: 'old-parent',
    childComputerId: 'old-child', rootBudgetId: 'old-budget',
  };
  await append(delegationStarted, 'delegation-legacy', legacy);
  return { outcome, legacy };
}

async function recordSpending(append: Append)
{
  const modelCall = {
    model: 'gpt-6-luna', priceTableId: 'tariff',
    computerId: 'computer', assistantId: 'assistant', requesterId: 'alice',
    conversationId: 'chat', turnId: 'root-turn', threadId: 'root-thread',
    contextDigest: 'a'.repeat(64),
  };
  const reservations = [['settled', settledCents], ['held', heldCents]] as const;
  for (const [reservationId, amountCents] of reservations) {
    const reservation = {
      reservationId, permitId: reservationId, amountCents,
      payingGroupId: 'sales', assistantId: 'assistant', modelCall,
    };
    await append(budgetReserved, budgetStream, reservation);
  }
  const settlement = { reservationId: 'settled', permitId: 'settled', settledCents };
  await append(budgetSettled, budgetStream, settlement);
}

async function rows(db: Query)
{
  const tasks = await db.query<SavedTask>('SELECT * FROM delegations ORDER BY delegation_id');
  const turns = await db.query<SavedTurn>('SELECT * FROM computer_delegations ORDER BY turn_id');
  return { tasks: tasks.rows, turns: turns.rows };
}

function checkTasks(
  original: Awaited<ReturnType<typeof rows>>,
  expected: Awaited<ReturnType<typeof recordDelegations>>,
)
{
  assert.lengthOf(original.tasks, 3);
  const child = expect(original.tasks[0]);
  child.toMatchObject({
    root_id: 'root', parent_delegation_id: null,
    outcome: expected.outcome, start_position: '2', outcome_position: '6',
  });
  const grandchild = expect(original.tasks[1]);
  grandchild.toMatchObject({ root_id: 'root', parent_delegation_id: 'child' });
  const legacy = expect(original.tasks[2]);
  legacy.toMatchObject({ root_id: null, start: expected.legacy });

  assert.lengthOf(original.turns, 2);
  const closed = expect(original.turns[0]);
  closed.toMatchObject({ root_id: 'root', status: cancelled });
  const open = expect(original.turns[1]);
  open.toMatchObject({ root_id: 'root', status: null });
}

async function rebuildsTasksWithoutEffects()
{
  const nats = await natsFixture();
  const storage = await database('pg');
  let position = 0;
  const sequences = new Map<string, number>();
  async function append(type: string, subject: string, data: EventPayload)
  {
    position++;
    const event = {
      id: `event-${position}`, commandId: `command-${position}`, type, subject,
      data, silo: 'test', source: server, time: '2026-10-10T10:00:00Z',
      principal: { kind: system, id: server },
    };
    const parsed = parseEventByType(event);
    if (!parsed.success)
      throw new Error('Invalid delegation fixture');
    const command = { event: parsed.event, expectedSequence: sequences.get(subject) ?? 0 };
    const result = await nats.store.append(command);
    assert.strictEqual(result.status, appended);
    if (result.status === appended)
      sequences.set(subject, result.sequence);
    return { eventId: event.id, position };
  }

  try {
    const expected = await recordDelegations(append);
    await recordSpending(append);
    const logger = createLogger('delegations-test', { level: 'silent' });
    const runner = new ProjectionRunner(storage.db, nats.reader, logger);
    await runner.initialise(delegations);
    await runner.initialise(budgets);
    await runner.run(delegations);
    await runner.run(budgets);

    const originalBudget = await readBudget(storage.db, 'test');
    const originalTotals = totals(originalBudget, new Date('2026-10-10'));
    const spending = expect(originalTotals);
    spending.toMatchObject({ todayCents: settledCents, monthCents: settledCents, reservedCents: 0 });
    const original = await rows(storage.db);
    checkTasks(original, expected);

    await runner.rebuild(delegations);
    await runner.rebuild(budgets);
    await runner.run(delegations);
    const rebuiltTasks = expect(await rows(storage.db));
    rebuiltTasks.toEqual(original);
    const rebuiltBudget = expect(await readBudget(storage.db, 'test'));
    rebuiltBudget.toEqual(originalBudget);
    assert.strictEqual(await nats.reader.head(), position);
  } finally {
    await storage.close();
    await nats.close();
  }
}
it('rebuilds hierarchy and frozen outcomes without spawning or granting legacy authority',
  rebuildsTasksWithoutEffects);
