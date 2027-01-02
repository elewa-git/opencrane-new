/**
 * @file
 * Decide whether a saved turn may use the web.
 *
 * Models uses these rules when it issues a pass and again when the computer opens the connection,
 * so a turn that has ended or changed cannot keep using an earlier pass.
 */
import { z } from 'zod';

import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { chatTask } from '@opencrane/events-models-providers/turn-binding';
import type { EgressCapability } from '@opencrane/auth-tokens';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { requireActiveConversationTurn } from '@opencrane/models-decisions-activity';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { EventSource } from '@opencrane/events-envelope';
import { ConversationEventType } from '@opencrane/events-conversations/names';

import type { Activity } from './models/egress-check.model.ts';

const conversationAssistant = z.object({ assistantId: z.string() });

const computerBinding = conversationAssistant.extend({ computerId: z.string() });

const readyComputer = computerBinding.extend({ generation: z.number() });

const savedWork = computerBinding.extend({
  requesterId: z.string(),
  conversationId: z.string(),
  threadId: z.string(),
  // Check the payer only after checking whether the conversation has closed.
  payingGroupId: z.string().optional().catch(undefined),
});

const savedTurn = z.object({
  task: z.string().optional(),
  executionMode: z.string().optional(),
  sharingClass: z.string().optional(),
  // Any recorded root, including a malformed one, rules out the personal exception.
  rootId: z.json().optional(),
});

const webUnavailable = 'Web access unavailable for this turn';

/** Match the requested connection to the current computer and active turn. */
export function activeWork(claims: EgressCapability, activity: Activity)
{
  const computer = activity.computer.lifecycle;
  const turn = activity.computer.firstStart;
  if (!computer || computer.event.type !== computerReady || !turn ||
      turn.event.source !== EventSource.Server || activity.computer.firstClose ||
      activity.computer.control || turn.sequence <= computer.sequence)
    throw new Error('Egress refused');

  const started = requireWorkBinding(computer.event, turn.event, claims);
  requireActiveConversationTurn(activity.conversation, claims.turn);
  for (const row of activity.conversation)
  {
    if (row.event.type === ConversationEventType.Closed)
      throw new Error('Egress refused');
    if (row.event.type === ConversationEventType.Created &&
        readEventFields(row.event, conversationAssistant).data?.assistantId !== claims.assistant)
      throw new Error('Egress refused');
  }
  const { payingGroupId } = started;
  if (payingGroupId === undefined)
    throw new Error('Egress refused');
  return { payingGroupId, admittedAt: turn.sequence };
}

/** Require the saved work to match the computer that accepted it. */
function requireWorkBinding(computer: EventEnvelope, turn: EventEnvelope, claims: EgressCapability)
{
  const ready = readEventFields(computer, readyComputer);
  const started = readEventFields(turn, savedWork);
  if (!ready.success || !started.success)
    throw new Error('Egress refused');

  const work = started.data;
  if (ready.data.assistantId !== claims.assistant || work.assistantId !== claims.assistant ||
      ready.data.computerId !== claims.computer || ready.data.generation !== claims.generation ||
      work.computerId !== claims.computer || work.requesterId !== claims.requester ||
      work.conversationId !== claims.conversation || work.threadId !== claims.thread)
    throw new Error('Egress refused');
  return work;
}

/** Apply the same saved turn checks when issuing a pass and when opening a connection. */
export function requireSavedEgressTurn(event: EventEnvelope, assistantKind?: string)
{
  const started = readEventFields(event, savedTurn);
  if (!started.success)
    throw new Error(webUnavailable);
  requireEgressTurn(started.data, assistantKind);
}

/** Check whether this kind of assistant turn may use a web connection. */
export function requireEgressTurn(started: z.infer<typeof savedTurn>, assistantKind?: string)
{
  const { executionMode } = started;
  // Allow personal Memory work through the ordinary domain and Activity checks.
  // Read the assistant kind from saved history; a turn token cannot prove it.
  // Keep turns with a shared spending allowance, including routines, outside this exception.
  const personalMemory = executionMode === TurnExecutionMode.Restricted && assistantKind === AssistantKind.Personal
    && started.rootId === undefined;
  if (started.task !== chatTask || started.sharingClass !== undefined
    || (executionMode !== undefined && executionMode !== TurnExecutionMode.MemoryFree && !personalMemory))
    throw new Error(webUnavailable);
}
