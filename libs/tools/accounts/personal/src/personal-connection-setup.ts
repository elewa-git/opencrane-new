/** @file Choose the connection method supported by the saved catalogue and installed services. */
import type { AuthConfig } from '@opencrane/auth/config';
import { readCatalogueState } from '@opencrane/tools-catalogue-authority';
import { createLogger } from '@opencrane/observability';
import type { Db } from '@opencrane/projections/db';
import { PersonalAuthentication } from '@opencrane/protocol-tools-personal';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';

import {
  matchesOAuthSetup, personalOAuthConfigured,
} from '@opencrane/tools-accounts-oauth-start/setup';
import type {
  ConnectionCatalogue, ConnectionServices, ConnectionSetup, GroupOptions, RenewalEvents, Target,
} from '@opencrane/tools-accounts/options';
import { personalOAuthCallbackPath } from '@opencrane/tools-accounts-oauth-settings/callback';

const logger = createLogger('server');
const catalogueTimeoutMs = 10_000;
const configurationCheck = 'connection.setup';
const failureContext = { operation: configurationCheck };

/** Report missing sign-in settings without copying credentials into logs. */
export function logConfigurationUnavailable()
{
  logger.warn(failureContext, 'Personal OAuth configuration unavailable');
}

/** Preserve the profile lock's receiver without handing the account service the database. */
export function profileLock(db: Pick<Db, 'lock'>): Pick<Db, 'lock'>
{
  if (!db.lock)
    return {};
  const lock = db.lock.bind(db);
  return { lock };
}

/** Preserve the event store's clock and receiver without passing its administration methods. */
export function renewalStore(source: RenewalEvents): RenewalEvents
{
  const readStream = source.readStream.bind(source);
  const head = source.head.bind(source);
  const append = source.append.bind(source);
  return { readStream, head, append, clock: source.clock };
}

/** Copy the availability checks without carrying key or provider operations into a read. */
export function connectionServices(options: ConnectionServices): ConnectionServices
{
  const services: ConnectionServices = {};
  if (options.personalKeys)
    services.personalKeys = { db: profileLock(options.personalKeys.db) };
  if (options.personalOAuth)
    services.personalOAuth = { db: profileLock(options.personalOAuth.db) };
  if (options.loadOAuthConfiguration)
    services.loadOAuthConfiguration = options.loadOAuthConfiguration.bind(options);
  return services;
}

/** Give chat hints and account settings the same silo-specific catalogue lookup. */
export function connectionSetup(options: ConnectionServices & Pick<GroupOptions, 'store' | 'silo'>,
  config: AuthConfig): ConnectionSetup
{
  const { store, silo } = options;
  /** Bound the time spent checking the current catalogue entry for one server. */
  function readCatalogue(serverId: string)
  {
    return readCatalogueState(store, silo, serverId, performance.now() + catalogueTimeoutMs);
  }
  const services = connectionServices(options);
  return { ...services, config, readCatalogue };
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
