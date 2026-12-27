import { assert, it } from 'vitest';
import { privateOutputClearedSchema, privateReplySchema } from '../src/chat.ts';
import { serverMessageSchema } from '../src/messages.ts';

const frame = {
  version: 1, topic: 'conversation', type: 'private_output_cleared',
  conversationId: 'chat', turnId: 'turn', threadId: 'thread', generation: 1,
  inputGeneration: 'input',
};

function strictIdentity()
{
  assert.deepEqual(privateOutputClearedSchema.parse(frame), frame);
  const extraFields = ['data', 'text', 'position', 'requesterId', 'token'];
  for (const name of extraFields)
  {
    const extra = { ...frame, [name]: 'refused' };
    assert.isFalse(privateOutputClearedSchema.safeParse(extra).success);
  }
  for (const name of ['conversationId', 'turnId', 'threadId', 'inputGeneration'])
  {
    const missing = { ...frame, [name]: undefined };
    assert.isFalse(privateOutputClearedSchema.safeParse(missing).success);
  }
  const invalidGeneration = { ...frame, generation: 0 };
  assert.isFalse(privateOutputClearedSchema.safeParse(invalidGeneration).success);
  const reply = { ...frame, type: 'private_reply', data: { text: 'fixture', turnId: 'turn' } };
  assert.isTrue(privateReplySchema.safeParse(reply).success);
  assert.isTrue(serverMessageSchema.safeParse(reply).success);
  assert.isTrue(serverMessageSchema.safeParse(frame).success);
}
it('accepts only the complete payload-free clearance identity and admits live frames on the socket',
  strictIdentity);
