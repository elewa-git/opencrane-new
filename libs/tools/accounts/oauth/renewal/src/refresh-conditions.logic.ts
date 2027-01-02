/** @file Refuse a renewal when the account or its service has changed. */
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionRefreshStartedDataSchema } from '@opencrane/events-connections/oauth';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { oauthPolicyCurrent } from '@opencrane/tools-credentials-oauth/policy';
import { ActivationReason } from '@opencrane/events-connections/accounts';
import type { Input } from './models/refresh-input.model.ts';

/** Require the current verified account before checking the service. */
export function refreshGeneration(state: ReturnType<typeof foldConnection>, input: Input)
{
  const saved = state.data;
  const activation = saved?.activation;
  const original = state.refreshAttempt;
  const prior = original ? connectionRefreshStartedDataSchema.parse(original.event.data) : undefined;
  const expectedSequence = prior?.expectedSequence ?? state.sequence;
  if (!saved || activation?.reason !== ActivationReason.OAuthConfirmed ||
      saved.userId !== input.userId || saved.serverId !== input.serverId ||
      saved.profile !== input.profileId || activation.connectionId !== input.connectionId ||
      activation.generation !== input.expectedGeneration ||
      expectedSequence !== input.expectedSequence) {
    throw new Error('OAuth generation changed');
  }
  return { saved, activation, original, expectedSequence };
}

/** Match the published service and its saved sign-in settings. */
export function refreshServer(rows: StoredEvent[], configuration: z.infer<typeof oauthConfigurationSchema>,
  input: Input, siloId: string)
{
  const server = connectionServer(rows, input.connectionId);
  const policy = toolPolicyFromRows(rows);
  if (!server.available || configuration.serverId !== input.serverId ||
      configuration.connectionId !== input.connectionId || policy.silo !== siloId ||
      !oauthPolicyCurrent(policy, configuration.policyRevision) ||
      configuration.endpointDigest !== server.endpointDigest) {
    throw new Error('OAuth configuration changed');
  }
  return server;
}
