import { toolDecision, type mcpPolicy } from './mcp.ts';
import type { BudgetActor } from './actor.ts';
import type { Binding } from '@opencrane/authz';
import { readEventAt, serverEvent, type EventStore } from '@opencrane/event-store';
import { personalToolChoiceSchema, personalToolChoiceDataSchema } from '@opencrane/events';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { requirePersonalConnectionAccess } from './connection-selection.ts';
import { readToolPolicy } from './tool-policy.ts';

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
  if (!policy.published || !policy.tools.some(matchesName)) {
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
  const append = { event, expectedSequence: command.expectedSequence,
    checkAccess: fresh, deadline: fresh.deadline };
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
  const decision = toolDecision(tool, choice.mode);
  return { ...policy, ...decision };
}
