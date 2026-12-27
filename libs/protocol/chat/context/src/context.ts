/** @file Check which assistant and account choices are available when a member opens chat. */
import { z } from 'zod';

import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import { memberRoleSchema } from '@opencrane/events-people-membership';
import { chatGptAccountSchema, chatGptUsageSchema } from '@opencrane/protocol-models-chatgpt';
import { chatGptPlanRefusalSchema, chatGptPlanOfferIdSchema }
  from '@opencrane/protocol-models-chatgpt/plan';

/** Explain which checks prevented the assistant from using memory. */
export const memoryAdmissionSchema = z.object({
  state: z.literal('disabled'),
  failing: z.array(z.string()),
}).strict();
/** Describe the checks that kept memory disabled for the current chat. */
export type MemoryAdmission = z.infer<typeof memoryAdmissionSchema>;

const planOffer = chatGptAccountSchema.extend({
  offerId: chatGptPlanOfferIdSchema,
  organisationLimitReached: z.boolean(),
  personalModel: providerModelIdSchema.optional(),
  organisationModel: providerModelIdSchema.optional(),
  usage: chatGptUsageSchema.optional(),
  refusal: chatGptPlanRefusalSchema.optional(),
});
/** Check who opened chat and which assistant, personal plan and memory settings apply. */
export const chatContextSchema = z.object({
  memberId: z.string(), displayName: z.string().nullable().optional(),
  role: memberRoleSchema.optional(),
  personalConnections: z.boolean().optional(),
  chatGptPlan: planOffer.optional(),
  chatGptTrial: planOffer.optional(),
  personalChatIssue: z.enum(['welcome', 'unassigned', 'provider', 'model_access',
    'spending', 'unavailable', 'read_only']).optional(),
  assistantId: z.string().nullable(), memoryAdmission: memoryAdmissionSchema.optional(),
});
/** Describe the account choices and assistant available to the signed-in member. */
export type ChatContext = z.infer<typeof chatContextSchema>;
