import type { StoredEvent, SummaryKind } from '@opencrane/event-store';
import { outputReportTypes } from './authority.ts';
import { data } from './state.ts';

function emptyChat(): StoredEvent[] {
  return [];
}

function addChat(summary: StoredEvent[], row: StoredEvent) {
  if (outputReportTypes.includes(row.event.type)) return;
  if (row.event.type === 'message.posted') {
    // Keep the payer choice and approval facts without retaining the message text.
    const fields = data(row.event);
    const conversationId = fields['conversationId'];
    const chatGptPlanRef = fields['chatGptPlanRef'];
    const saved = chatGptPlanRef === undefined ? { conversationId } : { conversationId, chatGptPlanRef };
    const event = { ...row.event, data: saved };
    const message = { sequence: row.sequence, event };
    summary.push(message);
    return;
  }
  summary.push(row);
}

export const decisionChatSummary: SummaryKind<StoredEvent[]> = {
  name: 'decision-chat', keep: 64, empty: emptyChat, add: addChat,
  includeConversationCloses: true,
  budget: { limit: 72 * 1024 * 1024, size: chatSize },
};
function chatSize(summary: StoredEvent[]) {
  // Allow room above measured row costs, including UUIDs and call correlation ids.
  return summary.length * 1152;
}
