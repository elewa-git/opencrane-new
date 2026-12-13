import { recordIdSchema } from '@opencrane/events';
import type { AuthConfig } from '@opencrane/auth';
import type { personalConnectionNeedsSchema } from '@opencrane/protocol';
import type { GroupOptions } from '../members/group-routes.ts';
import { connectionSetup, logConfigurationUnavailable, personalConnectionMethod,
  type ConnectionSetup } from '../integrations/personal-connection-setup.ts';
import { readActiveMember, SelectionConfigurationUnavailable } from '@opencrane/models';
import { z } from 'zod';
import { buildTurnTools, type TurnToolServerState } from './turn-tools.ts';
import { turnToolReaders } from './turn-tool-readers.ts';

export type PersonalConnectionNeedsOptions = Omit<GroupOptions, 'feed'>;
type Hint = z.infer<typeof personalConnectionNeedsSchema>['rows'][number];
type Candidate = Pick<TurnToolServerState, 'serverId' | 'connectionId' | 'serverInfo'>;
const serverFields = { server_id: recordIdSchema };
const serverRow = z.object(serverFields);

/** Show only the missing accounts that the same turn builder would otherwise offer. */
export async function personalConnectionNeeds(options: PersonalConnectionNeedsOptions,
  requesterId: string, assistantId: string, config: AuthConfig) {
  try {
    const queryOptions = { deadline: performance.now() + 10_000 };
    const result = await options.db.query(`SELECT server_id FROM mcp_catalogue
      WHERE silo = $1 ORDER BY server_id LIMIT 32`, [options.silo],
      queryOptions);
    const rows: { serverId: string }[] = [];
    for (const raw of result.rows) {
      const row = serverRow.parse(raw);
      const server = { serverId: row.server_id };
      rows.push(server);
    }
    const eligible: { server: Candidate; reason: 'assistant_not_allowed' | undefined }[] = [];
    function missingConnection(server: TurnToolServerState, reason?: 'assistant_not_allowed') {
      eligible.push({ server, reason });
    }
    const readers = turnToolReaders({ ...options, includeExpiredOAuth: true });
    const failed = new Set<string>();
    async function readSelection(member: string, serverId: string, assistant: string) {
      try {
        return await readers.readSelection(member, serverId, assistant);
      } catch (error) {
        if (!(error instanceof SelectionConfigurationUnavailable)) throw error;
        logConfigurationUnavailable();
        failed.add(serverId);
        return undefined;
      }
    }
    const toolInput = { rows, requesterId, assistantId, ...readers, readSelection,
      baseMessageBytes: 0, missingConnection };
    await buildTurnTools(toolInput);
    const setup = connectionSetup(options, config);
    const needs: Hint[] = [];
    for (const { server, reason } of eligible) {
      const hint = await personalConnectionHint(setup, server,
        failed.has(server.serverId) ? 'setup_required' : reason);
      needs.push(hint);
    }
    return needs;
  } finally {
    await readActiveMember(options.store, options.binding, requesterId);
  }
}

export async function personalConnectionHint(setup: ConnectionSetup, server: Candidate,
  reason?: Hint['reason']): Promise<Hint> {
  const { serverId, connectionId } = server;
  const hint = { serverId, name: server.serverInfo?.name ?? serverId };
  // The consent editor needs the same settings as a new connection.
  if (reason === 'setup_required' || !connectionId ||
      !await personalConnectionMethod(setup, { serverId, connectionId })) {
    return { ...hint, reason: 'setup_required' };
  }
  return reason ? { ...hint, reason } : hint;
}
