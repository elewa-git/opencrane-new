import type { Binding } from '@opencrane/authz';
import { readEventAt, serverEvent, type EventStore, type ServerEventFields }
  from '@opencrane/event-store';
import { addonRequestInputSchema, addonDecisionInputSchema, addonRequestedDataSchema,
  type EventEnvelope } from '@opencrane/events';
import { isToolReviewCurrent } from '@opencrane/projections';
import { authorityFence } from './authority.ts';
import { activeMember } from './member-authority.ts';
import { readToolPolicy } from './tool-policy.ts';

export async function requestAddon(store: EventStore, binding: Binding,
  memberId: string, raw: unknown) {
  const input = addonRequestInputSchema.parse(raw);
  const fields: ServerEventFields = { silo: binding.silo, subject: `addon-${input.requestId}`,
    type: 'addon.requested', commandId: input.requestId,
    principal: { kind: 'human', id: memberId }, data: { ...input, requestedBy: memberId } };
  const event = serverEvent(fields);
  const append = { event, expectedSequence: 0 };
  return appendAddon(store, binding, memberId, append);
}

export async function decideAddon(store: EventStore, binding: Binding,
  memberId: string, requestId: string, raw: unknown) {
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

export interface AddonAppend {
  event: EventEnvelope;
  expectedSequence: number;
  reviewedTool?: { serverId: string; sequence: number } | undefined;
}

async function appendAddon(store: EventStore, binding: Binding, memberId: string,
  append: AddonAppend) {
  const { event, expectedSequence, reviewedTool } = append;
  const requiredRole = event.type === 'addon.decided' ? 'admin' : 'member';
  const fresh = await authorityFence(store, store.clock.now(), [`member-${memberId}`]);
  const access = { requiredRole, fresh } as const;
  await activeMember(store, binding, memberId, access);
  // Keep membership and the selected tool review current at the conditional append.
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
