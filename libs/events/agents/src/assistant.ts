/** @file Check the identity, owner and settings recorded for an assistant. */

import { z } from 'zod';

import { AssistantKind } from '@opencrane/events-conversations/modes';
import { hasNoNul, id } from '@opencrane/events-fields';

import { assistantGrantSchema } from './assistant-grant.ts';

const maximumAssistantNameLength = 200;
const maximumAssistantGrants = 32;
const assistantText = z.string();
const trimmedName = assistantText.trim();
const nonEmptyName = trimmedName.min(1);
const boundedName = nonEmptyName.max(maximumAssistantNameLength);
const assistantName = boundedName.refine(hasNoNul);
const assistantGrants = z.array(assistantGrantSchema);
const nonEmptyGrants = assistantGrants.min(1);
const boundedGrants = nonEmptyGrants.max(maximumAssistantGrants);

/** Check the assistant owner, optional payer and initial grants before saving creation. */
export const assistantCreatedDataSchema = z.strictObject({
  assistantId: id,
  ownerId: id,
  kind: z.enum(Object.values(AssistantKind)),
  payingGroupId: id.optional(),
  name: assistantName.optional(),
  grants: boundedGrants.optional(),
});

/** Record who changed the assistant and which settings they updated. */
export const assistantSettingsChangedDataSchema = z
  .object({
    assistantId: id,
    changedBy: id,
    active: z.boolean().optional(),
    changedFields: z.array(z.enum(['model', 'persona', 'tools', 'active'])).min(1),
  })
  .strict();
