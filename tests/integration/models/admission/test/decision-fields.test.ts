import { damageEventData } from '@opencrane/events-envelope/testing';
import { event } from '@opencrane/nats-broker-fixture';
import { expect, it } from 'vitest';
import { ZodError } from 'zod';
import { changesDecisionActivity } from '@opencrane/models-decisions-activity/activity-changes';
import { queuedMessage, queuedPosition } from '@opencrane/models-decisions-activity/queued-message';
import { decisionChatSummary } from '@opencrane/models-decisions-conversation/summary';

const message = event('7', 'conversation-chat', 'message.posted');
const start = event('start', 'conversation-chat', 'agent.turn_started');
const memory = event('memory', 'conversation-chat', 'agent.memory_context_recorded');

/** Only an exact turn id can move the spending check back to the message position. */
function keepsTheQueuedPosition()
{
  const other = { event: { ...start, id: '7' }, sequence: 3 };
  const posted = { event: message, sequence: 5 };
  const rows = [other, posted];
  const turn = { event: { ...start, data: { turnId: '7' } }, sequence: 8 };
  expect(queuedMessage(rows, turn)).toBe(posted);
  expect(queuedPosition(rows, turn)).toBe(5);
  for (const turnId of [undefined, null, 7, ['7'], 'earlier'])
  {
    const different = { event: { ...start, data: { turnId } }, sequence: 8 };
    expect(queuedMessage(rows, different)).toBeUndefined();
    expect(queuedPosition(rows, different)).toBe(8);
  }
}

it('uses the queued message position only for an exact match', keepsTheQueuedPosition);

/** Changes to the computer itself still stop the decision without inspecting a turn. */
function checksComputerActivity()
{
  for (const type of ['computer.turn_started', 'computer.turn_closed'])
  {
    const change = event('change', 'computer-assistant', type);
    const matching = { ...change, data: { turnId: '7' } };
    const different = { ...change, data: { turnId: 7 } };
    expect(changesDecisionActivity(matching, '7', false)).toBe(true);
    expect(changesDecisionActivity(different, '7', false)).toBe(false);
  }
  const change = { ...start, subject: 'computer-assistant' };
  damageEventData(change, null);
  expect(changesDecisionActivity(change, '7', false)).toBe(true);
}

it('checks the exact computer turn and stops for other computer changes', checksComputerActivity);

/** A pass already issued must not survive a recall that added references to this turn. */
function checksMemoryActivity()
{
  for (const action of ['prepared', 'loaded', null, false, undefined, ['ended']])
  {
    const change = { ...memory, data: { turnId: '7', action } };
    expect(changesDecisionActivity(change, '7', false)).toBe(false);
    expect(changesDecisionActivity(change, '7', false, true)).toBe(true);
  }
  for (const action of ['invalidated', 'ended'])
  {
    const current = { ...memory, data: { turnId: '7', action } };
    const other = { ...memory, data: { turnId: 7, action } };
    expect(changesDecisionActivity(current, '7', false)).toBe(true);
    expect(changesDecisionActivity(other, '7', false, true)).toBe(false);
  }
}

it('distinguishes terminal Memory events from new loads on this turn', checksMemoryActivity);

/** A bad saved reference must remain distinguishable from a message with no plan. */
function retainsOnlyPayerEvidence()
{
  for (const chatGptPlanRef of ['plan', null, false, 7, { unexpected: 'value' }])
  {
    const payer = { conversationId: 'chat', chatGptPlanRef };
    const data = { ...payer, text: 'private question' };
    const summary = decisionChatSummary.empty();
    const row = { event: { ...message, data }, sequence: 5 };
    decisionChatSummary.add(summary, row);
    expect(summary[0]?.event.data).toStrictEqual(payer);
  }
  const summary = decisionChatSummary.empty();
  const data = { conversationId: 'chat', chatGptPlanRef: undefined };
  decisionChatSummary.add(summary, { event: { ...message, data }, sequence: 5 });
  expect(summary[0]?.event.data).toStrictEqual({ conversationId: 'chat' });
}

it('retains malformed payer evidence without retaining chat text', retainsOnlyPayerEvidence);

/** A malformed payload cannot be mistaken for an unrelated turn. */
function rejectsMalformedRecords()
{
  const summary = decisionChatSummary.empty();

  /** Read an invalid Memory change on the path that allows new loads. */
  function readMemory()
  {
    const damaged = { ...memory };
    damageEventData(damaged, null);
    return changesDecisionActivity(damaged, '7', false);
  }

  /** Read a malformed message before changing the retained payer facts. */
  function retainMessage()
  {
    const damaged = { ...message };
    damageEventData(damaged, []);
    decisionChatSummary.add(summary, { event: damaged, sequence: 5 });
  }

  expect(readMemory).toThrow(ZodError);
  expect(retainMessage).toThrow(ZodError);
  expect(summary).toHaveLength(0);
}

it('rejects malformed records before checking individual fields', rejectsMalformedRecords);
