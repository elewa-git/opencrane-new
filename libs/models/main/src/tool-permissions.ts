import { toolDecision, type mcpPolicy } from './mcp.ts';
import type { BudgetActor } from './budgets/actor.ts';
import { readEventAt, type EventStore } from '@opencrane/event-store';
import {
  personalToolChoiceDataSchema, ToolPermissionEventType,
} from '@opencrane/events-tools-permissions';
import { sha256HexOfJson } from '@opencrane/events/digest';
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
  if (saved?.event.silo !== silo || saved.event.type !== ToolPermissionEventType.ModeSet ||
    choice.memberId !== memberId || choice.serverId !== serverId || choice.toolName !== toolName) {
    throw new Error('Personal tool choice unavailable');
  }
  return { mode: choice.mode, sequence };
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

export { choiceSubject };
