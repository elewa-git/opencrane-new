/** @file Check profile selection, revocation, administrative blocks and company opt-in. */
import { z } from 'zod';

import { connectionId, digestSchema, id } from './identifiers.ts';

/** Identify the revoked personal profile and who revoked it. */
export const connectionRevokedDataSchema = z
  .object({ userId: id, serverId: id, profile: id, revokedBy: id,
    expectedSequence: z.int().nonnegative().optional(),
    reason: z.literal('owner_requested').optional() })
  .strict();

/** Require the administrator and profile position that authorised disabling access. */
export const connectionDisabledDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, profile: connectionId,
  disabledBy: connectionId, expectedSequence: z.int().nonnegative(),
  reason: z.literal('admin_disabled'),
});

/** Close a pending credential change when its time to append has passed. */
export const connectionOperationClosedDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, profile: connectionId,
  operationId: connectionId, generation: z.int().positive(),
  expectedSequence: z.int().nonnegative(), appendUntil: z.int().positive(),
  reason: z.literal('append_deadline_passed'),
});

const selectionFields = { userId: connectionId, serverId: connectionId, connectionId,
  expectedSequence: z.int().nonnegative() };
/** Check a profile choice or clear the recorded choice for a member. */
export const connectionSelectedDataSchema = z.union([
  z.strictObject({ ...selectionFields, action: z.literal('select'),
    profileId: connectionId, profileRevision: z.int().positive(),
    ownerKind: z.literal('personal').optional(),
    allowedAssistantIds: z.array(connectionId).max(100).optional() }),
  z.strictObject({ ...selectionFields, action: z.literal('select'),
    profileId: connectionId, profileRevision: z.int().positive(), ownerKind: z.literal('company'),
    siloId: connectionId, generation: z.int().positive(), accountDigest: digestSchema }),
  z.strictObject({ ...selectionFields, action: z.literal('clear') }),
]);

/** Record whether a company account is enabled for the specified server registration. */
export const companyOptInSetDataSchema = z.strictObject({
  serverId: connectionId, connectionId, registrationRevision: z.int().positive(),
  enabled: z.boolean(), changedBy: connectionId, expectedSequence: z.int().nonnegative(),
});
