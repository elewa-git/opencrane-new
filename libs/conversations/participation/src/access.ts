import { inheritedChildSubjects, requireInheritedChildAccess } from './child-access.ts';
import { legacyParticipation, participation, ParticipationRefused, ParticipationApplying, chatMembership }
  from './participation.ts';
import { memberAuthorisation } from '@opencrane/authz/members';
import { conversationAccessFence } from '@opencrane/authz-checks/authority';
import { PayingGroupRefused }
  from '@opencrane/people-access/paying-group';
import { readPrivateSession, privateSessionCreation, requirePrivateReader }
  from '@opencrane/conversations-sessions-access/private';
import { GroupRefused } from '@opencrane/people-access/member-authority';
import type { ParticipationOptions } from '@opencrane/people-groups/options';

export class ChatRefused extends Error {}
type Fence = Awaited<ReturnType<typeof conversationAccessFence>>;
interface AccessRequest {
  memberId: string;
  conversationId?: string | undefined;
  relation?: 'read' | 'post';
  deadline?: number;
  allowApplying?: boolean;
}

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

/** Refuse an inactive member even while the permissions service is catching up. */
async function requireSavedChatMember(options: ParticipationOptions, memberId: string,
  deadline?: number) {
  const active = await chatMembership(options.store, options.silo, memberId, deadline);
  if (!active) {
    throw new ChatRefused('Active silo membership required');
  }
}

/** Capture the small set of streams that can change this subscriber’s access. */
async function readChatAccessContext(options: ParticipationOptions, memberId: string,
  conversationId: string, deadline: number) {
  const legacy = await legacyParticipation(options.store, options.db, options.silo,
    conversationId, deadline);
  const access = await participation(options.store, options.silo, conversationId,
    memberId, legacy, deadline);
  const created = access.created;
  const subjects = [`member-${memberId}`, `participation-${conversationId}`];
  subjects.push(...inheritedChildSubjects(access));
  let privateSession: Awaited<ReturnType<typeof privateSessionCreation>> | undefined;
  if (created.mode === 'agent_session' && !('contextKind' in created)) {
    privateSession = await privateSessionCreation(options, conversationId);
    if (privateSession.assistant.kind === 'team') {
      subjects.push(`team-${privateSession.assistant.ownerId}`);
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
  const { memberId, conversationId, relation = 'read', allowApplying = false } = request;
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
  relation: 'read' | 'post' = 'read', allowApplying = false) {
  const read = conversationParticipationReader(options, memberId);
  return read(conversationId, deadline, relation, allowApplying);
}

// Reuse membership facts within one request, then check their position after OpenFGA replies.
/** Read membership again when a concurrent change invalidates the previous result. */
function currentChatMemberReader(options: ParticipationOptions, memberId: string) {
  let checkedPosition: number | undefined;
  let membershipRead: Promise<void> | undefined;
  /** Refresh cached membership when the saved member record changes. */
  async function requireMember(deadline: number) {
    const position = await options.store.head(`member-${memberId}`, deadline);
    if (position !== checkedPosition || !membershipRead) {
      membershipRead = requireSavedChatMember(options, memberId, deadline);
      checkedPosition = position;
    }
    await membershipRead;
  }
  return requireMember;
}

/** Share membership checks across conversations in the same request. */
export function conversationParticipationReader(options: ParticipationOptions, memberId: string,
  requireReader?: typeof requireConversationReader) {
  const requireMember = currentChatMemberReader(options, memberId);
  const auth = memberAuthorisation(options.binding);
  /** Confirm the join still applies after the permission service replies. */
  async function read(conversationId: string, deadline = performance.now() + 2000,
    relation: 'read' | 'post' = 'read', allowApplying = false) {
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

/** Check current membership without waiting for role or owner changes to reach OpenFGA.
 * Read removals from the member stream at once, and confirm joins through OpenFGA.
 */
export async function activeChatMember(options: ParticipationOptions, memberId: string,
  fresh?: Fence, deadline = fresh?.deadline) {
  fresh?.include(`member-${memberId}`);
  await requireSavedChatMember(options, memberId, deadline);
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.check(memberId, 'member');
  if (permission.status === 'unavailable') throw permission.error;
  if (!permission.allowed) throw new ChatRefused('Membership unavailable');
}

/** Recognise membership and payer refusals without hiding service failures. */
export function isChatRefused(error: unknown) {
  return error instanceof ChatRefused || error instanceof ParticipationRefused ||
    error instanceof GroupRefused ||
    error instanceof PayingGroupRefused;
}
