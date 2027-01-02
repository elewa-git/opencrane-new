/**
 * @file
 * Check that a Memory request comes from the turn and computer that are running now.
 *
 * Private notes stay closed to a turn that has ended, moved to another computer or never had the
 * restricted mode that Memory requires.
 */
import { z } from 'zod';

import { computerReady } from '@opencrane/events-computers/lifecycle';
import { EventSource } from '@opencrane/events-envelope';
import type { ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Binding } from '@opencrane/authz/client';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { decisionActivity } from '@opencrane/models-decisions-activity';
import type {
  ActivityReadOptions,
} from '@opencrane/models-decisions-activity/models/turn-activity';
import { closesDecisionTurn } from '@opencrane/conversations-turns';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { ConversationEventType } from '@opencrane/events-conversations/names';

import type { MemoryPermission } from './models/memory-check.model.ts';

/** Treat an unreadable mode as one without Memory, so it can never open private notes. */
const savedExecutionModeSchema = computerTurnStartedDataSchema.options[0].shape.executionMode
  .catch(TurnExecutionMode.MemoryFree);

const identifier = recordIdSchema;

/** Read who started the turn, where it runs and whether it may use Memory. */
const startedTurn = z.object({
  requesterId: identifier, conversationId: identifier, threadId: identifier,
  executionMode: z.optional(z.string()),
});

/** Check that the requested thread belongs to this live Computer and restricted turn. */
export async function prepareMemoryActivity(store: EventStore, binding: Binding, claims: ThreadIdentity,
  parsed: MemoryPermission, deadline: number | ActivityReadOptions)
{
  const metadata = 'request' in parsed ? parsed.request.params._meta : parsed;
  if (claims.silo !== binding.silo || claims.thread !== metadata.threadId) {
    throw new Error('Memory thread refused');
  }
  const metadataThread = 'request' in parsed
    ? parsed.request.params._meta['x-codex-turn-metadata']?.['thread_id']
    : undefined;
  if (metadataThread !== undefined && metadataThread !== claims.thread) {
    throw new Error('Memory thread refused');
  }
  const activity = await decisionActivity(store, binding.silo, claims.assistant,
    claims.conversation, claims.turn, deadline);
  const start = requireLiveComputer(activity, claims);
  const recorded = startedTurn.parse(start.event.data);
  if (recorded.requesterId !== claims.requester || recorded.conversationId !== claims.conversation ||
      recorded.threadId !== claims.thread)
    throw new Error('Memory turn refused');
  // Refuse legacy starts without an explicit restricted mode. Creation defaults grant nothing here.
  const executionMode = savedExecutionModeSchema.parse(recorded.executionMode);
  const configuration = sessionConfiguration({ conversation: {},
    requestedMode: executionMode ?? TurnExecutionMode.MemoryFree,
    memoryEnabled: true });
  if (configuration.executionMode !== TurnExecutionMode.Restricted) {
    throw new Error('Memory execution mode refused');
  }
  /** Recognise a closed conversation or the end of this turn. */
  function ended(row: (typeof activity.conversation)[number])
  {
    return row.event.type === ConversationEventType.Closed || closesDecisionTurn(row.event, claims.turn);
  }
  if (activity.conversation.some(ended))
    throw new Error('Memory turn ended');
  return activity;
}

/** Require the claimed computer to be ready with this turn still open. Return the turn's start. */
function requireLiveComputer(activity: Awaited<ReturnType<typeof decisionActivity>>,
  claims: ThreadIdentity)
{
  if (activity.computer.control) throw new Error('Computer control is pending');
  const lifecycle = z.object({ computerId: identifier, generation: z.int() })
    .parse(activity.computer.lifecycle?.event.data);
  const start = activity.computer.firstStart;
  if (activity.computer.lifecycle?.event.type !== computerReady ||
      lifecycle.computerId !== claims.computer || lifecycle.generation !== claims.generation ||
      !start || start.event.source !== EventSource.Server || activity.computer.firstClose) {
    throw new Error('Memory turn ended');
  }
  return start;
}
