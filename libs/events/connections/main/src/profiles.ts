/** @file Check profile selection, revocation, administrative blocks and company opt-in. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';
import { recordIdSchema as connectionId } from '@opencrane/events-fields/ids';

import {
  ConnectionOwner,
  digestSchema,
  expectedSequenceSchema,
  revisionSchema,
  timestampSchema,
} from './identifiers.ts';

/** Name the saved changes that decide which account a member may use. */
export const ProfileEventType = {
  /** Record which profile a member chose or that the member cleared the choice. */
  Selected: 'connection.selected',
  /** Record a member withdrawing their own account. */
  Revoked: 'connection.revoked',
  /** Record an administrator blocking personal access. */
  Disabled: 'connection.disabled',
  /** Mark an unfinished credential change as closed. */
  OperationClosed: 'connection.operation_closed',
  /** Record company opt-in for a specific tool registration. */
  CompanyOptInSet: 'connection.company_opt_in_set',
} as const;

/** Distinguish the reasons for ending access or closing a pending change. */
export const ProfileReason = {
  /** The owner withdrew a profile. */
  OwnerRequested: 'owner_requested',
  /** An administrator blocked access to personal profiles on the server. */
  AdminDisabled: 'admin_disabled',
  /** The command can no longer save its pending credential change. */
  AppendDeadlinePassed: 'append_deadline_passed',
} as const;

/** Distinguish a member disconnecting one profile from an administrator blocking its use. */
export const ProfileControl = {
  /** The owner disconnects a saved account. */
  Revoke: 'revoke',
  /** An administrator prevents access to the profile. */
  Disable: 'disable',
} as const;

/** Identify the change the server confirmed for the supplied reference. */
export const ProfileControlResult = {
  /** The owner revoked the profile at the requested revision. */
  Revoked: 'revoked',
  /** An administrator blocked the profile. */
  Disabled: 'disabled',
} as const;

/** Describe what saved company account records establish before checking the live credential. */
export const CompanyProfileStatus = {
  /** No consistent account history was found. */
  Unavailable: 'unavailable',
  /** The account has a stored credential whose identity still needs checking. */
  SavedUnverified: 'saved_unverified',
  /** The sign-in confirmed the account for this generation. */
  Verified: 'verified',
} as const;

/** Choose whether a member is selecting a specific revision or removing their choice. */
export const ProfileAction = {
  /** Use one account revision, subject to current access checks. */
  Select: 'select',
  /** Remove the previous selection without naming a replacement. */
  Clear: 'clear',
} as const;

const maximumAssistantCount = 100;
const assistantIds = z.array(connectionId);
const allowedAssistantIds = assistantIds.max(maximumAssistantCount);
const personal = z.literal(ConnectionOwner.Personal);
const ownerRequest = z.literal(ProfileReason.OwnerRequested);
const revokedProfile = z.object({
  userId: id,
  serverId: id,
  profile: id,
  revokedBy: id,
  expectedSequence: expectedSequenceSchema.optional(),
  reason: ownerRequest.optional(),
});

/** Identify the revoked personal profile and who revoked it. */
export const connectionRevokedDataSchema = revokedProfile.strict();

/** Require the administrator and profile position that authorised disabling access. */
export const connectionDisabledDataSchema = z.strictObject({
  userId: connectionId,
  serverId: connectionId,
  profile: connectionId,
  disabledBy: connectionId,
  expectedSequence: expectedSequenceSchema,
  reason: z.literal(ProfileReason.AdminDisabled),
});

/** Close a pending credential change when its time to append has passed. */
export const connectionOperationClosedDataSchema = z.strictObject({
  userId: connectionId,
  serverId: connectionId,
  profile: connectionId,
  operationId: connectionId,
  generation: revisionSchema,
  expectedSequence: expectedSequenceSchema,
  appendUntil: timestampSchema,
  reason: z.literal(ProfileReason.AppendDeadlinePassed),
});

const selectionFields = {
  userId: connectionId,
  serverId: connectionId,
  connectionId,
  expectedSequence: expectedSequenceSchema,
};

const selectedProfile = {
  ...selectionFields,
  action: z.literal(ProfileAction.Select),
  profileId: connectionId,
  profileRevision: revisionSchema,
};

const personalChoice = z.strictObject({
  ...selectedProfile,
  ownerKind: personal.optional(),
  allowedAssistantIds: allowedAssistantIds.optional(),
});

const companyChoice = z.strictObject({
  ...selectedProfile,
  ownerKind: z.literal(ConnectionOwner.Company),
  siloId: connectionId,
  generation: revisionSchema,
  accountDigest: digestSchema,
});

const clearedChoice = z.strictObject({
  ...selectionFields,
  action: z.literal(ProfileAction.Clear),
});

/** Check a profile choice or clear the recorded choice for a member. */
export const connectionSelectedDataSchema = z.union([personalChoice, companyChoice, clearedChoice]);

/** Record whether a company account is enabled for the specified server registration. */
export const companyOptInSetDataSchema = z.strictObject({
  serverId: connectionId,
  connectionId,
  registrationRevision: revisionSchema,
  enabled: z.boolean(),
  changedBy: connectionId,
  expectedSequence: expectedSequenceSchema,
});
