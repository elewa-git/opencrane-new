/**
 * @file Decide whether a member may read or post in a conversation.
 *
 * Chat routes call this before showing or saving anything. Saved membership is compared with the
 * permission service, so a slow update there cannot keep a removed person in the chat.
 */
import { inheritedChildSubjects, requireInheritedChildAccess } from './child-access.ts';
import { legacyParticipation } from './legacy-participation.infra.ts';
import { participation } from './participation.ts';
import { ParticipationApplying } from './participation-refusals.logic.ts';
import { memberAuthorisation } from '@opencrane/authz/members';
import { conversationAccessFence } from '@opencrane/authz-checks/authority';
import { readPrivateSession } from '@opencrane/conversations-sessions-access/private';
import type { ParticipationOptions } from '@opencrane/people-groups/options';
import { ChatRefused } from './chat-refusals.logic.ts';
import { ConversationRelation, type AccessRequest, type Relation } from './models/access-request.model.ts';
import {
  requireSavedChatMember,
  currentChatMemberReader,
  activeChatMember,
} from './active-chat-member.procedure-step.ts';

// Keep the access check separate from the time allowed for reading chat content.
/** Require current membership and permission to read or post in the requested conversation. */
export async function chatAccess(options: ParticipationOptions, request: AccessRequest) {
  const deadline = request.deadline ?? performance.now() + 2000;
  const member = activeChatMember(options, request.memberId, undefined, deadline);
  const conversation = conversationAccess(options, request, deadline);
  const [, access] = await Promise.all([member, conversation]);
  if (request.conversationId) {
    // Read saved membership after both permission checks for this chat have finished.
    await requireSavedChatMember(options, request.memberId, deadline);
  }
  return access;
}

/** Keep the write check short by opening it after command history has loaded. */
export async function writeChatAccess(options: ParticipationOptions, request: AccessRequest) {
  const subjects = [`member-${request.memberId}`];
  if (request.conversationId) subjects.push(`participation-${request.conversationId}`);
  const fresh = await conversationAccessFence(
    options.store, performance.now(), subjects, request.deadline);
  await activeChatMember(options, request.memberId, fresh);
  const context = await conversationAccess(options, request, fresh.deadline);
  fresh.include(...context.accessSubjects);
  await fresh();
  return Object.assign(fresh, context);
}

/** Check the private assistant as well as the member’s participation. */
async function requireConversationReader(options: ParticipationOptions, memberId: string,
  access: Awaited<ReturnType<typeof participation>>, deadline: number) {
  const { created, creation } = access;
  if (created.mode === 'agent_session' && !('contextKind' in created)) {
    await readPrivateSession(options, memberId, created.conversationId, creation.event, deadline);
  }
}

/** Resolve who can take part and which streams grant that access. */
async function conversationAccess(options: ParticipationOptions,
  request: AccessRequest, deadline: number) {
  const { memberId, conversationId, allowApplying = false } = request;
  const relation = request.relation ?? ConversationRelation.Read;
  let mode: 'agent_session' | 'direct' | 'group' | undefined;
  let contextKind: 'shared_child' | undefined;
  let colleagueId: string | undefined;
  let createdBy: string | undefined;
  let conversation: Awaited<ReturnType<typeof participation>>['created'] | undefined;
  let joinPosition = 0;
  let joinEventId: string | undefined;
  let participantIds: string[] = [];
  let accessPosition = 0;
  let historyPosition = 0;
  let accessSubjects: string[] = [];
  if (conversationId) {
    const readParticipation = conversationParticipationReader(options, memberId,
      requireConversationReader);
    const access = await readParticipation(conversationId, deadline, relation, allowApplying);
    const created = access.created;
    conversation = created;
    createdBy = created.createdBy;
    if ('contextKind' in created) contextKind = created.contextKind;
    mode = created.mode;
    joinPosition = access.joinPosition;
    joinEventId = access.joinEventId;
    participantIds = access.participantIds;
    accessPosition = access.accessPosition;
    historyPosition = access.historyPosition;
    accessSubjects = inheritedChildSubjects(access);
    if (created.mode === 'direct') {
      /** Identify the other member of a direct chat. */
      function isOtherParticipant(participantId: string) {
        return participantId !== memberId;
      }
      colleagueId = participantIds.find(isOtherParticipant);
    }
  }
  return { mode, contextKind, colleagueId, joinPosition, joinEventId, historyPosition,
    participantIds, accessPosition, accessSubjects, createdBy, conversation };
}

/** Check one conversation against the current member and permission records. */
export function conversationParticipation(options: ParticipationOptions,
  memberId: string, conversationId: string, deadline = performance.now() + 2000,
  relation: Relation = ConversationRelation.Read, allowApplying = false) {
  const read = conversationParticipationReader(options, memberId);
  return read(conversationId, deadline, relation, allowApplying);
}

/** Share membership checks across conversations in the same request. */
export function conversationParticipationReader(options: ParticipationOptions, memberId: string,
  requireReader?: typeof requireConversationReader) {
  const requireMember = currentChatMemberReader(options, memberId);
  const auth = memberAuthorisation(options.binding);
  /** Confirm the join still applies after the permission service replies. */
  async function read(conversationId: string, deadline = performance.now() + 2000,
    relation: Relation = ConversationRelation.Read, allowApplying = false) {
    const subject = `participation-${conversationId}`;
    const position = await options.store.head(subject, deadline);
    const legacy = await legacyParticipation(options.store, options.db, options.silo,
      conversationId, deadline);
    let current = await participation(options.store, options.silo, conversationId,
      memberId, legacy, deadline);
    await requireMember(deadline);
    await requireInheritedChildAccess(options, current, memberId, deadline);
    // Read the join receipt before deciding whether a permission denial is final.
    const checkedJoinEventId = current.joinEventId;
    const receiptCheck = auth.checkApplied(checkedJoinEventId);
    const permissionCheck = auth.conversation(memberId, conversationId, relation);
    const [firstReceipt, permission] = await Promise.all([receiptCheck, permissionCheck]);
    let receipt = firstReceipt;
    if (permission.status === 'unavailable') throw permission.error;
    await requireReader?.(options, memberId, current, deadline);
    // Check current facts after the private assistant checks too.
    await requireMember(deadline);
    // Check saved changes after OpenFGA replies so an old permission cannot hide a removal.
    const latestPosition = await options.store.head(subject, deadline);
    if (latestPosition !== position) {
      current = await participation(options.store, options.silo, conversationId,
        memberId, legacy, deadline);
    }
    if (current.joinEventId !== checkedJoinEventId) {
      receipt = await auth.checkApplied(current.joinEventId);
    }
    await requireInheritedChildAccess(options, current, memberId, deadline);
    if (receipt.status === 'unavailable') throw receipt.error;
    if (!receipt.allowed) {
      if (allowApplying) return current;
      throw new ParticipationApplying('Conversation access still applying');
    }
    if (!permission.allowed) {
      if (current.joinEventId !== checkedJoinEventId) {
        throw new ParticipationApplying('Conversation access still applying');
      }
      throw new ChatRefused('Conversation refused');
    }
    return current;
  }
  return read;
}
