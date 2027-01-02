/** @file Review and start a side conversation with a group’s chosen assistant. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { FastifyError, FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { AuthConfig } from '@opencrane/auth/config';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { childRequested, childRequestedDataSchema }
  from '@opencrane/events-conversations-children/request';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import {
  ChildRequestState,
  childRetryInputSchema,
  childReviewInputSchema,
  childStartInputSchema,
  childRequestStatusSchema,
  staleChildReviewSchema,
} from '@opencrane/protocol-conversations-children';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember } from '../../members/guard.ts';
import { chatAccess } from '@opencrane/conversations-participation/access';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import {
  ParticipationApplying as ChatAccessApplying,
} from '@opencrane/conversations-participation/refusals';
import type { ChatOptions } from '../options.ts';
import { chatHistory } from '@opencrane/conversations-writes';
import {
  reviewChildRequest,
  requestChild,
  createRequestedChild,
} from '@opencrane/conversations-children-requests';
import { addChildFirstInput } from '@opencrane/conversations-children-requests/first-input';
import {
  ChildRequestRefused,
  ChildRequestClosed,
  ChildRequestChanged,
  ChildRequestFailed,
} from '@opencrane/conversations-children-requests/refusals';
import { retryChildRequest } from '@opencrane/conversations-children-requests/retry';
import { childStartFailure } from '@opencrane/conversations-children-requests/failure';
import type { ChildRequestInput } from '@opencrane/conversations-children-requests/types';

/** Identify a child request in the access log without recording its contents. */
const childRequestLabel = 'child-request';
const reviewDurationMs = 600_000;
const reviewExpiry = z.int();
const staleReview = staleChildReviewSchema.shape.status.value;
const routeParameters = z.object({
  conversationId: chatIdSchema,
  requestId: chatIdSchema.optional(),
});
const bindingSchema = z.strictObject({ silo: chatIdSchema, data: childRequestedDataSchema,
  expiresAt: reviewExpiry.positive() });
/** Bind the signed review to the exact audience and request that the member saw. */
function signature(secret: string, encoded: string)
{
  const hmac = createHmac('sha256', secret);
  hmac.update(`child-review:${encoded}`);
  return hmac.digest();
}

/** Authenticate the original bytes before reading the signed choices and expiry. */
function verify(secret: string, review: string)
{
  try {
    const [encoded, supplied, extra] = review.split('.');
    if (!encoded || !supplied || extra !== undefined)
      throw new ChildRequestRefused();
    const expected = signature(secret, encoded);
    const bytes = Buffer.from(supplied, 'base64url');
    if (bytes.length !== expected.length || !timingSafeEqual(bytes, expected)) {
      throw new ChildRequestRefused();
    }
    const content = Buffer.from(encoded, 'base64url');
    const signedText = content.toString();
    return bindingSchema.parse(JSON.parse(signedText));
  } catch {
    throw new ChildRequestRefused();
  }
}

/** Refuse a side conversation unless the parent was created as a group in this silo. */
async function requireGroup(options: ChatOptions, conversationId: string)
{
  const schema = z.object({ mode: z.literal(ConversationMode.Group) });
  for await (const row of options.store.readStream(`conversation-${conversationId}`, 1,
    performance.now() + 10_000)) {
    if (row.event.silo !== options.silo || row.event.type !== ConversationEventType.Created ||
        !schema.safeParse(row.event.data).success)
      throw new ChildRequestRefused();
    return;
  }
  throw new ChildRequestRefused();
}

/** Take the paying group from the team assistant’s creation record. */
async function payer(options: ChatOptions, assistantId: string)
{
  const schema = z.object({ kind: z.literal(AssistantKind.Team), payingGroupId: chatIdSchema });
  for await (const row of options.store.readStream(`assistant-${assistantId}`, 1,
    performance.now() + 10_000)) {
    const parsed = schema.safeParse(row.event.data);
    if (row.event.silo !== options.silo || row.event.type !== AssistantEventType.Created ||
        !parsed.success)
      throw new ChildRequestRefused();
    return parsed.data.payingGroupId;
  }
  throw new ChildRequestRefused();
}

