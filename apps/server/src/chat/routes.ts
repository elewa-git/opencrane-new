/** @file Serve chat lists, histories and commands for the signed-in member. */

import { canAdminCloseGroup } from '@opencrane/conversations/group-close-access';
import {
  requirePersonalWelcome,
  WelcomeRequired,
} from '@opencrane/agents-personal-onboarding-welcome/welcome-required';
import { confirmChatGptPlan, PersonalPlanFailure } from '@opencrane/models/chatgpt-plan-client';
import { assistantCreationDetails } from '@opencrane/conversations/session-creation';
import { chatHistoryReply } from './live/history.ts';
import { parameters, validatePublicCommandIds } from './commands/public-ids.ts';
import { chatDisplayData } from '@opencrane/conversations/display';
import { participantCommand, participantList } from '@opencrane/conversations/participants';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { PayingGroupRefused } from '@opencrane/people/paying-group';
import { isAuthorityChanged } from '@opencrane/authz/checks/authority';
import { memberAuthorisation } from '@opencrane/authz/members';
import { privateSessionReader, sharedAssistantAuthority,
  writePrivateSession } from '@opencrane/conversations/private-session';
import { summary } from '@opencrane/conversations/list-summary';
import { childOrigin } from '@opencrane/conversations/children/origin';
import { conversationListQuery, matchesSection } from '@opencrane/protocol-conversations-list/query';
import { conversationListCursor, newestListMatch,
  ConversationListChanged,
  ConversationListIncomplete }
  from '@opencrane/conversations/list-cursor';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { AuthConfig } from '@opencrane/auth/config';
import {
  conversationListCandidates, conversationListRevision,
} from '@opencrane/projections/conversation-list';
import {
  chatAccess,
  writeChatAccess,
  activeChatMember,
  isChatRefused,
  conversationParticipationReader,
} from '@opencrane/conversations/access';
import { ParticipationApplying as ChatAccessApplying }
  from '@opencrane/conversations/participation';
import type { ChatOptions } from './options.ts';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember } from '../members/guard.ts';
import { colleagues, chatChange } from '@opencrane/conversations/reads';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { chatCommand, ChatConflict } from '@opencrane/conversations/commands';
import {
  chatCommandFields,
  InvalidChatRequest,
  readChatCommand,
} from '@opencrane/conversations-commands';
import type { ChatCommand } from '@opencrane/conversations-commands/types';
import { ChatWriteAction } from '@opencrane/conversations-commands/write-check';
import type { ChatWriteOperation } from '@opencrane/conversations-commands/write-check.types';
import { chatGroups, chatGroupSnapshot, reviewedGroup, GroupSnapshotTooLarge } from '@opencrane/conversations/groups';
import { personalContext } from '@opencrane/conversations/context';
import { canChoosePersonalPlan } from '@opencrane/conversations/plan-access';
import { withPersonalSetup } from './commands/personal-chat-setup.ts';
import { stateCommand, stateChange, listPreference } from '@opencrane/conversations/state';
import { closeCommand } from '@opencrane/conversations/close';
import { welcomeListChoice } from '@opencrane/conversations/list-welcome';

type Fresh = Awaited<ReturnType<typeof writeChatAccess>>;
const id = idSchema;

