/** @file Distinguish the change recorded on a resource from its effect on a grant. */
import { z } from 'zod';

/** Identify permission changes when reading the history of a resource. */
export const grantEventPrefix = 'grant.';

/** Identify which change to a shared resource the event store recorded. */
export const GrantEventType = {
  /** Record the recipient who received permission. */
  Given: `${grantEventPrefix}given`,
  /** Record the withdrawal of a previously granted permission. */
  Revoked: `${grantEventPrefix}revoked`,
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

/** Describe the change an administrator requests before a grant event is recorded. */
export const GrantAction = {
  /** Give the recipient permission to use the resource. */
  Grant: 'grant',
  /** Withdraw the recipient's permission. */
  Revoke: 'revoke',
} as const;

/** Accept the same commands for changing model and tool permissions. */
export const grantActionSchema = z.enum(Object.values(GrantAction));

/** Identify the grant needed to read facts from the selected collection. */
export const readFacts = 'memory_read';

/** Identify the grant needed to write facts to the selected collection. */
export const writeFacts = 'memory_write';
