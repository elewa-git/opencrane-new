/** @file Serve chat lists, histories and commands for the signed-in member. */

import type { FastifyInstance, FastifyRequest, FastifyReply, RouteOptions } from 'fastify';
import { z } from 'zod';

import {
  requirePersonalWelcome,
  WelcomeRequired,
} from '@opencrane/agents-personal-onboarding-welcome/welcome-required';
import type { AuthConfig } from '@opencrane/auth/config';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import {
  chatCommandFields,
  InvalidChatRequest,
  readChatCommand,
} from '@opencrane/conversations-commands';
import type { ChatCommand } from '@opencrane/conversations-commands/types';
import { ChatWriteAction } from '@opencrane/conversations-commands/write-check';
import type { ChatWriteOperation } from '@opencrane/conversations-commands/write-check.types';
import { writeChatAccess } from '@opencrane/conversations-participation/access';
import { ConversationRelation } from '@opencrane/conversations-participation/models/access-request';
import { activeChatMember } from '@opencrane/conversations-participation/active-member';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { childOrigin } from '@opencrane/conversations-children-publication/origin';
import { closeCommand } from '@opencrane/conversations-closure';
import { chatCommand, ChatConflict } from '@opencrane/conversations-writes';
import { personalContext } from '@opencrane/conversations-sessions-context';
import {
  chatGroups,
  chatGroupSnapshot,
  groupChangedMessage,
  groupListQuery,
  reviewedGroup,
  GroupSnapshotTooLarge,
} from '@opencrane/conversations-groups';
import { ConversationListIncomplete } from '@opencrane/projections-conversations-list/order';
import { ListChanged } from '@opencrane/projections-pagination';
import { participantCommand } from '@opencrane/conversations-groups/participants';
import { participantList } from '@opencrane/conversations-groups/participant-list';
import {
  ParticipationApplying as ChatAccessApplying,
} from '@opencrane/conversations-participation/refusals';
import { canChoosePersonalPlan } from '@opencrane/conversations-sessions-personal/access';
import {
  sharedAssistantAuthority,
  writePrivateSession,
} from '@opencrane/conversations-sessions-access/private';
import { colleagues, chatChange } from '@opencrane/conversations/reads';
import { assistantCreationDetails } from '@opencrane/conversations/session-creation';
import { stateCommand, stateChange } from '@opencrane/conversations-preferences';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { confirmChatGptPlan, PersonalPlanFailure } from '@opencrane/models-chatgpt-client';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import { PayingGroupRefused } from '@opencrane/people-access/paying-group';
import { chatStateCommandSchema } from '@opencrane/protocol-conversations-list/preferences';
import { conversationListQuery } from '@opencrane/protocol-conversations-list/query';
import { chatListChangedSchema } from '@opencrane/protocol-chat-directory';
import { chatMessageRefusalSchema } from '@opencrane/protocol-chat-changes';

import { requireMember } from '../members/guard.ts';
import { withPersonalSetup } from './commands/personal-chat-setup.ts';
import { parameters, validatePublicCommandIds } from './commands/public-ids.ts';
import { conversationList } from './lists/conversation-list.ts';
import { chatHistoryReply } from './live/history.ts';
import type { ChatOptions } from './options.ts';

type ChatMember = Awaited<ReturnType<typeof requireMember<ChatOptions>>>;
type ChatParameters = z.infer<typeof parameters>;
type ReviewedGroup = Awaited<ReturnType<typeof reviewedGroup>>;
type Fresh = Awaited<ReturnType<typeof writeChatAccess>>;
const unrecognisedFailure = 'Unknown chat error';
const historyUnavailable = 'Conversation history unavailable';
const participantUnavailable = 'Other participant is no longer active';
const planUnavailable = 'Personal plan confirmation unavailable';
const chatUnavailable = 'Chat request unavailable';
const planRefused = chatMessageRefusalSchema.shape.reason.enum.personal_plan_refused;
const listIncomplete = 'list_incomplete';
const creationLimitBytes = 32 * 1024;
const changeLimitBytes = 4096;

