import { sha256Hex } from '@opencrane/events/digest';
import { recordIdSchema } from '@opencrane/events/ids';
import { approvalDecisionSchema } from '@opencrane/protocol';
import { CallRetry } from '@opencrane/protocol-tools-call-status/types';
import { readStoredApprovalReview, decisionConversationReader } from '@opencrane/models';
import { toolApprovalRequestedDataSchema } from '@opencrane/events';
import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { AuthConfig, SessionData } from '@opencrane/auth';
import { approvalCards, readApproval, decideApproval, ApprovalNotFound,
  approvalActivity }
  from '@opencrane/models';
import { readOriginalCallStatus } from '@opencrane/tools-approvals';
import { currentAuthority } from '@opencrane/authz';
import { writeChatAccess, isChatRefused, conversationParticipation, ChatAccessApplying } from '@opencrane/conversations/access';
import { requireMember, MemberRefusal, sameOrigin } from '../members/guard.ts';
import { sessionFor } from '@opencrane/auth/request-session';
import type { ChatOptions } from './routes.ts';
import { updateLiveStatus, approvalRequestEvents, approvalRetryStatus }
  from '@opencrane/tools-approvals/requests';

const conversationFields = { conversationId: recordIdSchema };
const conversationParameters = z.object(conversationFields);
const digestSchema = toolApprovalRequestedDataSchema.shape.reviewDigest;
const statusFields = { logicalRequestId: digestSchema };
const statusParameters = conversationParameters.extend(statusFields);
const unavailableStatus = { status: 'unavailable' };
const refusedStatus = { status: 'refused' };
const conflictStatus = { status: 'conflict' };
const accessApplyingStatus = { status: 'access_applying' };

function originalCallFailure(reply: FastifyReply, error: unknown) {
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
  reply.code(503);
  return reply.send(unavailableStatus);
}

function registerOriginalCallStatusRoute(app: FastifyInstance,
  config: AuthConfig, options?: ChatOptions) {
  app.get('/api/conversations/:conversationId/tool-requests/:logicalRequestId',
    originalCallStatus);
  async function originalCallStatus(req: FastifyRequest, reply: FastifyReply) {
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
      const readOptions = { deadline: performance.now() + 10_000, conversationHistory };
      let result: Awaited<ReturnType<typeof readOriginalCallStatus>> | undefined;
      let readFailure: unknown;
      try {
        result = await readOriginalCallStatus(options.store, options.silo,
          logicalRequestId, undefined, readOptions);
      } catch (error) {
        readFailure = error;
      }
      // Check access even when history is missing, so callers cannot probe for saved calls.
      const checks = { write: false, conversationId };
      const access = await requireMember(req, reply, config, options, checks);
      if (readFailure instanceof ApprovalNotFound) {
        reply.code(403);
        return reply.send(refusedStatus);
      }
      if (!result) {
        throw readFailure;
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
      return originalCallFailure(reply, error);
    }
  }
}

export function registerApprovalRoutes(app: FastifyInstance, config: AuthConfig,
  options?: ChatOptions, readOnly = false) {
  registerOriginalCallStatusRoute(app, config, options);
  const route = { method: ['GET', 'POST'] as ('GET' | 'POST')[],
    url: '/api/conversations/:conversationId/approvals', handler };
  app.route(route);
  async function handler(req: FastifyRequest, reply: FastifyReply) {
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
        const deadline = performance.now() + 10_000;
        const approvalRows = await approvalRequestEvents(configured, conversationId,
          access.historyPosition, deadline);
        const conversationHistory = decisionConversationReader(
          configured.store, configured.db, configured.silo);
        const readOptions = { deadline, approvalRows, conversationHistory, readOnly,
          requesterOnly: access.contextKind === 'shared_child' };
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
      if (error instanceof MemberRefusal) {
        reply.code(error.statusCode);
        const response = { status: error.status };
        return reply.send(response);
      }
      if (error instanceof ChatAccessApplying) {
        reply.code(425);
        return reply.send(accessApplyingStatus);
      }
      if (isChatRefused(error)) {
        reply.code(403);
        return reply.send(refusedStatus);
      }
      reply.code(error instanceof z.ZodError ? 400 : 503);
      return reply.send(unavailableStatus);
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
  const activityOptions = { deadline: performance.now() + 10_000, conversationHistory };
  const activity = await approvalActivity(options.store, options.silo, request.assistantId,
    conversationId, request.turnId, activityOptions);
  if (input.decision !== 'rejected' && activity.computer.control) {
    reply.code(409);
    return reply.send(conflictStatus);
  }
  if (input.decision === 'retry') {
    const retryStatus = await approvalRetryStatus(options, input.approvalId, memberId,
      conversationId, activityOptions);
    if (retryStatus !== CallRetry.Eligible) {
      reply.code(retryStatus === 'refused' ? 403 : 409);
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
  async function confirm() {
    await fresh();
    if (input.decision !== 'rejected') {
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

async function readDecisionApproval(options: ChatOptions, approvalId: string,
  memberId: string, conversationId: string) {
  const conversationHistory = decisionConversationReader(options.store, options.db, options.silo);
  const readOptions = { deadline: performance.now() + 10_000, deferInvalidation: true,
    conversationHistory };
  try {
    const subject = `approval-${approvalId}`;
    for await (const { event } of options.store.readStream(subject, 1, readOptions.deadline)) {
      if (event.silo !== options.silo) {
        throw new MemberRefusal(403, 'refused');
      }
      const request = toolApprovalRequestedDataSchema.parse(event.data);
      // Refuse foreign requests before loading their conversation or preparing cancellation.
      if (request.conversationId !== conversationId || request.requesterId !== memberId) {
        throw new MemberRefusal(403, 'refused');
      }
      break;
    }
    return await readApproval(options.store, options.silo, approvalId, readOptions);
  } catch (error) {
    // Hide missing approval records in the same way as another person's approval.
    if (error instanceof z.ZodError || error instanceof ApprovalNotFound) {
      const errorOptions = { cause: error };
      throw new MemberRefusal(403, 'refused', errorOptions);
    }
    throw error;
  }
}

function approvalDecisionStatus(status: Awaited<ReturnType<typeof decideApproval>>['status']) {
  if (status === 'appended') {
    return 200;
  }
  if (status === 'unavailable') {
    return 503;
  }
  if (status === 'step_up_required') {
    return 428;
  }
  return 409;
}

// Require the identity provider to have verified the session within five minutes.
const APPROVAL_STEP_UP_MAX_AGE_SECONDS = 300;

function isRecentStepUp(session: SessionData, approvalId: string): boolean {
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

function approvalCsrfToken(config: AuthConfig, cookie: string | undefined, conversationId: string) {
  // Cover the whole Cookie header and conversation to prevent reuse across either.
  const identity = ['approval', cookie, conversationId];
  const encodedIdentity = JSON.stringify(identity);
  const digest = createHmac('sha256', config.cookieSecret);
  digest.update(encodedIdentity);
  return digest.digest('hex');
}

// Bind the token to this session and conversation after the guard checks Origin.
// Replays within the same session and conversation remain valid.
function isApprovalCsrfValid(req: FastifyRequest, expectedToken: string): boolean {
  const submittedToken = req.headers['x-csrf-token'];
  return submittedToken === expectedToken;
}
