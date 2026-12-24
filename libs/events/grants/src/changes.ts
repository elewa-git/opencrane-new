/** @file Distinguish the change recorded on a resource from its effect on a grant. */
import { z } from 'zod';

/** Identify which change to a shared resource the event store recorded. */
export const GrantEventType = {
  /** Record the recipient who received permission. */
  Given: 'grant.given',
  /** Record the withdrawal of a previously granted permission. */
  Revoked: 'grant.revoked',
} as const;

/** Check which grant operation an access change receipt confirms. */
export const grantEventTypeSchema = z.enum(Object.values(GrantEventType));

/** Describe the last recorded grant for a recipient, independently of current access checks. */
export const GrantState = {
  /** The latest record gives permission to this recipient. */
  Granted: 'granted',
  /** The latest record withdraws permission from this recipient. */
  Revoked: 'revoked',
} as const;

/** Check the saved state of a model or integration grant before showing it to an admin. */
export const grantStateSchema = z.enum(Object.values(GrantState));
