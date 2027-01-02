/** @file Decide whether a member may see an assistant's desktop at this moment. */
import { AuthorisationUnavailable } from '@opencrane/authz/client';
import { conversationClosed } from '@opencrane/conversations-participation';
import { participationChanges } from '@opencrane/conversations-participation/changes';
import {
  ParticipationApplying as ChatAccessApplying,
} from '@opencrane/conversations-participation/refusals';
import { chatAccess } from '@opencrane/conversations-participation/access';
import { ChatRefused, isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { isPublicChatId } from '@opencrane/conversations-sessions-access/public-id';
import { isEventStoreUnavailable } from '@opencrane/event-store-nats-connection';
import { WrongSiloError } from '@opencrane/event-store-reads-summary';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';

import type { ViewAccessOptions } from './options.ts';
import { currentComputer } from './viewed-computer.infra.ts';

/** Name the check that failed, so Server can tell a permission outage from a slow reply. */
export type ViewCheckBoundary = 'event_store' | 'authorisation' | 'deadline';

/** Report that access could not be checked. This is not a refusal, so the caller may retry. */
export class ViewCheckUnavailable extends Error {
  /** Tell Server which check failed. */
  readonly boundary: ViewCheckBoundary;

  /** Keep the failed check and its cause so Server can report the interruption. */
  constructor(boundary: ViewCheckBoundary, options?: ErrorOptions) {
    super('View authority unavailable', options);
    this.boundary = boundary;
  }
}

/** Report that this member may not see the desktop, so the view must end. */
export class ViewAccessRefused extends ChatRefused {}

/** Leave time within the 1,500 ms viewer lease to act on a completed check. */
export const viewCheckMs = 1200;

/** Refuse late replies so they cannot extend an expired viewing session. */
export async function viewAccess(options: ViewAccessOptions, memberId: string,
  conversationId: string)
{
  const deadline = Math.min(options.deadline ?? Infinity, performance.now() + viewCheckMs);
  try {
    const computer = await checkViewAccess(options, memberId, conversationId, deadline);
    // Do not renew a view with a reply that arrived after the check expired.
    if (performance.now() >= deadline) {
      throw new ViewCheckUnavailable('deadline');
    }
    return computer;
  } catch (error) {
    const cause = { cause: error };
    if ((error instanceof Error && isChatRefused(error)) || error instanceof ChatAccessApplying ||
        error instanceof AuthorityApplying || error instanceof WrongSiloError) {
      throw new ViewAccessRefused('Chat access refused', cause);
    }
    if (performance.now() >= deadline) {
      throw new ViewCheckUnavailable('deadline', cause);
    }
    if (isEventStoreUnavailable(error)) {
      throw new ViewCheckUnavailable('event_store', cause);
    }
    if (error instanceof AuthorisationUnavailable) {
      throw new ViewCheckUnavailable('authorisation', cause);
    }
    throw error;
  }
}

/** Require current chat access and a ready computer in this silo. */
async function checkViewAccess(options: ViewAccessOptions, memberId: string,
  conversationId: string, deadline: number) {
  if (options.silo !== options.binding.silo || !isPublicChatId(conversationId)) {
    throw new ChatRefused('Conversation refused');
  }
  // Let a saved closure or removal stop delivery while another check is still waiting.
  const open = requireOpenConversation(options, conversationId, deadline);
  const current = requireNoRemoval(options, memberId, conversationId, deadline);
  const access = { memberId, conversationId, deadline };
  const chat = chatAccess(options, access);
  const [reader] = await Promise.all([chat, open, current]);
  if (reader.conversation?.mode !== 'agent_session') {
    throw new ChatRefused('Conversation has no computer');
  }
  return currentComputer(options, reader.conversation.assistantId, deadline);
}

/** End viewing when the saved conversation closes. */
async function requireOpenConversation({ store, db, silo }: ViewAccessOptions,
  conversationId: string, deadline: number) {
  if (await conversationClosed(store, db, silo, conversationId, deadline)) {
    throw new ChatRefused('Conversation closed');
  }
}

/** Stop delivery as soon as the log records the viewer’s removal. */
async function requireNoRemoval({ store, silo }: ViewAccessOptions, memberId: string,
  conversationId: string, deadline: number) {
  const changes = await participationChanges(store, silo, conversationId, deadline);
  if (changes.get(memberId)?.row.event.type === 'participant.removed') {
    throw new ChatRefused('Conversation participation ended');
  }
}
