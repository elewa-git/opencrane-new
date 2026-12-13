import type { AuthConfig } from '@opencrane/auth';
import { createLogger } from '@opencrane/observability';
import { oauthConfigurationSchema, personalOAuthConfigured, readCatalogueState, remoteEndpoint } from '@opencrane/models';
import type { z } from 'zod';
import type { GroupOptions } from '../members/group-routes.ts';
import { personalOAuthCallbackPath } from './personal-oauth-context.ts';

type Target = { serverId: string; connectionId: string };
type Services = Pick<GroupOptions, 'personalKeys' | 'personalOAuth' | 'loadOAuthConfiguration'>;
type Configuration = z.infer<typeof oauthConfigurationSchema>;
type CatalogueState = Awaited<ReturnType<typeof readCatalogueState>>;
export type ConnectionSetup = Services & {
  config: AuthConfig;
  readCatalogue: (serverId: string) => Promise<CatalogueState>;
};
const logger = createLogger('server');

export function logConfigurationUnavailable() {
  logger.warn({ operation: 'connection.setup' }, 'Personal OAuth configuration unavailable');
}

export function connectionSetup(options: Services & Pick<GroupOptions, 'store' | 'silo'>,
  config: AuthConfig): ConnectionSetup {
  function readCatalogue(serverId: string) {
    return readCatalogueState(options.store, options.silo, serverId, performance.now() + 10_000);
  }
  return { ...options, config, readCatalogue };
}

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

// Decide which form can work without contacting the provider or starting a write.
// Once a server has sign-in settings, a missing service must never prompt for a key.
export async function personalConnectionMethod(options: ConnectionSetup, target: Target,
  catalogue?: CatalogueState) {
  let raw: unknown;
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
