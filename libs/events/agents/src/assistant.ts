/** @file Check the identity, owner and settings recorded for an assistant. */

import { z } from 'zod';

import { hasNoNul, id } from '@opencrane/events-fields';

import { assistantGrantSchema } from './assistant-grant.ts';
import { AssistantKind } from './kinds.ts';

/** Separate the original owner and identity from later changes to an assistant. */
export const AssistantEventType = {
  /** Record the owner, kind and initial grants. */
  Created: 'assistant.created',
  /** Record changes such as disabling or enabling an assistant. */
  SettingsChanged: 'assistant.settings_changed',
} as const;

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

/** Identify the settings whose saved values changed without including their contents. */
const assistantSetting = {
  /** Change which model the assistant uses. */
  Model: 'model',
  /** Change the instructions for the assistant. */
  Persona: 'persona',
  /** Change the tools available to the assistant. */
  Tools: 'tools',
  /** Enable or disable the assistant. */
  Active: 'active',
} as const;

const settingNames = Object.values(assistantSetting);
const setting = z.enum(settingNames);
const changedSettings = z.array(setting);
const active = z.boolean();

/** Record who changed the assistant and which settings they updated. */
export const assistantSettingsChangedDataSchema = z.strictObject({
  assistantId: id,
  changedBy: id,
  active: active.optional(),
  changedFields: changedSettings.min(1),
});

/** Read just the assistant identity and payer needed to admit a session. */
const selectedFields = assistantCreatedDataSchema.pick({
  kind: true, ownerId: true, payingGroupId: true,
});
const assistantFields = selectedFields.strip();
/** Read an earlier session even if the owner or payer text was empty in that record. */
export const sessionAssistantSchema = assistantFields.extend({
  ownerId: z.string(),
  payingGroupId: z.string().optional(),
});

/** Describe the assistant identity a session reader needs from a saved creation record. */
export type SessionAssistant = z.infer<typeof sessionAssistantSchema>;