/** Keep each registered chat path together with its request checks. */
const ChatRoute = {
  /** Show personal chat readiness. */
  Home: '/api/chat',
  /** Find the parent of a conversation the member may read. */
  Origin: '/api/conversations/:conversationId/origin',
  /** Choose a colleague for a direct conversation. */
  Colleagues: '/api/chat/colleagues',
  /** Find a group the member can invite. */
  Groups: '/api/chat/groups',
  /** Review a group’s current participants before creating a chat. */
  Group: '/api/chat/groups/:groupId',
  /** Look up the result of a command after a lost reply. */
  Change: '/api/conversations/:conversationId/changes/:commandId',
  /** List available chats or start a new one. */
  Conversations: '/api/conversations',
  /** Read visible history or post to a chat. */
  Messages: '/api/conversations/:conversationId/messages',
  /** List, add or remove participants. */
  Participants: '/api/conversations/:conversationId/participants',
  /** Update the member’s archive or read position. */
  Preferences: '/api/conversations/:conversationId/state',
  /** Close a conversation for all participants. */
  Close: '/api/conversations/:conversationId/close',
} as const;

/** Apply the same session and conversation checks to reads, ordinary sends and plan choices. */
export function registerChatRoutes(app: FastifyInstance, config: AuthConfig, chat?: ChatOptions)
{
  const handler = chatRequestHandler(config, chat);
  app.get(ChatRoute.Home, handler);
  app.get(ChatRoute.Origin, handler);
  app.get(ChatRoute.Colleagues, handler);
  app.get(ChatRoute.Groups, handler);
  app.get(ChatRoute.Group, handler);
  app.get(ChatRoute.Change, handler);
  const conversationsRoute: RouteOptions = {
    method: ['GET', 'POST'],
    url: ChatRoute.Conversations,
    bodyLimit: creationLimitBytes,
    handler,
  };
  const messagesRoute: RouteOptions = {
    method: 'POST',
    url: ChatRoute.Messages,
    handler,
  };
  app.route(conversationsRoute);
  app.route(messagesRoute);
  app.get(messagesRoute.url, historyHandler);
  const participantsRoute: RouteOptions = {
    method: ['GET', 'POST'],
    url: ChatRoute.Participants,
    bodyLimit: changeLimitBytes,
    handler,
  };
  app.route(participantsRoute);
  const stateRoute: RouteOptions = {
    method: 'POST',
    url: ChatRoute.Preferences,
    bodyLimit: changeLimitBytes,
    handler,
  };
  app.route(stateRoute);
  const closeRoute: RouteOptions = {
    method: 'POST',
    url: ChatRoute.Close,
    bodyLimit: changeLimitBytes,
    handler,
  };
  app.route(closeRoute);
  /** Keep private history out of caches and handle permission changes during a read. */
  async function historyHandler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    try {
      const { conversationId } = parameters.parse(request.params);
      return await chatHistoryReply(request, reply, config, chat, idSchema.parse(conversationId));
    } catch (error) {
      if (error instanceof MemberRefusal || error instanceof z.ZodError ||
          (error instanceof Error && isChatRefused(error))) {
        return chatRefusal(request, reply, error);
      }
      const unavailable = new Error(historyUnavailable, { cause: error });
      return chatRefusal(request, reply, unavailable);
    }
  }
}

