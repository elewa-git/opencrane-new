/** @file Serve approval requests and saved call results only after checking chat access. */
import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, FastifyReply, RouteOptions } from 'fastify';
import { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { currentAuthority } from '@opencrane/authz-checks/authority';
import {
  ParticipationApplying as ChatAccessApplying,
} from '@opencrane/conversations-participation/refusals';
import {
  conversationParticipation,
  writeChatAccess,
} from '@opencrane/conversations-participation/access';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import { sha256Hex } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { approvalActivity } from '@opencrane/models-decisions-activity';
import { approvalCards } from '@opencrane/tools-approval-decisions/cards';
import {
  ApprovalNotFound, decideApproval, readApproval,
} from '@opencrane/tools-approval-decisions';
import { readStoredApprovalReview } from '@opencrane/tools-approval-decisions/review';
import { decisionConversationReader } from '@opencrane/models-decisions-conversation';
import { approvalDecisionSchema, approvalStepUpRequired } from '@opencrane/protocol-tools-approvals';
import { CallRetry } from '@opencrane/protocol-tools-call-status/retry';
import { readOriginalCallStatus } from '@opencrane/tools-approvals';
import {
  approvalRequestEvents,
  approvalRetryStatus,
  updateLiveStatus,
} from '@opencrane/tools-approvals/requests';

import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember, sameOrigin } from '../../members/guard.ts';
import type { ChatOptions } from '../options.ts';

const approvalReadTimeoutMs = 10_000;
const conversationFields = { conversationId: recordIdSchema };
const conversationParameters = z.object(conversationFields);
const digestSchema = toolApprovalRequestedDataSchema.shape.reviewDigest;
const statusFields = { logicalRequestId: digestSchema };
const statusParameters = conversationParameters.extend(statusFields);
const decisions = approvalDecisionSchema.shape.decision.enum;
const unavailableStatus = { status: MemberAccessStatus.Unavailable };
const refusedStatus = { status: MemberAccessStatus.Refused };
const conflictStatus = { status: AppendStatus.Conflict };
const accessApplyingStatus = { status: MemberAccessStatus.Applying };

/** Report a failed dependency without recording the request, credentials or tool arguments. */
function unavailableApproval(reply: FastifyReply, cause: string)
{
  const diagnostic = { operation: reply.request.routeOptions.url, cause };
  reply.request.log.error(diagnostic, 'Approval unavailable');
  reply.code(503);
  return reply.send(unavailableStatus);
}

/** Keep the same access refusals for the approval list, decisions and saved calls. */
function approvalFailure(reply: FastifyReply, error: Error, invalidStatus: 400 | 503)
{
  const cause = error.constructor.name;
  const invalidRequest = invalidStatus === 400 && error instanceof z.ZodError;
  if (error instanceof MemberRefusal) {
    const status = { status: error.status };
    reply.code(error.statusCode);
    return reply.send(status);
  }
  if (error instanceof ChatAccessApplying) {
    reply.code(425);
    return reply.send(accessApplyingStatus);
  }
  if (isChatRefused(error)) {
    reply.code(403);
    return reply.send(refusedStatus);
  }
  if (invalidRequest) {
    reply.code(400);
    return reply.send(unavailableStatus);
  }
  return unavailableApproval(reply, cause);
}

/** Keep saved call reads separate from requests to approve or retry a tool. */
function registerOriginalCallStatusRoute(app: FastifyInstance,
  config: AuthConfig, options?: ChatOptions)
{
  app.get('/api/conversations/:conversationId/tool-requests/:logicalRequestId',
    originalCallStatus);

  /** Check access after reading history even if the requested call does not exist. */
  async function originalCallStatus(req: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const parameters = statusParameters.safeParse(req.params);
    if (!parameters.success) {
      reply.code(400);
      return reply.send(unavailableStatus);
    }
    try {
      const { conversationId, logicalRequestId } = parameters.data;
      if (!sessionFor(req, config, new Date())) {
        reply.code(401);
        return reply.send(refusedStatus);
      }
      if (!options) {
        throw new Error('Chat unavailable');
      }
      const conversationHistory = decisionConversationReader(options.store, options.db, options.silo);
      const readOptions = { deadline: performance.now() + approvalReadTimeoutMs, conversationHistory };
      let result: Awaited<ReturnType<typeof readOriginalCallStatus>> | undefined;
      let access: ApprovalMember;
      try {
        result = await readOriginalCallStatus(options, logicalRequestId, undefined, readOptions);
      } catch (error) {
        if (!(error instanceof ApprovalNotFound))
          throw error;
      } finally {
        // Access must still be checked after a failed read so callers cannot probe saved calls.
        const checks = { write: false, conversationId };
        access = await requireMember(req, reply, config, options, checks);
      }
      if (!result) {
        reply.code(403);
        return reply.send(refusedStatus);
      }
      const outsideParticipation = result.requestPosition < access.access.historyPosition;
      const otherRequester = result.status.requesterId !== access.memberId;
      if (result.conversationId !== conversationId || outsideParticipation ||
          otherRequester) {
        reply.code(403);
        return reply.send(refusedStatus);
      }
      await updateLiveStatus(result, options, logicalRequestId);
      return reply.send(result.status);
    } catch (error) {
      if (error instanceof Error)
        return approvalFailure(reply, error, 503);
      return unavailableApproval(reply, typeof error);
    }
  }
}

