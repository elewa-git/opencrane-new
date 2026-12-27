/** @file Renew a member’s selected tool account only during trusted turn preparation. */
import { randomUUID } from 'node:crypto';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import { ActivationReason } from '@opencrane/events-connections/accounts';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import { connectionRefreshStartedDataSchema } from '@opencrane/events-connections/oauth';
import { ProfileAction } from '@opencrane/events-connections/profiles';
import { sha256Hex } from '@opencrane/events-digest';
import { requirePersonalConnectionAccess } from '@opencrane/models/connection-selection';
import { currentMembership } from '@opencrane/people-ownership/state';
import type { Db } from '@opencrane/projections/db';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';
import {
  foldConnection,
  profileSubject as personalProfileSubject,
} from '@opencrane/tools-credentials-history/personal';
import {
  foldConnectionSelection,
  selectionSubject,
} from '@opencrane/tools-credentials-history/selection';
import { oauthRefreshDue } from '@opencrane/tools-credentials-oauth/refresh';

import type { PersonalOAuthRefreshOptions } from '@opencrane/tools-accounts/options';
import { profileLock } from './personal-connection-setup.ts';
import { startPersonalOAuthRefresh, claimPersonalOAuthRefresh } from '@opencrane/tools-accounts-oauth-renewal';
import { savePersonalOAuthRefresh } from '@opencrane/tools-accounts-oauth-renewal/save';

/** Start each account history with a separate list. */
function emptyRecords(): StoredEvent[]
{
  return [];
}

/** Keep the original order for checking the saved selection. */
function addRecord(records: StoredEvent[], row: StoredEvent)
{
  records.push(row);
}

/** Give each read its own list to inspect. */
function copyRecords(records: StoredEvent[])
{
  return records.slice();
}

/** Bound the number of personal profile and selection streams cached for repeated reads. */
const maximumCachedStreams = 64;

/** A saved attempt lets the worker claim this refresh and send it once. */
const savedAttempt = 'saved';

/** Keep separate histories so updates to one account cannot alter a different selection. */
const refreshRecords: SummaryKind<StoredEvent[]> = {
  name: 'personal-oauth-refresh-records',
  keep: maximumCachedStreams,
  empty: emptyRecords,
  add: addRecord,
};

/** Limit each account history read to ten seconds. */
function readRecords(options: PersonalOAuthRefreshOptions, subject: string)
{
  return readStreamSummary(options.store, options.binding.silo, subject,
    refreshRecords, performance.now() + 10_000, copyRecords);
}

/** Keep only renewal operations and the lock when the caller also serves ordinary tool calls. */
function renewalOptions(source: PersonalOAuthRefreshOptions): PersonalOAuthRefreshOptions
{
  const service = source.custody;
  const custody = {
    hasRefreshMaterial: service.hasRefreshMaterial.bind(service),
    readRefreshMaterial: service.readRefreshMaterial.bind(service),
    claimSend: service.claimSend.bind(service),
    stage: service.stage.bind(service),
    recover: service.recover.bind(service),
    readAttempt: service.readAttempt.bind(service),
    readRevocationMaterial: service.readRevocationMaterial.bind(service),
    retire: service.retire.bind(service),
  };
  const db = profileLock(source.db);
  const { store, binding, loadConfiguration, network } = source;
  const options = { store, binding, loadConfiguration, db, custody };
  if (network)
    return { ...options, network };
  return options;
}

/** Refresh only from trusted turn preparation, never from a status read or event replay. */
export function personalOAuthRefresh(source: PersonalOAuthRefreshOptions)
{
  const options = renewalOptions(source);

  /** Renew only a selected personal account that is due. */
  async function refresh(userId: string, serverId: string)
  {
    const subject = selectionSubject(userId, serverId);
    const rows = await readRecords(options, subject);
    const originalChoice = foldConnectionSelection(rows);
    const choice = originalChoice.selected;
    if (!choice || choice.action !== ProfileAction.Select ||
        choice.ownerKind === ConnectionOwner.Company) {
      return;
    }
    const profile = { siloId: options.binding.silo, userId, serverId, profileId: choice.profileId };
    const selectedProfile = { userId, serverId, profile: profile.profileId };
    const profileSubject = personalProfileSubject(selectedProfile);
    const profileRows = await readRecords(options, profileSubject);
    // Leave fresh accounts out of renewal coordination; tool access is checked by the caller.
    if (!dueActivation(foldConnection(profileRows))) {
      return;
    }
    /** Check access and the current choice again while holding the lock. */
    async function renew(locked: Db)
    {
      // Read and claim under the profile lock. Release the session before calling the provider.
      await requirePersonalConnectionAccess(options.store, options.binding, userId, serverId);
      const currentRows = await readRecords(options, subject);
      const currentChoice = foldConnectionSelection(currentRows);
      if (currentChoice.sequence !== originalChoice.sequence) {
        return;
      }
      const db = profileLock(locked);
      const currentOptions = { ...options, db };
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
  serverId: string, profileId: string)
{
  const { store, binding, custody, loadConfiguration, db } = options;
  const selectedProfile = { userId, serverId, profile: profileId };
  const subject = personalProfileSubject(selectedProfile);
  const rows = await readRecords(options, subject);
  const state = foldConnection(rows);
  const activation = dueActivation(state);
  if (!activation) {
    return;
  }
  const membership = await currentMembership(store, binding.silo, userId,
    undefined, performance.now() + 10_000);
  // Bind this server-side renewal to the saved profile without reading a browser cookie.
  const session = {
    siloId: binding.silo,
    userId,
    sessionDigest: sha256Hex(subject),
    memberRevision: membership.positions.get(`member-${userId}`),
  };
  const input = {
    userId,
    serverId,
    profileId,
    connectionId: activation.connectionId,
    changeRef: randomUUID(),
    expectedSequence: state.sequence,
    expectedGeneration: activation.generation,
  };
  if (state.refreshAttempt) {
    // Recover a saved private reply after restart; never send the same refresh token again.
    const attempt = connectionRefreshStartedDataSchema.parse(state.refreshAttempt.event.data);
    const recovery = { ...input, expectedSequence: attempt.expectedSequence };
    return { session, input: recovery, claim: undefined };
  }
  const started = await startPersonalOAuthRefresh(store, binding, session, custody, input,
    loadConfiguration, db);
  if (started.status !== savedAttempt) {
    return;
  }
  const claim = await claimPersonalOAuthRefresh(store, binding, session, custody, input,
    loadConfiguration, db);
  return { session, input, claim };
}

/** Require a renewable verified account before taking the lock. */
function dueActivation(state: ReturnType<typeof foldConnection>)
{
  const activation = state.data?.activation;
  if (activation?.reason !== ActivationReason.OAuthConfirmed ||
      !oauthRefreshDue(activation.account.expiresAt)) {
    return undefined;
  }
  return activation;
}
