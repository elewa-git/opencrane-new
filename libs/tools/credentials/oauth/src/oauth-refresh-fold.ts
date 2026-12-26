/** @file Check a replacement token against its saved attempt and claim during replay. */
import { sha256HexOfJson } from '@opencrane/events-digest';
import { isDeepStrictEqual } from 'node:util';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionOAuthExchangeClaimedDataSchema } from '@opencrane/events-connections/oauth';
import type { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import type { z } from 'zod';

type Created = z.infer<typeof connectionCreatedDataSchema>;
type Saved = Created & { activation: NonNullable<Created['activation']> };
type State = { sequence: number; data?: Saved;
  refreshAttempt?: StoredEvent; refreshClaim?: StoredEvent };

/** Identify one account operation across retries in the same silo and stream. */
export function connectionOperationId(silo: string, subject: string, changeRef: string) {
  return sha256HexOfJson([silo, subject, changeRef]);
}

/** Start renewal when a token has at most a minute left to run. */
export function oauthRefreshDue(expiresAt: number) {
  return Date.now() >= expiresAt - 60_000;
}

/** Rebuild a replacement only after its matching attempt and claim, without private effects. */
export function refreshedOAuth(previous: State, row: StoredEvent, data: Saved, silo?: string) {
  const claim = previous.refreshClaim;
  const attempt = previous.refreshAttempt;
  const saved = previous.data;
  const before = saved?.activation;
  const after = data.activation;
  if (!claim || !attempt || !saved || before?.reason !== 'oauth_confirmed' ||
      after.reason !== 'oauth_confirmed' || row.event.type !== 'connection.refreshed') {
    return false;
  }
  const resultId = connectionOperationId(row.event.silo, row.event.subject,
    `${claim.event.id}-result`);
  const operationId = connectionOperationId(row.event.silo, row.event.subject,
    `${resultId}-confirm`);
  const claimed = connectionOAuthExchangeClaimedDataSchema.parse(claim.event.data);
  const account = { ...before.account, expiresAt: after.account.expiresAt };
  const activation = { ...after, connectionId: before.connectionId,
    generation: before.generation + 1, endpointDigest: before.endpointDigest, operationId,
    expectedSequence: claim.sequence, appendUntil: claimed.appendUntil,
    configurationDigest: before.configurationDigest, account };
  const expected = { ...data, userId: saved.userId, serverId: saved.serverId,
    profile: saved.profile, activation };
  return row.event.silo === silo && row.event.source === 'opencrane-server' &&
    row.sequence > claim.sequence && previous.sequence === claim.sequence &&
    row.event.commandId === attempt.event.commandId && isDeepStrictEqual(data, expected);
}
