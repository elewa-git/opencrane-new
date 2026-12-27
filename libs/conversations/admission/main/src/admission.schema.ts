/**
 * @file Check the turn details read back from the event log before a start or an ending relies on
 * them.
 */
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { optionalProviderTurnBindingSchema } from '@opencrane/events-models-providers/turn-binding';
import { z } from 'zod';

const bindingFields = optionalProviderTurnBindingSchema.safeExtend({
  conversationId: z.string(), turnId: z.string(), threadId: z.string().optional(),
  requesterId: z.string(), task: z.literal('chat_turn'), payingGroupId: z.string().optional(),
  messageId: z.string().optional(), rootId: z.string().optional(),
  model: z.string().optional(), sharingClass: z.literal('shared_only').optional(),
  chatGptPlanRef: messagePostedDataSchema.shape.chatGptPlanRef,
});

/**
 * Keep the requester, thread, payer and model fixed for a turn. Fields that belong only to the
 * computer event are dropped.
 */
const binding = bindingFields.strip();

export { binding };
