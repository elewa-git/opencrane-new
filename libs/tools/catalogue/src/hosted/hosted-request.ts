/** @file Ask for a new check of a rejected or expired image after checking member access. */
import type { Binding } from '@opencrane/authz';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { HostedImageEventType, hostedImageCheckRequestedSchema } from '@opencrane/events/hosted-image';
import { saveToolCommand } from '@opencrane/models/hosted-tool-command';

import { eligibleRequest, rowsFor, same } from './hosted-admission.ts';
import { foldHostedAdmission } from './hosted-image-reader.ts';

const requestInput = hostedImageCheckRequestedSchema.omit({ serverId: true }).extend({
  commandId: recordIdSchema,
});

/** Read the installation before starting the short access check for another scan. */
export async function requestHostedCheck(store: EventStore, binding: Binding, memberId: string,
  serverId: string, raw: unknown) {
  const command = requestInput.parse(raw);
  const { commandId, ...fields } = command;
  const payload = { serverId, ...fields };
  // Read installation history before starting the short access check.
  const rows = await rowsFor(store, serverId);
  const state = foldHostedAdmission(rows, binding.silo, serverId);
  if (!state) {
    return { status: 'not_found' };
  }
  const valid = rows[0]!.sequence === command.registrationRevision &&
    rows.at(-1)!.sequence === command.expectedSequence &&
    eligibleRequest(state, payload, Date.now());
  const result = await saveToolCommand(store, binding, memberId, serverId,
    HostedImageEventType.CheckRequested, payload, command, rows, valid);
  if (result.status !== 'appended' || !('sequence' in result)) {
    return result;
  }
  // Check the saved event because simultaneous retries can reach store deduplication.
  const saved = await store.readEvent(result.sequence);
  const event = saved.event;
  if (event.type !== HostedImageEventType.CheckRequested || event.silo !== binding.silo ||
      event.subject !== `mcp-${serverId}` || event.commandId !== commandId ||
      event.principal?.kind !== 'human' || event.principal.id !== memberId ||
      !same(event.data, payload)) {
    return { status: 'conflict' };
  }
  return { status: 'appended', serverId, changeRef: `chg_${commandId}`,
    attemptId: command.attemptId, sequence: saved.sequence };
}
