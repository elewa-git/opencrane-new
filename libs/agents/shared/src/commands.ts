/** @file Check who may create a shared assistant for a group and record its owner and payer. */

import { z } from 'zod';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { teamCreated } from '@opencrane/events-people-membership';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import { assistantGrantSchema } from '@opencrane/events-agents/grants';
import { models } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';
import { activeMember, GroupRefused } from '@opencrane/people-access/member-authority';
import { GroupConflict } from '@opencrane/people-groups';

const id = recordIdSchema;
const inputSchema = z.object({
  commandId: id, assistantId: z.string().max(200).regex(/^team-[\w-]+$/u),
  groupId: id, payingGroupId: id,
  name: assistantCreatedDataSchema.shape.name.unwrap(),
  grants: z.array(assistantGrantSchema).min(1).max(32),
}).strict();

/** Return the saved change id so a retry can refer to the same creation. */
function receipt(row: StoredEvent, assistantId: string) {
  return { status: 'appended' as const, assistantId,
    sequence: row.sequence, changeId: row.event.id };
}
/** Accept a repeated command only when its creator and choices match the saved event. */
function previous(rows: StoredEvent[], input: z.infer<typeof inputSchema>, memberId: string) {
  /** Look for the original command even when a later event changed the assistant. */
  function matchesCommand(row: StoredEvent) {
    return row.event.commandId === input.commandId;
  }
  const saved = rows.find(matchesCommand);
  if (!saved) return;
  const expected = { assistantId: input.assistantId, ownerId: input.groupId,
    kind: 'team', payingGroupId: input.payingGroupId, name: input.name, grants: input.grants };
  if (saved.event.principal?.id !== memberId || saved.event.type !== 'assistant.created' ||
      JSON.stringify(saved.event.data) !== JSON.stringify(expected)) {
    throw new GroupConflict('Command id already used');
  }
  return receipt(saved, input.assistantId);
}

/** The creation event fixes ownership and explicit grants; reactions claim the one computer. */
export async function createSharedAssistant(
  store: EventStore, binding: Binding, memberId: string, raw: unknown,
  fresh?: Awaited<ReturnType<typeof authorityFence>>,
) {
  const input = inputSchema.parse(raw);
  const subject = `assistant-${input.assistantId}`;
  const subjects = [`member-${memberId}`, `team-${input.groupId}`];
  fresh ??= await authorityFence(store, performance.now(), subjects);
  fresh.include(...subjects);
  const administratorAuthority = { requiredRole: 'admin' as const, fresh };
  await activeMember(store, binding, memberId, administratorAuthority);
  await requireGroup(store, binding.silo, input.groupId, fresh);
  await requireGroup(store, binding.silo, input.payingGroupId, fresh);
  const rows = await history(store, subject, binding.silo, fresh.deadline);
  const retried = previous(rows, input, memberId);
  if (retried) {
    await fresh();
    return retried;
  }
  if (rows.length) throw new GroupConflict('Assistant already exists');
  await requireGrantResources(store, binding.silo, input.grants, fresh);
  return appendCreation(store, binding, memberId, input, fresh);
}

/** Watch each group so a concurrent change can stop creation. */
async function requireGroup(store: EventStore, silo: string, groupId: string,
  fresh: Awaited<ReturnType<typeof authorityFence>>) {
  fresh.include(`team-${groupId}`);
  const rows = await history(store, `team-${groupId}`, silo, fresh.deadline);
  /** Require a saved group before using it for ownership or payment. */
  function isCreated(row: StoredEvent) {
    return row.event.type === teamCreated;
  }
  if (!rows.some(isCreated)) throw new GroupRefused('Group unavailable');
}

/** Exclude retired models from new assistant grants. */
function matchesModel(resourceId: string) {
  /** Match the requested model only while it is available. */
  function activeModel(model: typeof models[number]) {
    return model.id === resourceId && !model.retired;
  }
  return models.some(activeModel);
}

/** Check each model or tool before recording its grant. */
async function requireGrantResources(store: EventStore, silo: string,
  grants: z.infer<typeof inputSchema>['grants'],
  fresh: Awaited<ReturnType<typeof authorityFence>>) {
  for (const grant of grants) {
    if (grant.resourceType === 'model') {
      if (!matchesModel(grant.resourceId)) throw new GroupRefused('Model unavailable');
      continue;
    }
    const subject = `mcp-${grant.resourceId}`;
    fresh.include(subject);
    const rows = await history(store, subject, silo, fresh.deadline);
    if (!rows.length) throw new GroupRefused('Integration unavailable');
  }
}

/** Save the first event, then verify the result against the original command. */
async function appendCreation(store: EventStore, binding: Binding, memberId: string,
  input: z.infer<typeof inputSchema>, fresh: Awaited<ReturnType<typeof authorityFence>>) {
  const subject = `assistant-${input.assistantId}`;
  const data = { assistantId: input.assistantId, ownerId: input.groupId,
    kind: 'team' as const, payingGroupId: input.payingGroupId, name: input.name, grants: input.grants };
  assistantCreatedDataSchema.parse(data);
  const event = serverEvent({ commandId: input.commandId, subject,
    silo: binding.silo, type: 'assistant.created',
    principal: { kind: 'human' as const, id: memberId }, data });
  await fresh();
  const result = await store.append({ event, expectedSequence: 0 });
  if (result.status === 'unavailable' || result.status === 'rejected') {
    throw new Error('Assistant creation unavailable');
  }
  const committed = await history(store, subject, binding.silo, fresh.deadline);
  const completed = previous(committed, input, memberId);
  if (!completed) throw new GroupConflict('Concurrent assistant creation');
  return completed;
}
