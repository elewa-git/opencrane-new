/** @file Prepare the assistant and the access evidence used by connection release checks. */

import { createHash } from 'node:crypto';
import { grantStream } from '@opencrane/authz/members';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { natsFixture } from '@opencrane/event-store/testing';
import { envelope } from '@opencrane/event-store/model-event';

/** Keep independent examples of the assistant kinds accepted by connection checks. */
const Assistant = {
  Personal: 'personal',
  Team: 'team',
} as const;
type AssistantKind = (typeof Assistant)[keyof typeof Assistant];

/** A member's direct grant is distinct from the team's access to the same tool. */
const grantResource = 'mcp_server';
const directGrantee = 'member';

/** Give the selected user a recorded assistant before requesting a credential. */
export async function seedKeyAssistant(nats: Awaited<ReturnType<typeof natsFixture>>,
  userId: string, assistantId = userId, kind: AssistantKind = Assistant.Personal)
{
  const data = { assistantId, ownerId: userId, kind };
  const created = envelope('test', `assistant-${assistantId}`, 'assistant.created', data);
  await nats.seed([created]);
}

/** Pin the digest of an empty scope or missing account in a test receipt. */
export function releaseDigest(value: readonly [] | null)
{
  const hash = createHash('sha256');
  hash.update(JSON.stringify(value));
  return hash.digest('hex');
}

/** Revoke a direct grant using either the current event shape or its older untyped form. */
export function revokeDirect(userId: string, typed = true)
{
  const fields = { resourceType: grantResource, resourceId: 'server',
    granteeId: userId, revokedBy: userId };
  let data: EventPayload = fields;
  if (typed) {
    data = { ...fields, granteeKind: directGrantee };
  }
  const subject = grantStream(grantResource, 'server');
  return envelope('test', subject, 'grant.revoked', data);
}
