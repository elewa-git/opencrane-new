/** @file Register a hosted image and match retries to the saved administrator command. */
import { sha256HexOfJson } from '@opencrane/events/digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import type { Binding } from '@opencrane/authz';
import { hostedImageInstallationSchema } from '@opencrane/events-tools-registration/installation';
import { egressDestinationSchema } from '@opencrane/events-egress';
import { mcpServerRegisteredDataSchema } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { PrincipalKind } from '@opencrane/events-envelope';
import { losslessJson } from '@opencrane/events/lossless-json';
import { history } from '@opencrane/event-store';
import { saveToolCommand } from '@opencrane/models/hosted-tool-command';

const commandIdSchema = recordIdSchema;
const input = hostedImageInstallationSchema.omit({ attemptId: true }).extend({
  kind: z.literal(ToolServerSource.Hosted), locator: z.string().max(2048),
  upstream: egressDestinationSchema, commandId: commandIdSchema,
});

/** Tie every retry of this registration to the same server and change. */
function reference(silo: string, commandId: string) {
  return { serverId: sha256HexOfJson([silo, commandId]), changeRef: `chg_${commandId}` };
}

/** Require the recorded installation to match the request even after a simultaneous retry. */
export async function registerHosted(store: EventStore, binding: Binding, memberId: string,
  raw: unknown) {
  const command = input.parse(raw);
  const { serverId, changeRef } = reference(binding.silo, command.commandId);
  const installation = { attemptId: 1, platform: command.platform, upstream: command.upstream };
  const fields = { serverId, kind: command.kind, locator: command.locator,
    registeredBy: memberId, installation };
  const payload = mcpServerRegisteredDataSchema.parse(fields);
  const rows = await history(store, `mcp-${serverId}`, binding.silo, performance.now() + 10_000);
  const expected = { commandId: command.commandId, expectedSequence: 0 };
  const result = await saveToolCommand(store, binding, memberId, serverId,
    'mcp.server_registered', payload, expected, rows, rows.length === 0);
  if (result.status !== 'appended' || !('sequence' in result)) return result;
  // Check the saved bytes too: a simultaneous retry can reach store deduplication.
  const saved = await store.readEvent(result.sequence);
  const samePayload = losslessJson(JSON.stringify(saved.event.data)).digest ===
    losslessJson(JSON.stringify(payload)).digest;
  if (!matchesRegistration(saved, binding.silo, serverId, command.commandId) ||
      saved.event.principal?.id !== memberId || !samePayload) {
    return { status: 'conflict' };
  }
  return { status: 'appended', serverId, changeRef };
}

/** Report the saved registration without assuming that a missing command failed. */
export async function hostedRegistrationChange(store: EventStore, silo: string, raw: unknown) {
  const commandId = commandIdSchema.parse(raw);
  const ref = reference(silo, commandId);
  const rows = await history(store, `mcp-${ref.serverId}`, silo, performance.now() + 10_000);
  for (const row of rows) {
    if (matchesRegistration(row, silo, ref.serverId, commandId)) {
      return { ...ref, status: 'applied', operation: 'register', sequence: row.sequence,
        registeredAt: row.event.time };
    }
  }
  // Absence cannot prove that a delayed command will never append.
  return { ...ref, status: 'unknown' };
}

/** Check the command and its origin before returning a registration receipt. */
function matchesRegistration(row: StoredEvent, silo: string, serverId: string, commandId: string) {
  const event = row.event;
  if (event.silo !== silo || event.subject !== `mcp-${serverId}` ||
      event.commandId !== commandId || event.type !== 'mcp.server_registered' ||
      event.principal?.kind !== PrincipalKind.Human)
    return false;
  const parsed = mcpServerRegisteredDataSchema.safeParse(event.data);
  if (!parsed.success)
    return false;
  const data = parsed.data;
  return data.serverId === serverId && data.kind === ToolServerSource.Hosted &&
    data.registeredBy === event.principal.id && data.installation !== undefined;
}
