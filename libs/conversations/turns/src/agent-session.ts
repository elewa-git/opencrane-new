/** @file Check which saved chats may receive reports from a Computer. */
import { conversationCreatedDataSchema } from '@opencrane/events';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { ReportRejected } from './report-rejected.ts';

/** Keep assistant turns and reports out of conversations between people. */
export function agentSessionData(data: EventEnvelope['data'] | undefined)
{
  const created = conversationCreatedDataSchema.parse(data);
  if (created.mode !== 'agent_session') throw new ReportRejected('Human conversation');
  return created;
}
