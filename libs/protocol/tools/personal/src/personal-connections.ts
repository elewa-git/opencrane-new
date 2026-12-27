/** @file Check tool settings, account choices and browser replies for personal connections. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { integrationRowSchema } from '@opencrane/protocol-tools-register';

const identifier = recordIdSchema;

/** Explain which action the member can take on the personal tools page. */
export const MyToolStatus = {
  /** The member can use this tool with the current account settings. */
  Ready: integrationRowSchema.shape.status.shape.kind.enum.ready,
  /** The member can supply the missing account. */
  NeedsAccount: 'needs_account',
  /** Setup or access prevents use, even if a saved account can still be removed. */
  Unavailable: 'unavailable',
} as const;

/** Select the approved way to connect this member to the tool. */
export const PersonalAuthentication = {
  /** The member supplies a key for a reviewed identity check. */
  Key: 'key',
  /** The member grants access through the provider's sign-in page. */
  OAuth: 'oauth',
} as const;

const trueOnly = z.literal(true);
const optionalFlag = z.boolean();
const toolName = integrationRowSchema.pick({ name: true });
const personalTool = toolName.extend({
  serverId: identifier,
  status: z.enum(MyToolStatus),
  canManageConnection: z.boolean(),
  connected: optionalFlag.optional(),
  reconnect: optionalFlag.optional(),
  setupRequired: trueOnly.optional(),
});

/** Only describe missing setup for a tool the member cannot yet use. */
function validSetup(row: z.output<typeof personalTool>)
{
  return !row.setupRequired || row.status === MyToolStatus.Unavailable;
}

const myToolSchema = personalTool.refine(validSetup);

/** Check the tools a member can manage or use. */
export const myToolsSchema = z.strictObject({ rows: z.array(myToolSchema) });

/** Describe one visible tool and its connection state. */
export type MyTool = z.infer<typeof myToolSchema>;

/** Validate the saved revision and public details of an account. */
export const personalProfileMetadataSchema = z.object({
  serverId: identifier, profileId: identifier, profileRevision: z.int().positive(),
  status: z.enum(['saved_unverified', 'verified', 'unavailable']),
  generation: z.int().positive().nullable(), adminBlocked: z.boolean(),
  serverAvailable: z.boolean(), callsAvailable: z.literal(false),
  accountLabel: z.string().max(255).optional(), controlRevision: z.int().nonnegative().optional(),
}).strict();

/** Expose the saved account fields a member can see. */
export type PersonalProfileMetadata = z.infer<typeof personalProfileMetadataSchema>;

const authentication = z.enum(PersonalAuthentication);
const maximumAssistantCount = 100;
const assistants = z.array(identifier);
const allowedAssistants = assistants.max(maximumAssistantCount);
const toolText = z.string();
const selectionNumber = z.int();

/** Require the reviewed identity tool and the revision of the current choice. */
export const personalConnectionSettingsSchema = z.strictObject({
  serverId: identifier, connectionId: identifier, identityTool: toolText.min(1),
  selectionRevision: selectionNumber.nonnegative(),
  selectedProfileId: identifier.optional(),
  authentication: authentication.optional(),
  allowedAssistantIds: allowedAssistants.optional(),
});

/** Describe the settings a member can inspect before changing a connection. */
export type PersonalConnectionSettings = z.infer<typeof personalConnectionSettingsSchema>;

/** Check a key and its expected revision before asking the verification agent to use it. */
export const personalKeyCommandSchema = z.object({
  action: z.enum(['create', 'rotate']), connectionId: identifier, changeRef: identifier,
  expectedSequence: z.int().nonnegative(), expectedGeneration: z.int().nonnegative(),
  material: z.string().regex(/^[\x21-\x7e]{1,4096}$/u),
}).strict();

/** List the accounts an assistant still needs before it can use the selected tools. */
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

/** Check a member’s choice to use a personal or company profile or clear it. */
export const connectionSelectionBodySchema = z.union([
  personalSelection, companySelection, clearSelection,
]);

/** Bind the submitted profile choice to a single server. */
export const connectionSelectionCommandSchema = z.union([
  personalSelection.extend({ serverId: identifier }),
  companySelection.extend({ serverId: identifier }),
  clearSelection.extend({ serverId: identifier }),
]);

