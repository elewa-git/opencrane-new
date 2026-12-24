/** @file Check the records that create an organisation and change membership or team access. */
import { z } from 'zod';

import { hasNoNul, id, reasonCodeSchema } from '@opencrane/events-fields';

/** Keep the roles accepted for invitations and role changes in step. */
const roleSchema = z.enum(['owner', 'admin', 'member']);

/** Keep the name supplied when the organisation first installed its silo. */
export const orgCreatedDataSchema = z.object({ orgName: id }).strict();

/** Read new invitations and older records without an identity or expiry time. */
export const memberInvitedDataSchema = z
  .object({
    memberId: id, // pre-allocated so later member.* events share one subject
    email: z.email(),
    role: roleSchema,
    invitedBy: id,
    invitationId: id,
    // Older invitations replay, but cannot be accepted without both fields.
    invitedIdentity: z.object({ issuer: z.url(), sub: id }).strict().optional(),
    expiresAt: z.iso.datetime({ offset: true }).optional(),
    personalAssistant: z.enum(['provision', 'none']).optional(),
  })
  .strict();

/** Check who accepted an invitation and retain records that predate identity binding. */
export const memberJoinedDataSchema = z
  .object({
    memberId: z.string().min(1),
    email: z.email(),
    displayName: z.string().min(1),
    role: z.enum(['owner', 'admin', 'member']),
    // Optional for older events. The server acceptance command always sets it.
    invitationId: z.string().min(1).optional(),
    personalAssistant: z.enum(['provision', 'none']).optional(),
    identity: z.object({ issuer: z.url(), sub: z.string().min(1) }).strict().optional(),
  })
  .strict();

/** Describe the fields available after a saved acceptance passes validation. */
export type MemberJoinedData = z.infer<typeof memberJoinedDataSchema>;

/** Record the old role as well as the change authorised by an administrator. */
export const memberRoleChangedDataSchema = z
  .object({ memberId: id, previousRole: roleSchema, newRole: roleSchema, changedBy: id })
  .strict();

/** Keep the removal reason and review revision when the writer supplied them. */
export const memberRemovedDataSchema = z
  .object({ memberId: id, removedBy: id, reason: reasonCodeSchema.optional(),
    reviewRevision: z.string().regex(/^[a-f0-9]{64}$/u).optional() })
  .strict();

/** Identify a new team and where its membership is managed. */
export const teamCreatedDataSchema = z.object({
  teamId: id, name: id.refine(hasNoNul), createdBy: id,
  membershipSource: z.enum(['local', 'identity_provider']).optional(),
}).strict();

/** Identify who added a member and whether a directory supplied the change. */
export const teamMemberAddedDataSchema = z
  .object({ teamId: id, memberId: id, addedBy: id, membershipSource: z.enum(['local', 'identity_provider']).optional() })
  .strict();

/** Identify the team, the departing member and who removed them. */
export const teamMemberRemovedDataSchema = z
  .object({ teamId: id, memberId: id, removedBy: id })
  .strict();
