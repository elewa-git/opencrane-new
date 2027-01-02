/**
 * @file Turn a verified sign-in into the member's first saved account.
 * This is the last step after the provider has replied. It stores the credential privately, then
 * records the account. A repeated request returns the first receipt and stores nothing new.
 */
import { oauthFailureSchema } from '@opencrane/tools-accounts-oauth-start/failure';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import type { Db } from '@opencrane/projections/db';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import type { PersonalOAuthDependencies } from '@opencrane/tools-accounts/options';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { verifyOAuthIdentity } from '@opencrane/tools-accounts-oauth-identity';
import { oauthProviderReplySchema } from '@opencrane/tools-accounts-oauth-provider/exchange';
import { oauthConfigurationDigest } from '@opencrane/tools-credentials-oauth/configuration';
import { inputSchema, sessionSchema } from '@opencrane/tools-accounts-oauth-start/request';
import { personalOAuthEvidence } from './oauth-worker.ts';

type Custody = Pick<PersonalOAuthDependencies['custody'],
  'readAttempt' | 'stage'>;
type Evidence = NonNullable<ReturnType<typeof personalOAuthEvidence>>;
const confirmationReplyFields = oauthProviderReplySchema.pick({
  expires_in: true, scope: true, refresh_token: true,
});
const replySchema = confirmationReplyFields.required({ expires_in: true, scope: true });

/** Confirm an internal verified result explicitly. No route or replay handler calls this. */
export async function confirmPersonalOAuth(store: EventStore, binding: Binding,
  rawSession: unknown, custody: Custody, raw: unknown, evidence: unknown,
  confirmed: boolean, db: Pick<Db, 'lock'>) {
  try {
    const session = sessionSchema.parse(rawSession);
    const input = inputSchema.parse(raw);
    if (session.siloId !== binding.silo || session.userId !== input.userId) {
      throw new Error('OAuth confirmation refused');
    }
    const profile = { ...input, siloId: session.siloId };
    const subject = `connection-${session.userId}-${input.serverId}-${input.profileId}`;
    /** Return an existing receipt or confirm the verified account under the profile lock. */
    async function confirm() {
      const rows = await history(store, subject, binding.silo, performance.now() + 10_000);
      // Recover a receipt before touching expired consent. A receipt grants no credential use.
      const original = savedReceipt(rows, input);
      if (original) {
        await readActiveMember(store, binding, session.userId);
        return original;
      }
      const checked = personalOAuthEvidence(evidence);
      if (confirmed !== true || !checked || !isDeepStrictEqual(checked.session, session) ||
          !isDeepStrictEqual(checked.input, input) || rows.length !== 2 ||
          !isDeepStrictEqual(rows[0], checked.saved.original) ||
          !isDeepStrictEqual(rows[1], checked.claimed)) {
        throw new Error('OAuth confirmation refused');
      }
      const prepared = await stageGeneration(custody, checked);
      return appendGeneration(store, checked, prepared);
    }
    return await withConnectionStage(db, profile, confirm);
  } catch (error) {
    // Discard private custody and provider errors, including attached causes.
    return oauthFailureSchema.parse(error);
  }
}

/** Match a retry to its original confirmation before returning a receipt. */
function savedReceipt(rows: StoredEvent[], input: z.infer<typeof inputSchema>) {
  const saved = foldConnection(rows).data;
  if (rows.length === 3 && saved?.activation.reason === 'oauth_confirmed' &&
      saved.userId === input.userId && saved.serverId === input.serverId &&
      saved.profile === input.profileId && saved.activation.connectionId === input.connectionId &&
      rows[0]?.event.commandId === input.changeRef) {
    return receipt(rows[2]!);
  }
  return undefined;
}

