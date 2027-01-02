/**
 * @file Keep checking that someone watching a live chat may still see it.
 *
 * The live update connection repeats this check. It rereads access only when one of the streams
 * that grants it has moved.
 */
import { MembershipStream } from '@opencrane/events-people-membership';
import { ChatStream } from '@opencrane/events-conversations/identity';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import {
  privateSessionCreation,
  requirePrivateReader,
} from '@opencrane/conversations-sessions-access/private';
import type { ParticipationOptions } from '@opencrane/people-groups/options';

import { inheritedChildSubjects } from './child-access.ts';
import { legacyParticipation } from './legacy-participation.infra.ts';
import { participation } from './participation.ts';
import { ChatRefused } from './chat-refusals.logic.ts';
import { conversationParticipation } from './access.ts';
import { activeChatMember } from './active-chat-member.procedure-step.ts';

/** Capture the small set of streams that can change this subscriber’s access. */
async function readChatAccessContext(options: ParticipationOptions, memberId: string,
  conversationId: string, deadline: number)
{
  const legacy = await legacyParticipation(options.store, options.db, options.silo,
    conversationId, deadline);
  const access = await participation(options.store, options.silo, conversationId,
    memberId, legacy, deadline);
  const created = access.created;
  const subjects = [
    `${MembershipStream.Member}-${memberId}`,
    `${ChatStream.Participation}-${conversationId}`,
  ];
  subjects.push(...inheritedChildSubjects(access));
  let privateSession: Awaited<ReturnType<typeof privateSessionCreation>> | undefined;
  if (created.mode === ConversationMode.Assistant && !('contextKind' in created)) {
    privateSession = await privateSessionCreation(options, conversationId);
    if (privateSession.assistant.kind === AssistantKind.Team) {
      subjects.push(`${MembershipStream.Team}-${privateSession.assistant.ownerId}`);
    }
  }
  return { created, subjects, privateSession, access };
}

/** Keep creation facts for this socket. Later messages cannot change its owner or assistant. */
export async function chatSubscriptionAccess(options: ParticipationOptions, memberId: string,
  conversationId: string, deadline: number) {
  const context = await readChatAccessContext(options, memberId, conversationId, deadline);
  const { created, subjects, privateSession } = context;
  let previousHeads: number[] | undefined;
  let current = context.access;
  return check;

  /** Recheck the subscription when a stream that grants access changes. */
  async function check(checkDeadline: number) {
    /** Bound each access lookup by the same deadline. */
    async function readHead(subject: string) {
      return options.store.head(subject, checkDeadline);
    }
    const headReads = subjects.map(readHead);
    const heads = await Promise.all(headReads);
    /** Detect a changed position without rereading the conversation. */
    function headMoved(head: number, index: number) {
      return head !== previousHeads?.[index];
    }
    const changed = !previousHeads || heads.some(headMoved);
    if (changed) {
      const checks = [activeChatMember(options, memberId),
        conversationParticipation(options, memberId, conversationId, checkDeadline)] as const;
      const [, checked] = await Promise.all(checks);
      current = checked;
      if (current.joinPosition !== context.access.joinPosition) {
        throw new ChatRefused('Conversation participation changed');
      }
      if (privateSession) await requirePrivateReader(options, memberId, privateSession);
    }
    // Save positions from before the check so a change during it is checked next time.
    previousHeads = heads;
    return { mode: created.mode, joinPosition: current.joinPosition,
      historyPosition: current.historyPosition, accessPosition: current.accessPosition };
  }
}
