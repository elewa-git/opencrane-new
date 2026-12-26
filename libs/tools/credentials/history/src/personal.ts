/** @file Rebuild the saved reference and generation of one member's personal tool account. */
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { personalCreationSchema as savedSchema } from '@opencrane/events-connections/accounts';
import {
  connectionOAuthStartedDataSchema, connectionOAuthExchangeClaimedDataSchema,
  connectionRefreshStartedDataSchema,
} from '@opencrane/events-connections/oauth';
import {
  connectionOperationClosedDataSchema, ProfileEventType,
} from '@opencrane/events-connections/profiles';
import { refreshedOAuth, connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { sameSavedAccount } from '@opencrane/tools-credentials-profiles/account';

type Saved = z.infer<typeof savedSchema>;
interface State {
  status: 'unavailable' | 'saved_unverified';
  sequence: number;
  data?: Saved;
  lastGeneration: number;
  closedOperations: string[];
  refreshAttempt?: StoredEvent;
  refreshClaim?: StoredEvent;
}

/** Rebuild references only. Saving material does not prove the upstream account's identity. */
export function foldConnection(rows: StoredEvent[]): State {
  const silo = rows[0]?.event.silo;
  let state: State = { status: 'unavailable', sequence: 0, lastGeneration: 0,
    closedOperations: [] };
  for (const row of rows) {
    const parsed = savedSchema.safeParse(row.event.data);
    const previous = state;
    state = { status: 'unavailable', sequence: row.sequence, lastGeneration: 0,
      closedOperations: [] };
    const refreshTypes = ['connection.refresh_started', 'connection.oauth_exchange_claimed'];
    if (refreshTypes.includes(row.event.type)) {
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
    const first = previous.sequence === 0 && activation.generation === 1 &&
      row.event.type === 'connection.created' && activation.reason === 'bearer_create';
    const oauth = savedOAuth(rows, row, data, previous, silo);
    if (oauth) {
      state = { ...state, data, lastGeneration: activation.generation };
      continue;
    }
    const replacement = replacesSaved(previous, row, data, silo);
    if (first || replacement) {
      state = { status: 'saved_unverified', sequence: row.sequence, data,
        lastGeneration: activation.generation, closedOperations: previous.closedOperations };
    }
  }
  return state;
}
function applyRefreshRecord(previous: State, row: StoredEvent, silo?: string) {
  if (row.event.type === 'connection.refresh_started') {
    return applyRefreshStart(previous, row, silo);
  }
  return applyRefreshClaim(previous, row, silo);
}
function applyRefreshClaim(previous: State, row: StoredEvent, silo?: string): State | undefined {
  const parsed = connectionOAuthExchangeClaimedDataSchema.safeParse(row.event.data);
  const saved = previous.data;
  const original = previous.refreshAttempt;
  if (!parsed.success || !saved || !original || previous.refreshClaim) {
    return undefined;
  }
  const attempt = connectionRefreshStartedDataSchema.parse(original.event.data);
  const claimId = connectionOperationId(row.event.silo, row.event.subject,
    `${attempt.attemptId}-exchange`);
  const data = parsed.data;
  const expected = { ...data, userId: saved.userId, serverId: saved.serverId,
    connectionId: saved.activation.connectionId, profile: saved.profile,
    purpose: 'refresh', attemptId: attempt.attemptId, secretRef: saved.secretRef,
    uid: saved.activation.uid, resourceVersion: saved.activation.resourceVersion,
    expectedSequence: original.sequence, appendUntil: Date.parse(row.event.time) + 60_000 };
  if (row.event.silo !== silo || row.event.id !== claimId || row.event.commandId !== claimId ||
      row.sequence <= previous.sequence || previous.sequence !== original.sequence ||
      !sameOAuthProfile(row, data, original, saved) || !isDeepStrictEqual(data, expected)) {
    return undefined;
  }
  return { ...previous, sequence: row.sequence, refreshClaim: row };
}
function applyRefreshStart(previous: State, row: StoredEvent, silo?: string): State | undefined {
  const parsed = connectionRefreshStartedDataSchema.safeParse(row.event.data);
  const saved = previous.data;
  const activation = saved?.activation;
  if (!parsed.success || !saved || activation?.reason !== 'oauth_confirmed' ||
      previous.refreshAttempt) {
    return undefined;
  }
  const data = parsed.data;
  const attemptId = connectionOperationId(row.event.silo, row.event.subject,
    `${row.event.commandId}-refresh`);
  if (!row.event.commandId || row.event.silo !== silo ||
      !sameOAuthProfile(row, data, row, saved) ||
      row.event.subject !== `connection-${saved.userId}-${saved.serverId}-${saved.profile}` ||
      row.event.id !== attemptId || data.attemptId !== attemptId ||
      row.sequence <= previous.sequence ||
      !matchesRefreshGeneration(data, activation, previous.sequence)) {
    return undefined;
  }
  return { ...previous, sequence: row.sequence, refreshAttempt: row };
}
function matchesRefreshGeneration(data: z.infer<typeof connectionRefreshStartedDataSchema>,
  activation: Extract<Saved['activation'], { reason: 'oauth_confirmed' }>, sequence: number) {
  return data.expectedSequence === sequence && data.generation === activation.generation &&
    data.configurationDigest === activation.configurationDigest &&
    isDeepStrictEqual(data.scopes, activation.account.scopes);
}
// Keep OAuth unavailable to bearer selection, rotation and release until their own checks exist.
function savedOAuth(rows: StoredEvent[], row: StoredEvent, data: Saved,
  previous: State, silo?: string) {
  if (row.event.type === 'connection.refreshed') {
    return refreshedOAuth(previous, row, data, silo);
  }
  const start = rows[0];
  const claim = rows[1];
  if (!start || !claim || rows[2] !== row || row.event.type !== 'connection.created' ||
      data.activation.reason !== 'oauth_confirmed' || data.activation.generation !== 1 ||
      start.event.type !== 'connection.oauth_started' ||
      claim.event.type !== 'connection.oauth_exchange_claimed') {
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
  return oauthOrder(start, claim, row, started.data, claimed.data, data);
}
function sameOAuthProfile(preceding: StoredEvent,
  fields: { userId: string; serverId: string; profile: string; connectionId: string },
  row: StoredEvent, data: Saved) {
  return preceding.event.silo === row.event.silo &&
    preceding.event.subject === row.event.subject &&
    preceding.event.source === 'opencrane-server' &&
    preceding.event.principal?.kind === 'human' && preceding.event.principal.id === data.userId &&
    fields.userId === data.userId && fields.serverId === data.serverId &&
    fields.profile === data.profile && fields.connectionId === data.activation.connectionId;
}
function oauthOrder(start: StoredEvent, claim: StoredEvent, row: StoredEvent,
  attempt: z.infer<typeof connectionOAuthStartedDataSchema>,
  exchange: z.infer<typeof connectionOAuthExchangeClaimedDataSchema>, data: Saved) {
  const claimId = connectionOperationId(row.event.silo, row.event.subject,
    `${attempt.attemptId}-exchange`);
  const resultId = connectionOperationId(row.event.silo, row.event.subject, `${claimId}-result`);
  const operationId = connectionOperationId(row.event.silo, row.event.subject, `${resultId}-confirm`);
  return exchange.purpose === 'consent' &&
    exchange.attemptId === attempt.attemptId && start.event.id === attempt.attemptId &&
    claim.event.id === claimId && claim.event.commandId === claimId &&
    exchange.expectedSequence === start.sequence && claim.sequence > start.sequence &&
    row.sequence > claim.sequence && data.activation.expectedSequence === claim.sequence &&
    data.activation.operationId === operationId && row.event.commandId === start.event.commandId &&
    row.event.source === 'opencrane-server' &&
    data.activation.appendUntil === attempt.appendUntil && exchange.appendUntil === attempt.appendUntil;
}
function applyClosure(previous: State, row: StoredEvent, silo?: string): State | undefined {
  const parsed = connectionOperationClosedDataSchema.safeParse(row.event.data);
  if (!parsed.success) {
    return undefined;
  }
  const data = parsed.data;
  const subject = `connection-${data.userId}-${data.serverId}-${data.profile}`;
  if (row.event.subject !== subject || row.event.silo !== silo ||
      row.event.principal?.kind !== 'system' || row.event.principal.id !== 'models' ||
      data.expectedSequence !== previous.sequence || row.sequence <= previous.sequence ||
      Date.parse(row.event.time) <= data.appendUntil ||
      data.generation !== previous.lastGeneration + 1) {
    return undefined;
  }
  if (previous.sequence !== 0 && previous.status !== 'saved_unverified') {
    return undefined;
  }
  if (!closureMatchesProfile(data, previous.data)) {
    return undefined;
  }
  if (previous.closedOperations.includes(data.operationId)) {
    return undefined;
  }
  // Reserve the name permanently: the private journal pins each generation's original UID.
  return { ...previous, sequence: row.sequence, lastGeneration: data.generation,
    closedOperations: [...previous.closedOperations, data.operationId] };
}
function closureMatchesProfile(data: z.infer<typeof connectionOperationClosedDataSchema>,
  previous?: Saved) {
  if (!previous) {
    return true;
  }
  return previous.userId === data.userId && previous.serverId === data.serverId &&
    previous.profile === data.profile && previous.activation.operationId !== data.operationId;
}
function validIdentity(row: StoredEvent, data: Saved, expectedSequence: number) {
  const subject = `connection-${data.userId}-${data.serverId}-${data.profile}`;
  return row.event.subject === subject && row.event.principal?.kind === 'human' &&
    row.event.principal.id === data.userId && data.activation.changedBy === data.userId &&
    data.activation.operationId === row.event.id &&
    data.activation.expectedSequence === expectedSequence;
}
function replacesSaved(previous: State, row: StoredEvent, data: Saved, silo?: string) {
  if (previous.status !== 'saved_unverified' || !previous.data) {
    return false;
  }
  return row.event.type === 'connection.refreshed' &&
    data.activation.reason === 'bearer_rotation' &&
    data.activation.generation === previous.lastGeneration + 1 &&
    !previous.closedOperations.includes(data.activation.operationId) &&
    sameBindings(previous.data, data) && row.event.silo === silo &&
    sameSavedAccount(previous.data.activation, data.activation);
}
/** Keep rotations on the original profile, installation and endpoint. */
export function sameBindings(first: Saved, second: Saved) {
  return first.userId === second.userId && first.serverId === second.serverId &&
    first.profile === second.profile &&
    first.activation.connectionId === second.activation.connectionId &&
    first.activation.endpointDigest === second.activation.endpointDigest;
}
