import { expect, it } from 'vitest';
import { z } from 'zod';
import { socketInbox } from '../../support/sockets/socket-inbox.ts';

function sequenceNumber(sequence: string): number {
  return Number(sequence);
}

function keepsCheckedMessages() {
  const sequence = z.string().regex(/^\d+$/).transform(sequenceNumber);
  const message = z.object({ sequence }).catchall(z.json());
  const inbox = socketInbox(message);
  inbox.receive(Buffer.from('{"sequence":"3","unexpected":"canary"}'));
  const position: number = inbox.frames[0]!.sequence;
  expect(position).toBe(3);
  expect(inbox.frames).toEqual([{ sequence: 3, unexpected: 'canary' }]);
}

it('retains the validator output including extra fields needed for disclosure checks',
  keepsCheckedMessages);

function rejectsInvalidMessages() {
  const inbox = socketInbox(z.object({ sequence: z.number() }));
  function wrongType() {
    inbox.receive(Buffer.from('{"sequence":"3"}'));
  }
  function malformed() {
    inbox.receive(Buffer.from('{"sequence":'));
  }
  expect(wrongType).toThrow(z.ZodError);
  expect(malformed).toThrow(SyntaxError);
  expect(inbox.frames).toEqual([]);
}

it('rejects a malformed or invalid message before recording it', rejectsInvalidMessages);
