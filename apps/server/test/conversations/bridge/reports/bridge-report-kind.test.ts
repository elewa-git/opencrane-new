import { expect, it } from 'vitest';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/event-store/testing';
import { needsPrivateExit } from '@opencrane/conversations/bridge-report-kind';

const personal = { conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice',
  mode: 'agent_session' };
const shared = { ...personal, contextKind: 'shared_child', payingGroupId: 'sales',
  initialJoins: [{ participantId: 'alice', parentJoinEventId: 'join', parentJoinPosition: 1 }],
  origin: { parentConversationId: 'parent', sourceMessageId: 'source', sourcePosition: 2,
    intentEventId: 'intent', intentPosition: 3, requestId: 'request', firstInputId: 'input' } };
const cases = [
  { name: 'personal', kind: 'personal', creation: personal, expected: false },
  { name: 'team', kind: 'team', creation: personal, expected: true },
  { name: 'shared child', kind: 'personal', creation: shared, expected: true },
];

async function checksProcessEnding(context: typeof cases[number]) {
  const setup = await natsFixture();
  try {
    const assistant = { assistantId: 'assistant', ownerId: 'alice', kind: context.kind };
    const events = [
      envelope('test', 'assistant-assistant', 'assistant.created', assistant),
      envelope('test', 'conversation-chat', 'conversation.created', context.creation),
    ];
    await setup.seed(events);
    for (const type of ['agent.turn_completed', 'agent.turn_failed']) {
      const report = { type, conversationId: 'chat', executionMode: 'restricted' };
      const waitsForExit = await needsPrivateExit(setup.store, 'test', report);
      expect(waitsForExit).toBe(context.expected);
    }
  } finally {
    await setup.close();
  }
}
it.each(cases)('waits for process exit only for isolated $name turns', checksProcessEnding);