/** Let members inspect and decide tool requests within the history they may read. */
export function registerApprovalRoutes(app: FastifyInstance, config: AuthConfig,
  options?: ChatOptions, readOnly = false)
{
  registerOriginalCallStatusRoute(app, config, options);
  const route: RouteOptions = { method: ['GET', 'POST'],
    url: '/api/conversations/:conversationId/approvals', handler };
  app.route(route);

  /** Check membership before listing requests or checking the submitted decision. */
  async function handler(req: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    try {
      const { conversationId } = conversationParameters.parse(req.params);
      // Read the approval and turn history before starting the short write access check.
      const checks = { write: false, conversationId };
      const context = await requireMember(req, reply, config, options, checks);
      const { memberId, access } = context;
      const configured = context.options;
      if (req.method === 'POST' && !sameOrigin(req, config)) {
        reply.code(403);
        return reply.send(refusedStatus);
      }
      const csrf = approvalCsrfToken(config, req.headers.cookie, conversationId);
      if (req.method === 'GET') {
        const deadline = performance.now() + approvalReadTimeoutMs;
        const approvalRows = await approvalRequestEvents(configured, conversationId,
          access.historyPosition, deadline);
        const conversationHistory = decisionConversationReader(
          configured.store, configured.db, configured.silo);
        const readOptions = { deadline, approvalRows, conversationHistory, readOnly,
          requesterOnly: access.contextKind === sharedChildContext };
        const cards = await approvalCards(
          configured.store, configured.silo, conversationId, memberId, readOptions);
        const response = { cards, csrf };
        return reply.send(response);
      }
      if (!isApprovalCsrfValid(req, csrf)) {
        reply.code(403);
        return reply.send(refusedStatus);
      }
      return await decide(req, reply, context, conversationId);

    } catch (error) {
      if (error instanceof Error)
        return approvalFailure(reply, error, 400);
      return unavailableApproval(reply, typeof error);
    }
  }
}

type ApprovalMember = Awaited<ReturnType<typeof requireMember<ChatOptions>>>;

/** Check the requester's current authority before recording a decision on the reviewed call. */
async function decide(req: FastifyRequest, reply: FastifyReply, context: ApprovalMember,
  conversationId: string)
{
  const { options, session, memberId, access: { joinPosition } } = context;
  const input = approvalDecisionSchema.parse(req.body);
  const checked = await readDecisionApproval(options, input.approvalId, memberId, conversationId);
  const { request, requestPosition } = checked;
  if (requestPosition < joinPosition) {
    reply.code(403);
    return reply.send(refusedStatus);
  }
  const text = request.review;
  readStoredApprovalReview(text);
  const reviewDigest = sha256Hex(text);
  if (reviewDigest !== request.reviewDigest) {
    throw new Error('Review unavailable');
  }
  const conversationHistory = decisionConversationReader(options.store, options.db, options.silo);
  const activityOptions = { deadline: performance.now() + approvalReadTimeoutMs, conversationHistory };
  const activity = await approvalActivity(options.store, options.silo, request.assistantId,
    conversationId, request.turnId, activityOptions);
  if (input.decision !== decisions.rejected && activity.computer.control) {
    reply.code(409);
    return reply.send(conflictStatus);
  }
  if (input.decision === decisions.retry) {
    const retryStatus = await approvalRetryStatus(options, input.approvalId, memberId,
      conversationId, activityOptions);
    if (retryStatus !== CallRetry.Eligible) {
      reply.code(retryStatus === MemberAccessStatus.Refused ? 403 : 409);
      const response = { status: retryStatus };
      return reply.send(response);
    }
  }
  const accessRequest = { memberId, conversationId, relation: 'post' as const };
  const fresh = await writeChatAccess(options, accessRequest);
  const access = await conversationParticipation(options, memberId, conversationId,
    fresh.deadline, 'post');
  if (requestPosition < access.joinPosition) {
    reply.code(403);
    return reply.send(refusedStatus);
  }
  /** Recheck access and any required live activity just before saving a decision. */
  async function confirm()
  {
    await fresh();
    if (input.decision !== decisions.rejected) {
      await activity.confirm(fresh.deadline, true);
    }
  }
  const deadline = { deadline: fresh.deadline };
  const checkedAuthority = Object.assign(confirm, deadline);
  await currentAuthority(options.store, options.binding, memberId, request.assistantId,
    conversationId, 'mcp_server', request.serverId, fresh, access.authorityRows);
  const recent = isRecentStepUp(session, input.approvalId);
  const result = await decideApproval(options.store, options.silo, input.approvalId,
    memberId, input.decision, recent, checkedAuthority, checked);
  const statusCode = approvalDecisionStatus(result.status);
  reply.code(statusCode);
  const response = { status: result.status };
  return reply.send(response);
}

