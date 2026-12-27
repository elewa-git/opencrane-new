/**
 * @file Record that a member started signing in and return the provider's sign-in address.
 * The callback and exchange steps reuse the same checks, so a change to the member, server or
 * settings stops the sign-in at any point.
 */
import { oauthFailureSchema } from './oauth-failure.ts';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { isDeepStrictEqual } from 'node:util';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionOAuthStartedDataSchema } from '@opencrane/events-connections/oauth';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Db } from '@opencrane/projections/db';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { activeMember } from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import { oauthConsentUrl, prepareOAuthAttempt } from './oauth-attempt.ts';
import { sessionSchema, inputSchema } from './oauth-request.schema.ts';
import { PreparationStatus } from './models/oauth-preparation.model.ts';
import type { Session, Input } from './models/oauth-input.model.ts';

type Custody = Pick<ReturnType<typeof connectionCustody>, 'prepareAttempt' | 'readAttempt'>;

/** Accept session and configuration only from trusted server code. No public route calls this. */
export async function startPersonalOAuth(store: EventStore, binding: Binding,
  rawSession: unknown, custody: Custody, raw: unknown, loadConfiguration: OAuthConfigurationLoader,
  db: Pick<Db, 'lock'>) {
  try {
    const session = sessionSchema.parse(rawSession);
    const input = inputSchema.parse(raw);
    if (session.siloId !== binding.silo || session.userId !== input.userId) {
      return { status: 'unknown' as const };
    }
    const profile = { ...input, siloId: session.siloId };
    /** Prepare the private request under the profile lock. */
    async function record() {
      return recordStart(store, binding, session, custody, input, loadConfiguration);
    }
    const saved = await withConnectionStage(db, profile, record);
    // Finish private reads and lock release before the final access and expiry checks.
    const contents = await custody.readAttempt(saved.prepared.stage, saved.prepared.identity);
    if (contents === undefined) {
      return { status: 'unknown' as const };
    }
    await saved.checkCurrent(saved.sequence);
    if (Date.now() >= saved.expiresAt) {
      return { status: 'unknown' as const };
    }
    const consentUrl = oauthConsentUrl(saved.configuration, saved.prepared, contents);
    return { status: 'started' as const, consentUrl, changeRef: saved.event.commandId,
      sequence: saved.sequence, appendUntil: saved.prepared.stage.appendUntil };
  } catch (error) {
    // Hide dependency and validation values, including private custody error bodies.
    return oauthFailureSchema.parse(error);
  }
}

/** Return the original receipt on a matching retry or record a new attempt. */
async function recordStart(store: EventStore, binding: Binding, session: Session,
  custody: Custody, input: Input, loadConfiguration: OAuthConfigurationLoader) {
  const saved = await checkPersonalOAuthStart(store, binding, session, custody, input,
    loadConfiguration);
  const checked = await saved.checkCurrent(saved.original?.sequence ?? 0);
  const sequence = await appendStart(store, saved.event, checked, saved.original);
  return { ...saved, sequence };
}