/** Identify the new profile and the request for provider consent. */
export const personalOAuthConsentCommandSchema = z.strictObject({
  profileId: identifier, changeRef: identifier,
});

/** Validate the provider link and the permissions shown to the member. */
export const personalOAuthConsentSchema = z.strictObject({
  consentUrl: z.url().max(4096), scopes: z.array(z.string().max(200)).max(64),
});

const secondsPerMinute = 60;
const millisecondsPerSecond = 1_000;

/** Expire the sign-in cookie ten minutes after the provider consent request. */
export const personalOAuthHandoffSeconds = 10 * secondsPerMinute;

/** Limit the browser attempt to the same lifetime as the Server cookie. */
export const personalOAuthHandoffMs = personalOAuthHandoffSeconds * millisecondsPerSecond;

/** Distinguish a confirmed account from a refusal or an outcome the browser must check again. */
export const PersonalOAuthOutcome = {
  /** The requested profile is selected and the member still has access. */
  Connected: 'connected',
  /** No confirmation is available for this attempt. */
  Unconfirmed: 'unknown',
  /** The provider returned without the member giving consent. */
  Cancelled: 'cancelled',
} as const;

const unfinished = [PersonalOAuthOutcome.Unconfirmed, PersonalOAuthOutcome.Cancelled] as const;

/** Return account identifiers only for a confirmed sign-in. */
export const personalOAuthCompletionSchema = z.union([
  z.strictObject({ status: z.literal(PersonalOAuthOutcome.Connected),
    serverId: identifier, profileId: identifier }),
  z.strictObject({ status: z.enum(unfinished) }),
]);

const stringSchema = z.string();
const changeRefSchema = stringSchema.uuid();
const integerSchema = z.int();
const positiveIntegerSchema = integerSchema.positive();

/** Keep only the request reference and profile while a key change is pending. */
export const pendingPersonalKeySchema = z.object({
  kind: z.enum(['key', 'selection']),
  profileId: recordIdSchema,
  changeRef: changeRefSchema,
});

/** Check the saved key revision before the browser offers to select it. */
export const savedPersonalKeySchema = z.object({
  status: z.enum(['verified', 'saved_unverified']),
  sequence: positiveIntegerSchema,
  changeRef: z.string(),
});

/** Match a recovered key change to its original request. */
export const personalKeyChangeSchema = z.object({
  status: z.literal('confirmed'), changeRef: z.string(),
});

/** Match the selection receipt to the member’s change reference. */
export const personalKeySelectionSchema = z.object({
  status: z.literal('selected'), changeRef: z.string(),
});

/** Identify a pending save or selection without retaining the key. */
export type PendingPersonalKey = z.infer<typeof pendingPersonalKeySchema>;

const personalOAuthChatSchema = z.strictObject({
  conversation: recordIdSchema, profileId: z.uuid(), expiresAt: z.int().positive(),
});
const savedPersonalOAuthConsentSchema = personalOAuthConsentSchema.extend({
  profileId: z.uuid(), chat: personalOAuthChatSchema.optional(), expiresAt: z.int().positive().optional(),
});
const pendingPersonalOAuthSchema = z.strictObject({ profileId: z.uuid() });

/** Restore a pending attempt or an unexpired consent prompt from browser storage. */
export const savedPersonalOAuthAttemptSchema = z.union([
  pendingPersonalOAuthSchema, savedPersonalOAuthConsentSchema,
]);

/** Remember which chat to reopen after consent for the intended profile. */
export type PersonalOAuthChat = z.infer<typeof personalOAuthChatSchema>;

const assistantNameSchema = z.string();
const nullableAssistantNameSchema = assistantNameSchema.nullable();
const assistantSchema = z.object({
  assistantId: identifier,
  name: nullableAssistantNameSchema.optional(),
  canStartSession: z.boolean(),
});

/** Check the assistants presented to a member choosing who may use a key. */
export const keyAssistantListSchema = z.object({ rows: z.array(assistantSchema) });

/** Identify the recorded change to the assistants allowed to use a key. */
export const keyAssistantReceiptSchema = z.object({
  changeRef: identifier, sequence: integerSchema.positive(),
});

/** Keep the request reference while the assistant choice is pending. */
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
