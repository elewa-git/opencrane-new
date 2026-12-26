/** @file Read private profile and selection replies returned by Server in these tests. */

import assert from 'node:assert/strict';
import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import { personalProfileMetadataSchema } from '@opencrane/protocol/personal-connections';

/** Keep expected response values independent of the code that prepares the HTTP reply. */
export const ConnectionExample = {
  /** Return the same safe reply for a missing profile and an unrecognised change. */
  Unconfirmed: 'unknown',
  /** Withhold private account details from an unauthorised requester. */
  Refused: 'refused',
  /** Hide internal errors while a service cannot confirm access. */
  Unavailable: 'unavailable',
  /** Use a session with no matching member in this silo. */
  Unmapped: 'unmapped',
  /** Issue the session for the organisation containing the saved profile. */
  Organisation: 'org-test',
  /** Save the first personal bearer token. */
  CreateToken: 'bearer_create',
  /** Replace a bearer token while keeping the same profile. */
  RotateToken: 'bearer_rotation',
  /** Record an account without verifying its external identity. */
  Unverified: 'saved_unverified',
  /** Confirm that an administrator blocked the connection. */
  Disabled: 'disabled',
  /** Confirm a saved account change after a retry. */
  Confirmed: 'confirmed',
  /** Request that an administrator block this account. */
  Disable: 'disable',
  /** Record the administrator’s block against the account. */
  BlockedAccount: 'connection.disabled',
  /** Mark the administrator as the reason calls cannot proceed. */
  BlockedByAdmin: 'admin_disabled',
  /** Withdraw the account at its owner’s request. */
  OwnerRequested: 'owner_requested',
  /** Present an account or session belonging to a different installation. */
  OtherSilo: 'foreign',
  /** Record withdrawal of a member’s access. */
  MemberRemoved: 'member.removed',
  /** Remove a member while permission is being checked. */
  Removed: 'removed',
  /** Read changes to the administrator’s membership. */
  AdminStream: 'member-admin',
  /** Read changes to the owner’s membership. */
  MemberStream: 'member-alice',
  /** Read live changes to ownership in this silo. */
  OwnershipStream: 'ownership-test',
  /** Simulate a slow history read before the short write deadline. */
  SlowRead: 'slow',
  /** Select an account held by the company. */
  Company: 'company',
  /** Substitute a different silo in a saved record. */
  SiloField: 'silo',
  /** Confirm a saved choice of profile. */
  Selected: 'selected',
  /** Remove the current profile selection. */
  Clear: 'clear',
  /** Confirm that a saved selection has been cleared. */
  Cleared: 'cleared',
  /** Ask to withdraw an existing account. */
  Revoke: 'revoke',
  /** Try an account that is absent from the saved history. */
  Missing: 'missing',
} as const;

const refused = z.strictObject({
  status: z.enum([
    ConnectionExample.Refused, ConnectionExample.Unconfirmed, ConnectionExample.Unavailable,
  ]),
});
const integer = z.int();
const command = z.strictObject({
  status: z.enum([ConnectionExample.Selected, ConnectionExample.Cleared, ConnectionExample.Disabled]),
  changeRef: z.string(),
  sequence: integer.positive(),
});
const change = z.object({
  status: z.literal(ConnectionExample.Confirmed),
  changeRef: z.string(),
  sequence: integer.positive(),
  action: z.string(),
});
const confirmed = change.catchall(z.json());
const controlled = personalProfileMetadataSchema.extend({ controlRevision: integer.nonnegative() });

/** Check that even a failed request cannot expose the private credential or a cached response. */
export function checkPrivacy(
  response: LightMyRequestResponse,
  logs: string[],
  canary: string,
)
{
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.ok(!response.body.includes(canary));
  const messages = logs.join('\n');
  assert.ok(!messages.includes(canary));
}

/** Read a refusal and reject extra fields that could reveal a private account. */
export function refusalReply(response: LightMyRequestResponse)
{
  return refused.parse(response.json());
}

/** Reject private details or additional fields in a successful profile read. */
export function profileReply(response: LightMyRequestResponse)
{
  return personalProfileMetadataSchema.parse(response.json());
}

/** Require a control revision before an administrator attempts to disable the profile. */
export function adminReply(response: LightMyRequestResponse)
{
  return controlled.parse(response.json());
}

/** Read the exact acknowledgement of a selection, clearance or block. */
export function commandReply(response: LightMyRequestResponse)
{
  return command.parse(response.json());
}

/** Read a recovered change and preserve all its fields for comparison with the first reply. */
export function changeReply(response: LightMyRequestResponse)
{
  return confirmed.parse(response.json());
}
