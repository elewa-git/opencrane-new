/** @file Check the permission service address, model and silo before a private service starts. */

import type { Binding } from '@opencrane/authz/client';
import { recordIdSchema } from '@opencrane/events-fields/ids';

const openFgaProtocols = new Set(['http:', 'https:']);
const rootPath = '/';
const openFgaId = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/u;
const invalidBinding = 'Invalid permission store binding';

/** Require one silo and an existing OpenFGA store and model at the configured origin. */
export function permissions(
  env: NodeJS.ProcessEnv, setting: (env: NodeJS.ProcessEnv, name: string) => string,
): Binding
{
  const apiUrl = setting(env, 'OPENFGA_API_URL');
  const address = new URL(apiUrl);
  const storeId = setting(env, 'OPENFGA_STORE_ID');
  const authorizationModelId = setting(env, 'OPENFGA_MODEL_ID');
  if (!openFgaProtocols.has(address.protocol) || address.username || address.password ||
      address.pathname !== rootPath || address.search || address.hash ||
      !openFgaId.test(storeId) || !openFgaId.test(authorizationModelId))
    throw new Error(invalidBinding);
  const silo = recordIdSchema.parse(setting(env, 'SILO_ID'));
  return { silo, apiUrl, storeId, authorizationModelId };
}