/** Apply the same session and conversation checks to reads, ordinary sends and plan choices. */
export function registerChatRoutes(app: FastifyInstance, config: AuthConfig, chat?: ChatOptions) {
  app.get('/api/chat', handler);
  app.get('/api/conversations/:conversationId/origin', handler);
  app.get('/api/chat/colleagues', handler);
  app.get('/api/chat/groups', handler);
  app.get('/api/chat/groups/:groupId', handler);
  app.get('/api/conversations/:conversationId/changes/:commandId', handler);
  const conversationsRoute = {
    method: ['GET', 'POST'] as ('GET' | 'POST')[],
    url: '/api/conversations',
    bodyLimit: 32 * 1024,
    handler,
  };
  const messagesRoute = {
    method: 'POST' as const,
    url: '/api/conversations/:conversationId/messages',
    handler,
  };
  app.route(conversationsRoute);
  app.route(messagesRoute);
  app.get(messagesRoute.url, historyHandler);
  const participantsRoute = {
    method: ['GET', 'POST'] as ('GET' | 'POST')[],
    url: '/api/conversations/:conversationId/participants',
    bodyLimit: 4096,
    handler,
  };
  app.route(participantsRoute);
  const stateRoute = { method: 'POST' as const, url: '/api/conversations/:conversationId/state',
    bodyLimit: 4096, handler };
  app.route(stateRoute);
  const closeRoute = { method: 'POST' as const,
    url: '/api/conversations/:conversationId/close', bodyLimit: 4096, handler };
  app.route(closeRoute);
  /** Keep private history out of caches and handle permission changes during a read. */
  async function historyHandler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    try {
      const { conversationId } = parameters.parse(request.params);
      return await chatHistoryReply(request, reply, config, chat, id.parse(conversationId));
    } catch (error) {
      if (error instanceof MemberRefusal || error instanceof z.ZodError || isChatRefused(error)) {
        return chatRefusal(request, reply, error);
      }
      const unavailable = new Error('Conversation history unavailable', { cause: error });
      return chatRefusal(request, reply, unavailable);
    }
  }
  /** Check the member and origin before reading a chat or interpreting a command. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    try {
      const { conversationId, commandId } = parameters.parse(request.params);
      const participants = request.routeOptions.url === participantsRoute.url;
      const origin = request.routeOptions.url === '/api/conversations/:conversationId/origin';
      if (origin) {
        const checks = { write: false };
        const context = await requireMember(request, reply, config, chat, checks);
        const result = await childOrigin(context.options, context.memberId,
          idSchema.parse(conversationId));
        return reply.send(result);
      }
      const preferences = request.routeOptions.url === stateRoute.url;
      const closing = request.routeOptions.url === closeRoute.url;
      let accessConversationId = conversationId;
      // Keep participant access in its existing read and command functions.
      if (participants || preferences || closing) accessConversationId = undefined;
      const checks = { write: request.method === 'POST', conversationId: accessConversationId,
        allowApplying: commandId !== undefined };
      const context = await requireMember(request, reply, config, chat, checks);
      // Preserve organisation and session refusals before validating command input.
      validatePublicCommandIds(request);
      const { memberId, access } = context;
      const configured = context.options;
      if (participants) {
        const participantConversationId = idSchema.parse(conversationId);
        return await participantReply(request, reply, configured, memberId,
          participantConversationId);
      }
      if (preferences) {
        const result = await stateCommand(configured, memberId,
          idSchema.parse(conversationId), request.body);
        return sendChatReceipt(reply, result);
      }
      if (closing) {
        const result = await closeCommand(configured, memberId,
          idSchema.parse(conversationId), request.body);
        return sendChatReceipt(reply, result);
      }
      if (request.method === 'GET') {
        return await readChatRoute(request, reply, configured, memberId, config.cookieSecret,
          conversationId, commandId, access);
      }
      const result = await write(request, configured, memberId, conversationId);
      return sendChatReceipt(reply, result);
    } catch (error) {
      return chatRefusal(request, reply, error);
    }
  }
}

/**
 * Return a chat view or check progress on one command.
 * Check the member's choices for the current join before looking for a visible chat change.
 */
async function readChatRoute(request: FastifyRequest, reply: FastifyReply,
  options: ChatOptions, memberId: string, secret: string,
  conversationId: string | undefined, commandId: string | undefined,
  access: { historyPosition: number; joinEventId: string | undefined }) {
  if (!conversationId || !commandId) {
    const result = await read(request, options, memberId, secret);
    return reply.send(result);
  }
  const preference = await stateChange(options, memberId, conversationId,
    commandId, idSchema.parse(access.joinEventId));
  if (preference) return reply.send(preference);
  const change = await chatChange(options, memberId, conversationId,
    commandId, access.historyPosition);
  if (change.status === AppendStatus.Appended) {
    return reply.send(change);
  }
  return reply.code(404).send(change);
}

