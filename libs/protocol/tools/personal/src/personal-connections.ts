/** @file Check tool settings, account choices and browser replies for personal connections. */
import { z } from 'zod';

import {
  ConnectionOwner,
  expectedSequenceSchema,
  revisionSchema,
  timestampSchema,
} from '@opencrane/events-connections/identifiers';
import {
  CompanyProfileStatus,
  ProfileAction,
  ProfileControl,
  ProfileControlResult,
  ProfileEventType,
} from '@opencrane/events-connections/profiles';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { integrationRowSchema } from '@opencrane/protocol-tools-register';

const identifier = recordIdSchema;
const text = z.string();
const nonEmptyText = text.min(1);
const maximumAccountLabelLength = 255;
const accountLabel = text.max(maximumAccountLabelLength);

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
const flag = z.boolean();
const toolName = integrationRowSchema.pick({ name: true });
const personalTool = toolName.extend({
  serverId: identifier,
  status: z.enum(MyToolStatus),
  canManageConnection: z.boolean(),
  connected: flag.optional(),
  reconnect: flag.optional(),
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

const profileStatus = z.enum([
  CompanyProfileStatus.SavedUnverified,
  CompanyProfileStatus.Verified,
  CompanyProfileStatus.Unavailable,
]);

/** Validate the saved revision and public details of an account. */
export const personalProfileMetadataSchema = z.strictObject({
  serverId: identifier,
  profileId: identifier,
  profileRevision: revisionSchema,
  status: profileStatus,
  generation: revisionSchema.nullable(),
  adminBlocked: flag,
  serverAvailable: flag,
  callsAvailable: z.literal(false),
  accountLabel: accountLabel.optional(),
  controlRevision: expectedSequenceSchema.optional(),
});

const authentication = z.enum(PersonalAuthentication);
const maximumAssistantCount = 100;
const assistants = z.array(identifier);
const allowedAssistants = assistants.max(maximumAssistantCount);

/** Require the reviewed identity tool and the revision of the current choice. */
export const personalConnectionSettingsSchema = z.strictObject({
  serverId: identifier,
  connectionId: identifier,
  identityTool: nonEmptyText,
  selectionRevision: expectedSequenceSchema,
  selectedProfileId: identifier.optional(),
  authentication: authentication.optional(),
  allowedAssistantIds: allowedAssistants.optional(),
});

/** Distinguish a first key from a replacement for an existing generation. */
const keyAction = z.enum({
  /** Supply the first key for the connection. */
  create: 'create',
  /** Replace the key for the reviewed generation. */
  rotate: 'rotate',
} as const);

/** Accept up to 4,096 visible ASCII characters without spaces or control codes. */
const printableKey = /^[\x21-\x7e]{1,4096}$/u;

/** Check a key and its expected revision before asking the verification agent to use it. */
export const personalKeyCommandSchema = z.strictObject({
  action: keyAction,
  connectionId: identifier,
  changeRef: identifier,
  expectedSequence: expectedSequenceSchema,
  expectedGeneration: expectedSequenceSchema,
  material: text.regex(printableKey),
});

/** Explain why an assistant cannot yet use the selected tool. */
const connectionReason = z.enum({
  /** The member needs to connect an account. */
  connection_required: 'connection_required',
  /** The member has not allowed this assistant to use the account. */
  assistant_not_allowed: 'assistant_not_allowed',
  /** An administrator must complete setup before the member can connect. */
  setup_required: 'setup_required',
} as const);

const maximumToolNameLength = 200;
const connectionNeed = z.strictObject({
  serverId: identifier,
  name: nonEmptyText.max(maximumToolNameLength),
  reason: connectionReason.optional(),
});

/** List the accounts an assistant still needs before it can use the selected tools. */
export const personalConnectionNeedsSchema = z.strictObject({ rows: z.array(connectionNeed) });

/** Name the reasons that change the action offered by a personal connection notice. */
export const PersonalConnectionReason = connectionReason.enum;

const selectionFields = {
  connectionId: identifier,
  changeRef: identifier,
  expectedSequence: expectedSequenceSchema,
};
const selectedProfile = {
  ...selectionFields,
  action: z.literal(ProfileAction.Select),
  profileId: identifier,
  profileRevision: revisionSchema,
};
const personalOwner = z.literal(ConnectionOwner.Personal);
const personalSelection = z.strictObject({
  ...selectedProfile,
  ownerKind: personalOwner.optional(),
  allowedAssistantIds: personalConnectionSettingsSchema.shape.allowedAssistantIds,
});
const companySelection = z.strictObject({
  ...selectedProfile,
  ownerKind: z.literal(ConnectionOwner.Company),
});
const clearSelection = z.strictObject({
  ...selectionFields,
  action: z.literal(ProfileAction.Clear),
});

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
  profileId: identifier,
  changeRef: identifier,
});

