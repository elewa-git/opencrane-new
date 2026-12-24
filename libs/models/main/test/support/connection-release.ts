/** @file Prepare the assistant and the access evidence used by connection release checks. */

import { createHash } from 'node:crypto';
import { grantStream } from '@opencrane/authz';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { natsFixture } from '@opencrane/event-store/testing';
import { envelope } from '@opencrane/event-store/model-event';

/** Give the selected user a recorded assistant before requesting a credential. */
export async function seedKeyAssistant(nats: Awaited<ReturnType<typeof natsFixture>>,
  userId: string, assistantId = userId, kind: 'personal' | 'team' = 'personal') {
  const data = { assistantId, ownerId: userId, kind };
  const created = envelope('test', `assistant-${assistantId}`, 'assistant.created', data);
  await nats.seed([created]);
}

/** Pin the digest of an empty scope or missing account in a test receipt. */
export function releaseDigest(value: readonly [] | null) {
  const hash = createHash('sha256');
  hash.update(JSON.stringify(value));
  return hash.digest('hex');
}

/** Revoke a direct grant using either the current event shape or its older untyped form. */
export function revokeDirect(userId: string, typed = true) {
  const fields = { resourceType: 'mcp_server', resourceId: 'server',
    granteeId: userId, revokedBy: userId };
  let data: EventPayload = fields;
  if (typed) {
    data = { ...fields, granteeKind: 'member' };
  }
  return envelope('test', grantStream('mcp_server', 'server'), 'grant.revoked', data);
}
