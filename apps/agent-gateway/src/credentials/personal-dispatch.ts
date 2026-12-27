/** @file Configure personal MCP dispatch and renewal when the private service starts. */

import type { Binding } from '@opencrane/authz/client';
import type { McpDispatchOptions } from '@opencrane/models/mcp-dispatch.types';
import type { Db } from '@opencrane/projections/db';
import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import { oauthConfigurationFromFile } from '@opencrane/tools-accounts-oauth-settings/file';
import { personalOAuthRefresh } from '@opencrane/tools-accounts-personal/refresh';
import type { PersonalOAuthRefreshOptions } from '@opencrane/tools-accounts/options';
import { profileLock } from '@opencrane/tools-accounts-personal/setup';

/** Keep personal credential refreshes on a separate database pool. */
export async function personalDispatchOptions(database: Pick<Db, 'lock'>,
  actor: Pick<PersonalOAuthRefreshOptions, 'store'>, binding: Binding,
): Promise<Pick<McpDispatchOptions, 'credentialDispatch'>>
{
  const custodyFile = process.env['CONNECTION_CUSTODY_FILE'];
  const oauthFile = process.env['MCP_OAUTH_CONFIGURATION_FILE'];
  if (!custodyFile)
    return {};
  const custody = await connectionCustodyFromFile(custodyFile);
  if (!custody)
    return {};
  const loadConfiguration = oauthConfigurationFromFile(oauthFile);
  const refreshOptions = { db: database, custody, store: actor.store, binding, loadConfiguration };
  const preparePersonalOAuth = personalOAuthRefresh(refreshOptions);
  const readAccessMaterial = custody.readAccessMaterial.bind(custody);
  const db = profileLock(database);
  const credentialDispatch = {
    db, custody: { readAccessMaterial }, loadConfiguration, preparePersonalOAuth,
  };
  return { credentialDispatch };
}