/** Refuse a different requester or chat before reading the rest of the approval. */
async function readDecisionApproval(options: ChatOptions, approvalId: string,
  memberId: string, conversationId: string)
{
  const conversationHistory = decisionConversationReader(options.store, options.db, options.silo);
  const readOptions = { deadline: performance.now() + approvalReadTimeoutMs, deferInvalidation: true,
    conversationHistory };
  try {
    const subject = `approval-${approvalId}`;
    for await (const { event } of options.store.readStream(subject, 1, readOptions.deadline)) {
      if (event.silo !== options.silo) {
        throw new MemberRefusal(403, MemberAccessStatus.Refused);
      }
      const request = toolApprovalRequestedDataSchema.parse(event.data);
      // Refuse foreign requests before loading their conversation or preparing cancellation.
      if (request.conversationId !== conversationId || request.requesterId !== memberId) {
        throw new MemberRefusal(403, MemberAccessStatus.Refused);
      }
      break;
    }
    return await readApproval(options.store, options.silo, approvalId, readOptions);
  } catch (error) {
    // Hide missing approval records in the same way as another person's approval.
    if (error instanceof z.ZodError || error instanceof ApprovalNotFound) {
      const errorOptions = { cause: error };
      throw new MemberRefusal(403, MemberAccessStatus.Refused, errorOptions);
    }
    throw error;
  }
}

/** Distinguish a saved decision, a required sign-in and a conflict for the browser. */
function approvalDecisionStatus(status: Awaited<ReturnType<typeof decideApproval>>['status'])
{
  if (status === AppendStatus.Appended) {
    return 200;
  }
  if (status === AppendStatus.Unavailable) {
    return 503;
  }
  if (status === approvalStepUpRequired) {
    return 428;
  }
  return 409;
}

// Require the identity provider to have verified the session within five minutes.
const APPROVAL_STEP_UP_MAX_AGE_SECONDS = 300;

/** Accept a recent sign-in only for the approval named in that session. */
function isRecentStepUp(session: SessionData, approvalId: string): boolean
{
  if (session.stepUpApproval !== approvalId) {
    return false;
  }
  if (session.authTime <= 0) {
    return false;
  }
  if (session.authTime > Date.now() / 1000) {
    return false;
  }
  return Date.now() / 1000 - session.authTime <= APPROVAL_STEP_UP_MAX_AGE_SECONDS;
}

/** Bind a decision to the session and chat that received the approval list. */
function approvalCsrfToken(config: AuthConfig, cookie: string | undefined, conversationId: string)
{
  // Cover the whole Cookie header and conversation to prevent reuse across either.
  const identity = ['approval', cookie, conversationId];
  const encodedIdentity = JSON.stringify(identity);
  const digest = createHmac('sha256', config.cookieSecret);
  digest.update(encodedIdentity);
  return digest.digest('hex');
}

/** Allow a repeated submission in the same session and conversation after the origin check. */
function isApprovalCsrfValid(req: FastifyRequest, expectedToken: string): boolean
{
  const submittedToken = req.headers['x-csrf-token'];
  return submittedToken === expectedToken;
}
