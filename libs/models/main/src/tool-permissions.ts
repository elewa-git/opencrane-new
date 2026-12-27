/** @file Apply a member’s tool choice within the limits set by the administrator. */
import { approvalRequired, DecisionOutcome } from '@opencrane/events-decisions';
import { toolDecision, type mcpPolicy } from '@opencrane/tools-mcp-policy';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import {
  personalToolChoiceDataSchema, ToolPermissionEventType,
} from '@opencrane/events-tools-permissions';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import type { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import type { z } from 'zod';

/** Find the private permission stream for one member, server and tool. */
function choiceSubject(silo: string, memberId: string, serverId: string, toolName: string) {
  return `permission-${sha256HexOfJson([silo, memberId, serverId, toolName])}`;
}

/** Read the latest choice from the log so a block applies before the read table catches up. */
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

/** Respect existing refusals and keep held calls subject to their single-use approval. */
export async function personalToolPolicy(actor: Pick<BudgetActor, 'store' | 'silo'>,
  memberId: string, policy: Awaited<ReturnType<typeof mcpPolicy>>) {
  // Preserve existing refusals so a personal choice cannot override an admin Block.
  if (policy.outcome === 'deny') {
    return policy;
  }
  const choice = await readPersonalToolChoice(actor.store, actor.silo, memberId,
    policy.policy.serverId!, policy.name);
  /** Compare the requested tool with the tools covered by the current policy. */
  function matchesTool(tool: { name: string }) {
    return tool.name === policy.name;
  }
  const tool = policy.policy.tools.find(matchesTool);
  let decision = toolDecision(tool, choice.mode);
  // Keep a held action bound to its single-use approval after saving personal Allow.
  if (decision.outcome === 'allow' && policy.expectedApproval) {
    decision = { outcome: DecisionOutcome.Ask, reason: approvalRequired };
  }
  return { ...policy, ...decision };
}

/** Check whether the requester may let future calls run without another prompt. */
export async function approvalPersonalChoice(store: EventStore, silo: string,
  request: z.infer<typeof toolApprovalRequestedDataSchema>) {
  const policy = await readToolPolicy(store, silo, request.serverId, performance.now() + 10_000);
  const choice = await readPersonalToolChoice(store, silo, request.requesterId,
    request.serverId, request.tool);
  /** Find the published tool named in the approval request. */
  function matchesTool(tool: { name: string }) {
    return tool.name === request.tool;
  }
  const tool = policy.tools.find(matchesTool);
  const canAllowAlways = policy.published && choice.mode === 'ask' &&
    toolDecision(tool).outcome === 'allow';
  return { serverId: request.serverId, sequence: choice.sequence, canAllowAlways };
}

export { choiceSubject };
