import { randomUUID } from 'node:crypto';
import { connectionRefreshStartedDataSchema } from '@opencrane/events-connections/oauth';
import { sha256Hex } from '@opencrane/events-digest';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Binding } from '@opencrane/authz/client';
import type { Db } from '@opencrane/projections/db';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { requirePersonalConnectionAccess }
  from '@opencrane/models/connection-selection';
import { withConnectionStage } from '@opencrane/secrets/connection-stage-lock';
import { currentMembership } from '@opencrane/people/ownership/state';
import { startPersonalOAuthRefresh, claimPersonalOAuthRefresh } from './oauth-refresh.ts';
import { savePersonalOAuthRefresh } from './oauth-refresh-save.ts';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { oauthRefreshDue } from '@opencrane/tools-credentials-oauth/refresh';

export interface PersonalOAuthRefreshOptions {
  store: EventStore;
  binding: Binding;
  db: Pick<Db, 'lock'>;
  custody: ReturnType<typeof connectionCustody>;
  loadConfiguration: OAuthConfigurationLoader;
  network?: RemoteNetwork;
}

/** Start each account history with a separate list. */
function emptyRecords(): StoredEvent[] {
  return [];
}
/** Keep the original order for checking the saved selection. */
function addRecord(records: StoredEvent[], row: StoredEvent) {
  records.push(row);
}
/** Give each read its own list to inspect. */
function copyRecords(records: StoredEvent[]) {
  return records.slice();
}
const refreshRecords: SummaryKind<StoredEvent[]> = {
  name: 'personal-oauth-refresh-records', keep: 64, empty: emptyRecords, add: addRecord,
};
/** Limit each account history read to ten seconds. */
function readRecords(options: PersonalOAuthRefreshOptions, subject: string) {
  return readStreamSummary(options.store, options.binding.silo, subject,
    refreshRecords, performance.now() + 10_000, copyRecords);
}

/** Refresh only from trusted turn preparation, never from a status read or event replay. */
export function personalOAuthRefresh(options: PersonalOAuthRefreshOptions) {
  /** Renew only a selected personal account that is due. */
  async function refresh(userId: string, serverId: string) {
    const subject = `connection-selection-${userId}-${serverId}`;
    const rows = await readRecords(options, subject);
    const originalChoice = foldConnectionSelection(rows);
    const choice = originalChoice.selected;
    if (!choice || choice.action !== 'select' || choice.ownerKind === 'company') {
      return;
    }
    const profile = { siloId: options.binding.silo, userId, serverId, profileId: choice.profileId };
    const profileSubject = `connection-${userId}-${serverId}-${profile.profileId}`;
    const profileRows = await readRecords(options, profileSubject);
    // Leave fresh accounts out of renewal coordination; tool access is checked by the caller.
    if (!dueActivation(foldConnection(profileRows))) {
      return;
    }
    /** Check access and the current choice again while holding the lock. */
    async function renew(locked: Db) {
      // Read and claim under the profile lock. Release the session before calling the provider.
      await requirePersonalConnectionAccess(options.store, options.binding, userId, serverId);
      const currentRows = await readRecords(options, subject);
      const currentChoice = foldConnectionSelection(currentRows);
      if (currentChoice.sequence !== originalChoice.sequence) {
        return;
      }
      const currentOptions = { ...options, db: locked };
      return prepareProfile(currentOptions, userId, serverId, profile.profileId);
    }
    const prepared = await withConnectionStage(options.db, profile, renew);
    if (!prepared) {
      return;
    }
    await savePersonalOAuthRefresh(options.store, options.binding, prepared.session,
      options.custody, prepared.input, options.loadConfiguration, options.db,
      prepared.claim, options.network);
  }
  return refresh;
}

/** Recover a saved attempt or claim a new one for this member. */
async function prepareProfile(options: PersonalOAuthRefreshOptions, userId: string,
  serverId: string, profileId: string) {
  const { store, binding, custody, loadConfiguration, db } = options;
  const subject = `connection-${userId}-${serverId}-${profileId}`;
  const rows = await readRecords(options, subject);
  const state = foldConnection(rows);
  const activation = dueActivation(state);
  if (!activation) {
    return;
  }
  const membership = await currentMembership(store, binding.silo, userId,
    undefined, performance.now() + 10_000);
  // Bind this server-side renewal to the saved profile without reading a browser cookie.
  const session = { siloId: binding.silo, userId,
    sessionDigest: sha256Hex(subject),
    memberRevision: membership.positions.get(`member-${userId}`) };
  const input = { userId, serverId,
    profileId, connectionId: activation.connectionId,
    changeRef: randomUUID(), expectedSequence: state.sequence,
    expectedGeneration: activation.generation };
  if (state.refreshAttempt) {
    // Recover a saved private reply after restart; never send the same refresh token again.
    const attempt = connectionRefreshStartedDataSchema.parse(state.refreshAttempt.event.data);
    const recovery = { ...input, expectedSequence: attempt.expectedSequence };
    return { session, input: recovery, claim: undefined };
  }
  const started = await startPersonalOAuthRefresh(store, binding, session, custody, input,
    loadConfiguration, db);
  if (started.status !== 'saved') {
    return;
  }
  const claim = await claimPersonalOAuthRefresh(store, binding, session, custody, input,
    loadConfiguration, db);
  return { session, input, claim };
}

/** Require a renewable verified account before taking the lock. */
function dueActivation(state: ReturnType<typeof foldConnection>) {
  const activation = state.data?.activation;
  if (activation?.reason !== 'oauth_confirmed' ||
      !oauthRefreshDue(activation.account.expiresAt)) {
    return undefined;
  }
  return activation;
}
