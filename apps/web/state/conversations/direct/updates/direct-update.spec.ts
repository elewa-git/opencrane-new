import { expect, it } from 'vitest';
import { chatSubscribeSchema } from '@opencrane/protocol-chat-feed';
import { serverMessageSchema } from '@opencrane/protocol-connection-socket';
import { conversationSubscription, readDirectUpdate } from './direct-update';

const frame = {
  topic: 'conversation', type: 'event', version: 1,
  conversationId: 'draft', position: 11, generation: 2,
};
const row = {
  id: 'message', type: 'message.posted', time: '2026-09-30T10:00:00.000Z',
  position: 11, data: { text: 'Hello' },
};

function checksAccessFirst()
{
  const refusal = { ...frame, type: 'refused', generation: 3 };
  const current = serverMessageSchema.parse(refusal);
  const other = serverMessageSchema.parse({ ...refusal, conversationId: 'another' });
  expect(readDirectUpdate(current, 'draft', 2, 10)).toEqual({ kind: 'access_changed' });
  expect(readDirectUpdate(other, 'draft', 2, 10)).toEqual({ kind: 'ignore' });
  const privateReply = serverMessageSchema.parse({
    version: 1, topic: 'conversation', type: 'private_reply', conversationId: 'draft',
    turnId: 'turn', threadId: 'thread', generation: 3, inputGeneration: 'input',
    data: { text: 'private', turnId: 'turn' },
  });
  expect(readDirectUpdate(privateReply, 'draft', 2, 10)).toEqual({ kind: 'ignore' });
}

it('handles a refusal before a generation change and ignores unrelated or private replies',
  checksAccessFirst);

function preservesReadPosition()
{
  const message = serverMessageSchema.parse({ ...frame, row });
  expect(readDirectUpdate(message, 'draft', 2, 10)).toEqual({ kind: 'append', row });
  expect(readDirectUpdate(message, 'draft', 2, 11)).toEqual({ kind: 'ignore' });
  expect(readDirectUpdate(message, 'draft', 2, 12)).toEqual({ kind: 'ignore' });
  expect(readDirectUpdate(message, 'draft', 2, 9)).toEqual({ kind: 'reload' });
  expect(readDirectUpdate(message, 'draft', 1, 10)).toEqual({ kind: 'reload' });
  const resync = serverMessageSchema.parse({ ...frame, type: 'resync' });
  expect(readDirectUpdate(resync, 'draft', 2, 10)).toEqual({ kind: 'reload' });
  const missing = serverMessageSchema.parse(frame);
  expect(readDirectUpdate(missing, 'draft', 2, 10)).toEqual({ kind: 'ignore' });
}

it('accepts only the next row in this generation and reloads gaps', preservesReadPosition);

function retainsMalformedParticipantRow()
{
  const change = { ...row, type: 'participant.removed', data: { participantId: 17 } };
  const message = serverMessageSchema.parse({ ...frame, row: change });
  const update = readDirectUpdate(message, 'draft', 2, 10);
  expect(update).toEqual({ kind: 'append', row: change });
}

it('keeps a valid row with an unusable participant ID in the transcript',
  retainsMalformedParticipantRow);

function distinguishesOtherFrames()
{
  const membership = serverMessageSchema.parse({
    version: 1, topic: 'members', type: 'refused', generation: 3, position: 12,
  });
  const cleared = serverMessageSchema.parse({
    version: 1, topic: 'conversation', type: 'private_output_cleared', conversationId: 'draft',
    turnId: 'turn', threadId: 'thread', generation: 3, inputGeneration: 'input',
  });
  const stop = serverMessageSchema.parse({ ...frame, type: 'budget_stop', turnId: 'turn' });
  expect(readDirectUpdate(membership, 'draft', 2, 10)).toEqual({ kind: 'ignore' });
  expect(readDirectUpdate(cleared, 'draft', 2, 10)).toEqual({ kind: 'ignore' });
  expect(readDirectUpdate(stop, 'draft', 2, 10)).toEqual({ kind: 'ignore' });
  expect(readDirectUpdate(stop, 'draft', 1, 10)).toEqual({ kind: 'reload' });
}

it('ignores membership refusals and private withdrawals but reloads changed generations',
  distinguishesOtherFrames);

function extractsParticipantIdentity()
{
  for (const type of ['participant.added', 'participant.removed'])
  {
    const change = { ...row, type, data: { participantId: 'me', extra: 'kept' } };
    const message = serverMessageSchema.parse({ ...frame, row: change });
    const update = readDirectUpdate(message, 'draft', 2, 10);
    expect(update).toEqual({
      kind: 'append', row: change, participant: { type, participantId: 'me' },
    });
  }
}

it('keeps participant edits tied to the saved string ID without dropping row content',
  extractsParticipantIdentity);

function buildsSubscriptions()
{
  const fresh = conversationSubscription('draft', 0, 0);
  const resumed = conversationSubscription('draft', 213, 7);
  expect(fresh).toEqual({
    type: 'subscribe', topic: 'conversation', conversationId: 'draft', since: 0, generation: 0,
  });
  expect(resumed).toEqual({ ...fresh, since: 213, generation: 7 });
  expect(chatSubscribeSchema.parse(fresh)).toEqual(fresh);
  expect(chatSubscribeSchema.parse(resumed)).toEqual(resumed);
}

it('keeps the position and generation together for both a new and a resumed subscription',
  buildsSubscriptions);
