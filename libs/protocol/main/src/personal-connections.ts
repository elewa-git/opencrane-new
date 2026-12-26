import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { integrationRowSchema } from '@opencrane/protocol-tools-register';

const identifier = recordIdSchema;
const myToolSchema = integrationRowSchema.pick({ name: true }).extend({
  serverId: identifier,
  status: z.enum(['ready', 'needs_account', 'unavailable']),
  canManageConnection: z.boolean(),
  connected: z.boolean().optional(),
  reconnect: z.boolean().optional(),
  setupRequired: z.literal(true).optional(),
}).refine(validSetup);

/**
 * Require an unavailable status while setup is missing so the browser cannot offer a connection
 * that cannot work.
 */
function validSetup(row: { status: string; setupRequired?: true | undefined }) {
  return !row.setupRequired || row.status === 'unavailable';
}
export const myToolsSchema = z.strictObject({ rows: z.array(myToolSchema) });
export type MyTool = z.infer<typeof myToolSchema>;

export const personalProfileMetadataSchema = z.object({
  serverId: identifier, profileId: identifier, profileRevision: z.int().positive(),
  status: z.enum(['saved_unverified', 'verified', 'unavailable']),
  generation: z.int().positive().nullable(), adminBlocked: z.boolean(),
  serverAvailable: z.boolean(), callsAvailable: z.literal(false),
  accountLabel: z.string().max(255).optional(), controlRevision: z.int().nonnegative().optional(),
}).strict();
export type PersonalProfileMetadata = z.infer<typeof personalProfileMetadataSchema>;

export const personalConnectionSettingsSchema = z.object({
  serverId: identifier, connectionId: identifier, identityTool: z.string().min(1),
  selectionRevision: z.int().nonnegative(),
  selectedProfileId: identifier.optional(),
  authentication: z.enum(['key', 'oauth']).optional(),
  allowedAssistantIds: z.array(identifier).max(100).optional(),
}).strict();
export type PersonalConnectionSettings = z.infer<typeof personalConnectionSettingsSchema>;
export const personalKeyCommandSchema = z.object({
  action: z.enum(['create', 'rotate']), connectionId: identifier, changeRef: identifier,
  expectedSequence: z.int().nonnegative(), expectedGeneration: z.int().nonnegative(),
  material: z.string().regex(/^[\x21-\x7e]{1,4096}$/u),
}).strict();

export const personalConnectionNeedsSchema = z.object({ rows: z.array(z.object({
  serverId: identifier, name: z.string().min(1).max(200),
  reason: z.enum(['connection_required', 'assistant_not_allowed', 'setup_required']).optional(),
}).strict()) }).strict();

/** Name the reasons that change the action offered by a personal connection notice. */
export const PersonalConnectionReason =
  personalConnectionNeedsSchema.shape.rows.element.shape.reason.unwrap().enum;

const selectionFields = { connectionId: identifier, changeRef: identifier,
  expectedSequence: z.int().nonnegative() };
const personalSelection = z.strictObject({ ...selectionFields, action: z.literal('select'),
  profileId: identifier, profileRevision: z.int().positive(),
  ownerKind: z.literal('personal').optional(),
  allowedAssistantIds: personalConnectionSettingsSchema.shape.allowedAssistantIds });
const companySelection = z.strictObject({ ...selectionFields, action: z.literal('select'),
  profileId: identifier, profileRevision: z.int().positive(), ownerKind: z.literal('company') });
const clearSelection = z.strictObject({ ...selectionFields, action: z.literal('clear') });
export const connectionSelectionBodySchema = z.union([
  personalSelection, companySelection, clearSelection,
]);
export const connectionSelectionCommandSchema = z.union([
  personalSelection.extend({ serverId: identifier }),
  companySelection.extend({ serverId: identifier }),
  clearSelection.extend({ serverId: identifier }),
]);

export const personalOAuthConsentCommandSchema = z.strictObject({
  profileId: identifier, changeRef: identifier,
});
export const personalOAuthConsentSchema = z.strictObject({
  consentUrl: z.url().max(4096), scopes: z.array(z.string().max(200)).max(64),
});
export const personalOAuthCompletionSchema = z.union([
  z.strictObject({ status: z.literal('connected'), serverId: identifier, profileId: identifier }),
  z.strictObject({ status: z.enum(['unknown', 'cancelled']) }),
]);

const stringSchema = z.string();
const changeRefSchema = stringSchema.uuid();
const integerSchema = z.int();
const positiveIntegerSchema = integerSchema.positive();
export const pendingPersonalKeySchema = z.object({
  kind: z.enum(['key', 'selection']),
  profileId: recordIdSchema,
  changeRef: changeRefSchema,
});
export const savedPersonalKeySchema = z.object({
  status: z.enum(['verified', 'saved_unverified']),
  sequence: positiveIntegerSchema,
  changeRef: z.string(),
});
export const personalKeyChangeSchema = z.object({
  status: z.literal('confirmed'), changeRef: z.string(),
});
export const personalKeySelectionSchema = z.object({
  status: z.literal('selected'), changeRef: z.string(),
});
export type PendingPersonalKey = z.infer<typeof pendingPersonalKeySchema>;

const personalOAuthChatSchema = z.strictObject({
  conversation: recordIdSchema, profileId: z.uuid(), expiresAt: z.int().positive(),
});
const savedPersonalOAuthConsentSchema = personalOAuthConsentSchema.extend({
  profileId: z.uuid(), chat: personalOAuthChatSchema.optional(), expiresAt: z.int().positive().optional(),
});
const pendingPersonalOAuthSchema = z.strictObject({ profileId: z.uuid() });
export const savedPersonalOAuthAttemptSchema = z.union([
  pendingPersonalOAuthSchema, savedPersonalOAuthConsentSchema,
]);
export type PersonalOAuthChat = z.infer<typeof personalOAuthChatSchema>;

const assistantNameSchema = z.string();
const nullableAssistantNameSchema = assistantNameSchema.nullable();
const assistantSchema = z.object({
  assistantId: identifier,
  name: nullableAssistantNameSchema.optional(),
  canStartSession: z.boolean(),
});
export const keyAssistantListSchema = z.object({ rows: z.array(assistantSchema) });
export const keyAssistantReceiptSchema = z.object({
  changeRef: identifier, sequence: integerSchema.positive(),
});
export const pendingKeyAssistantSchema = z.object({ changeRef: identifier });

/** Keep only the profile fields a member can inspect before revoking a connection. */
export const personalProfileDetailSchema = personalProfileMetadataSchema.strip();

/** Require each personal profile to carry its saved selection separately from permission. */
const rowSchema = personalProfileDetailSchema.extend({
  ownerKind: z.literal('personal'),
  selected: z.boolean(),
});

/** Check the page and its next cursor before appending any saved profiles. */
export const personalProfileListSchema = z.object({
  rows: z.array(rowSchema),
  next: z.string().nullable(),
  complete: z.boolean(),
});

/** Accept a status check only for a confirmed connection revocation. */
export const personalRevokeChangeSchema = z.object({
  status: z.literal('confirmed'),
  changeRef: identifier,
  action: z.literal('revoke'),
  eventType: z.literal('connection.revoked'),
});

/** Require a saved sequence and the original reference on a revocation receipt. */
export const personalRevokeReceiptSchema = z.object({
  status: z.literal('revoked'),
  changeRef: identifier,
  sequence: z.number().int().positive(),
});

/** Recover only the profile ID and command reference after a lost reply. */
export const pendingPersonalRevokeSchema = z.object({
  profileId: identifier,
  changeRef: identifier,
});
