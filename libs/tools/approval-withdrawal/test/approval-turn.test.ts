/** @file Pin which conversation changes end a turn or make a pending approval stale. */
import { assert, it } from 'vitest';

import { serverEvent } from '@opencrane/event-store-commands/server-event';

import { closesDecisionTurn } from '@opencrane/conversations-turns';
import { invalidatesApproval } from '../src/approval-invalidation.ts';

const completed = 'agent.turn_completed';
const ended = [completed, 'agent.turn_failed', 'agent.turn_stop_requested'];
const replaced = ['conversation.closed', 'message.posted', 'agent.turn_started'];
const progress = ['agent.message_delta', 'agent.message_completed', 'file.uploaded'];
const current = 'current';
const other = 'earlier';

function activity(type: string, turnId: string)
{
  const data = { turnId };
  const fields = { silo: 'test', subject: 'conversation-chat', type, data };
  return serverEvent(fields);
}

function endsMatchingTurn(type: string)
{
  const event = activity(type, current);
  assert.isTrue(closesDecisionTurn(event, current));
  assert.isTrue(invalidatesApproval(event, current));
  assert.isFalse(closesDecisionTurn(event, other));
  assert.isFalse(invalidatesApproval(event, other));
}

function replacesApproval(type: string)
{
  const event = activity(type, other);
  assert.isFalse(closesDecisionTurn(event, current));
  assert.isTrue(invalidatesApproval(event, current));
}

function leavesApprovalOpen(type: string)
{
  const event = activity(type, current);
  assert.isFalse(closesDecisionTurn(event, current));
  assert.isFalse(invalidatesApproval(event, current));
}

function refusesMissingTurn()
{
  const fields = { silo: 'test', subject: 'conversation-chat', type: completed, data: {} };
  const event = serverEvent(fields);
  function readEnd()
  {
    closesDecisionTurn(event, current);
  }
  assert.throws(readEnd);
}

it.each(ended)('ends only the turn named in %s', endsMatchingTurn);
it.each(replaced)('invalidates an approval on %s without ending its turn', replacesApproval);
it.each(progress)('keeps the current approval open on %s', leavesApprovalOpen);
it('rejects an end record with no turn identifier', refusesMissingTurn);
