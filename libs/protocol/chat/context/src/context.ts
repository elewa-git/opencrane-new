/** @file Check which assistant and account choices are available when a member opens chat. */
import { z } from 'zod';

import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import { memberRoleSchema } from '@opencrane/events-people-membership';
import { chatGptAccountSchema, chatGptUsageSchema } from '@opencrane/protocol-models-chatgpt';
import { chatGptPlanRefusalSchema, chatGptPlanOfferIdSchema }
  from '@opencrane/protocol-models-chatgpt/plan';

const text = z.string();
const nullableText = text.nullable();
const memoryDisabled = 'disabled';

/** Explain which checks prevented the assistant from using memory. */
export const memoryAdmissionSchema = z.strictObject({
  state: z.literal(memoryDisabled),
  failing: z.array(text),
});

const planOffer = chatGptAccountSchema.extend({
  offerId: chatGptPlanOfferIdSchema,
  organisationLimitReached: z.boolean(),
  personalModel: providerModelIdSchema.optional(),
  organisationModel: providerModelIdSchema.optional(),
  usage: chatGptUsageSchema.optional(),
  refusal: chatGptPlanRefusalSchema.optional(),
});

/** Identify what prevents the member from starting a personal chat. */
const personalChatIssue = z.enum({
  /** The member still has a welcome step to complete. */
  welcome: 'welcome',
  /** No personal assistant has been assigned. */
  unassigned: 'unassigned',
  /** The assistant needs a configured provider. */
  provider: 'provider',
  /** The member cannot use the requested model. */
  model_access: 'model_access',
  /** The turn cannot be paid for. */
  spending: 'spending',
  /** The personal chat is temporarily unavailable. */
  unavailable: 'unavailable',
  /** The member can read messages but cannot send one. */
  read_only: 'read_only',
} as const);

const flag = z.boolean();

/** Check who opened chat and which assistant, personal plan and memory settings apply. */
export const chatContextSchema = z.object({
  memberId: text,
  displayName: nullableText.optional(),
  role: memberRoleSchema.optional(),
  personalConnections: flag.optional(),
  chatGptPlan: planOffer.optional(),
  chatGptTrial: planOffer.optional(),
  personalChatIssue: personalChatIssue.optional(),
  assistantId: nullableText,
  memoryAdmission: memoryAdmissionSchema.optional(),
});
