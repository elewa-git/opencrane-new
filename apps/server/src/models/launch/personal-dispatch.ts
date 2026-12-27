/** @file Configure personal MCP dispatch and renewal when the private service starts. */

import type { Binding } from '@opencrane/authz/client';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { McpDispatchOptions } from '@opencrane/models/mcp-dispatch.types';
import type { Db } from '@opencrane/projections/db';
import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import { oauthConfigurationFromFile } from '@opencrane/tools-accounts/configuration';
import { personalOAuthRefresh } from '@opencrane/tools-accounts/oauth/refresh';

/** Keep personal credential refreshes on a separate database pool. */
export async function personalDispatchOptions(database: Pick<Db, 'lock'>,
  actor: Pick<BudgetActor, 'store'>, binding: Binding): Promise<Pick<McpDispatchOptions, 'credentialDispatch'>>
{
  const custodyFile = process.env['CONNECTION_CUSTODY_FILE'];
  const oauthFile = process.env['MCP_OAUTH_CONFIGURATION_FILE'];
  if (!custodyFile)
    return {};
  const custody = await connectionCustodyFromFile(custodyFile);
  if (!custody)
    return {};
  const credentialDispatch = { db: database, custody,
    loadConfiguration: oauthConfigurationFromFile(oauthFile) };
  const refreshOptions = { ...credentialDispatch, store: actor.store, binding };
  const preparePersonalOAuth = personalOAuthRefresh(refreshOptions);
  return { credentialDispatch: { ...credentialDispatch, preparePersonalOAuth } };
}
