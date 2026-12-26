/** @file Check a replacement token against its saved attempt and claim during replay. */
import { isDeepStrictEqual } from 'node:util';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { AccountEventType, ActivationReason } from '@opencrane/events-connections/accounts';
import { connectionOAuthExchangeClaimedDataSchema } from '@opencrane/events-connections/oauth';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { EventSource } from '@opencrane/events-envelope';

import type { RefreshHistory, SavedAccount } from './oauth-refresh.types.ts';

const renewalLeadTimeMs = 60_000;

/** Identify one account operation across retries in the same silo and stream. */
export function connectionOperationId(silo: string, subject: string, changeRef: string): string
{
  const fields = [silo, subject, changeRef];
  return sha256HexOfJson(fields);
}

/** Start renewal when a token has at most a minute left to run. */
export function oauthRefreshDue(expiresAt: number): boolean
{
  return Date.now() >= expiresAt - renewalLeadTimeMs;
}

/** Derive the final activation ID from the consent or renewal claim on this profile stream. */
export function oauthConfirmationId(silo: string, subject: string, claimId: string): string
{
  const resultId = connectionOperationId(silo, subject, `${claimId}-result`);
  return connectionOperationId(silo, subject, `${resultId}-confirm`);
}

/** Reject replay unless the renewal belongs to this account, attempt and latest claim. */
export function refreshedOAuth(
  previous: RefreshHistory,
  row: StoredEvent,
  data: SavedAccount,
  silo?: string,
): boolean
{
  const claim = previous.refreshClaim;
  const attempt = previous.refreshAttempt;
  const saved = previous.data;
  if (!claim || !attempt || !saved)
    return false;
  if (saved.activation?.reason !== ActivationReason.OAuthConfirmed)
    return false;
  if (data.activation.reason !== ActivationReason.OAuthConfirmed)
    return false;
  if (row.event.type !== AccountEventType.Refreshed)
    return false;

  const before = saved.activation;
  const after = data.activation;
  const operationId = oauthConfirmationId(row.event.silo, row.event.subject, claim.event.id);
  const claimed = connectionOAuthExchangeClaimedDataSchema.parse(claim.event.data);
  const account = { ...before.account, expiresAt: after.account.expiresAt };
  const activation = {
    ...after,
    connectionId: before.connectionId,
    generation: before.generation + 1,
    endpointDigest: before.endpointDigest,
    operationId,
    expectedSequence: claim.sequence,
    appendUntil: claimed.appendUntil,
    configurationDigest: before.configurationDigest,
    account,
  };
  const expected = {
    ...data,
    userId: saved.userId,
    serverId: saved.serverId,
    profile: saved.profile,
    activation,
  };
  if (row.event.silo !== silo || row.event.source !== EventSource.Server)
    return false;
  if (!(row.sequence > claim.sequence) || previous.sequence !== claim.sequence)
    return false;
  if (row.event.commandId !== attempt.event.commandId)
    return false;
  return isDeepStrictEqual(data, expected);
}
