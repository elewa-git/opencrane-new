/**
 * @file
 * Match one saved grant to the person, assistant or group that asks for Memory.
 *
 * The access check replays these events itself, so a permission left behind in the permission
 * service cannot open someone's notes.
 */
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { GrantEventType } from '@opencrane/events-grants/changes';

const grantFields = grantRevokedDataSchema.pick({
  resourceType: true, resourceId: true, granteeKind: true, granteeId: true,
});

/** Read who a saved grant or removal names. Older removals may leave out the kind. */
export const savedGrant = grantFields.strip();

/** Name the kinds of member, assistant and team that a grant can be given to. */
export const grantees = grantGivenDataSchema.shape.granteeKind.enum;

/** A missing requester group cannot match a grant, even on an old revocation. */
export function matchesGrantee(fields: z.infer<typeof savedGrant>, id: string | undefined,
  kind: keyof typeof grantees, legacyRevocation: boolean)
{
  if (!id || fields.granteeId !== id)
    return false;
  return fields.granteeKind === kind || legacyRevocation;
}

/** Ignore events from a different installation or resource before applying the grant. */
export function isResourceGrant(event: StoredEvent['event'], fields: z.infer<typeof savedGrant>,
  silo: string, resourceType: string, resourceId: string)
{
  if (event.silo !== silo || fields.resourceType !== resourceType || fields.resourceId !== resourceId)
    return false;
  return event.type === GrantEventType.Given || event.type === GrantEventType.Revoked;
}