/** Verify the saved provider reply before storing the first account credential. */
async function stageGeneration(custody: Custody, evidence: Evidence) {
  const { saved, claimed, resultStage, identity } = evidence;
  const attempt = saved.prepared;
  const attemptContents = await custody.readAttempt(attempt.stage, attempt.identity);
  const contents = await custody.readAttempt(resultStage, identity);
  if (contents === undefined || attemptContents === undefined) {
    throw new Error('OAuth evidence unavailable');
  }
  const verified = await verifyOAuthIdentity(saved.configuration, contents, attemptContents);
  if (!verified) {
    throw new Error('OAuth identity unavailable');
  }
  const reply = replySchema.parse(JSON.parse(contents));
  // Count from the earlier claim, so recovery can never extend the provider's lifetime.
  const expiresAt = Date.parse(claimed.event.time) + reply.expires_in * 1000;
  const scopes = reply.scope === '' ? [] : reply.scope.split(' ');
  const account = { ...verified.identity, scopes, expiresAt };
  await saved.checkCurrent(claimed.sequence);
  const operationId = connectionOperationId(resultStage.siloId, claimed.event.subject,
    `${resultStage.operationId}-confirm`);
  const stage: ConnectionStage = { siloId: resultStage.siloId, userId: resultStage.userId,
    serverId: resultStage.serverId, connectionId: resultStage.connectionId,
    profileId: resultStage.profileId, purpose: 'personal', generation: 1,
    endpointDigest: resultStage.endpointDigest, operationId, expectedSequence: claimed.sequence,
    appendUntil: resultStage.appendUntil };
  const identityUntil = Math.min(verified.expiresAt, expiresAt);
  if (!Number.isSafeInteger(expiresAt) || Date.now() >= identityUntil) {
    throw new Error('OAuth evidence expired');
  }
  const staged = await custody.stage(stage, contents);
  if (!staged.identity || !['staged', 'recovered'].includes(staged.status)) {
    throw new Error('OAuth generation unavailable');
  }
  const payload = { userId: stage.userId,
    serverId: stage.serverId, profile: stage.profileId,
    secretRef: `secret:${staged.identity.reference}`, activation: {
      connectionId: stage.connectionId, ownerKind: 'personal', purpose: 'personal', generation: 1,
      uid: staged.identity.uid, resourceVersion: staged.identity.resourceVersion,
      endpointDigest: stage.endpointDigest, operationId, changedBy: stage.userId,
      expectedSequence: stage.expectedSequence, appendUntil: stage.appendUntil,
      reason: 'oauth_confirmed', account, refreshable: reply.refresh_token !== undefined,
      configurationDigest: oauthConfigurationDigest(saved.configuration),
    } };
  const data = connectionCreatedDataSchema.parse(payload);
  const event = serverEvent({ ...envelope(stage.siloId, claimed.event.subject, 'connection.created',
    data, operationId), commandId: saved.event.commandId,
    principal: { kind: 'human' as const, id: stage.userId } });
  return { event, identityUntil };
}

/** Use the original claim position to prevent a second activation. */
async function appendGeneration(store: EventStore, evidence: Evidence,
  prepared: Awaited<ReturnType<typeof stageGeneration>>) {
  const checked = await evidence.saved.checkCurrent(evidence.claimed.sequence);
  const identityDeadline = performance.now() + prepared.identityUntil - Date.now();
  const deadline = Math.min(checked.deadline, identityDeadline);
  if (performance.now() >= deadline) {
    throw new Error('OAuth confirmation expired');
  }
  /** Recheck the saved permissions and expiry before the conditional append. */
  async function checkAccess() {
    await checked.checkConfiguration();
    await checked.checkAccess();
  }
  // Reuse the original access check. A new snapshot repeats slow membership work while
  // chat events can move the log position.
  const command = { event: prepared.event, expectedSequence: checked.categorySequence,
    expectedSubject: 'connection-*', historyChecked: true as const,
    expectedGlobalSequence: checked.globalSequence, deadline, checkAccess };
  const result = await store.append(command);
  if (result.status === 'unavailable') {
    throw new Error('OAuth activation unconfirmed', { cause: result.cause });
  }
  if (result.status !== 'appended') {
    throw new Error('OAuth activation unconfirmed');
  }
  const rows = await history(store, prepared.event.subject, prepared.event.silo,
    performance.now() + 10_000);
  const saved = rows[2];
  if (rows.length !== 3 || !saved || saved.sequence !== result.sequence ||
      !isDeepStrictEqual(saved.event, prepared.event) || !foldConnection(rows).data) {
    throw new Error('OAuth activation unconfirmed');
  }
  return receipt(saved);
}

/** Keep credentials out of the confirmation result. */
function receipt(row: StoredEvent) {
  return { status: 'saved' as const, changeRef: row.event.commandId, sequence: row.sequence,
    generation: 1, callsAvailable: false as const };
}
