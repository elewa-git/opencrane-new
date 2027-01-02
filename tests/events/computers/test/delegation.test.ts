/** @file Check old and current delegation records against independent examples. */
import { assert, it } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';

const delegationStarted = 'delegation.started';
const delegationCompleted = 'delegation.completed';
const turnStarted = 'computer.turn_started';
const turnClosed = 'computer.turn_closed';
const cancelled = 'cancelled';
const rootStopped = 'root_stopped';
const earlierSuccess = 'success';
const system = 'system';
const human = 'human';
const server = 'opencrane-server';
const computer = 'computer';
const nativeTask = 'native_descendant';
const chatTask = 'chat_turn';
const restricted = 'restricted';

const binding = {
  delegationId: 'child', rootId: 'root', rootTurnId: 'root-turn', rootThreadId: 'root-thread',
  assistantId: 'assistant', computerId: 'computer', generation: 1,
  conversationId: 'chat', requesterId: 'alice', payingGroupId: 'sales',
  parentTurnId: 'root-turn', parentThreadId: 'root-thread', turnId: 'child-turn',
  threadId: 'child-thread', spawnItemId: 'spawn', dataClass: 'private',
  scopes: {
    models: ['gpt-6-luna'], tools: [], resources: [], operations: [],
    destinations: [], connectionIds: [], profileIds: [],
  },
};
const started = { ...binding, version: 1, computerAdmission: { eventId: 'admission', position: 1 } };
const completed = {
  version: 1,
  delegationId: 'child',
  outcome: cancelled,
  reason: rootStopped,
  terminalEvidence: { eventId: 'closed', position: 4 },
};

function envelope(type: string, data: EventPayload)
{
  return {
    id: 'event', commandId: 'command', type, data, silo: 'test',
    subject: 'delegation-child', source: server, time: '2026-10-10T10:00:00Z',
    principal: { kind: system, id: server },
  };
}

function acceptsData(type: string, data: EventPayload): boolean
{
  const definition = getEventDefinition(type);
  if (!definition)
    throw new Error('Missing delegation definition');
  const parsed = definition.dataSchema.safeParse(data);
  return parsed.success;
}

function readsModernAndLegacyRecords()
{
  assert.isTrue(acceptsData(delegationStarted, started));
  assert.isTrue(acceptsData(delegationCompleted, completed));
  const legacy = {
    delegationId: 'child', parentComputerId: 'old-parent',
    childComputerId: 'old-child', rootBudgetId: 'old-budget',
  };
  const earlierStart = envelope(delegationStarted, legacy);
  const parsedStart = parseEventByType(earlierStart);
  assert.isTrue(parsedStart.success);

  const legacyOutcome = { delegationId: 'child', outcome: earlierSuccess };
  const earlierEnd = envelope(delegationCompleted, legacyOutcome);
  const parsedEnd = parseEventByType(earlierEnd);
  assert.isTrue(parsedEnd.success);
}
it('reads modern task bindings and exact legacy records', readsModernAndLegacyRecords);

function refusesMixedAndForgedRecords()
{
  const mixed = { ...started, childComputerId: 'foreign-computer' };
  const selfParent = { ...started, parentThreadId: binding.threadId };
  const unsafeGeneration = { ...started, generation: 1.5 };
  const noAdmission = { ...started, computerAdmission: undefined };
  const mixedOutcome = { ...completed, outcome: earlierSuccess };
  for (const data of [mixed, selfParent, unsafeGeneration, noAdmission]) {
    assert.isFalse(acceptsData(delegationStarted, data));
  }
  assert.isFalse(acceptsData(delegationCompleted, mixedOutcome));

  const valid = envelope(delegationStarted, started);
  const wrongSubject = { ...valid, subject: 'delegation-other' };
  const forgedSource = { ...valid, source: computer };
  const forgedPrincipal = { ...valid, principal: { kind: human, id: 'alice' } };
  for (const event of [wrongSubject, forgedSource, forgedPrincipal]) {
    const parsed = parseEventByType(event);
    assert.isFalse(parsed.success);
  }
}
it('refuses mixed formats, self-parent links and forged server records', refusesMixedAndForgedRecords);

function readsNativeComputerRecords()
{
  const native = { ...binding, task: nativeTask, executionMode: restricted };
  assert.isTrue(acceptsData(turnStarted, native));
  const closed = { ...native, status: cancelled };
  assert.isTrue(acceptsData(turnClosed, closed));
  const mixed = { ...native, task: chatTask };
  assert.isFalse(acceptsData(turnStarted, mixed));
  const forged = {
    ...envelope(turnStarted, native), subject: 'computer-assistant', source: computer,
  };
  const parsed = parseEventByType(forged);
  assert.isFalse(parsed.success);
}
it('keeps native computer records separate from chat starts', readsNativeComputerRecords);
