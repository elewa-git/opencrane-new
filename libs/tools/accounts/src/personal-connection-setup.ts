/** @file Choose the connection method supported by the saved catalogue and installed services. */
import type { AuthConfig } from '@opencrane/auth/config';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { createLogger } from '@opencrane/observability';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import { readCatalogueState } from '@opencrane/models/catalogue-authority';
import { PersonalAuthentication } from '@opencrane/protocol/personal-connections';

import { matchesOAuthSetup, personalOAuthConfigured } from './oauth/oauth-attempt.ts';
import type {
  ConnectionCatalogue, ConnectionServices, ConnectionSetup, GroupOptions, Target,
} from './options.types.ts';
import { personalOAuthCallbackPath } from './oauth/callback-path.ts';

const logger = createLogger('server');
const catalogueTimeoutMs = 10_000;
const configurationCheck = 'connection.setup';
const failureContext = { operation: configurationCheck };

/** Report missing sign-in settings without copying credentials into logs. */
export function logConfigurationUnavailable()
{
  logger.warn(failureContext, 'Personal OAuth configuration unavailable');
}

/** Give chat hints and account settings the same silo-specific catalogue lookup. */
export function connectionSetup(options: ConnectionServices & Pick<GroupOptions, 'store' | 'silo'>,
  config: AuthConfig): ConnectionSetup
{
  /** Bound the time spent checking the current catalogue entry for one server. */
  function readCatalogue(serverId: string)
  {
    return readCatalogueState(options.store, options.silo, serverId, performance.now() + catalogueTimeoutMs);
  }
  return { ...options, config, readCatalogue };
}

/**
 * Choose a usable sign-in form without contacting the provider or writing a change.
 * Missing OAuth services must never cause a configured server to prompt for a key.
 */
export async function personalConnectionMethod(options: ConnectionSetup, target: Target,
  catalogue?: ConnectionCatalogue)
{
  let raw: Awaited<ReturnType<OAuthConfigurationLoader>>;
  try {
    raw = await options.loadOAuthConfiguration?.(target.serverId);
  } catch {
    logConfigurationUnavailable();
    return undefined;
  }
  if (raw === undefined) {
    return options.personalKeys?.db.lock ? PersonalAuthentication.Key : undefined;
  }
  if (!options.personalOAuth?.db.lock)
    return undefined;
  const result = oauthConfigurationSchema.safeParse(raw);
  const redirectUri = new URL(personalOAuthCallbackPath, options.config.redirectUri).href;
  if (!result.success || !matchesOAuthSetup(result.data, target, redirectUri)) {
    logConfigurationUnavailable();
    return undefined;
  }
  const state = catalogue ?? await options.readCatalogue(target.serverId);
  if (!personalOAuthConfigured(result.data, state))
    return undefined;
  return PersonalAuthentication.OAuth;
}
