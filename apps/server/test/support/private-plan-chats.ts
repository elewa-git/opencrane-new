import { readEventAt } from '@opencrane/event-store';
import { readConversationProse } from '@opencrane/events';
import { privateChatFixture, readModelEvents, type PrivateChat } from '@opencrane/models/testing/private-chat';
import { z } from 'zod';
import { chatCommand, chatHistory } from '../../src/chat/commands.ts';
import { chatDisplayData } from '../../src/chat/display.ts';
import { recordBridgeReports } from '../../src/chat/reports.ts';
import { turnCommand } from '../../src/chat/turns.ts';
import { releaseTurnCredentials } from '../../src/chat/turn-credentials.ts';

const output = z.object({
  type: z.literal('response.output_item.done'),
  item: z.object({ id: z.string(), content: z.tuple([z.object({ text: z.string() })]) }),
});

/** Stand in for the computer by reading the provider's completed message. */
function completedMessage(body: string) {
  for (const event of readModelEvents(body)) {
    const result = output.safeParse(event);
    if (result.success) return result.data.item;
  }
  throw new Error('Missing completed reply');
}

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
    const request = await fixture.request(chat, token, model, input);
    /** Save the computer's answer and read it back through the chat display contract. */
    async function complete(body: string) {
      const item = completedMessage(body);
      const details = { conversationId, assistantId, requesterId, turnId };
      const answer = { ...details, type: 'agent.message_completed', messageId: item.id,
        text: item.content[0].text, previousSequence: 0, sequence: 1 };
      await recordBridgeReports(store, computer, [answer]);
      const end = { ...details, type: 'agent.turn_completed', previousSequence: 1, sequence: 2 };
      await recordBridgeReports(store, computer, [end]);
      await turnCommand(store, computer, { ...report, status: 'completed' });
      const rows = await chatHistory(store, silo, conversationId);
      const history = [];
      for (const { event } of rows) {
        history.push(chatDisplayData(event.type, event.data));
      }
      return history;
    }
    return { ...request, complete };
  }
  return { ...fixture, send };
}
