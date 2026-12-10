import { randomUUID } from 'node:crypto';
import { connectionRefreshStartedDataSchema } from '@opencrane/events';
import { sha256Hex } from '@opencrane/events/digest';
import { readStreamSummary, type EventStore, type StoredEvent, type SummaryKind }
  from '@opencrane/event-store';
import type { Binding } from '@opencrane/authz';
import type { Db } from '@opencrane/projections';
import type { connectionCustody } from './connection-custody.ts';
import { foldConnection } from './bearer-connections.ts';
import { foldConnectionSelection, requirePersonalConnectionAccess }
  from './connection-selection.ts';
import { withConnectionStage } from './connection-stage-lock.ts';
import { currentMembership } from './ownership.ts';
import { startPersonalOAuthRefresh, claimPersonalOAuthRefresh } from './oauth-refresh.ts';
import { savePersonalOAuthRefresh } from './oauth-refresh-save.ts';
import type { OAuthConfigurationLoader } from './oauth-selection.ts';
import type { RemoteNetwork } from './remote-https.ts';
import { oauthRefreshDue } from './oauth-refresh-fold.ts';

export interface PersonalOAuthRefreshOptions {
  store: EventStore;
  binding: Binding;
  db: Pick<Db, 'lock'>;
  custody: ReturnType<typeof connectionCustody>;
  loadConfiguration: OAuthConfigurationLoader;
  network?: RemoteNetwork;
}

function emptyRecords(): StoredEvent[] {
  return [];
}
function addRecord(records: StoredEvent[], row: StoredEvent) {
  records.push(row);
}
function copyRecords(records: StoredEvent[]) {
  return records.slice();
}
const refreshRecords: SummaryKind<StoredEvent[]> = {
  name: 'personal-oauth-refresh-records', keep: 64, empty: emptyRecords, add: addRecord,
};
function readRecords(options: PersonalOAuthRefreshOptions, subject: string) {
  return readStreamSummary(options.store, options.binding.silo, subject,
    refreshRecords, performance.now() + 10_000, copyRecords);
}

/** Refresh only from trusted turn preparation, never from a status read or event replay. */
export function personalOAuthRefresh(options: PersonalOAuthRefreshOptions) {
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

function dueActivation(state: ReturnType<typeof foldConnection>) {
  const activation = state.data?.activation;
  if (activation?.reason !== 'oauth_confirmed' ||
      !oauthRefreshDue(activation.account.expiresAt)) {
    return undefined;
  }
  return activation;
}
