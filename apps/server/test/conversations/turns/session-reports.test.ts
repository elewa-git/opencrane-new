/** @file Check that a human chat produces the permanent refusal understood by Server. */
import { assert, it } from 'vitest';
import { z } from 'zod';

import { agentSessionData } from '@opencrane/conversations-turns/agent-session';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';

const actor = 'member_1';
const fields = { conversationId: 'chat_1', createdBy: actor };
const participants = [actor, 'member_2'];
const modes = {
  Assistant: 'agent_session',
  Direct: 'direct',
  Group: 'group',
} as const;

function checkLegacySession()
{
  const earlier = { ...fields, assistantId: 'assistant_1' };
  const result = agentSessionData(earlier);
  assert.deepEqual(result, { ...earlier, mode: modes.Assistant });
}

function directSession()
{
  const direct = { ...fields, mode: modes.Direct, participantIds: participants };
  return agentSessionData(direct);
}

function groupSession()
{
  const group = { ...fields, mode: modes.Group, participantIds: participants };
  return agentSessionData(group);
}

function checkPermanentRefusal()
{
  const message = 'Human conversation';
  for (const check of [directSession, groupSession]) {
    assert.throws(check, ReportRejected, message);
  }
}

function damagedSession()
{
  return agentSessionData(fields);
}

function checkDamagedSession()
{
  assert.throws(damagedSession, z.ZodError);
}

it('recognises a saved assistant session from before the mode was recorded', checkLegacySession);
it('uses the same permanent refusal class for direct and group chats', checkPermanentRefusal);
it('distinguishes missing creation fields from a chat between people', checkDamagedSession);