/** Reuse the original consent bindings and publication checks for a private callback. */
export async function checkPersonalOAuthStart(store: EventStore, binding: Binding, session: Session,
  custody: Custody, input: Input, loadConfiguration: OAuthConfigurationLoader, claimed?: StoredEvent) {
  const subject = `connection-${session.userId}-${input.serverId}-${input.profileId}`;
  const rows = await history(store, subject, binding.silo, performance.now() + 10_000);
  const configuration = oauthConfigurationSchema.parse(await loadConfiguration(input.serverId));
  const serverRows = await history(store, `mcp-${input.serverId}`, binding.silo,
    performance.now() + 10_000);
  const server = connectionServer(serverRows, input.connectionId);
  const membership = await currentMembership(store, binding.silo, session.userId,
    undefined, performance.now() + 10_000);
  if (membership.positions.get(`member-${session.userId}`) !== session.memberRevision) {
    throw new Error('OAuth membership changed');
  }
  const controlSubject = `connection-control-${session.userId}-${input.serverId}`;
  const options = { requiredRole: 'member' as const, membership };
  await activeMember(store, binding, session.userId, options);
  const expectedRows = claimed ? 2 : 1;
  if (claimed && (rows.length !== 2 || !isDeepStrictEqual(rows[1], claimed))) {
    throw new Error('OAuth claim changed');
  }
  if (await store.head(controlSubject, performance.now() + 10_000) !== 0 ||
      rows.length > expectedRows) {
    throw new Error('OAuth start refused');
  }
  const original = rows[0];
  if (original && (original.event.type !== 'connection.oauth_started' ||
      original.event.commandId !== input.changeRef)) {
    throw new Error('OAuth profile already exists');
  }
  const context = { ...session, serverId: input.serverId, connectionId: input.connectionId,
    profileId: input.profileId, changeRef: input.changeRef, expectedSequence: 0 };
  const prepared = await prepareOAuthAttempt(custody, context, configuration, serverRows);
  if (prepared.status !== PreparationStatus.Prepared) {
    throw new Error('OAuth custody unavailable');
  }
  const data = connectionOAuthStartedDataSchema.parse({ userId: session.userId,
    serverId: input.serverId, connectionId: input.connectionId, profile: input.profileId,
    attemptId: prepared.stage.operationId, attemptDigest: prepared.stage.attemptDigest,
    stateDigest: prepared.stateDigest, secretRef: `secret:${prepared.identity.reference}`,
    uid: prepared.identity.uid, resourceVersion: prepared.identity.resourceVersion,
    expectedSequence: 0, appendUntil: prepared.stage.appendUntil });
  const event = serverEvent({ ...envelope(binding.silo, subject, 'connection.oauth_started',
    data, data.attemptId), commandId: input.changeRef,
    principal: { kind: 'human' as const, id: session.userId } });
  const appendUntil = Math.min(prepared.stage.appendUntil, server.expiresAt);
  /** Refuse any change to the saved sign-in settings. */
  async function checkConfiguration() {
    const current = oauthConfigurationSchema.parse(await loadConfiguration(input.serverId));
    if (!isDeepStrictEqual(current, configuration)) {
      throw new Error('OAuth configuration changed');
    }
  }
  /** Check the member, profile and service before publishing the request. */
  async function checkDependencies(sequence: number, deadline: number) {
    await checkConfiguration();
    // Check positions after loading configuration, which may wait for private storage.
    if (await store.head(controlSubject, deadline) !== 0 ||
        await store.head(subject, deadline) !== sequence ||
        await store.head(`mcp-${input.serverId}`, deadline) !== server.sequence) {
      throw new Error('OAuth access changed');
    }
  }
  /** Reject a stale attempt after waiting for the profile lock. */
  async function checkCurrent(sequence: number) {
    const subjects = [...membership.positions.keys(), controlSubject, `mcp-${input.serverId}`];
    const fresh = await authorityFence(store, performance.now(), subjects);
    const categorySequence = await store.head('connection-*', fresh.deadline);
    const access = { ...options, fresh };
    await activeMember(store, binding, session.userId, access);
    let checkedPosition = await store.head(undefined, fresh.deadline);
    while (true) {
      await fresh();
      await checkDependencies(sequence, fresh.deadline);
      const currentPosition = await store.head(undefined, fresh.deadline);
      if (currentPosition === checkedPosition) {
        break;
      }
      // Repeat only the small checks when events arrive during a dependency read.
      // Let unrelated activity pass without extending the original two-second deadline.
      checkedPosition = currentPosition;
    }
    if (performance.now() >= fresh.deadline || !Number.isFinite(appendUntil) ||
        Date.now() >= appendUntil) {
      throw new Error('OAuth attempt expired');
    }
    const deadline = Math.min(fresh.deadline, performance.now() + appendUntil - Date.now());
    return { categorySequence, deadline, checkAccess: fresh,
      checkConfiguration, globalSequence: checkedPosition };
  }
  if (original && !sameStart(original.event, event)) {
    throw new Error('OAuth attempt changed');
  }
  return { original, event, configuration, prepared, checkCurrent, expiresAt: appendUntil };
}

/** Hold the checked position and the access check that the store repeats before saving. */
type StartChecks = {
  categorySequence: number;
  deadline: number;
  checkAccess: () => Promise<void>;
};

/** Append once. Custody preparation and URL construction belong to the surrounding process. */
async function appendStart(store: EventStore, event: EventEnvelope,
  checked: StartChecks, original?: StoredEvent)
{
  let saved = original;
  if (!saved) {
    // Bind membership and server policy to publication, keeping the original access deadline.
    // Include the persistent admin block in the native conditional append.
    const command = { event, expectedSequence: checked.categorySequence,
      expectedSubject: 'connection-*', historyChecked: true as const, deadline: checked.deadline,
      checkAccess: checked.checkAccess };
    const result = await store.append(command);
    if (result.status !== 'appended') {
      throw new Error('OAuth append unconfirmed');
    }
    saved = await readEventAt(store, event.subject, result.sequence, performance.now() + 10_000);
  }
  if (!saved || !sameStart(saved.event, event)) {
    throw new Error('OAuth append unconfirmed');
  }
  return saved.sequence;
}
/** Require a retry to match the original saved request. */
function sameStart(saved: EventEnvelope, attempted: EventEnvelope) {
  return saved.id === attempted.id && saved.subject === attempted.subject &&
    saved.silo === attempted.silo && saved.type === attempted.type &&
    saved.source === attempted.source && saved.commandId === attempted.commandId &&
    isDeepStrictEqual(saved.principal, attempted.principal) &&
    isDeepStrictEqual(saved.data, attempted.data);
}