/** Review the audience after checking the request against the public contract. */
async function review<Body>(options: ChatOptions, memberId: string, conversationId: string,
  value: Body, secret: string)
{
  const input = childReviewInputSchema.parse(value);
  const payingGroupId = await payer(options, input.assistantId);
  const command = { ...input, conversationId, payingGroupId };
  const data = await reviewChildRequest(options, memberId, command);
  const expiresAt = Date.now() + reviewDurationMs;
  const payload = { silo: options.silo, data, expiresAt };
  const bytes = Buffer.from(JSON.stringify(payload));
  const encoded = bytes.toString('base64url');
  const digest = signature(secret, encoded);
  const review = `${encoded}.${digest.toString('base64url')}`;
  return { ...input, payingGroupId, review, expiresAt };
}

/** Pass only reviewed participant ids to the start command. */
function participantId(join: ChildRequest['initialJoins'][number])
{
  return join.participantId;
}

/** Require the signed review for the same requester, source message and parent chat. */
async function start<Body>(options: ChatOptions, memberId: string, conversationId: string,
  value: Body, secret: string)
{
  const input = childStartInputSchema.parse(value);
  const binding = verify(secret, input.review);
  const data = binding.data;
  if (binding.silo !== options.silo || data.createdBy !== memberId ||
      data.conversationId !== conversationId)
    throw new ChildRequestRefused();
  if (data.requestId !== input.requestId || data.sourceMessageId !== input.sourceMessageId) {
    throw new ChildRequestChanged();
  }
  const rows = await chatHistory(options.store, options.silo, conversationId);
  let saved = false;
  for (const row of rows) {
    if (row.event.type !== childRequested)
      continue;
    const previous = childRequestedDataSchema.parse(row.event.data);
    if (previous.sourceMessageId === input.sourceMessageId)
      saved = true;
  }
  if (!saved && binding.expiresAt <= Date.now())
    throw new ChildRequestRefused();
  const participantIds = data.initialJoins.map(participantId);
  const fields = { conversationId, requestId: input.requestId, sourceMessageId: input.sourceMessageId,
    assistantId: data.assistantId,
    payingGroupId: data.payingGroupId, allowanceBoundCents: data.allowanceBoundCents, participantIds };
  const intent = await retryRequest(options, memberId, fields, data);
  const receipt = childRequestedDataSchema.parse(intent.event.data);
  await retryStage(createRequestedChild, options, memberId, fields);
  await retryStage(addChildFirstInput, options, memberId, fields);
  return { requestId: receipt.requestId, state: ChildRequestState.Queued };
}

/** Reuse the reviewed fields and original intent if the first write lost a race. */
async function retryRequest(options: ChatOptions, memberId: string, fields: ChildRequestInput,
  expected: ChildRequest)
{
  /** Submit the reviewed request again under the same identity. */
  async function append()
  {
    return requestChild(options, memberId, fields, expected);
  }
  return retryStage(append, options, memberId, fields);
}

/** Check the saved result once more when another writer has advanced this stage. */
async function retryStage(operation: typeof createRequestedChild, options: ChatOptions,
  memberId: string, fields: ChildRequestInput)
{
  try {
    return await operation(options, memberId, fields);
  } catch (error) {
    if (!(error instanceof ChildRequestChanged))
      throw error;
    // Reload once after a conditional append loses a race. Verify saved values again.
    return operation(options, memberId, fields);
  }
}

/** Return a saved result only to the original requester while the message is still visible. */
async function status(options: ChatOptions, memberId: string, conversationId: string,
  requestId: string)
{
  const rows = await chatHistory(options.store, options.silo, conversationId);
  const access = await chatAccess(options, { memberId, conversationId });
  for (const row of rows) {
    if (row.event.type !== childRequested)
      continue;
    const data = childRequestedDataSchema.parse(row.event.data);
    if (data.requestId !== requestId || data.createdBy !== memberId ||
        data.sourcePosition < access.historyPosition)
      continue;
    const failed = childStartFailure(rows, row.event.id);
    if (failed) {
      const { stage, reason, attempt } = failed.data;
      return childRequestStatusSchema.parse({ state: ChildRequestState.Failed, requestId,
        stage, reason, attempt, failureEventId: failed.id });
    }
    const response: z.output<typeof childRequestStatusSchema> = {
      requestId, state: ChildRequestState.Queued,
    };
    for await (const child of options.store.readStream(`conversation-${data.childConversationId}`,
      1, performance.now() + 10_000)) {
      if (child.event.silo !== options.silo || child.event.type !== ConversationEventType.Created) {
        throw new Error('Child creation unavailable');
      }
      response.childConversationId = data.childConversationId;
      break;
    }
    return childRequestStatusSchema.parse(response);
  }
  return childRequestStatusSchema.parse({ state: ChildRequestState.Unconfirmed });
}

