import type { AuthConfig } from '@opencrane/auth/config';
import type { OAuthConfigurationLoader } from '@opencrane/models/oauth-selection';
import { createLogger } from '@opencrane/observability';
import { oauthConfigurationSchema } from '@opencrane/models/oauth-configuration';
import { readCatalogueState } from '@opencrane/models/catalogue-authority';
import { matchesOAuthSetup, personalOAuthConfigured } from './oauth/oauth-attempt.ts';
import type { GroupOptions, Target } from './options.types.ts';
import { personalOAuthCallbackPath } from './oauth/callback-path.ts';

type Services = Pick<GroupOptions, 'personalKeys' | 'personalOAuth' | 'loadOAuthConfiguration'>;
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
