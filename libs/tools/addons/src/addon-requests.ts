/** @file Check the requester and the selected tool before saving an add-on command. */
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import { serverEvent, type ServerEventFields } from '@opencrane/event-store/server-event';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { addonRequestInputSchema, addonDecisionInputSchema, addonRequestedDataSchema }
  from '@opencrane/events/addon-requests';
import { isToolReviewCurrent } from '@opencrane/projections/tool-policy';
import { activeMember } from '@opencrane/people/groups';
import type {
  AddonDecisionInput,
  AddonRequestInput,
} from '@opencrane/protocol/addon-requests/types';
import { readToolPolicy } from '@opencrane/models/tool-policy';
import type { AddonAppend } from './addon-append.types.ts';

/** Record a request under the member who submitted it. */
export async function requestAddon(store: EventStore, binding: Binding,
  memberId: string, raw: AddonRequestInput)
{
  const input = addonRequestInputSchema.parse(raw);
  const fields: ServerEventFields = { silo: binding.silo, subject: `addon-${input.requestId}`,
    type: 'addon.requested', commandId: input.requestId,
    principal: { kind: 'human', id: memberId }, data: { ...input, requestedBy: memberId } };
  const event = serverEvent(fields);
  const append = { event, expectedSequence: 0 };
  return appendAddon(store, binding, memberId, append);
}

/** Check the requested decision against the current tool review. */
export async function decideAddon(store: EventStore, binding: Binding,
  memberId: string, requestId: string, raw: AddonDecisionInput)
{
  const input = addonDecisionInputSchema.parse(raw);
  const subject = `addon-${requestId}`;
  const deadline = performance.now() + 10_000;
  const position = await store.head(subject, deadline);
  const saved = position ? await readEventAt(store, subject, position, deadline) : undefined;
  if (saved?.event.silo !== binding.silo || saved.event.type !== 'addon.requested') {
    return { status: 'conflict' as const };
  }
  const requested = addonRequestedDataSchema.parse(saved.event.data);
  if (requested.requestId !== requestId) {
    return { status: 'conflict' as const };
  }
  let reviewedTool: AddonAppend['reviewedTool'];
  if (input.outcome === 'added') {
    const policy = await readToolPolicy(store, binding.silo, input.serverId, deadline);
    if (!isToolReviewCurrent(policy)) {
      return { status: 'unreviewed_tool' as const };
    }
    reviewedTool = { serverId: input.serverId, sequence: policy.sequence };
  }
  const fields: ServerEventFields = { silo: binding.silo, subject, type: 'addon.decided',
    commandId: `${requestId}-decision`, principal: { kind: 'human', id: memberId },
    data: { ...input, requestId, decidedBy: memberId } };
  const event = serverEvent(fields);
  const append = { event, expectedSequence: position, reviewedTool };
  return appendAddon(store, binding, memberId, append);
}

/** Verify membership before saving the request or its decision. */
async function appendAddon(store: EventStore, binding: Binding, memberId: string,
  append: AddonAppend) {
  const { event, expectedSequence, reviewedTool } = append;
  const requiredRole = event.type === 'addon.decided' ? 'admin' : 'member';
  const fresh = await authorityFence(store, store.clock.now(), [`member-${memberId}`]);
  const access = { requiredRole, fresh } as const;
  await activeMember(store, binding, memberId, access);
  // Keep membership and the selected tool review current at the conditional append.
  /** Recheck the authority required for this change before writing. */
  async function checkAccess() {
    await fresh();
    if (reviewedTool && await store.head(`mcp-${reviewedTool.serverId}`, fresh.deadline)
        !== reviewedTool.sequence) {
      throw new Error('Reviewed tool changed');
    }
  }
  const command = { event, expectedSequence, checkAccess, deadline: fresh.deadline };
  return store.append(command);
}
