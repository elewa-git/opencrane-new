/** @file Check which saved chats may receive reports from a Computer. */
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { ReportRejected } from './report-rejected.ts';

/** Keep assistant turns and reports out of conversations between people. */
export function agentSessionData(data: EventEnvelope['data'] | undefined)
{
  const created = conversationCreatedDataSchema.parse(data);
  if (created.mode !== ConversationMode.Assistant)
    throw new ReportRejected('Human conversation');
  return created;
}
