import type { AuthConfig } from '@opencrane/auth';
import type { OAuthConfigurationLoader } from '@opencrane/models/oauth-selection';
import { createLogger } from '@opencrane/observability';
import { oauthConfigurationSchema, readCatalogueState } from '@opencrane/models';
import { personalOAuthConfigured } from './oauth/oauth-attempt.ts';
import { remoteEndpoint } from '@opencrane/isolation';
import type { z } from 'zod';
import type { GroupOptions } from './options.ts';
import { personalOAuthCallbackPath } from './oauth/callback-path.ts';

type Target = { serverId: string; connectionId: string };
type Services = Pick<GroupOptions, 'personalKeys' | 'personalOAuth' | 'loadOAuthConfiguration'>;
type Configuration = z.infer<typeof oauthConfigurationSchema>;
type CatalogueState = Awaited<ReturnType<typeof readCatalogueState>>;
export type ConnectionSetup = Services & {
  config: AuthConfig;
  readCatalogue: (serverId: string) => Promise<CatalogueState>;
};
const logger = createLogger('server');

/** Report missing sign-in settings without copying credentials into logs. */
export function logConfigurationUnavailable() {
  logger.warn({ operation: 'connection.setup' }, 'Personal OAuth configuration unavailable');
}

/** Give chat hints and account settings the same silo-specific catalogue lookup. */
export function connectionSetup(options: Services & Pick<GroupOptions, 'store' | 'silo'>,
  config: AuthConfig): ConnectionSetup {
  /** Bound the time spent checking the current catalogue entry for one server. */
  function readCatalogue(serverId: string) {
    return readCatalogueState(options.store, options.silo, serverId, performance.now() + 10_000);
  }
  return { ...options, config, readCatalogue };
}

/** Accept only the registered server, connection and callback with identity checks enabled. */
export function matchesOAuthSetup(settings: Configuration, target: Target, redirectUri: string):
  settings is Configuration & { tokenEndpoint: string } {
  if (!settings.tokenEndpoint) return false;
  try {
    remoteEndpoint(settings.tokenEndpoint);
  } catch {
    return false;
  }
  return settings.serverId === target.serverId && settings.connectionId === target.connectionId
    && settings.redirectUri === redirectUri && Boolean(settings.identityVerification);
}

/**
 * Choose a usable sign-in form without contacting the provider or writing a change.
 * Missing OAuth services must never cause a configured server to prompt for a key.
 */
export async function personalConnectionMethod(options: ConnectionSetup, target: Target,
  catalogue?: CatalogueState) {
  let raw: Awaited<ReturnType<OAuthConfigurationLoader>>;
  try {
    raw = await options.loadOAuthConfiguration?.(target.serverId);
  } catch {
    logConfigurationUnavailable();
    return undefined;
  }
  if (raw === undefined) {
    return options.personalKeys?.db.lock ? 'key' : undefined;
  }
  if (!options.personalOAuth?.db.lock) return undefined;
  const result = oauthConfigurationSchema.safeParse(raw);
  const redirectUri = new URL(personalOAuthCallbackPath, options.config.redirectUri).href;
  if (!result.success || !matchesOAuthSetup(result.data, target, redirectUri)) {
    logConfigurationUnavailable();
    return undefined;
  }
  const state = catalogue ?? await options.readCatalogue(target.serverId);
  if (!personalOAuthConfigured(result.data, state)) return undefined;
  return 'oauth';
}
