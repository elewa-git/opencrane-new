/** @file Verify the cleanup decisions for human requests and damaged posts in a closed chat. */
import { assert, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { TurnStatus } from '@opencrane/events-conversations-turns/fields';
import { agentTurnFailedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import { natsFixture } from '@opencrane/nats-broker-fixture';

import { cleanClosedConversation } from '../../../src/chat/commands/close-cleanup.ts';

const person = 'human';
const assistant = 'agent';
const service = 'system';
const posted = 'message.posted';
const closed = 'conversation.closed';
const failed = 'agent.turn_failed';
const appended = 'appended';
const cancelled = 'conversation_closed';
const ending = z.object({ type: z.literal(failed), data: agentTurnFailedDataSchema });
type EndStatus = typeof TurnStatus.Completed | typeof TurnStatus.Failed;

function savedRow(sequence: number, type: string, authorKind: string)
{
  const data = { authorKind, earlierField: true };
  const fields = { silo: 'test', subject: 'conversation-chat_1', type, data };
  const event = serverEvent(fields);
  return { event, sequence };
}

function refuseConnection(): never
{
  throw new Error('Cleanup must not wake a computer for a turn that never started');
}

async function checkCleanup(rows: ReturnType<typeof savedRow>[])
{
  const nats = await natsFixture();
  const options = { silo: 'test', store: nats.store };
  const idleAssistant = {
    current: undefined,
    started: new Set<string>(),
    privateStarted: new Set<string>(),
    closed: new Set<string>(),
    lostTurns: new Set<string>(),
    turnComputers: new Map<string, string>(),
    closedStatuses: new Map<string, EndStatus>(),
  };
  const refused = new Set<string>();
  const attempts: string[] = [];

  /** Capture cleanup writes for the historic rows supplied directly to the recovery worker. */
  function recordAttempt(command: AppendCommand): Promise<AppendResult>
  {
    const event = ending.parse(command.event);
    assert.strictEqual(event.data.reason, cancelled);
    attempts.push(event.data.turnId);
    const receipt: AppendResult = { status: appended, sequence: rows.length + attempts.length };
    return Promise.resolve(receipt);
  }

  const append = vi.spyOn(nats.store, 'append');
  append.mockImplementation(recordAttempt);
  try {
    const closedChat = { conversationId: 'chat_1', assistantId: 'assistant_1',
      rows, assistant: idleAssistant };
    const outcome = await cleanClosedConversation(options, closedChat, refused, refuseConnection);
    assert.isFalse(outcome.pending);
    return attempts;
  } finally {
    append.mockRestore();
    await nats.close();
  }
}

async function checkRequests()
{
  const first = savedRow(1, posted, person);
  const reply = savedRow(2, posted, assistant);
  const notice = savedRow(3, posted, service);
  const last = savedRow(4, posted, person);
  const closure = savedRow(5, closed, person);
  const turns = await checkCleanup([first, reply, notice, last, closure]);
  assert.deepEqual(turns, [first.event.id, last.event.id]);
}

async function checkInvalidAuthor()
{
  const invalid = savedRow(1, posted, 'computer');
  const result = checkCleanup([invalid]);
  await expect(result).rejects.toBeInstanceOf(z.ZodError);
}

it('cancels only human posts and keeps their order during cleanup', checkRequests);
it('refuses a damaged post with an invalid author during cleanup', checkInvalidAuthor);