/** Return the current participants on a read or send the receipt for a membership change. */
async function participantReply(request: FastifyRequest, reply: FastifyReply,
  options: ChatOptions, memberId: string, conversationId: string) {
  if (request.method === 'GET') {
    const result = await participantList(options, memberId, conversationId);
    return reply.send(result);
  }
  const result = await participantCommand(options, memberId, conversationId, request.body);
  return sendChatReceipt(reply, result);
}

/** Return the requested chat view and check personal readiness only on the chat home route. */
async function read(
  request: FastifyRequest, options: ChatOptions, memberId: string,
  secret: string,
) {
  if (request.routeOptions.url === '/api/chat/colleagues') {
    return colleagues(options, memberId, request.query);
  }
  if (request.routeOptions.url === '/api/chat/groups') {
    return chatGroups(options, memberId, request.query);
  }
  if (request.routeOptions.url === '/api/chat/groups/:groupId') {
    const { groupId } = z.object({ groupId: id }).parse(request.params);
    return chatGroupSnapshot(options, memberId, groupId);
  }
  if (request.routeOptions.url === '/api/chat') {
    const context = await personalContext(options, memberId);
    const checked = await withPersonalSetup(options, context, request.log);
    await activeChatMember(options, memberId);
    return checked;
  }
  return conversationList(options, memberId, request.query, secret);
}

type ListQuery = z.infer<typeof conversationListQuery>;
type ListCandidate = Awaited<ReturnType<typeof conversationListCandidates>>[number];
type ListAccess = Awaited<ReturnType<ReturnType<typeof conversationParticipationReader>>>;

/** Decide whether the member can see the close action for this conversation. */
async function listCanClose(options: ChatOptions, memberId: string,
  candidate: ListCandidate, access: ListAccess, status: string): Promise<boolean> {
  const row = candidate.conversation;
  if (status === 'closed') return false;
  if (row.mode === 'direct') return access.participantIds.includes(memberId);
  if (row.createdBy !== memberId) {
    if (row.mode !== 'group') {
      return false;
    }
    return canAdminCloseGroup(options, memberId, row.createdBy);
  }
  const sharedChild = 'contextKind' in access.created;
  if (row.mode === 'agent_session' && !sharedChild) return true;
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.conversation(memberId, row.conversationId,
    'manage_participants');
  return permission.status !== 'unavailable' && permission.allowed;
}

