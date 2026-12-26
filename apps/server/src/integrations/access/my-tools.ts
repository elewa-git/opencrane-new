/** @file List the tools a member may use or disconnect and hide inaccessible account details. */
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import {
  readConnectionSelection,
  requirePersonalConnectionAccess,
} from '@opencrane/models/connection-selection';
import { SelectionConfigurationUnavailable } from '@opencrane/models/oauth-selection';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people/member-authority';
import { isToolPolicyAvailable } from '@opencrane/projections/tool-policy';
import { myToolsSchema, type MyTool } from '@opencrane/protocol/personal-connections';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth/request-session';
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
  personalConnectionRefusal,
} from '../personal/personal-connection-failure.ts';
import { PersonalConnectionReason } from '../personal/personal-connection.types.ts';
import { integrationFailureSchema } from '../integration-failure.ts';
import { connectionSetup, logConfigurationUnavailable, personalConnectionMethod }
  from '@opencrane/tools-accounts/personal/setup';
import { readOwnConnectionServers } from '@opencrane/tools-accounts/profile-list';
import type { IntegrationOptions } from '../routes.ts';

const emptyQuery = z.strictObject({});
type Catalogue = IntegrationOptions['catalogue'];
type Availability = Omit<MyTool, 'serverId' | 'name'>;

/** Expose the member’s app list separately from organisation catalogue administration. */
export function registerMyTools(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions, catalogue?: Catalogue) {
  app.get('/api/my/tools', handler);

  /** Refuse sessions outside this organisation before returning private connection status. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return reply.code(401).send(personalConnectionRefusal(PersonalConnectionReason.NoSession));
    }
    if (!isOrganisationSession(config, session)) {
      return reply.code(403).send(personalConnectionRefusal(PersonalConnectionReason.WrongOrganisation));
    }
    if (options && options.silo !== options.binding.silo) {
      return reply.code(403).send(personalConnectionRefusal(PersonalConnectionReason.WrongSilo));
    }
    if (!options || !catalogue) {
      return reply.code(503).send(personalConnectionRefusal(PersonalConnectionReason.Unavailable));
    }
    if (!emptyQuery.safeParse(request.query).success) {
      return reply.code(400).send(personalConnectionRefusal(PersonalConnectionReason.InvalidInput));
    }

    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) throw new MemberAccessRefused('Active membership required');
      await readActiveMember(options.store, options.binding, memberId);
      const rows = await readMyTools(options, catalogue, memberId, config);
      return reply.send(myToolsSchema.parse({ rows }));
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        return reply.code(403).send(personalConnectionRefusal(PersonalConnectionReason.AccessRequired));
      }
      const failure = integrationFailureSchema.parse(error);
      logPersonalConnectionFailure(request, failure, ConnectionOperation.List);
      return reply.code(503).send(personalConnectionRefusal(PersonalConnectionReason.Unavailable));
    }
  }
}

/** Keep the member’s own disconnect action available after tool access is withdrawn. */
async function readMyTools(options: GroupOptions, catalogue: Catalogue, memberId: string,
  config: AuthConfig) {
  const registered = catalogue.rows(options.silo);
  const ownConnections = readOwnConnectionServers(options.db, options.silo, memberId);
  const [servers, savedConnections] = await Promise.all([registered, ownConnections]);
  const rows: MyTool[] = [];
  for (const server of servers) {
    const availability = await toolAvailability(options, catalogue, memberId, server, config);
    // Keep the member's own revoke action reachable after access is removed.
    const hasSavedConnection = savedConnections.has(server.serverId);
    const canManageConnection = availability.canManageConnection || hasSavedConnection;
    rows.push({ serverId: server.serverId, name: displayName(server),
      ...availability, canManageConnection });
  }
  return rows;
}

/** Give a tool a readable label when its only saved name is the registration digest. */
function displayName({ name, serverId }: IntegrationRow) {
  if (/^[a-f0-9]{64}$/iu.test(name) && name.toLowerCase() === serverId) {
    return 'Unnamed tool';
  }
  return name;
}

const unavailable = { status: 'unavailable', canManageConnection: false } as const;

/** Hide account details when policy or member access prevents use of this tool. */
async function toolAvailability(options: GroupOptions, catalogue: Catalogue, memberId: string,
  server: IntegrationRow, config: AuthConfig): Promise<Availability> {
  if (server.status.kind !== 'ready' || server.toolsAllowed === 0) {
    return unavailable;
  }
  const policy = await catalogue.tools(options.silo, server.serverId);
  if (!isToolPolicyAvailable(policy) || !policy.connectionId) {
    return unavailable;
  }
  const { store, binding } = options;
  try {
    if (policy.accountMode === 'none') {
      await requirePersonalConnectionAccess(store, binding, memberId, server.serverId);
      return { status: 'ready', canManageConnection: false };
    }
    if (policy.accountMode === 'personal' && policy.identityTool) {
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
  serverId: string, connectionId: string, config: AuthConfig): Promise<Availability> {
  const { store, binding } = options;
  const selectionOptions = { loadConfiguration: options.loadOAuthConfiguration,
    requireGrant: true, includeExpiredOAuth: true };
  const selection = await readConnectionSelection(store, binding, memberId, serverId,
    selectionOptions);
  // Only tell an authorised member that their organisation still has setup to finish.
  const setup = connectionSetup(options, config);
  const method = await personalConnectionMethod(setup, { serverId, connectionId });
  if (!method) return { ...unavailable, setupRequired: true };
  const available = selection.status === 'verified' || selection.status === 'refresh_required';
  const status = available ? 'ready' : 'needs_account';
  const connected = available && method === 'oauth';
  const reconnect = !connected && method === 'oauth' && selection.sequence > 0;
  return { status, canManageConnection: true, ...(connected ? { connected: true } : {}),
    ...(reconnect ? { reconnect: true } : {}) };
}
