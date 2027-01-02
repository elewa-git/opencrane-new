/**
 * @file Keep a compact copy of a conversation for permission checks.
 *
 * It holds who took part, who pays and what was approved. The text of messages is left out.
 */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { SummaryKind } from '@opencrane/event-store-reads-summary';
import { outputReportTypes } from '@opencrane/authz-checks/access-changes';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { z } from 'zod';

/** Keep even malformed saved references for the later comparison with the signed payer. */
export const messageEvidence = z.object({
  conversationId: z.json().optional(),
  chatGptPlanRef: z.json().optional(),
});

/** Start each conversation with its own collection of decision evidence. */
function emptyChat(): StoredEvent[] {
  return [];
}

/** Retain payer and approval facts for model decisions without keeping chat text. */
function addChat(summary: StoredEvent[], row: StoredEvent)
{
  if (outputReportTypes.includes(row.event.type))
    return;
  if (row.event.type === 'message.posted')
  {
    const fields = readEventFields(row.event, messageEvidence);
    if (!fields.success)
      throw fields.error;
    const { conversationId, chatGptPlanRef } = fields.data;
    const saved = chatGptPlanRef === undefined
      ? { conversationId } : { conversationId, chatGptPlanRef };
    const event = { ...row.event, data: saved };
    const message = { sequence: row.sequence, event };
    summary.push(message);
    return;
  }
  summary.push(row);
}

/** Share one bounded summary per conversation between decisions, so only new events are read. */
export const decisionChatSummary: SummaryKind<StoredEvent[]> = {
  name: 'decision-chat', keep: 64, empty: emptyChat, add: addChat,
  includeConversationCloses: true,
  budget: { limit: 72 * 1024 * 1024, size: chatSize },
};
/** Estimate retained bytes so the summary cache can enforce its memory limit. */
function chatSize(summary: StoredEvent[]) {
  // Allow room above measured row costs, including UUIDs and call correlation ids.
  return summary.length * 1152;
}