/** Check access in batches and keep the original activity order for the list revision. */
async function visibleListMatches(options: ChatOptions, memberId: string,
  query: ListQuery, candidates: ListCandidate[]) {
  const visibleCandidates: typeof candidates = [];
  const readPrivate = privateSessionReader(options, memberId);
  const readParticipation = conversationParticipationReader(options, memberId);
  /** Skip inaccessible chats and limit each summary to the history the member may read. */
  async function authorisedSummary(candidate: (typeof candidates)[number]) {
    const row = candidate.conversation;
    try {
      const access = await readParticipation(row.conversationId);
      if (access.joinEventId !== candidate.joinEventId) throw new ConversationListChanged();
      chatDisplayData('conversation.created', access.created);
      if (row.mode === 'agent_session' && !('contextKind' in access.created)) {
        await readPrivate(row.conversationId, access.creation.event);
      }
      if (access.accessPosition !== candidate.participationPosition) {
        throw new ConversationListChanged();
      }
      visibleCandidates.push(candidate);
      const preference = listPreference(access.joinEventId, candidate.state);
      if (!matchesSection(query.section, preference.archived))
        return undefined;
      const display = await summary(options, row.conversationId, row.mode, access.historyPosition);
      const canClose = await listCanClose(options, memberId, candidate, access, display.status);
      const details = { ...display, ...preference, canClose,
        kind: 'conversation' as const };
      const normalisedSearch = query.q.normalize('NFC');
      const search = normalisedSearch.toLowerCase();
      const normalisedTitle = display.title.normalize('NFC');
      const searchableTitle = normalisedTitle.toLowerCase();
      if (!searchableTitle.includes(search)) return undefined;
      // Use the current join time when this person cannot read earlier history.
      let createdAt = row.createdAt;
      if (access.historyPosition > access.creation.sequence) {
        createdAt = candidate.joinedAt;
      }
      if (row.mode !== 'agent_session') {
        // Return current people and join time without details from an earlier creation.
        if (access.historyPosition > access.creation.sequence) {
          return { conversationId: row.conversationId, mode: row.mode,
            createdAt, participantIds: access.participantIds, ...details };
        }
        return { ...row, participantIds: access.participantIds, ...details };
      }
      const { conversationId, mode, assistantId, payingGroupId, createdBy, assistantKind } = row;
      return { conversationId, mode, assistantId, payingGroupId, createdBy, assistantKind,
        createdAt, ...details };
    } catch (error) {
      if (isChatRefused(error) || error instanceof ChatAccessApplying) return undefined;
      throw error;
    }
  }
  const matches = [];
  for (let offset = 0; offset < candidates.length; offset += 8) {
    const batch = candidates.slice(offset, offset + 8);
    const checks = batch.map(authorisedSummary);
    const summaries = await Promise.all(checks);
    for (let index = 0; index < summaries.length; index++) {
      const row = summaries[index];
      const candidate = batch[index];
      if (row && candidate) matches.push({ row, position: candidate.scanPosition });
    }
  }
  // Restore activity order after concurrent access checks finish in a different order.
  const visibleIds = new Set<string>();
  for (const candidate of visibleCandidates) visibleIds.add(candidate.conversation.conversationId);
  /** Keep only chats that passed the access checks when comparing list revisions. */
  function isVisible(candidate: (typeof candidates)[number]) {
    return visibleIds.has(candidate.conversation.conversationId);
  }
  const authorised = candidates.filter(isVisible);
  return { matches, authorised, isVisible };
}

/** Return one page only if the visible chats and welcome entry stayed current. */
async function conversationList(options: ChatOptions, memberId: string,
  input: unknown, secret: string) {
  const query = conversationListQuery.parse(input);
  const welcome = await welcomeListChoice(options, memberId);
  const candidates = await conversationListCandidates(options.db, options.silo, memberId);
  // Refuse a partial scan without returning rows or positions from denied chats.
  if (candidates.length === 100) throw new ConversationListIncomplete();
  const visible = await visibleListMatches(options, memberId, query, candidates);
  const { matches, authorised, isVisible } = visible;
  const revision = await conversationListRevision(options.db, authorised);
  const welcomeRevision = welcome?.revision ?? null;
  const identity = [options.silo, memberId, query.section, query.q, query.limit,
    revision, welcomeRevision];
  const cursor = conversationListCursor(secret, identity, query.cursor);
  const currentCandidates = await conversationListCandidates(options.db, options.silo, memberId);
  if (currentCandidates.length === 100) throw new ConversationListIncomplete();
  const currentVisible = currentCandidates.filter(isVisible);
  const currentRevision = await conversationListRevision(options.db, currentVisible);
  if (currentRevision !== revision) throw new ConversationListChanged();
  const currentWelcome = await welcomeListChoice(options, memberId);
  if ((currentWelcome?.revision ?? null) !== welcomeRevision) {
    throw new ConversationListChanged();
  }
  await chatAccess(options, { memberId });
  const allMatches: { row: unknown; position: [number, number] }[] = [...matches];
  if (welcome && matchesSection(query.section, welcome.archived)) {
    const title = welcome.row.title.toLowerCase();
    const search = query.q.normalize('NFC').toLowerCase();
    if (title.includes(search)) allMatches.push({ row: welcome.row,
      position: welcome.position });
  }
  allMatches.sort(newestListMatch);
  /** Continue after the last displayed chat, using join order to break activity ties. */
  function beforeCursor(match: (typeof allMatches)[number]) {
    const [activity, joined] = match.position;
    const [beforeActivity, beforeJoined] = cursor.before;
    return activity < beforeActivity || (activity === beforeActivity && joined < beforeJoined);
  }
  const remaining = allMatches.filter(beforeCursor);
  const page = remaining.slice(0, query.limit);
  /** Return the chat summary without exposing the positions used for pagination. */
  function summaryRow(match: (typeof allMatches)[number]) {
    return match.row;
  }
  const rows = page.map(summaryRow);
  let nextCursor: string | null = null;
  if (remaining.length > page.length) {
    const lastVisible = page.at(-1);
    if (!lastVisible) throw new Error('Conversation page unavailable');
    nextCursor = cursor.next(lastVisible.position);
  }
  return { rows, nextCursor };
}

