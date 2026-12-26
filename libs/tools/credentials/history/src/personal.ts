/** @file Rebuild the saved reference and generation of one member's personal tool account. */
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  AccountEventType, ActivationReason, personalCreationSchema as savedSchema,
} from '@opencrane/events-connections/accounts';
import {
  connectionOAuthStartedDataSchema, connectionOAuthExchangeClaimedDataSchema,
  connectionRefreshStartedDataSchema, OAuthEventType, OAuthExchangePurpose,
} from '@opencrane/events-connections/oauth';
import {
  connectionOperationClosedDataSchema, ProfileEventType,
} from '@opencrane/events-connections/profiles';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { personalProfileMetadataSchema } from '@opencrane/protocol/personal-connections';
import { refreshedOAuth, connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import type { SavedAccount } from '@opencrane/tools-credentials-oauth/refresh/types';
import { sameSavedAccount } from '@opencrane/tools-credentials-profiles/account';

import type {
  ConsentEvidence, ProfileFields, ProfileHistory,
} from './personal.types.ts';

/** Keep personal profile states consistent with the values reported to members. */
const profileStatus = personalProfileMetadataSchema.shape.status.enum;

/** A worker has one minute to record a replacement for the token it claimed. */
const refreshClaimLifetimeMs = 60_000;

/** A new bearer key or consent result always starts at generation one. */
const firstGeneration = 1;

/** Before the first saved event, no stream position has been assigned. */
const emptyStream = 0;

/** Retain the last observed position even if that record cannot identify a saved account. */
function unavailableProfile(sequence: number): ProfileHistory
{
  return { status: profileStatus.unavailable, sequence, lastGeneration: 0, closedOperations: [] };
}

/** Identify the stream that owns this member's saved profile. */
function profileSubject(profile: Pick<SavedAccount, 'userId' | 'serverId' | 'profile'>)
{
  return `connection-${profile.userId}-${profile.serverId}-${profile.profile}`;
}

/** Bind the exchange claim to the attempt on this profile stream. */
function exchangeId(row: StoredEvent, attemptId: string)
{
  return connectionOperationId(row.event.silo, row.event.subject, `${attemptId}-exchange`);
}

/** Rebuild references only. Saving material does not prove the upstream account's identity. */
export function foldConnection(rows: StoredEvent[]): ProfileHistory
{
  const silo = rows[0]?.event.silo;
  let state = unavailableProfile(emptyStream);
  for (const row of rows) {
    const parsed = savedSchema.safeParse(row.event.data);
    const previous = state;
    state = unavailableProfile(row.sequence);
    if (row.event.type === OAuthEventType.RefreshStarted ||
        row.event.type === OAuthEventType.ExchangeClaimed) {
      state = applyRefreshRecord(previous, row, silo) ?? state;
      continue;
    }
    if (row.event.type === ProfileEventType.OperationClosed) {
      state = applyClosure(previous, row, silo) ?? state;
      continue;
    }
    if (!parsed.success) {
      continue;
    }
    const data = parsed.data;
    const activation = data.activation;
    if (!validIdentity(row, data, previous.sequence)) {
      continue;
    }
    const first = createsBearer(previous, row, data);
    const oauth = savedOAuth(rows, row, data, previous, silo);
    if (oauth) {
      state = { ...state, data, lastGeneration: activation.generation };
      continue;
    }
    const replacement = replacesSaved(previous, row, data, silo);
    if (first || replacement) {
      state = {
        status: profileStatus.saved_unverified,
        sequence: row.sequence,
        data,
        lastGeneration: activation.generation,
        closedOperations: previous.closedOperations,
      };
    }
  }
  return state;
}

/** Keep the previous activation only when the next step belongs to its renewal. */
function applyRefreshRecord(previous: ProfileHistory, row: StoredEvent, silo?: string)
{
  if (row.event.type === OAuthEventType.RefreshStarted) {
    return applyRefreshStart(previous, row, silo);
  }
  return applyRefreshClaim(previous, row, silo);
}

/** Accept a single claim on the recorded attempt with its exact reference and deadline. */
function applyRefreshClaim(
  previous: ProfileHistory, row: StoredEvent, silo?: string,
): ProfileHistory | undefined
{
  const parsed = connectionOAuthExchangeClaimedDataSchema.safeParse(row.event.data);
  const saved = previous.data;
  const original = previous.refreshAttempt;
  if (!parsed.success || !saved || !original || previous.refreshClaim) {
    return undefined;
  }
  const attempt = connectionRefreshStartedDataSchema.parse(original.event.data);
  const claimId = exchangeId(row, attempt.attemptId);
  const data = parsed.data;
  const expected = {
    ...data,
    userId: saved.userId,
    serverId: saved.serverId,
    connectionId: saved.activation.connectionId, profile: saved.profile,
    purpose: OAuthExchangePurpose.Refresh,
    attemptId: attempt.attemptId,
    secretRef: saved.secretRef,
    uid: saved.activation.uid, resourceVersion: saved.activation.resourceVersion,
    expectedSequence: original.sequence,
    appendUntil: Date.parse(row.event.time) + refreshClaimLifetimeMs,
  };
  if (row.event.silo !== silo || row.event.id !== claimId || row.event.commandId !== claimId ||
      row.sequence <= previous.sequence || previous.sequence !== original.sequence ||
      !sameOAuthProfile(row, data, original, saved) || !isDeepStrictEqual(data, expected)) {
    return undefined;
  }
  return { ...previous, sequence: row.sequence, refreshClaim: row };
}

/** Match the renewal command to the active OAuth profile before keeping the attempt. */
function applyRefreshStart(
  previous: ProfileHistory, row: StoredEvent, silo?: string,
): ProfileHistory | undefined
{
  const parsed = connectionRefreshStartedDataSchema.safeParse(row.event.data);
  const saved = previous.data;
  const activation = saved?.activation;
  if (!parsed.success || !saved || activation?.reason !== ActivationReason.OAuthConfirmed ||
      previous.refreshAttempt) {
    return undefined;
  }
  const data = parsed.data;
  const attemptId = connectionOperationId(row.event.silo, row.event.subject,
    `${row.event.commandId}-refresh`);
  if (!row.event.commandId || row.event.silo !== silo ||
      !sameOAuthProfile(row, data, row, saved) ||
      row.event.subject !== profileSubject(saved) ||
      row.event.id !== attemptId || data.attemptId !== attemptId ||
      row.sequence <= previous.sequence ||
      !matchesRefreshGeneration(data, activation, previous.sequence)) {
    return undefined;
  }
  return { ...previous, sequence: row.sequence, refreshAttempt: row };
}

/** Require the generation, settings, scopes and position the member selected. */
function matchesRefreshGeneration(
  data: z.infer<typeof connectionRefreshStartedDataSchema>,
  activation: Extract<SavedAccount['activation'], { reason: typeof ActivationReason.OAuthConfirmed }>,
  sequence: number,
)
{
  return data.expectedSequence === sequence && data.generation === activation.generation &&
    data.configurationDigest === activation.configurationDigest &&
    isDeepStrictEqual(data.scopes, activation.account.scopes);
}

/** Record sign-in evidence without making it available to bearer key selection. */
function savedOAuth(rows: StoredEvent[], row: StoredEvent, data: SavedAccount,
  previous: ProfileHistory, silo?: string)
{
  if (row.event.type === AccountEventType.Refreshed) {
    return refreshedOAuth(previous, row, data, silo);
  }
  const start = rows[0];
  const claim = rows[1];
  if (!start || !claim || rows[2] !== row ||
      row.event.type !== AccountEventType.Created ||
      data.activation.reason !== ActivationReason.OAuthConfirmed ||
      data.activation.generation !== firstGeneration ||
      start.event.type !== OAuthEventType.Started ||
      claim.event.type !== OAuthEventType.ExchangeClaimed) {
    return false;
  }
  const started = connectionOAuthStartedDataSchema.safeParse(start.event.data);
  const claimed = connectionOAuthExchangeClaimedDataSchema.safeParse(claim.event.data);
  if (!started.success || !claimed.success) {
    return false;
  }
  if (!sameOAuthProfile(start, started.data, row, data) ||
      !sameOAuthProfile(claim, claimed.data, row, data)) {
    return false;
  }
  const consent = { start, claim, attempt: started.data, exchange: claimed.data };
  return oauthOrder(consent, row, data);
}

/** Require the member and profile that requested the exchange on this same stream. */
function sameOAuthProfile(preceding: StoredEvent,
  fields: ProfileFields,
  row: StoredEvent, data: SavedAccount)
{
  return preceding.event.silo === row.event.silo &&
    preceding.event.subject === row.event.subject &&
    preceding.event.source === EventSource.Server &&
    preceding.event.principal?.kind === PrincipalKind.Human &&
    preceding.event.principal.id === data.userId &&
    fields.userId === data.userId && fields.serverId === data.serverId &&
    fields.profile === data.profile && fields.connectionId === data.activation.connectionId;
}

/** Require the original exchange, command and deadline for a saved consent result. */
function oauthOrder(consent: ConsentEvidence, row: StoredEvent, data: SavedAccount)
{
  const { start, claim, attempt, exchange } = consent;
  const claimId = exchangeId(row, attempt.attemptId);
  const resultId = connectionOperationId(row.event.silo, row.event.subject, `${claimId}-result`);
  const operationId = connectionOperationId(row.event.silo, row.event.subject, `${resultId}-confirm`);
  return exchange.purpose === OAuthExchangePurpose.Consent &&
    exchange.attemptId === attempt.attemptId && start.event.id === attempt.attemptId &&
    claim.event.id === claimId && claim.event.commandId === claimId &&
    exchange.expectedSequence === start.sequence && claim.sequence > start.sequence &&
    row.sequence > claim.sequence && data.activation.expectedSequence === claim.sequence &&
    data.activation.operationId === operationId && row.event.commandId === start.event.commandId &&
    row.event.source === EventSource.Server &&
    data.activation.appendUntil === attempt.appendUntil &&
    exchange.appendUntil === attempt.appendUntil;
}

/** Reserve an expired generation only once and keep the previous saved reference. */
function applyClosure(
  previous: ProfileHistory, row: StoredEvent, silo?: string,
): ProfileHistory | undefined
{
  const parsed = connectionOperationClosedDataSchema.safeParse(row.event.data);
  if (!parsed.success) {
    return undefined;
  }
  const data = parsed.data;
  const subject = profileSubject(data);
  if (row.event.subject !== subject || row.event.silo !== silo ||
      row.event.principal?.kind !== PrincipalKind.System ||
      row.event.principal.id !== EventSource.Models ||
      data.expectedSequence !== previous.sequence || row.sequence <= previous.sequence ||
      Date.parse(row.event.time) <= data.appendUntil ||
      data.generation !== previous.lastGeneration + 1) {
    return undefined;
  }
  if (previous.sequence !== emptyStream && previous.status !== profileStatus.saved_unverified) {
    return undefined;
  }
  if (!closureMatchesProfile(data, previous.data)) {
    return undefined;
  }
  if (previous.closedOperations.includes(data.operationId)) {
    return undefined;
  }
  // Reserve the operation ID because the journal keeps the original credential for each generation.
  return { ...previous, sequence: row.sequence, lastGeneration: data.generation,
    closedOperations: [...previous.closedOperations, data.operationId] };
}

/** Never let a closure invalidate the active operation or another profile. */
function closureMatchesProfile(data: z.infer<typeof connectionOperationClosedDataSchema>,
  previous?: SavedAccount)
{
  if (!previous) {
    return true;
  }
  return previous.userId === data.userId && previous.serverId === data.serverId &&
    previous.profile === data.profile && previous.activation.operationId !== data.operationId;
}

/** Match each activation to its stream, member, operation and previous position. */
function validIdentity(row: StoredEvent, data: SavedAccount, expectedSequence: number)
{
  const subject = profileSubject(data);
  return row.event.subject === subject && row.event.principal?.kind === PrincipalKind.Human &&
    row.event.principal.id === data.userId && data.activation.changedBy === data.userId &&
    data.activation.operationId === row.event.id &&
    data.activation.expectedSequence === expectedSequence;
}

/** Allow the first bearer key only at the start of an empty profile stream. */
function createsBearer(previous: ProfileHistory, row: StoredEvent, data: SavedAccount)
{
  return previous.sequence === emptyStream &&
    data.activation.generation === firstGeneration &&
    row.event.type === AccountEventType.Created &&
    data.activation.reason === ActivationReason.BearerCreate;
}

/** Accept the next bearer key only for the same profile and verified account. */
function replacesSaved(
  previous: ProfileHistory, row: StoredEvent, data: SavedAccount, silo?: string,
)
{
  if (previous.status !== profileStatus.saved_unverified || !previous.data) {
    return false;
  }
  return row.event.type === AccountEventType.Refreshed &&
    data.activation.reason === ActivationReason.BearerRotation &&
    data.activation.generation === previous.lastGeneration + 1 &&
    !previous.closedOperations.includes(data.activation.operationId) &&
    sameBindings(previous.data, data) && row.event.silo === silo &&
    sameSavedAccount(previous.data.activation, data.activation);
}

/** Keep rotations on the original profile, installation and endpoint. */
export function sameBindings(first: SavedAccount, second: SavedAccount)
{
  return first.userId === second.userId && first.serverId === second.serverId &&
    first.profile === second.profile &&
    first.activation.connectionId === second.activation.connectionId &&
    first.activation.endpointDigest === second.activation.endpointDigest;
}
