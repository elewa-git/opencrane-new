/** @file Decide which events may appear in a chat and which of their details to save. */
import { FileEventType } from '@opencrane/events-files/names';
import { conversationEventId } from '@opencrane/events-conversations/identity';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { DecisionEventType, DecisionRoute, DecisionOutcome } from '@opencrane/events-decisions';

/** Name the refusal that tells a member their allowance has run out. */
const budgetExhausted = 'budget_exhausted';

/** Name the event streams whose contents belong to a chat. */
const ChatStream = {
  /** Hold messages and the assistant's work. */
  Conversation: 'conversation',
  /** Hold changes to who may take part. */
  Participation: 'participation',
} as const;

/** Build a public feed entry only for events whose contents may appear in chat. */
export function conversationFeedEntry(event: EventEnvelope)
{
  // Keep private memory evidence and audit records away from public chat replies.
  const auditTypes = ['agent.memory_context_recorded', 'agent.private_exited',
    'agent.native_request_refused', FileEventType.PublicationStarted,
    'conversation.child_requested', 'conversation.child_start_failed',
    'conversation.child_retry_requested', 'conversation.child_activated'];
  if (auditTypes.includes(event.type))
    return;
  if (event.type === DecisionEventType.Recorded) {
    const decision = decisionRecordedDataSchema.parse(event.data);
    const conversationId = decision.conversationId;
    if (!conversationId)
      return;
    if (decision.route === DecisionRoute.Mcp) {
      const data = { turnId: decision.turnId, callId: decision.callId, outcome: decision.outcome,
        reason: decision.reason, requestId: decision.requestId,
        approvalId: event.correlation.approval };
      return { conversationId, data };
    }
    if (decision.route === DecisionRoute.Model && decision.outcome === DecisionOutcome.Deny
      && decision.reason === budgetExhausted) {
      return { conversationId, data: { turnId: decision.turnId, reason: decision.reason } };
    }
    return;
  }
  if (event.type === DecisionEventType.ToolDispatchRecorded) {
    const data = toolDispatchRecordedDataSchema.parse(event.data);
    return { conversationId: data.conversationId, data };
  }
  const stream = getEventDefinition(event.type)?.stream;
  if (stream !== ChatStream.Conversation && stream !== ChatStream.Participation)
    return;
  const parsed = parseEventByType(event);
  if (!parsed.success)
    throw new Error('Invalid conversation event');
  const conversationId = conversationEventId(parsed.event);
  const data = parsed.event.data;
  return { conversationId, data };
}
