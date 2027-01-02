/** @file Refuse invalid commands before reading chat history or recording a delivery. */
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { ZodError } from 'zod';

import { systemClock } from '@opencrane/event-store-nats-connection/clock';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { fileCommand } from '@opencrane/files-submission/commands';
import { FileRefusal } from '@opencrane/files/refusals';

// Keep the original wire values independent of the command’s validator.
const uploadRecorded = 'file.uploaded';
const deliveryRecorded = 'file.delivered';
const conversationCreated = 'conversation.created';
const memberJoined = 'member.joined';
const assistantCreated = 'assistant.created';
const personal = 'personal';
const human = 'human';

async function malformedCommand()
{
  const store = {
    clock: systemClock,
    async *readStream()
    {
      await Promise.resolve();
      const rows: StoredEvent[] = [];
      yield* rows;
      throw new Error('Malformed input must be refused before reading');
    },
    async append()
    {
      await Promise.resolve();
      throw new Error('Malformed input must be refused before appending');
    },
  } satisfies Pick<EventStore, 'readStream' | 'append' | 'clock'>;
  const malformed = { conversationId: 'conversation' };
  const command = {
    silo: 'test',
    memberId: 'alice',
    eventId: 'malformed',
    type: uploadRecorded,
    value: malformed,
  } as const;
  try {
    await fileCommand(store, command);
    assert.fail('An incomplete upload must be refused');
  } catch (error) {
    assert.ok(error instanceof FileRefusal);
    assert.equal(error.kind, 'invalid_request');
    assert.equal(error.statusCode, 400);
    assert.ok(error.cause instanceof ZodError);
  }
}

it('refuses malformed command input with typed 400 before reading or appending', malformedCommand);

async function missingUpload()
{
  const conversation: StoredEvent = {
    sequence: 1,
    event: {
      id: 'created', commandId: 'created', silo: 'test', subject: 'conversation-conversation',
      type: conversationCreated,
      data: {
        conversationId: 'conversation',
        createdBy: 'alice',
        assistantId: 'personal',
      },
      correlation: {},
      principal: { kind: human, id: 'alice' }, source: 'test', time: new Date().toISOString(),
    },
  };
  const membership: StoredEvent = {
    sequence: 1,
    event: {
      id: 'joined', commandId: 'joined', silo: 'test', subject: 'member-alice',
      type: memberJoined, data: { memberId: 'alice' },
      correlation: {},
      principal: { kind: human, id: 'alice' }, source: 'test', time: new Date().toISOString(),
    },
  };
  const assistant: StoredEvent = { ...conversation, event: { ...conversation.event,
    type: assistantCreated, subject: 'assistant-personal',
    data: { assistantId: 'personal', ownerId: 'alice', kind: personal },
  } };
  const rowsBySubject = new Map([
    ['assistant-personal', [assistant]],
    ['conversation-conversation', [conversation]],
    ['member-alice', [membership]],
  ]);
  const store = {
    clock: systemClock,
    async *readStream(subject: string)
    {
      await Promise.resolve();
      for (const row of rowsBySubject.get(subject) ?? []) {
        yield row;
      }
    },
    async append(_command: Parameters<EventStore['append']>[0])
    {
      await Promise.resolve();
      throw new Error('Delivery refusal must happen before append');
    },
  } satisfies Pick<EventStore, 'readStream' | 'append' | 'clock'>;

  const value = {
    conversationId: 'conversation',
    fileId: 'missing-file',
    computerId: 'computer',
    sha256: 'a'.repeat(64),
  };
  const command = {
    silo: 'test',
    memberId: 'alice',
    eventId: 'delivery-event',
    type: deliveryRecorded,
    value,
  } as const;
  try {
    await fileCommand(store, command);
    assert.fail('A delivery must name a saved upload');
  } catch (error) {
    assert.ok(error instanceof FileRefusal);
    assert.equal(error.kind, 'delivery_refused');
    assert.equal(error.statusCode, 403);
  }
}

it('returns a typed 403 refusal for delivery without a matching upload', missingUpload);
