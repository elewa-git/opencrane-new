import { expect, it } from 'vitest';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { event, natsFixture } from '@opencrane/event-store/testing';

const subject = 'conversation-chat';
const creation = { conversationId: 'chat', createdBy: 'alice', assistantId: 'assistant' };
const human = {
  conversationId: 'chat',
  authorId: 'alice',
  authorKind: 'human',
  contentType: 'text',
  utterance: 'Only keep the fields needed to check the turn.',
};

/** Apply the saved event contract to older chats that omit the session mode. */
async function readsLegacyMode()
{
  const nats = await natsFixture();
  try {
    const origin = { ...event('created', subject, 'conversation.created'), data: creation };
    const message = { ...human, executionMode: 'memory_free' };
    const posted = { ...event('turn', subject, 'message.posted'), data: message };
    await nats.seed([origin, posted]);

    const facts = await readChatFacts(nats.store, 'test', 'chat', 'turn');
    const expected = { ...creation, mode: 'agent_session' };
    expect(facts.created).toStrictEqual(expected);
    expect(facts.latestHuman).toStrictEqual({ id: 'turn', authorId: 'alice' });
    expect(facts.message).toStrictEqual({
      authorId: 'alice',
      executionMode: 'memory_free',
      position: 2,
    });
  } finally {
    await nats.close();
  }
}

const invalid = [
  { name: 'mode', data: { ...human, executionMode: 'invented' } },
  { name: 'author', data: { ...human, authorId: 42 } },
  { name: 'plan', data: { ...human, chatGptPlanRef: 'not-a-reference' } },
];

/** Refuse invalid saved fields before callers can use them for access or report decisions. */
async function refusesInvalidMessage(test: typeof invalid[number])
{
  const nats = await natsFixture();
  try {
    const posted = { ...event('turn', subject, 'message.posted'), data: test.data };
    await nats.seed([posted]);
    const reading = readChatFacts(nats.store, 'test', 'chat', 'turn');
    await expect(reading).rejects.toThrow('Invalid stored event');
  } finally {
    await nats.close();
  }
}

it('keeps the legacy session default and just the fields needed for a turn', readsLegacyMode);
it.each(invalid)('refuses an invalid saved $name', refusesInvalidMessage);
