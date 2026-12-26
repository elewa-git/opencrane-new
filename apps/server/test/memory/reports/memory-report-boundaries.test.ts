import { afterEach, expect, it } from 'vitest';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { chatHistory } from '@opencrane/conversations/commands';
import { recordReport } from '../../../src/chat/reports/reports.ts';

let nats: Awaited<ReturnType<typeof natsFixture>>;
const context = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };
const base = { conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice',
  mode: 'agent_session' };
const shared = { ...base, contextKind: 'shared_child', payingGroupId: 'sales',
  initialJoins: [{ participantId: 'alice', parentJoinEventId: 'join', parentJoinPosition: 1 }],
  origin: { parentConversationId: 'parent', sourceMessageId: 'source', sourcePosition: 2,
    intentEventId: 'intent', intentPosition: 3, requestId: 'request', firstInputId: 'input' } };
const routine = { ...base, routinePreparation: { routineId: 'routine', occurrenceId: 'occurrence',
  claimId: 'claim', claimPosition: 1, workerId: 'worker' } };
const group = { conversationId: 'chat', createdBy: 'alice', mode: 'group',
  participantIds: ['alice', 'bob'] };
const cases = [
  { name: 'shared child', creation: shared, kind: 'personal', refusal: 'Memory-bearing report content refused' },
  { name: 'team', creation: base, kind: 'team', refusal: 'Memory-bearing report content refused' },
  { name: 'routine', creation: routine, kind: 'personal', refusal: 'Memory-bearing report content refused' },
  { name: 'group', creation: group, kind: 'personal', refusal: 'Human conversation' },
];

async function close() {
  await nats?.close();
}
afterEach(close);

async function refusesMemoryContent(test: typeof cases[number]) {
  nats = await natsFixture();
  const assistant = { assistantId: 'assistant', kind: test.kind, ownerId: 'alice' };
  const message = { conversationId: 'chat', authorId: 'alice', authorKind: 'human',
    contentType: 'text', utterance: 'Question' };
  const prepared = { conversationId: 'chat', turnId: 'turn', requesterId: 'alice',
    assistantId: 'assistant', computerId: 'computer', generation: 1, threadId: 'thread',
    inputGeneration: 'context', projectionGeneration: 'projection', action: 'prepared',
    delivery: null, callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
    byteCount: 0, hasOmissions: false, reason: 'none' };
  const rows = [
    { ...event('assistant', 'assistant-assistant', 'assistant.created'), data: assistant },
    { ...event('creation', 'conversation-chat', 'conversation.created'), data: test.creation },
    { ...event('turn', 'conversation-chat', 'message.posted'), data: message },
    { ...event('memory', 'conversation-chat', 'agent.memory_context_recorded'),
      source: 'opencrane-server', data: prepared },
  ];
  await nats.seed(rows);
  const report = { sequence: 1, previousSequence: 0, conversationId: 'chat', turnId: 'turn',
    assistantId: 'assistant', requesterId: 'alice', type: 'agent.message_completed',
    messageId: 'reply', text: 'Memory canary' };
  const command = { ...report, text: undefined, type: 'agent.command_ran',
    commandDigest: 'a'.repeat(64), exitCode: 0 };
  const artifacts = [{ id: 'a'.repeat(64), name: 'note.txt', size: 5, sha256: 'b'.repeat(64) }];
  const completed = { ...report, text: undefined, type: 'agent.turn_completed', artifacts };
  for (const value of [report, command, completed]) {
    await expect(recordReport(nats.store, context, value)).rejects.toThrow(test.refusal);
  }
  const saved = await chatHistory(nats.store, 'test', 'chat');
  expect(saved).toHaveLength(3);
}
it.each(cases)('keeps the existing $name Memory report refusal', refusesMemoryContent);
