/**
 * @file Show a shared assistant to the people allowed to see it, and the progress of changes to it.
 *
 * Seeing an assistant does not allow paid work. That also needs membership of its owning and paying
 * groups.
 */
import { memberAuthorisation } from '@opencrane/authz/members';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { creationEvent, sharedAssistantRead } from '@opencrane/conversations-sessions-access/private';
import { history } from '@opencrane/event-store/event-history';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import { GroupRefused } from '@opencrane/people-access/member-authority';
import { PayingGroupRefused, groupMembership } from '@opencrane/people-access/paying-group';
import { mapComputerRows } from '@opencrane/projections-computers';
import { z } from 'zod';

const turnDetails = z.object({ turnId: z.string() });

/** Keep the right to see an assistant separate from permission to start paid work. */
async function visibleAssistant(options: ChatOptions, memberId: string,
  computer: ReturnType<typeof mapComputerRows>[number], admin: boolean) {
  const created = await creationEvent(options.store, options.silo,
    `assistant-${computer.assistantId}`, 'assistant.created');
  if (!admin) {
    try {
      await sharedAssistantRead(options, memberId, computer.assistantId, created);
    } catch (error) {
      if (error instanceof GroupRefused || error instanceof PayingGroupRefused) return;
      throw error;
    }
  }
  const details = assistantCreatedDataSchema.parse(created.data);
  let canStartSession = false;
  if (details.payingGroupId) {
    try {
      for (const groupId of new Set([details.ownerId, details.payingGroupId])) {
        await groupMembership(options.store, options.silo, memberId, groupId,
          { binding: options.binding });
      }
      canStartSession = true;
    } catch (error) {
      if (!(error instanceof PayingGroupRefused) && !(error instanceof GroupRefused)) throw error;
    }
  }
  const row = await assistantRow(options, computer, created.data);
  return { ...row, canStartSession };
}

/** Check current computer activity before showing whether the assistant is busy. */
async function assistantRow(options: ChatOptions,
  computer: ReturnType<typeof mapComputerRows>[number], data: unknown) {
  const details = assistantCreatedDataSchema.parse(data);
  const lifecycle = await history(options.store, `computer-${computer.assistantId}`, options.silo);
  return { ...computer, name: details.name, grants: details.grants,
    payingGroupId: details.payingGroupId, busy: isBusy(lifecycle) };
}

/** Check the original command against both permissions and the computer read table. */
async function change(options: ChatOptions, assistantId: string,
  commandId: string) {
  const events = await history(options.store, `assistant-${assistantId}`, options.silo);
  /** Find the saved change even when the original reply was lost. */
  function matchesCommand(row: typeof events[number]) {
    return row.event.commandId === commandId;
  }
  const row = events.find(matchesCommand);
  if (!row) return { status: 'not_found' as const };
  const checkpoint = await options.db.query<{ sequence: string }>(
    'SELECT sequence FROM projection_checkpoints WHERE name = $1', ['computers']);
  const applied = await memberAuthorisation(options.binding).applied(row.event.id);
  const content = Number(checkpoint.rows[0]?.sequence ?? 0) >= row.sequence ? 'current' : 'applying';
  const iam = applied ? 'current' : 'applying';
  return { status: 'appended' as const, assistantId, sequence: row.sequence,
    changeId: row.event.id, projection: { content, iam } };
}

/** Forget earlier turns when the computer is replaced or lost. */
function isBusy(rows: Awaited<ReturnType<typeof history>>) {
  const active = new Set<string>();
  for (const row of rows) {
    if (['computer.lost', 'computer.retired', 'computer.claimed'].includes(row.event.type)) {
      active.clear();
    }
    if (!row.event.type.startsWith('computer.turn_')) continue;
    const data = turnDetails.parse(row.event.data);
    if (row.event.type === 'computer.turn_started') active.add(data.turnId);
    if (row.event.type === 'computer.turn_closed') active.delete(data.turnId);
  }
  return active.size > 0;
}

export { change, visibleAssistant };
