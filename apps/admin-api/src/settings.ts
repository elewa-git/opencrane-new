/** @file Check the installation settings before opening the Admin API's connections. */

import { loadAuthConfig } from '@opencrane/auth/config';
import { serviceAddress } from '@opencrane/secrets-certificates/address';

const loopback = '127.0.0.1';
const maximumPort = 65_535;
const enabled = 'true';
const disabled = 'false';

/** Name a missing setting without disclosing the contents of the environment. */
function required(env: NodeJS.ProcessEnv, name: string): string
{
  const value = env[name]?.trim();
  if (!value)
    throw new Error('Admin API requires ' + name);
  return value;
}

/** Use the Pod IP provided by Kubernetes. Reject wildcards and names that require DNS. */
export function adminAddress(address: string = loopback): string
{
  const invalid = 'Admin API needs a single IP address';
  const wildcard = 'Admin API cannot bind to all interfaces';
  return serviceAddress(address, invalid, wildcard);
}

/** Accept port zero for a local fixture and reject malformed addresses before binding. */
function portNumber(text: string): number
{
  const port = Number(text);
  if (!/^\d+$/u.test(text) || port > maximumPort)
    throw new Error('Invalid Admin API port');
  return port;
}

/** Do not let an invalid recovery setting reopen writes on a restored installation. */
function restored(value: string | undefined): boolean
{
  if (value === undefined || value === disabled)
    return false;
  if (value === enabled)
    return true;
  throw new Error('Invalid Admin API recovery setting');
}

/** Require an organisation, one silo and its existing access model before accepting requests. */
export function adminSettings(env: NodeJS.ProcessEnv)
{
  const auth = loadAuthConfig(env);
  if (!auth.expectedOrgId?.trim())
    throw new Error('Admin API requires OIDC_EXPECTED_ORG_ID');
  const binding = {
    silo: required(env, 'SILO_ID'),
    apiUrl: required(env, 'OPENFGA_API_URL'),
    storeId: required(env, 'OPENFGA_STORE_ID'),
    authorizationModelId: required(env, 'OPENFGA_MODEL_ID'),
  };
  const database = required(env, 'DATABASE_URL');
  const address = adminAddress(env['ADMIN_API_POD_IP']);
  const port = portNumber(required(env, 'PORT'));
  const readOnly = restored(env['PILOT_RESTORE_READ_ONLY']);
  return { auth, binding, database, address, port, readOnly };
}
