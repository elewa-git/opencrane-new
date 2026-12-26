/** @file Check the installation settings before opening the Admin API's connections. */
import { BlockList, isIP } from 'node:net';

import { loadAuthConfig } from '@opencrane/auth/config';

const loopback = '127.0.0.1';
const ipv4 = 'ipv4';
const ipv6 = 'ipv6';
const allInterfaces = new BlockList();
allInterfaces.addAddress('0.0.0.0', ipv4);
allInterfaces.addAddress('::', ipv6);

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
  const family = isIP(address);
  if (family === 0 || address.includes('%'))
    throw new Error('Admin API needs a single IP address');
  const protocol = family === 6 ? ipv6 : ipv4;
  if (allInterfaces.check(address, protocol))
    throw new Error('Admin API cannot bind to all interfaces');
  return address;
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
