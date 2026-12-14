import { readEventAt } from '@opencrane/event-store';
import { readConversationProse } from '@opencrane/events';
import { privateChatFixture, type PrivateChat } from '@opencrane/models/testing/private-chat';
import { chatCommand } from '../../src/chat/commands.ts';
import { turnCommand } from '../../src/chat/turns.ts';
import { releaseTurnCredentials } from '../../src/chat/turn-credentials.ts';

/** Issue the normal bridge pass for a message saved by the server, without opening a socket. */
export async function privatePlanChats() {
  const fixture = await privateChatFixture();
  const { actor, binding, tokens } = fixture;
  const { store, silo } = actor;

  /** Keep the member’s choice on the server side of the chat command. */
  async function send(chat: PrivateChat, turnId: string, chatGptPlanRef?: string) {
    const { requesterId, assistantId, computerId, conversationId, threadId } = chat;
    const context = { silo, memberId: requesterId, chatGptPlanRef };
    const message = { id: turnId, conversationId, text: 'Say hello.', executionMode: 'memory_free' };
    const saved = await chatCommand(store, context, message);
    if (saved.status !== 'appended') throw new Error('Message not saved');
    const row = await readEventAt(store, 'conversation-' + conversationId, saved.sequence, Infinity);
    if (!row) throw new Error('Message unavailable');
    const input = readConversationProse(row.event.data);
    const computer = { silo, assistantId, computerId, binding };
    const report = { conversationId, turnId, threadId, status: 'started' as const };
    const admitted = await turnCommand(store, computer, report);
    if (!admitted) throw new Error('Turn not admitted');
    const options = { store, silo, binding };
    const acknowledgement: { token?: string; model?: string } = {};
    /** Memory-free turns always receive an ordinary acknowledgement. */
    function unexpectedMemory() {
      throw new Error('Unexpected Memory delivery');
    }
    await releaseTurnCredentials(options, computer, tokens, report, admitted,
      acknowledgement, unexpectedMemory);
    const { token, model } = acknowledgement;
    if (!token || !model) throw new Error('Turn pass unavailable');
    return fixture.request(chat, token, model, input);
  }
  return { ...fixture, send };
}
