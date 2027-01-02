import { z } from 'zod';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import { computerFrameSchema } from '@opencrane/conversations-frames';

// Keep all returned fields so a privacy check can detect an unexpected disclosure.
const replyFields = z.object({
  id: z.string().optional(),
  sequence: z.number().optional(),
  context: z.json().optional(),
}).catchall(z.json());
export const assistantReply = computerFrameSchema.and(replyFields);
export type AssistantReply = z.output<typeof assistantReply>;
export const threadRequest = z.object({ threadId: z.string() });
const listedConversation = z.object({
  conversationId: z.string(),
  assistantKind: z.string().optional(),
}).catchall(z.json());
export const conversationList = z.object({ rows: z.array(listedConversation) });

/** Match the event a Computer records when a turn starts. */
export const turnStarted = 'computer.turn_started';

const recordedEvent = z.object({ type: z.string() });

/** Identify the append that admits a turn before private history may be read. */
export function isTurnAppend([command]: [AppendCommand]): boolean
{
  const event = recordedEvent.parse(command.event);
  return event.type === turnStarted;
}