/** Confirm the member's choice before opening the short access check for the append. */
async function write(
  request: FastifyRequest, options: ChatOptions, memberId: string,
  conversationId: string | undefined,
) {
  const fields = chatCommandFields.parse(request.body);
  const { input, useChatGptPlan, offerId } = readChatCommand(fields, memberId, conversationId);
  const member = { silo: options.silo, memberId };
  let chatGptPlanRef: string | undefined;
  if ('assistantId' in input) {
    await assistantCreationDetails(options, memberId, input);
  }
  if ('text' in input) {
    const assistantId = await requirePersonalWelcome(options, memberId, input.conversationId);
    if (useChatGptPlan) {
      if (!assistantId) throw new MemberRefusal(403, 'refused');
      // The client must recheck chat access before restoring a refused personal draft.
      if (!offerId || !await canChoosePersonalPlan(options, memberId, assistantId)) {
        const refusal = new MemberAccessRefused();
        throw new PersonalPlanFailure({ cause: refusal });
      }
      chatGptPlanRef = await confirmChatGptPlan(options.planVerification, member, input, offerId);
    }
  }
  /** Check current access only after the writer has finished reading history. */
  async function checkFresh(operation: ChatWriteOperation)
  {
    let snapshot;
    if (operation === ChatWriteAction.Append && 'participantIds' in input) {
      snapshot = await reviewedGroup(options, memberId, input);
    }
    const request = { memberId, conversationId, relation: 'post' as const };
    const fresh = await writeChatAccess(options, request);
    await groupCreationAuthority(options, input, operation, fresh, snapshot);
    if ('assistantId' in input) {
      const payerFresh = await assistantCreation(options, memberId, input, fresh);
      await payerFresh?.();
    }
    let colleagueId = fresh.colleagueId;
    if ('colleagueId' in input) colleagueId = input.colleagueId;
    // Allow retries to report a saved result; require both people for new messages.
    if (operation === ChatWriteAction.Append && colleagueId) {
      try {
        await activeChatMember(options, colleagueId, fresh);
      } catch (error) {
        if (isChatRefused(error) && !('colleagueId' in input)) {
          throw new ChatConflict('Other participant is no longer active');
        }
        throw error;
      }
    }
    if (!('mode' in input) && fresh.mode === 'agent_session' && conversationId) {
      const teamFresh = await writePrivateSession(
        options, memberId, conversationId, 'stopTurnId' in input);
      await teamFresh?.();
    }
    await confirmChatAccess(fresh, snapshot !== undefined);
    return fresh.deadline;
  }
  const context = { ...member, chatGptPlanRef };
  return chatCommand(options.store, context, input, checkFresh);
}

/**
 * Check every proposed participant before creating a new group chat.
 * Require another review if the team changed since the member chose its participants.
 */