const maximumConsentUrlLength = 4_096;
const maximumScopeLength = 200;
const maximumScopeCount = 64;
const consentUrl = z.url();
const scope = text.max(maximumScopeLength);
const scopes = z.array(scope);

/** Validate the provider link and the permissions shown to the member. */
export const personalOAuthConsentSchema = z.strictObject({
  consentUrl: consentUrl.max(maximumConsentUrlLength),
  scopes: scopes.max(maximumScopeCount),
});

const consentWindowMinutes = 10;
const secondsPerMinute = 60;
const millisecondsPerSecond = 1_000;

/** Expire the sign-in cookie ten minutes after the provider consent request. */
export const personalOAuthHandoffSeconds = consentWindowMinutes * secondsPerMinute;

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

/** Identify which saved operation the browser needs to confirm. */
const pendingOperation = z.enum({
  /** The member saved or replaced a key. */
  key: 'key',
  /** The member chose a profile to use. */
  selection: 'selection',
} as const);

/** Keep only the request reference and profile while a key change is pending. */
export const pendingPersonalKeySchema = z.object({
  kind: pendingOperation,
  profileId: identifier,
  changeRef: text.uuid(),
});

/** Check the saved key revision before the browser offers to select it. */
export const savedPersonalKeySchema = z.object({
  status: z.enum([CompanyProfileStatus.Verified, CompanyProfileStatus.SavedUnverified]),
  sequence: revisionSchema,
  changeRef: text,
});

const confirmed = 'confirmed';
const selected = 'selected';

/** Match a recovered key change to its original request. */
export const personalKeyChangeSchema = z.object({
  status: z.literal(confirmed),
  changeRef: text,
});

/** Match the selection receipt to the member’s change reference. */
export const personalKeySelectionSchema = z.object({
  status: z.literal(selected),
  changeRef: text,
});

const profileUuid = z.uuid();
const personalOAuthChatSchema = z.strictObject({
  conversation: identifier,
  profileId: profileUuid,
  expiresAt: timestampSchema,
});
const savedPersonalOAuthConsentSchema = personalOAuthConsentSchema.extend({
  profileId: profileUuid,
  chat: personalOAuthChatSchema.optional(),
  expiresAt: timestampSchema.optional(),
});
const pendingPersonalOAuthSchema = z.strictObject({ profileId: profileUuid });

/** Restore a pending attempt or an unexpired consent prompt from browser storage. */
export const savedPersonalOAuthAttemptSchema = z.union([
  pendingPersonalOAuthSchema, savedPersonalOAuthConsentSchema,
]);

const nullableAssistantNameSchema = text.nullable();
const assistantSchema = z.object({
  assistantId: identifier,
  name: nullableAssistantNameSchema.optional(),
  canStartSession: z.boolean(),
});

/** Check the assistants presented to a member choosing who may use a key. */
export const keyAssistantListSchema = z.object({ rows: z.array(assistantSchema) });

/** Identify the recorded change to the assistants allowed to use a key. */
export const keyAssistantReceiptSchema = z.object({
  changeRef: identifier,
  sequence: revisionSchema,
});

/** Keep the request reference while the assistant choice is pending. */
export const pendingKeyAssistantSchema = z.object({ changeRef: identifier });

/** Keep only the profile fields a member can inspect before revoking a connection. */
export const personalProfileDetailSchema = personalProfileMetadataSchema.strip();

/** Require each personal profile to carry its saved selection separately from permission. */
const rowSchema = personalProfileDetailSchema.extend({
  ownerKind: personalOwner,
  selected: z.boolean(),
});

/** Check the page and its next cursor before appending any saved profiles. */
export const personalProfileListSchema = z.object({
  rows: z.array(rowSchema),
  next: text.nullable(),
  complete: z.boolean(),
});

/** Accept a status check only for a confirmed connection revocation. */
export const personalRevokeChangeSchema = z.object({
  status: z.literal(confirmed),
  changeRef: identifier,
  action: z.literal(ProfileControl.Revoke),
  eventType: z.literal(ProfileEventType.Revoked),
});

/** Require a saved sequence and the original reference on a revocation receipt. */
export const personalRevokeReceiptSchema = z.object({
  status: z.literal(ProfileControlResult.Revoked),
  changeRef: identifier,
  sequence: revisionSchema,
});

/** Recover only the profile ID and command reference after a lost reply. */
export const pendingPersonalRevokeSchema = z.object({
  profileId: identifier,
  changeRef: identifier,
});
