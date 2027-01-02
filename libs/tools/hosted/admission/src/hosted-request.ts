/** @file Ask for a new check of a rejected or expired image after checking member access. */
import type { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { PrincipalKind } from '@opencrane/events-envelope';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { HostedImageEventType, hostedImageCheckRequestedSchema } from '@opencrane/events-tools-images';
import { saveToolCommand } from '@opencrane/tools-review/hosted-tool-command';

import { eligibleRequest, rowsFor, same } from './hosted-admission.ts';
import { foldHostedAdmission } from './hosted-image-reader.ts';

/** Report a missing installation without exposing another silo's tool. */
export const missingHostedImage = 'not_found';

const retryFields = hostedImageCheckRequestedSchema.omit({ serverId: true });

/** Validate the retry command before using the server ID supplied by the route. */
export const hostedCheckCommandSchema = retryFields.extend({ commandId: recordIdSchema });

/** Read the installation before starting the short access check for another scan. */
export async function requestHostedCheck(
  store: EventStore,
  binding: Binding,
  memberId: string,
  serverId: string,
  command: z.output<typeof hostedCheckCommandSchema>,
)
{
  const { commandId, ...fields } = command;
  const payload = { serverId, ...fields };
  // Read installation history before starting the short access check.
  const rows = await rowsFor(store, serverId);
  const state = foldHostedAdmission(rows, binding.silo, serverId);
  if (!state)
    return { status: missingHostedImage };
  const valid = rows[0]!.sequence === command.registrationRevision &&
    rows.at(-1)!.sequence === command.expectedSequence &&
    eligibleRequest(state, payload, Date.now());
  const change = { serverId, payload, command, rows, valid };
  const result = await saveToolCommand(store, binding, memberId, change,
    HostedImageEventType.CheckRequested);
  if (result.status !== AppendStatus.Appended || !('sequence' in result))
    return result;
  // Check the saved event because simultaneous retries can reach store deduplication.
  const saved = await store.readEvent(result.sequence);
  const event = saved.event;
  if (event.type !== HostedImageEventType.CheckRequested || event.silo !== binding.silo ||
      event.subject !== `mcp-${serverId}` || event.commandId !== commandId ||
      event.principal?.kind !== PrincipalKind.Human || event.principal.id !== memberId ||
      !same(event.data, payload))
    return { status: AppendStatus.Conflict };
  return { status: AppendStatus.Appended, serverId, changeRef: `chg_${commandId}`,
    attemptId: command.attemptId, sequence: saved.sequence };
}