/** Require a member session and a group conversation before checking the requested operation. */
export function registerChildRoutes(app: FastifyInstance, config: AuthConfig, options?: ChatOptions)
{
  const base = '/api/conversations/:conversationId';
  /** Omit the source, audience and signed review from the request log. */
  function requestLog()
  {
    return { operation: childRequestLabel };
  }
  /** Keep input errors free of the submitted message and audience. */
  function invalidBody(_error: FastifyError, _request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    return sendFailure(reply, 400, MemberAccessStatus.Refused);
  }
  const routeOptions = { bodyLimit: 160_000, logSerializers: { req: requestLog },
    errorHandler: invalidBody };
  app.post(`${base}/child-review`, routeOptions, handler);
  app.post(`${base}/children`, routeOptions, handler);
  app.get(`${base}/children/:requestId`, routeOptions, handler);
  app.post(`${base}/children/:requestId/retry`, routeOptions, handler);
  /** Check access before disclosing the status of a side conversation. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const reviewing = request.routeOptions.url?.endsWith('/child-review');
    try {
      const params = routeParameters.parse(request.params);
      const context = await requireMember(request, reply, config, options,
        { write: request.method === 'POST' });
      await requireGroup(context.options, params.conversationId);
      if (params.requestId && request.method === 'POST') {
        const retry = childRetryInputSchema.parse(request.body);
        const receipt = await retryChildRequest(context.options, context.memberId,
          params.conversationId, params.requestId, retry);
        reply.code(202);
        return reply.send(receipt);
      }
      if (params.requestId) {
        return reply.send(await status(context.options, context.memberId,
          params.conversationId, params.requestId));
      }
      const operation = reviewing ? review : start;
      const response = await operation(context.options, context.memberId, params.conversationId,
        request.body, config.cookieSecret);
      reply.code(reviewing ? 200 : 202);
      return reply.send(response);
    } catch (error) {
      if (error instanceof z.ZodError)
        return sendFailure(reply, 400, MemberAccessStatus.Refused);
      if (error instanceof Error)
        return failure(reply, error, reviewing === true);
      return sendFailure(reply, 503, MemberAccessStatus.Unavailable);
    }
  }
}

/** Send only a public refusal status, never the signed input or the reason a check failed. */
function sendFailure(reply: FastifyReply, code: number,
  status: MemberRefusal['status'] | typeof AppendStatus.Conflict | typeof staleReview)
{
  reply.code(code);
  return reply.send({ status });
}

/** Map known refusals to their public status without disclosing private details. */
function failure(reply: FastifyReply, error: Error, reviewing: boolean)
{
  if (error instanceof MemberRefusal)
    return sendFailure(reply, error.statusCode, error.status);
  if (error instanceof ChildRequestFailed)
    return sendFailure(reply, 409, AppendStatus.Conflict);
  if (error instanceof ChildRequestClosed) {
    if (reviewing)
      return sendFailure(reply, 403, MemberAccessStatus.Refused);
    return sendFailure(reply, 409, AppendStatus.Conflict);
  }
  if (error instanceof ChildRequestRefused || isChatRefused(error))
    return sendFailure(reply, 403, MemberAccessStatus.Refused);
  if (error instanceof ChildRequestChanged)
    return sendFailure(reply, 409, AppendStatus.Conflict);
  if (isAuthorityChanged(error))
    return sendFailure(reply, 409, staleReview);
  if (error instanceof ChatAccessApplying || error instanceof AuthorityApplying)
    return sendFailure(reply, 425, MemberAccessStatus.Applying);
  return sendFailure(reply, 503, MemberAccessStatus.Unavailable);
}
