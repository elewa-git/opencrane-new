import { toolDecision, type mcpPolicy } from './mcp.ts';
import type { BudgetActor } from './budgets/actor.ts';
import type { Binding } from '@opencrane/authz';
import { readEventAt, serverEvent, type EventStore } from '@opencrane/event-store';
import { personalToolChoiceSchema, personalToolChoiceDataSchema } from '@opencrane/events';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { requirePersonalConnectionAccess } from './connection-selection.ts';
import { readToolPolicy } from './tool-policy.ts';
import type { toolApprovalRequestedDataSchema } from '@opencrane/events';
import type { z } from 'zod';

function choiceSubject(silo: string, memberId: string, serverId: string, toolName: string) {
  return `permission-${sha256HexOfJson([silo, memberId, serverId, toolName])}`;
}

export async function readPersonalToolChoice(store: EventStore, silo: string,
  memberId: string, serverId: string, toolName: string) {
  const subject = choiceSubject(silo, memberId, serverId, toolName);
  const deadline = store.clock.now() + 10_000;
  const sequence = await store.head(subject, deadline);
  if (!sequence) {
    return { mode: null, sequence };
  }
  // Read the saved choice directly so a new Block applies before the read table catches up.
  const saved = await readEventAt(store, subject, sequence, deadline);
  const choice = personalToolChoiceDataSchema.parse(saved?.event.data);
  if (saved?.event.silo !== silo || saved.event.type !== 'permission.tool_mode_set' ||
    choice.memberId !== memberId || choice.serverId !== serverId || choice.toolName !== toolName) {
    throw new Error('Personal tool choice unavailable');
  }
  return { mode: choice.mode, sequence };
}

export async function setPersonalToolChoice(store: EventStore, binding: Binding,
  memberId: string, serverId: string, raw: unknown) {
  const command = personalToolChoiceSchema.parse(raw);
  const deadline = store.clock.now() + 10_000;
  // Load tool history before starting the short access check so long histories can finish.
  const policy = await readToolPolicy(store, binding.silo, serverId, deadline);
  function matchesName(tool: { name: string }) {
    return tool.name === command.toolName;
  }
  const tool = policy.tools.find(matchesName);
  if (!policy.published || !tool ||
      (command.mode === 'allow' && toolDecision(tool).outcome !== 'allow')) {
    return { status: 'conflict' as const };
  }
  const subject = choiceSubject(binding.silo, memberId, serverId, command.toolName);
  const { commandId, ...choice } = command;
  const fields = { silo: binding.silo, subject, type: 'permission.tool_mode_set',
    commandId, principal: { kind: 'human' as const, id: memberId },
    data: { ...choice, memberId, serverId } };
  const event = serverEvent(fields);
  const fresh = await requirePersonalConnectionAccess(store, binding, memberId, serverId, true);
  if (!fresh) {
    throw new Error('Tool choice access unavailable');
  }
  const authority = fresh;
  async function checkAccess() {
    await authority();
    // Refuse a saved Allow if the admin changed the rule while this command waited.
    if (command.mode === 'allow' &&
        await store.head(`mcp-${serverId}`, authority.deadline) !== policy.sequence) {
      throw new Error('Tool policy changed');
    }
  }
  const append = { event, expectedSequence: command.expectedSequence,
    checkAccess, deadline: fresh.deadline };
  return store.append(append);
}

export async function personalToolPolicy(actor: Pick<BudgetActor, 'store' | 'silo'>,
  memberId: string, policy: Awaited<ReturnType<typeof mcpPolicy>>) {
  // Preserve existing refusals so a personal choice cannot override an admin Block.
  if (policy.outcome === 'deny') {
    return policy;
  }
  const choice = await readPersonalToolChoice(actor.store, actor.silo, memberId,
    policy.policy.serverId!, policy.name);
  function matchesTool(tool: { name: string }) {
    return tool.name === policy.name;
  }
  const tool = policy.policy.tools.find(matchesTool);
  let decision = toolDecision(tool, choice.mode);
  // Keep a held action bound to its single-use approval after saving personal Allow.
  if (decision.outcome === 'allow' && policy.expectedApproval) {
    decision = { outcome: 'ask', reason: 'approval_required' };
  }
  return { ...policy, ...decision };
}

export async function approvalPersonalChoice(store: EventStore, silo: string,
  request: z.infer<typeof toolApprovalRequestedDataSchema>) {
  const policy = await readToolPolicy(store, silo, request.serverId, performance.now() + 10_000);
  const choice = await readPersonalToolChoice(store, silo, request.requesterId,
    request.serverId, request.tool);
  function matchesTool(tool: { name: string }) {
    return tool.name === request.tool;
  }
  const tool = policy.tools.find(matchesTool);
  const canAllowAlways = policy.published && choice.mode === 'ask' &&
    toolDecision(tool).outcome === 'allow';
  return { serverId: request.serverId, sequence: choice.sequence, canAllowAlways };
}
