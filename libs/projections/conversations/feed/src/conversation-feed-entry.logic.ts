/** @file Decide which events may appear in a chat and which of their details to save. */
import { FileEventType } from '@opencrane/events-files/names';
import { conversationEventId } from '@opencrane/events-conversations/identity';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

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
  if (event.type === 'decision.recorded') {
    const decision = decisionRecordedDataSchema.parse(event.data);
    const conversationId = decision.conversationId;
    if (!conversationId)
      return;
    if (decision.route === 'mcp') {
      const data = { turnId: decision.turnId, callId: decision.callId, outcome: decision.outcome,
        reason: decision.reason, requestId: decision.requestId,
        approvalId: event.correlation.approval };
      return { conversationId, data };
    }
    if (decision.route === 'model' && decision.outcome === 'deny'
      && decision.reason === 'budget_exhausted') {
      return { conversationId, data: { turnId: decision.turnId, reason: decision.reason } };
    }
    return;
  }
  if (event.type === 'tool.dispatch_recorded') {
    const data = toolDispatchRecordedDataSchema.parse(event.data);
    return { conversationId: data.conversationId, data };
  }
  const stream = getEventDefinition(event.type)?.stream;
  if (stream !== 'conversation' && stream !== 'participation')
    return;
  const parsed = parseEventByType(event);
  if (!parsed.success)
    throw new Error('Invalid conversation event');
  const conversationId = conversationEventId(parsed.event);
  const data = parsed.event.data;
  return { conversationId, data };
}
