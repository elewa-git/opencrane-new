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

const binding = bindingFields.strip();

export { binding };
