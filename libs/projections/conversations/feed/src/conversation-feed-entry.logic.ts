/** @file Decide which events may appear in a chat and which of their details to save. */
import { childActivated } from '@opencrane/events-conversations-children/activation';
import {
  childRequested, childRetryRequested, childStartFailed,
} from '@opencrane/events-conversations-children/request';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { MemoryContextEventType } from '@opencrane/events-memory-context/values';
import { FileEventType } from '@opencrane/events-files/names';
import { ChatStream, conversationEventId } from '@opencrane/events-conversations/identity';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  budgetExhausted, DecisionEventType, DecisionRoute, DecisionOutcome,
} from '@opencrane/events-decisions';

/** Keep private memory evidence and audit records away from public chat replies. */
const auditTypes = new Set<string>([
  MemoryContextEventType.Recorded, ComputerReportType.PrivateExited,
  ComputerReportType.NativeRequestRefused, FileEventType.PublicationStarted,
  childRequested, childStartFailed, childRetryRequested, childActivated,
]);

/** Build a public feed entry only for events whose contents may appear in chat. */
export function conversationFeedEntry(event: EventEnvelope)
{
  if (auditTypes.has(event.type))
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
