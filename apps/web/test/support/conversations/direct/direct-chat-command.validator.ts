import { chatSubscribeSchema } from '@opencrane/protocol-chat-feed';
import { childReviewInputSchema } from '@opencrane/protocol-conversations-children';
import { z } from 'zod';
import { messageCommand } from '../workspace-message';

/** Keep the saved position and visibility generation on every outgoing subscription. */
export const subscription = chatSubscribeSchema.required({ generation: true });
/** Fail a human-only send check if an assistant option is present. */
export const message = z.strictObject({
  id: messageCommand.shape.id, text: messageCommand.shape.text,
});
/** A one-to-one conversation has a single recipient. */
export const creation = z.strictObject({
  id: message.shape.id,
  conversationId: subscription.shape.conversationId,
  mode: z.literal('direct'),
  colleagueId: z.string(),
});

/** Check common command fields and retain every extra field for the exact request assertions. */
export const submittedObject = z.object({
  id: message.shape.id.optional(),
  text: message.shape.text.optional(),
  conversationId: creation.shape.conversationId.optional(),
  colleagueId: creation.shape.colleagueId.optional(),
  requestId: childReviewInputSchema.shape.requestId.optional(),
}).catchall(z.json());
