/** @file List the tools a member may use or disconnect and hide inaccessible account details. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { ConnectionSelectionStatus } from '@opencrane/tools-credentials-choice/status';
import {
  readConnectionSelection, requirePersonalConnectionAccess,
} from '@opencrane/tools-credentials-choice';
import { SelectionConfigurationUnavailable } from '@opencrane/tools-credentials-selection/oauth';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people-access/member-authority';
import { isToolPolicyAvailable } from '@opencrane/projections-tools-policy';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import {
  MyToolStatus,
  PersonalAuthentication,
  myToolsSchema
} from '@opencrane/protocol-tools-personal';
import type { MyTool } from '@opencrane/protocol-tools-personal/types';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { connectionSetup, logConfigurationUnavailable, personalConnectionMethod }
  from '@opencrane/tools-accounts-personal/setup';
import { readOwnConnectionServers } from '@opencrane/tools-accounts-profiles-admin/list';

import { integrationFailureSchema } from '../integration-failure.ts';
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
  personalConnectionRefusal,
} from '../personal/personal-connection-failure.ts';
import { PersonalConnectionReason } from '../personal/personal-connection.types.ts';
import type { IntegrationOptions } from '../routes.ts';

const emptyQuery = z.strictObject({});
type Catalogue = IntegrationOptions['catalogue'];
type Availability = Omit<MyTool, keyof ReturnType<typeof toolLabel>>;
const fallbackName = 'Unnamed tool';
const activeMemberRequired = 'Active membership required';

/** Return a fixed reason without revealing details of a saved account. */
function refuse(reply: FastifyReply, code: number, reason: PersonalConnectionReason)
{
  reply.code(code);
  return reply.send(personalConnectionRefusal(reason));
}

/** Expose the member’s app list separately from organisation catalogue administration. */
export function registerMyTools(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions, catalogue?: Catalogue)
{
  app.get('/api/my/tools', handler);

  /** Refuse sessions outside this organisation before returning private connection status. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return refuse(reply, 401, PersonalConnectionReason.NoSession);
    }
    if (!isOrganisationSession(config, session)) {
      return refuse(reply, 403, PersonalConnectionReason.WrongOrganisation);
    }
    if (options && options.silo !== options.binding.silo) {
      return refuse(reply, 403, PersonalConnectionReason.WrongSilo);
    }
    if (!options || !catalogue) {
      return refuse(reply, 503, PersonalConnectionReason.Unavailable);
    }
    if (!emptyQuery.safeParse(request.query).success) {
      return refuse(reply, 400, PersonalConnectionReason.InvalidInput);
    }

    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
      {
        throw new MemberAccessRefused(activeMemberRequired);
      }
      await readActiveMember(options.store, options.binding, memberId);
      const rows = await readMyTools(options, catalogue, memberId, config);
      const tools = myToolsSchema.parse({ rows });
      return reply.send(tools);
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        return refuse(reply, 403, PersonalConnectionReason.AccessRequired);
      }
      const failure = integrationFailureSchema.parse(error);
      logPersonalConnectionFailure(request, failure, ConnectionOperation.List);
      return refuse(reply, 503, PersonalConnectionReason.Unavailable);
    }
  }
}

/** Keep the member’s own disconnect action available after tool access is withdrawn. */
async function readMyTools(options: GroupOptions, catalogue: Catalogue, memberId: string,
  config: AuthConfig)
{
  const registered = catalogue.rows(options.silo);
  const ownConnections = readOwnConnectionServers(options.db, options.silo, memberId);
  const [servers, savedConnections] = await Promise.all([registered, ownConnections]);
  const rows: MyTool[] = [];
  for (const server of servers) {
    const availability = await toolAvailability(options, catalogue, memberId, server, config);
    // Keep the member's own revoke action reachable after access is removed.
    const hasSavedConnection = savedConnections.has(server.serverId);
    const canManageConnection = availability.canManageConnection || hasSavedConnection;
    const label = toolLabel(server);
    const tool = { ...label, ...availability, canManageConnection };
    rows.push(tool);
  }
  return rows;
}

/** Give a tool a readable label when its only saved name is the registration digest. */
function toolLabel({ name, serverId }: IntegrationRow)
{
  if (/^[a-f0-9]{64}$/iu.test(name) && name.toLowerCase() === serverId) {
    return { serverId, name: fallbackName };
  }
  return { serverId, name };
}

const unavailable = { status: MyToolStatus.Unavailable, canManageConnection: false } as const;

/** Hide account details when policy or member access prevents use of this tool. */
async function toolAvailability(options: GroupOptions, catalogue: Catalogue, memberId: string,
  server: IntegrationRow, config: AuthConfig): Promise<Availability>
{
  if (server.status.kind !== MyToolStatus.Ready || server.toolsAllowed === 0) {
    return unavailable;
  }
  const policy = await catalogue.tools(options.silo, server.serverId);
  if (!isToolPolicyAvailable(policy) || !policy.connectionId) {
    return unavailable;
  }
  const { store, binding } = options;
  try {
    if (policy.accountMode === ToolAccountMode.None) {
      await requirePersonalConnectionAccess(store, binding, memberId, server.serverId);
      return { status: MyToolStatus.Ready, canManageConnection: false };
    }
    if (policy.accountMode === ToolAccountMode.Personal && policy.identityTool) {
      return await personalAvailability(options, memberId, server.serverId, policy.connectionId, config);
    }
    return unavailable;
  } catch (error) {
    // Keep a denied tool in the list without returning any account or grant details.
    if (error instanceof MemberAccessRefused) {
      return unavailable;
    }
    if (error instanceof SelectionConfigurationUnavailable) {
      logConfigurationUnavailable();
      return { ...unavailable, setupRequired: true };
    }
    throw error;
  }
}

/** Distinguish missing organisation setup from an account the member can reconnect. */
async function personalAvailability(options: GroupOptions, memberId: string,
  serverId: string, connectionId: string, config: AuthConfig): Promise<Availability>
{
  const { store, binding } = options;
  const selectionOptions = { loadConfiguration: options.loadOAuthConfiguration,
    requireGrant: true, includeExpiredOAuth: true };
  const selection = await readConnectionSelection(store, binding, memberId, serverId,
    selectionOptions);
  // Only tell an authorised member that their organisation still has setup to finish.
  const setup = connectionSetup(options, config);
  const target = { serverId, connectionId };
  const method = await personalConnectionMethod(setup, target);
  if (!method)
  {
    return { ...unavailable, setupRequired: true };
  }
  const available = selection.status === ConnectionSelectionStatus.Verified ||
    selection.status === ConnectionSelectionStatus.RefreshRequired;
  const status = available ? MyToolStatus.Ready : MyToolStatus.NeedsAccount;
  const connected = available && method === PersonalAuthentication.OAuth;
  const reconnect = !connected && method === PersonalAuthentication.OAuth && selection.sequence > 0;
  return { status, canManageConnection: true, ...(connected ? { connected: true } : {}),
    ...(reconnect ? { reconnect: true } : {}) };
}
