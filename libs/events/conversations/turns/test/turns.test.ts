/** @file Check the saved turn fields that Server replays when a Computer reconnects. */
import { assert, it } from 'vitest';
import { TurnStatus } from '../src/fields.ts';
import {
  agentOutputLostDataSchema,
  agentPrivateExitedDataSchema,
  agentTurnCompletedDataSchema,
  agentTurnFailedDataSchema,
  agentTurnStartedDataSchema,
} from '../src/lifecycle.ts';
import {
  agentMessageCompletedDataSchema,
  agentReasoningSummarisedDataSchema,
} from '../src/messages.ts';
import { agentTurnStopRequestedDataSchema } from '../src/turn-stop.ts';

const turn = { conversationId: 'chat_1', turnId: 'turn_1' };

/** Pin each value independently so a renamed status cannot change saved records. */
function checkTurnStatuses()
{
  assert.strictEqual(TurnStatus.Started, 'started');
  assert.strictEqual(TurnStatus.Completed, 'completed');
  assert.strictEqual(TurnStatus.Failed, 'failed');
}

it('keeps the turn status used by admission and recovery', checkTurnStatuses);

/** Earlier starts have no execution choices. A newer start can restrict the turn. */
function checkStart()
{
  const start = { ...turn, assistantId: 'agent_1' };
  assert.deepEqual(agentTurnStartedDataSchema.parse(start), start);
  const expectedModes = ['restricted', 'memory_free'] as const;
  const shared = 'shared_only';
  for (const executionMode of expectedModes) {
    const limited = { ...start, executionMode, sharingClass: shared } as const;
    assert.deepEqual(agentTurnStartedDataSchema.parse(limited), limited);
  }
  const unexpected = 'public';
  const invalid = { ...start, sharingClass: unexpected };
  const parsed = agentTurnStartedDataSchema.safeParse(invalid);
  assert.isFalse(parsed.success);
}

/** Keep private process reports and success records free of message text. */
function checkOutcome()
{
  const outcomes = [
    agentOutputLostDataSchema, agentPrivateExitedDataSchema, agentTurnCompletedDataSchema,
  ];
  const withText = { ...turn, utterance: 'private' };
  for (const outcome of outcomes) {
    assert.deepEqual(outcome.parse(turn), turn);
    const parsed = outcome.safeParse(withText);
    assert.isFalse(parsed.success);
  }
  const refusal = 'model_error';
  const completed = 'turn_completed';
  const failed = { ...turn, reason: refusal, nativeTermination: completed } as const;
  assert.deepEqual(agentTurnFailedDataSchema.parse(failed), failed);
}

/** Only messages need a message id and a content type. */
function checkMessages()
{
  const summary = { ...turn, utterance: 'Finished the report.' };
  assert.deepEqual(agentReasoningSummarisedDataSchema.parse(summary), summary);
  const formats = ['text', 'markdown'] as const;
  for (const contentType of formats) {
    const message = { ...summary, messageId: 'message_1', contentType };
    assert.deepEqual(agentMessageCompletedDataSchema.parse(message), message);
  }
  const parsed = agentMessageCompletedDataSchema.safeParse(summary);
  assert.isFalse(parsed.success);
}

/** Keep member requests and budget stops distinct even when both refer to one turn. */
function checkStop()
{
  const member = { ...turn, requestedBy: 'member_1' };
  const budgetExample = 'budget';
  const budget = { ...turn, reason: budgetExample, stopId: 'stop_1' } as const;
  assert.deepEqual(agentTurnStopRequestedDataSchema.parse(member), member);
  assert.deepEqual(agentTurnStopRequestedDataSchema.parse(budget), budget);
  const mixed = { ...member, ...budget };
  for (const request of [turn, mixed]) {
    const parsed = agentTurnStopRequestedDataSchema.safeParse(request);
    assert.isFalse(parsed.success);
  }
}

it('reads turn starts with and without execution choices', checkStart);
it('checks the precise fields on a turn outcome', checkOutcome);
it('distinguishes a reply from a reasoning summary', checkMessages);
it('requires a single source for a stop request', checkStop);