async function groupCreationAuthority(options: ChatOptions,
  input: ChatCommand, operation: ChatWriteOperation, fresh: Fresh,
  snapshot: Awaited<ReturnType<typeof reviewedGroup>>) {
  if (operation === ChatWriteAction.Retry || !('participantIds' in input))
    return;
  /** Check each proposed member under the same deadline as the group write. */
  function activeParticipant(participantId: string) {
    return activeChatMember(options, participantId, fresh);
  }
  const checks = input.participantIds.map(activeParticipant);
  await Promise.all(checks);
  if (!snapshot) return;
  const subject = `team-${snapshot.groupId}`;
  fresh.include(subject);
  if (await options.store.head(subject, fresh.deadline) !== snapshot.position) {
    throw new ChatConflict('Group changed; review its members again');
  }
}

/** Ask for a new group review if access changed before the write. */
async function confirmChatAccess(fresh: Fresh, reviewedSnapshot: boolean) {
  try {
    await fresh();
  } catch (error) {
    if (reviewedSnapshot && isAuthorityChanged(error)) {
      throw new ChatConflict('Group changed; review its members again');
    }
    throw error;
  }
}

/**
 * Check that the member can start a chat with this assistant.
 * Keep watching the paying group for a team assistant until the write.
 */
async function assistantCreation(
  options: ChatOptions, memberId: string,
  input: Extract<ChatCommand, { assistantId: string }>, fresh: Fresh,
) {
  fresh.include(`assistant-${input.assistantId}`);
  const details = await assistantCreationDetails(options, memberId, input, fresh.deadline);
  if (details.kind !== 'team') return undefined;
  await sharedAssistantAuthority(options, memberId, input.assistantId,
    z.string().parse(details.payingGroupId), fresh);
  return fresh;
}

/** Give the caller a safe refusal without disclosing private plan or chat details. */
function chatRefusal(request: FastifyRequest, reply: FastifyReply, error: unknown) {
  if (error instanceof PersonalPlanFailure) {
    const reason = error.reason;
    if (reason === 'personal_plan_refused') {
      return reply.code(403).send({ status: 'refused', reason });
    }
    request.log.warn({ reason }, 'Personal plan confirmation unavailable');
    return reply.code(503).send({ status: 'unavailable', reason });
  }
  if (error instanceof MemberRefusal) {
    return reply.code(error.statusCode).send({ status: error.status });
  }
  if (error instanceof ConversationListIncomplete) {
    return reply.code(503).send({ status: 'list_incomplete' });
  }
  if (error instanceof ConversationListChanged) {
    return reply.code(409).send({ status: 'list_changed' });
  }
  if (error instanceof ChatAccessApplying) {
    return reply.code(425).send({ status: 'access_applying' });
  }
  if (error instanceof WelcomeRequired) {
    return reply.code(409).send({ status: 'refused', reason: error.reason });
  }
  if (error instanceof PayingGroupRefused) {
    return reply.code(403).send({ status: 'refused', error: error.message });
  }
  if (isChatRefused(error)) return reply.code(403).send({ status: 'refused' });
  if (error instanceof z.ZodError || error instanceof InvalidChatRequest) {
    return reply.code(400).send({ status: 'refused' });
  }
  if (error instanceof GroupSnapshotTooLarge) {
    return reply.code(409).send({ status: 'refused', error: error.message });
  }
  if (error instanceof ChatConflict) return reply.code(409).send({ status: 'refused' });
  const message = error instanceof Error ? error.message : 'Unknown chat error';
  request.log.error({ message }, 'Chat request unavailable');
  return reply.code(503).send({ status: 'unavailable' });
}

type ChatReceipt = Awaited<ReturnType<typeof chatCommand>>;

/** Only a saved change has a public receipt. Keep the cause of a refusal private. */
function sendChatReceipt(reply: FastifyReply, result: ChatReceipt)
{
  const code = appendStatusCode(result);
  reply.code(code);
  if (result.status === AppendStatus.Appended)
    return reply.send(result);
  const refusal = { status: result.status };
  return reply.send(refusal);
}

/** Tell the client whether the save succeeded, conflicted or could not be confirmed. */
function appendStatusCode(result: ChatReceipt)
{
  if (result.status === AppendStatus.Appended)
    return 200;
  if (result.status === AppendStatus.Unavailable)
    return 503;
  return 409;
}
