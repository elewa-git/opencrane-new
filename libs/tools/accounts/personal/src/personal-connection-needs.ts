/**
 * @file Tell a member which tools their assistant could use if they connected an account.
 * It uses the same tool selection as a chat turn, so it never suggests an account that would not
 * help.
 */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { AuthConfig } from '@opencrane/auth/config';
import type {
  PersonalConnectionNeed as Hint,
} from '@opencrane/protocol-tools-personal/types';
import type { Candidate, GroupOptions } from '@opencrane/tools-accounts/options';
import { connectionSetup, logConfigurationUnavailable } from './personal-connection-setup.ts';
import { personalConnectionHint } from './personal-connection-hint.ts';
import { SelectionConfigurationUnavailable } from '@opencrane/tools-credentials-selection/oauth';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { z } from 'zod';
import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';
import type { TurnToolServerState } from '@opencrane/tools-offers/types';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';

type PersonalConnectionNeedsOptions = Omit<GroupOptions, 'feed'>;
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
    /** Keep the reason a tool needs an account or the assistant needs consent. */
    function missingConnection(server: TurnToolServerState, reason?: 'assistant_not_allowed') {
      eligible.push({ server, reason });
    }
    const readers = turnToolReaders({ ...options, includeExpiredOAuth: true });
    const failed = new Set<string>();
    /** Isolate an app with broken sign-in settings so other connection hints remain useful. */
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