/** Bind the configured session and chat services to each non-history request. */
function chatRequestHandler(config: AuthConfig, chat?: ChatOptions)
{
  /** Check the member and origin before reading a chat or interpreting a command. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    try {
      const identifiers = parameters.parse(request.params);
      const { conversationId, commandId } = identifiers;
      const participants = request.routeOptions.url === ChatRoute.Participants;
      const origin = request.routeOptions.url === ChatRoute.Origin;
      if (origin) {
        const checks = { write: false };
        const context = await requireMember(request, reply, config, chat, checks);
        const result = await childOrigin(context.options, context.memberId,
          idSchema.parse(conversationId));
        return reply.send(result);
      }
      const preferences = request.routeOptions.url === ChatRoute.Preferences;
      const closing = request.routeOptions.url === ChatRoute.Close;
      let accessConversationId = conversationId;
      // Keep participant access in its existing read and command functions.
      if (participants || preferences || closing)
        accessConversationId = undefined;
      const checks = {
        write: request.method === 'POST',
        conversationId: accessConversationId,
        allowApplying: commandId !== undefined,
      };
      const context = await requireMember(request, reply, config, chat, checks);
      // Preserve organisation and session refusals before validating command input.
      validatePublicCommandIds(request);
      const { memberId } = context;
      const configured = context.options;
      if (participants) {
        const participantConversationId = idSchema.parse(conversationId);
        return await participantReply(request, reply, configured, memberId,
          participantConversationId);
      }
      if (preferences) {
        const preferenceConversationId = idSchema.parse(conversationId);
        const choice = chatStateCommandSchema.parse(request.body);
        const result = await stateCommand(configured, memberId, preferenceConversationId, choice);
        return sendChatReceipt(reply, result);
      }
      if (closing) {
        const result = await closeCommand(configured, memberId,
          idSchema.parse(conversationId), request.body);
        return sendChatReceipt(reply, result);
      }
      if (request.method === 'GET') {
        return await readChatRoute(request, reply, context, config.cookieSecret, identifiers);
      }
      const result = await write(request, configured, memberId, conversationId);
      return sendChatReceipt(reply, result);
    } catch (error) {
      if (error instanceof Error)
        return chatRefusal(request, reply, error);
      const unavailable = new Error(unrecognisedFailure, { cause: error });
      return chatRefusal(request, reply, unavailable);
    }
  }

  return handler;
}

/**
 * Return a chat view or check progress on one command.
 * Check the member's choices for the current join before looking for a visible chat change.
 */
async function readChatRoute(
  request: FastifyRequest, reply: FastifyReply, context: ChatMember,
  secret: string, identifiers: ChatParameters,
)
{
  const { options, memberId, access } = context;
  const { conversationId, commandId } = identifiers;
  if (!conversationId || !commandId) {
    const result = await read(request, options, memberId, secret);
    return reply.send(result);
  }
  const preference = await stateChange(options, memberId, conversationId,
    commandId, idSchema.parse(access.joinEventId));
  if (preference)
    return reply.send(preference);
  const change = await chatChange(options, memberId, conversationId,
    commandId, access.historyPosition);
  if (change.status === AppendStatus.Appended) {
    return reply.send(change);
  }
  reply.code(404);
  return reply.send(change);
}

/** Return the current participants on a read or send the receipt for a membership change. */
async function participantReply(request: FastifyRequest, reply: FastifyReply,
  options: ChatOptions, memberId: string, conversationId: string)
{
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
)
{
  if (request.routeOptions.url === ChatRoute.Colleagues) {
    return colleagues(options, memberId, request.query);
  }
  if (request.routeOptions.url === ChatRoute.Groups) {
    const filters = groupListQuery.parse(request.query);
    return chatGroups(options, memberId, filters);
  }
  if (request.routeOptions.url === ChatRoute.Group) {
    const groupParameters = z.object({ groupId: idSchema });
    const { groupId } = groupParameters.parse(request.params);
    return chatGroupSnapshot(options, memberId, groupId);
  }
  if (request.routeOptions.url === ChatRoute.Home) {
    const context = await personalContext(options, memberId);
    const checked = await withPersonalSetup(options, context, request.log);
    await activeChatMember(options, memberId);
    return checked;
  }
  const query = conversationListQuery.parse(request.query);
  return conversationList(options, memberId, query, secret);
}

/** Confirm the member's choice before opening the short access check for the append. */
async function write(
  request: FastifyRequest, options: ChatOptions, memberId: string,
  conversationId: string | undefined,
)
{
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
      if (!assistantId)
        throw new MemberRefusal(403, MemberAccessStatus.Refused);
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
    let snapshot: ReviewedGroup;
    if (operation === ChatWriteAction.Append && 'participantIds' in input) {
      snapshot = await reviewedGroup(options, memberId, input);
    }
    const request = { memberId, conversationId, relation: ConversationRelation.Post } as const;
    const fresh = await writeChatAccess(options, request);
    await groupCreationAuthority(options, input, operation, fresh, snapshot);
    if ('assistantId' in input) {
      const payerFresh = await assistantCreation(options, memberId, input, fresh);
      await payerFresh?.();
    }
    if (operation === ChatWriteAction.Append)
      await checkColleague(options, input, fresh);
    if (!('mode' in input) && fresh.mode === ConversationMode.Assistant && conversationId) {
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

/** Check both people on a new write. A retry can still report a saved result. */
async function checkColleague(options: ChatOptions, input: ChatCommand, fresh: Fresh)
{
  let colleagueId = fresh.colleagueId;
  if ('colleagueId' in input)
    colleagueId = input.colleagueId;
  if (!colleagueId)
    return;
  try {
    await activeChatMember(options, colleagueId, fresh);
  } catch (error) {
    if (error instanceof Error && isChatRefused(error) && !('colleagueId' in input)) {
      throw new ChatConflict(participantUnavailable);
    }
    throw error;
  }
}

/**
 * Check every proposed participant before creating a new group chat.
 * Require another review if the team changed since the member chose its participants.
 */
async function groupCreationAuthority(options: ChatOptions,
  input: ChatCommand, operation: ChatWriteOperation, fresh: Fresh,
  snapshot: ReviewedGroup)
{
  if (operation === ChatWriteAction.Retry || !('participantIds' in input))
    return;
  /** Check each proposed member under the same deadline as the group write. */
  function activeParticipant(participantId: string)
  {
    return activeChatMember(options, participantId, fresh);
  }
  const checks = input.participantIds.map(activeParticipant);
  await Promise.all(checks);
  if (!snapshot)
    return;
  const subject = `team-${snapshot.groupId}`;
  fresh.include(subject);
  if (await options.store.head(subject, fresh.deadline) !== snapshot.position) {
    throw new ChatConflict(groupChangedMessage);
  }
}

/** Ask for a new group review if access changed before the write. */
async function confirmChatAccess(fresh: Fresh, reviewedSnapshot: boolean)
{
  try {
    await fresh();
  } catch (error) {
    if (reviewedSnapshot && error instanceof Error && isAuthorityChanged(error)) {
      throw new ChatConflict(groupChangedMessage);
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
)
{
  fresh.include(`assistant-${input.assistantId}`);
  const details = await assistantCreationDetails(options, memberId, input, fresh.deadline);
  if (details.kind !== AssistantKind.Team)
    return undefined;
  const groupId = z.string();
  const payer = groupId.parse(details.payingGroupId);
  await sharedAssistantAuthority(options, memberId, input.assistantId, payer, fresh);
  return fresh;
}

/** Give the caller a safe refusal without disclosing private plan or chat details. */
function chatRefusal(request: FastifyRequest, reply: FastifyReply, error: Error)
{
  const refused = { status: MemberAccessStatus.Refused };
  if (error instanceof PersonalPlanFailure) {
    const reason = error.reason;
    if (reason === planRefused) {
      const refusal = { ...refused, reason };
      reply.code(403);
      return reply.send(refusal);
    }
    const details = { reason };
    request.log.warn(details, planUnavailable);
    const unavailable = { status: MemberAccessStatus.Unavailable, reason };
    reply.code(503);
    return reply.send(unavailable);
  }
  if (error instanceof MemberRefusal) {
    const refusal = { status: error.status };
    reply.code(error.statusCode);
    return reply.send(refusal);
  }
  if (error instanceof ConversationListIncomplete) {
    const incomplete = { status: listIncomplete };
    reply.code(503);
    return reply.send(incomplete);
  }
  if (error instanceof ListChanged) {
    const changed = { status: chatListChangedSchema.shape.status.value };
    reply.code(409);
    return reply.send(changed);
  }
  if (error instanceof ChatAccessApplying) {
    const applying = { status: MemberAccessStatus.Applying };
    reply.code(425);
    return reply.send(applying);
  }
  if (error instanceof WelcomeRequired) {
    const refusal = { ...refused, reason: error.reason };
    reply.code(409);
    return reply.send(refusal);
  }
  if (error instanceof PayingGroupRefused) {
    const refusal = { ...refused, error: error.message };
    reply.code(403);
    return reply.send(refusal);
  }
  const accessRefused: boolean = isChatRefused(error);
  if (accessRefused) {
    reply.code(403);
    return reply.send(refused);
  }
  if (error instanceof z.ZodError || error instanceof InvalidChatRequest) {
    reply.code(400);
    return reply.send(refused);
  }
  if (error instanceof GroupSnapshotTooLarge) {
    const refusal = { ...refused, error: error.message };
    reply.code(409);
    return reply.send(refusal);
  }
  if (error instanceof ChatConflict) {
    reply.code(409);
    return reply.send(refused);
  }
  const details = { message: error.message };
  request.log.error(details, chatUnavailable);
  const unavailable = { status: MemberAccessStatus.Unavailable };
  reply.code(503);
  return reply.send(unavailable);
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
