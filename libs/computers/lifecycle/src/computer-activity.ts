/** @file Work out from chats and membership whether an assistant's computer may pause. */
import {
  agentTurnCompletedDataSchema,
  agentTurnFailedDataSchema,
} from '@opencrane/events-conversations-turns/lifecycle';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import {
  memberRemovedDataSchema,
  memberJoinedDataSchema,
  siloOwnerBootstrappedDataSchema,
} from '@opencrane/events-people-membership';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';

type Activity = { time: number; openTurns: Set<string> };
const onboardingAwakeMs = 60 * 60_000;

/** Identify the person whose first message ends the extra time for getting started. */
function humanMessageAuthor(event: EventEnvelope) {
  if (event.type !== 'message.posted') {
    return undefined;
  }
  const message = messagePostedDataSchema.parse(event.data);
  if (message.authorKind === 'human') {
    return message.authorId;
  }
  return undefined;
}

/** Track activity across chats to decide when an assistant computer can pause. */
export function computerActivity() {
  const assistants = new Map<string, string>();
  const activity = new Map<string, Activity>();
  const onboardingUntil = new Map<string, number>();

  /** Keep a new member’s personal computer awake for up to an hour from joining. */
  function startOnboarding(event: EventEnvelope, memberId: string) {
    const assistantId = personalAssistantId(event.silo, memberId);
    // Base the window on joining so survey and persona saves cannot extend it.
    const end = Date.parse(event.time) + onboardingAwakeMs;
    if (end > Date.now()) {
      onboardingUntil.set(assistantId, end);
    }
  }

  /** Start or clear the extra time for a personal computer as membership changes. */
  function recordMembership(event: EventEnvelope) {
    if (event.type === 'member.joined') {
      const member = memberJoinedDataSchema.parse(event.data);
      if (member.personalAssistant !== 'none') {
        startOnboarding(event, member.memberId);
      }
    } else if (event.type === 'silo.owner_bootstrapped') {
      const owner = siloOwnerBootstrappedDataSchema.parse(event.data);
      startOnboarding(event, owner.memberId);
    } else if (event.type === 'member.removed') {
      const member = memberRemovedDataSchema.parse(event.data);
      onboardingUntil.delete(personalAssistantId(event.silo, member.memberId));
    }
  }

  /** Keep the computer awake while a human message still awaits a turn outcome. */
  function updateTurns(event: EventEnvelope, current: Activity, humanMessage: boolean) {
    if (humanMessage) {
      current.openTurns.add(event.id);
    } else if (event.type === 'agent.turn_completed' || event.type === 'agent.turn_failed') {
      const schema = event.type === 'agent.turn_completed' ? agentTurnCompletedDataSchema
        : agentTurnFailedDataSchema;
      const turn = schema.parse(event.data);
      current.openTurns.delete(turn.turnId);
    }
  }

  /** Apply one saved event in order to update the affected computer’s idle time. */
  function record(event: EventEnvelope) {
    recordMembership(event);
    const authorId = humanMessageAuthor(event);
    if (authorId !== undefined) {
      // End the author's extra time even if their chat uses another computer or none.
      onboardingUntil.delete(personalAssistantId(event.silo, authorId));
    }
    if (event.type === 'conversation.created') {
      const conversation = conversationCreatedDataSchema.parse(event.data);
      if (conversation.mode === 'agent_session') {
        assistants.set(event.subject, conversation.assistantId);
      }
    }
    const assistantId = assistants.get(event.subject);
    if (!assistantId) {
      return;
    }
    const current = activity.get(assistantId) ?? { time: 0, openTurns: new Set<string>() };
    updateTurns(event, current, authorId !== undefined);
    current.time = Math.max(current.time, Date.parse(event.time));
    activity.set(assistantId, current);
  }

  /** Require the idle period to pass after both readiness and the last activity. */
  function isIdle(assistantId: string, readyAt: string, checkedAt: number, idleMs: number) {
    const end = onboardingUntil.get(assistantId);
    if (end !== undefined) {
      if (checkedAt < end) {
        return false;
      }
      onboardingUntil.delete(assistantId);
    }
    const current = activity.get(assistantId);
    if (current?.openTurns.size) {
      return false;
    }
    const idleSince = Math.max(Date.parse(readyAt), current?.time ?? 0);
    return checkedAt - idleSince >= idleMs;
  }

  return { record, isIdle };
}
