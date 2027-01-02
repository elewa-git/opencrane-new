/**
 * @file Remove a kept access token once the saved account history proves that it has expired.
 */
import { isDeepStrictEqual } from 'node:util';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';

type Custody = ReturnType<typeof connectionCustody>;

export { retainedAccessStage };

/** Keep one access-only copy tied to the original saved generation. */
function retainedAccessStage(generation: ConnectionStage,
  expiresAt: number): ConnectionStage {
  const subject = `connection-${generation.userId}-${generation.serverId}-${generation.profileId}`;
  const operationId = connectionOperationId(generation.siloId, subject,
    `${generation.operationId}-retained-access`);
  return { ...generation, generation: 1, operationId, attemptId: operationId,
    attemptDigest: generation.endpointDigest, appendUntil: expiresAt };
}

/** Check the saved generation and its expiry before removing an access token. */
function isExpiredRetainedAccess(rows: StoredEvent[], candidate: ConnectionStage) {
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!;
    if (!['connection.created', 'connection.refreshed'].includes(row.event.type)) {
      continue;
    }
    const saved = foldConnection(rows.slice(0, index + 1)).data;
    const activation = saved?.activation;
    if (!saved || activation?.reason !== 'oauth_confirmed' ||
        activation.operationId !== row.event.id || Date.now() < activation.account.expiresAt) {
      continue;
    }
    const generation: ConnectionStage = { siloId: row.event.silo, userId: saved.userId,
      serverId: saved.serverId, connectionId: activation.connectionId,
      profileId: saved.profile, purpose: activation.purpose,
      generation: activation.generation, endpointDigest: activation.endpointDigest,
      operationId: activation.operationId, expectedSequence: activation.expectedSequence,
      appendUntil: activation.appendUntil };
    const retained = retainedAccessStage(generation, activation.account.expiresAt);
    if (isDeepStrictEqual(candidate, retained)) {
      return true;
    }
  }
  return false;
}

/** Delete only the access-only copy whose saved account proves its expiry. */
export async function retireExpiredAccess(custody: Pick<Custody, 'recover' | 'retire'>,
  rows: StoredEvent[], candidate: ConnectionStage) {
  const retained = { status: 'retained' as const };
  if (!isExpiredRetainedAccess(rows, candidate)) {
    return retained;
  }
  const recovered = await custody.recover(candidate);
  if (recovered.status !== 'recovered' || !recovered.identity) {
    return retained;
  }
  const removed = await custody.retire(candidate, recovered.identity);
  if (removed.status !== 'deleted') {
    return retained;
  }
  return { status: 'deleted' as const };
}
