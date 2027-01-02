/**
 * @file Save a member's own rule for one tool.
 * A member can only choose Allow when the administrator's rule also allows the tool.
 */
import { toolDecision } from '@opencrane/tools-mcp-policy';
import type { Binding } from '@opencrane/authz/client';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { ToolPermissionEventType } from '@opencrane/events-tools-permissions';
import { personalToolChoiceSchema } from '@opencrane/protocol-tools-permissions';
import type { PersonalToolChoice } from '@opencrane/protocol-tools-permissions/types';
import { requirePersonalConnectionAccess } from '@opencrane/tools-credentials-choice';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { choiceSubject } from '@opencrane/tools-personal-permissions';

/** Save a member’s choice only while the server still permits it. */
export async function setPersonalToolChoice(store: EventStore, binding: Binding,
  memberId: string, serverId: string, input: PersonalToolChoice)
{
  // Direct callers must meet the same rules as a request from Server.
  const command = personalToolChoiceSchema.parse(input);
  const deadline = store.clock.now() + 10_000;
  // Load tool history before starting the short access check so long histories can finish.
  const policy = await readToolPolicy(store, binding.silo, serverId, deadline);
  /** Match the requested tool in the reviewed catalogue. */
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
  const fields = {
    silo: binding.silo, subject, type: ToolPermissionEventType.ModeSet,
    commandId, principal: { kind: 'human' as const, id: memberId },
    data: { ...choice, memberId, serverId },
  };
  const event = serverEvent(fields);
  const fresh = await requirePersonalConnectionAccess(store, binding, memberId, serverId, true);
  if (!fresh) {
    throw new Error('Tool choice access unavailable');
  }
  const authority = fresh;
  /** Recheck permission and the policy for Allow immediately before the append. */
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
