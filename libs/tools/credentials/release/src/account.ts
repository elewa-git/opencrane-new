/** @file Check the saved personal account and profile against a single credential release. */
import { ProfileAction } from '@opencrane/events-connections/profiles';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import type { CredentialRelease as Release } from '@opencrane/events-tools-credentials/types';
import { personalProfileMetadataSchema } from '@opencrane/protocol/personal-connections';
import type { foldConnection } from '@opencrane/tools-credentials-history/personal';
import type { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { connectionAccount } from '@opencrane/tools-credentials-profiles/account';
import type { connectionServer } from '@opencrane/tools-credentials-registration/server';

import { refuse } from './refusal.ts';

const profileStatus = personalProfileMetadataSchema.shape.status.enum;

type Activation = NonNullable<ReturnType<typeof foldConnection>['data']>['activation'];

/** Require the original account choice and reject a later administrative block. */
export function requireSelection(selection: ReturnType<typeof foldConnectionSelection>,
  controlPosition: number, release: Release, oauthRevision?: number)
{
  const selected = selection.selected;
  if (!selected || selected.action !== ProfileAction.Select ||
      selected.userId !== release.userId ||
      selected.serverId !== release.serverId || selected.connectionId !== release.connectionId ||
      selected.profileId !== release.profileId || selection.sequence !== release.selectionRevision ||
      (oauthRevision ?? selected.profileRevision) !== release.profileRevision || controlPosition !== 0)
    refuse();
}

/** Match the current profile, activation and reviewed endpoint to the release. */
export function requireProfile(profile: ReturnType<typeof foldConnection>,
  server: ReturnType<typeof connectionServer>, release: Release, verified: boolean)
{
  const saved = profile.data;
  if (!verified && profile.status !== profileStatus.saved_unverified)
    refuse();
  if (!saved ||
      profile.sequence !== release.profileRevision || saved.userId !== release.ownerId ||
      saved.serverId !== release.serverId || saved.profile !== release.profileId ||
      saved.activation.connectionId !== release.connectionId ||
      saved.activation.generation !== release.generation || !server.available ||
      server.policyRevision !== release.policyRevision ||
      saved.activation.endpointDigest !== server.endpointDigest)
    refuse();
  // Bind the account and granted scopes to saved metadata, never to caller labels.
  requireSavedAccount(saved.activation, release);
}

/** Reject changes to the account identity or its granted scopes. */
function requireSavedAccount(activation: Activation, release: Release)
{
  const account = connectionAccount(activation) ?? null;
  const scopes = account?.scopes ?? [];
  if (release.accountDigest !== digest(account) || release.scopeDigest !== digest(scopes))
    refuse();
}
