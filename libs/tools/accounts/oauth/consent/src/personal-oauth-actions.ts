/** @file Check provider consent and report the account selected by this member. */
import { ProfileAction } from '@opencrane/events-connections/profiles';
import { prepareRemote } from '@opencrane/isolation-network-https';
import {
  changeConnectionSelection, readConnectionSelection, requirePersonalConnectionAccess,
} from '@opencrane/tools-credentials-choice';
import { ConnectionSelectionStatus } from '@opencrane/tools-credentials-choice/status';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import { PersonalOAuthOutcome } from '@opencrane/protocol-tools-personal';

import { matchesOAuthSetup } from '@opencrane/tools-accounts-oauth-start/setup';
import { claimPersonalOAuthCallback } from '@opencrane/tools-accounts-oauth-start/callback';
import { confirmPersonalOAuth } from './oauth-confirmation.ts';
import { startPersonalOAuth } from '@opencrane/tools-accounts-oauth-start';
import { exchangePersonalOAuth } from './oauth-worker.ts';
import type { PersonalOAuthContext, PersonalOAuthCallback } from '@opencrane/tools-accounts-oauth-context/types';

/** Check the registered callback before returning the provider’s consent URL and scopes. */
export async function beginPersonalOAuth(context: PersonalOAuthContext, redirectUri: string)
{
  const { options, dependencies, handoff, loadConfiguration } = context;
  const rawConfiguration = await loadConfiguration(handoff.input.serverId);
  const configuration = oauthConfigurationSchema.parse(rawConfiguration);
  if (!matchesOAuthSetup(configuration, handoff.input, redirectUri))
  {
    throw new Error('OAuth settings unavailable');
  }
  const signal = AbortSignal.timeout(5000);
  const network = dependencies.network ?? {};
  await prepareRemote(configuration.consentEndpoint, network, signal);
  await prepareRemote(configuration.tokenEndpoint, network, signal);
  const result = await startPersonalOAuth(options.store, options.binding, handoff.session,
    dependencies.custody, handoff.input, loadConfiguration, dependencies.db);
  if (result.status !== 'started')
  {
    throw new Error('OAuth consent unavailable', { cause: result.cause });
  }
  const consent = new URL(result.consentUrl);
  const requestedScopes = consent.searchParams.get('scope');
  const scopes = requestedScopes?.split(' ') ?? [];
  return { ...result, scopes };
}

/** Recover an existing activation before exchanging a code and selecting the account. */
export async function finishPersonalOAuth(context: PersonalOAuthContext,
  callback?: PersonalOAuthCallback)
{
  const { options, dependencies, handoff, loadConfiguration } = context;
  const { store, binding } = options;
  const { input, session } = handoff;
  await requirePersonalConnectionAccess(store, binding, session.userId, input.serverId);
  let claim: Awaited<ReturnType<typeof claimPersonalOAuthCallback>> | undefined;
  if (callback)
  {
    const callbackInput = { ...input, ...callback };
    claim = await claimPersonalOAuthCallback(store, binding, session, dependencies.custody,
      callbackInput, loadConfiguration, dependencies.db);
    if (claim.status !== 'claimed')
    {
      throw new Error('OAuth callback refused', { cause: claim.cause });
    }
  }
  // Recover a saved activation before reading expired consent or any private reply.
  let saved = await confirmPersonalOAuth(store, binding, session, dependencies.custody,
    input, undefined, true, dependencies.db);
  if (saved.status !== 'saved')
  {
    const evidence = await exchangePersonalOAuth(store, binding, session, dependencies.custody,
      input, loadConfiguration, dependencies.db, claim, dependencies.network);
    if (evidence.status === 'unknown')
    {
      throw new Error('OAuth exchange unconfirmed', { cause: evidence.cause });
    }
    saved = await confirmPersonalOAuth(store, binding, session, dependencies.custody,
      input, evidence, true, dependencies.db);
  }
  if (saved.status !== 'saved')
  {
    throw new Error('OAuth completion unknown', { cause: saved.cause });
  }
  const command = { action: ProfileAction.Select, serverId: input.serverId, connectionId: input.connectionId,
    profileId: input.profileId, profileRevision: saved.sequence, changeRef: `${input.changeRef}-use`,
    expectedSequence: handoff.selectionRevision };
  const selectionDependencies = { loadConfiguration };
  await changeConnectionSelection(store, binding, session.userId, command, selectionDependencies);
  return personalOAuthStatus(context);
}

/** Report a connected account only for the selected profile with a current grant. */
export async function personalOAuthStatus(context: PersonalOAuthContext)
{
  const { options, handoff, loadConfiguration } = context;
  const { input, session } = handoff;
  const readOptions = { loadConfiguration, requireGrant: true };
  const selected = await readConnectionSelection(options.store, options.binding,
    session.userId, input.serverId, readOptions);
  if (selected.status !== ConnectionSelectionStatus.Verified || selected.profileId !== input.profileId)
  {
    return { status: PersonalOAuthOutcome.Unconfirmed };
  }
  return {
    status: PersonalOAuthOutcome.Connected, serverId: input.serverId, profileId: input.profileId,
  };
}

/** Compare the cancellation with the original request before accepting it. */
export async function cancelPersonalOAuth(context: PersonalOAuthContext,
  callback: PersonalOAuthCallback)
{
  // Reuse the saved start to compare cancellation with the original consent state.
  const started = await beginPersonalOAuth(context, callback.redirectUri);
  const consent = new URL(started.consentUrl);
  const rawConfiguration = await context.loadConfiguration(context.handoff.input.serverId);
  const configuration = oauthConfigurationSchema.parse(rawConfiguration);
  const parameters = callback.parameters;
  if (parameters.size !== 3 || parameters.get('error') !== 'access_denied' ||
      parameters.get('state') !== consent.searchParams.get('state') ||
      parameters.get('iss') !== configuration.issuer)
  {
    throw new Error('OAuth cancellation refused');
  }
}
