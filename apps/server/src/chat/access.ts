import { inheritedChildSubjects, requireInheritedChildAccess } from '@opencrane/conversations';
import { legacyParticipation, participation, ParticipationRefused, ParticipationApplying, chatMembership }
  from '@opencrane/conversations/participation';
import { memberAuthorisation, type Binding, conversationAccessFence } from '@opencrane/authz';
import { PayingGroupRefused }
  from '@opencrane/models';
import { readPrivateSession, privateSessionCreation, requirePrivateReader }
  from './private-session.ts';
import { GroupRefused } from '../members/groups.ts';
import type { EventStore } from '@opencrane/event-store';
import type { Query, connectMemberFeed } from '@opencrane/projections';
import type { RetainedCall } from '@opencrane/models';
import type { ProviderOptions } from '../providers/routes.ts';
import type { createRoutineWake } from './routine-wake.ts';

export interface ChatOptions {
  managedOnly?: boolean;
  planVerification?: ProviderOptions['verification'];
  readOnly?: boolean;
  readApprovedPersona?: (memberId: string, assistantId: string) => Promise<string | undefined>;
  silo: string;
  store: EventStore;
  db: Query;
  memoryDb?: Query;
  binding: Binding;
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
  dispatcherReady?: () => Promise<boolean>;
  retainedCall?: (approvalId: string, assistantId: string,
    computerId: string) => Promise<RetainedCall | undefined>;
  routineWake?: ReturnType<typeof createRoutineWake>;
}

export class ChatRefused extends Error {}
export { ParticipationApplying as ChatAccessApplying };
type Fence = Awaited<ReturnType<typeof conversationAccessFence>>;
interface AccessRequest {
  memberId: string;
  conversationId?: string | undefined;
  relation?: 'read' | 'post';
  deadline?: number;
  allowApplying?: boolean;
}

// Keep the access check separate from the time allowed for reading chat content.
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

async function requireSavedChatMember(options: ParticipationOptions, memberId: string,
  deadline?: number) {
  const active = await chatMembership(options.store, options.silo, memberId, deadline);
  if (!active) {
    throw new ChatRefused('Active silo membership required');
  }
}

async function readChatAccessContext(options: ChatOptions, memberId: string,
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

// Keep creation facts for this socket. Later messages cannot change its owner or assistant.
export async function chatSubscriptionAccess(options: ChatOptions, memberId: string,
  conversationId: string, deadline: number) {
  const context = await readChatAccessContext(options, memberId, conversationId, deadline);
  const { created, subjects, privateSession } = context;
  let previousHeads: number[] | undefined;
  let current = context.access;
  return check;

  async function check(checkDeadline: number) {
    async function readHead(subject: string) {
      return options.store.head(subject, checkDeadline);
    }
    const headReads = subjects.map(readHead);
    const heads = await Promise.all(headReads);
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

// Keep the write check short by opening it after command history has loaded.
export async function writeChatAccess(options: ChatOptions, request: AccessRequest) {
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

async function requireConversationReader(options: ParticipationOptions, memberId: string,
  access: Awaited<ReturnType<typeof participation>>, deadline: number) {
  const { created, creation } = access;
  if (created.mode === 'agent_session' && !('contextKind' in created)) {
    await readPrivateSession(options, memberId, created.conversationId, creation.event, deadline);
  }
}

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
      function isOtherParticipant(participantId: string) {
        return participantId !== memberId;
      }
      colleagueId = participantIds.find(isOtherParticipant);
    }
  }
  return { mode, contextKind, colleagueId, joinPosition, joinEventId, historyPosition,
    participantIds, accessPosition, accessSubjects, createdBy, conversation };
}

type ParticipationOptions = Pick<ChatOptions, 'store' | 'db' | 'silo' | 'binding'>;

export function conversationParticipation(options: ParticipationOptions,
  memberId: string, conversationId: string, deadline = performance.now() + 2000,
  relation: 'read' | 'post' = 'read', allowApplying = false) {
  const read = conversationParticipationReader(options, memberId);
  return read(conversationId, deadline, relation, allowApplying);
}

// Reuse membership facts within one request, then check their position after OpenFGA replies.
function currentChatMemberReader(options: ParticipationOptions, memberId: string) {
  let checkedPosition: number | undefined;
  let membershipRead: Promise<void> | undefined;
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

export function conversationParticipationReader(options: ParticipationOptions, memberId: string,
  requireReader?: typeof requireConversationReader) {
  const requireMember = currentChatMemberReader(options, memberId);
  const auth = memberAuthorisation(options.binding);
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

export function isChatRefused(error: unknown) {
  return error instanceof ChatRefused || error instanceof ParticipationRefused ||
    error instanceof GroupRefused ||
    error instanceof PayingGroupRefused;
}
