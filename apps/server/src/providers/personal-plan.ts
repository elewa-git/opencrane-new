import { isOrganisationSession, readSessionCookie, type AuthConfig } from '@opencrane/auth';
import { messagePostedDataSchema } from '@opencrane/events';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { modelForTask, type ChatGptPlanCommand } from '@opencrane/models';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people';
import { AuthorityApplying } from '@opencrane/people';
import { chatGptAccountSchema, chatGptCommandSchema, chatGptResultSchema, chatGptUsageSchema,
  currentChatGptUsage, chatGptPlanOfferIdSchema, chatGptPlanRefusalSchema,
  type ChatGptCommand, type ChatGptResult } from '@opencrane/protocol';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { MemberRefusal, sameOrigin } from '../members/guard.ts';
import type { ProviderOptions } from './routes.ts';
import type { PersonalPlanClientOptions } from './verification-options.types.ts';

const path = '/api/me/chatgpt';
export const chatGptCallbackPath = path + '/callback';
const change = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('start'), returnTo: z.enum(['account', 'spending']) }),
  z.strictObject({ action: z.literal('disconnect') }),
]);
const opaque = z.string().regex(/^[\x21-\x7e]+$/u);
const callback = { state: opaque.max(512), iss: z.literal('https://auth.openai.com').optional() };
const query = z.union([
  z.strictObject({ ...callback, code: opaque.max(4096), scope: z.string().max(2048).optional() }),
  z.strictObject({ ...callback, error: opaque.max(256),
    error_description: z.string().max(2048).optional(), error_uri: z.url().max(2048).optional() }),
]);

/** Bind each personal plan action to its browser session without forwarding the cookie. */
function commandFor(request: FastifyRequest, origin: string, cookie: string) {
  const context = { sessionDigest: sha256HexOfJson(cookie), origin };
  if (request.routeOptions.url === chatGptCallbackPath) {
    const result = query.parse(request.query);
    const response = 'code' in result ? { code: result.code } : { denied: result.error === 'access_denied' };
    return chatGptCommandSchema.parse({ ...context, action: 'callback', state: result.state, ...response });
  }
  z.strictObject({}).parse(request.query);
  const action = request.method === 'POST' ? change.parse(request.body) : { action: 'status' };
  return chatGptCommandSchema.parse({ ...context, ...action });
}

type Member = { silo: string; memberId: string };
const confirmation = z.strictObject({
  chatGptPlanRef: messagePostedDataSchema.shape.chatGptPlanRef.unwrap(),
});

/** Sign the exact command for the authenticated member, without sending a browser cookie. */
async function postCommand(service: PersonalPlanClientOptions['verification'], member: Member,
  command: ChatGptCommand | ChatGptPlanCommand): Promise<unknown> {
  if (!service?.tokens.chatGptLink) {
    return { status: 'unavailable' };
  }
  const { silo, memberId } = member;
  const capability = { silo, memberId, commandDigest: sha256HexOfJson(command) };
  const token = await service.tokens.chatGptLink(capability);
  const headers = { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' };
  const response = await fetch(service.decisionUrl + '/personal-plan', {
    method: 'POST', headers, body: JSON.stringify(command), redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 403) throw new MemberAccessRefused();
    throw new MemberRefusal(503, 'unavailable');
  }
  return response.json();
}

const account = chatGptAccountSchema.extend({
  offerId: chatGptPlanOfferIdSchema, tested: z.boolean(), refusal: chatGptPlanRefusalSchema.optional(),
  usage: z.unknown().optional(),
});
const availability = z.strictObject({ plan: account.nullable() });

/** Ask Models whether the current account needs a test or has already completed one. */
export async function availableChatGptPlan(service: PersonalPlanClientOptions['verification'], member: Member) {
  if (!service?.tokens.chatGptLink) return null;
  const command: ChatGptPlanCommand = { action: 'availability', model: modelForTask('chat_turn') };
  const result = await postCommand(service, member, command);
  const plan = availability.parse(result).plan;
  if (!plan) return null;
  const { usage: raw, ...offer } = plan;
  const parsed = chatGptUsageSchema.safeParse(raw);
  const usage = currentChatGptUsage(parsed.data, Math.floor(Date.now() / 1000));
  const personalOffer = { ...offer, personalModel: command.model };
  return usage ? { ...personalOffer, usage } : personalOffer;
}

/** Refuse the send before saving anything if Models cannot confirm the chosen plan. */
export class PersonalPlanFailure extends Error {
  readonly reason: 'personal_plan_refused' | 'personal_plan_unavailable';

  /** Keep the cause private and distinguish lost access from a temporary failure. */
  constructor(cause: unknown) {
    super('Personal plan confirmation failed', { cause });
    this.reason = cause instanceof MemberAccessRefused
      ? 'personal_plan_refused' : 'personal_plan_unavailable';
  }
}

/** Request a reference for this one message. An account status cannot authorise a send. */
export async function confirmChatGptPlan(service: PersonalPlanClientOptions['verification'], member: Member,
  message: { conversationId: string; id: string }, offerId: string) {
  const command: ChatGptPlanCommand = { action: 'confirm', conversationId: message.conversationId,
    turnId: message.id, model: modelForTask('chat_turn'), offerId };
  try {
    const result = await postCommand(service, member, command);
    return confirmation.parse(result).chatGptPlanRef;
  } catch (cause) {
    throw new PersonalPlanFailure(cause);
  }
}

/** Accept a redirect only when starting sign-in. */
async function sendCommand(options: PersonalPlanClientOptions, memberId: string,
  command: ChatGptCommand): Promise<ChatGptResult> {
  const member = { silo: options.silo, memberId };
  const response = await postCommand(options.verification, member, command);
  const result = chatGptResultSchema.safeParse(response);
  if (!result.success || (result.data.status === 'redirect' && command.action !== 'start')) {
    throw new MemberRefusal(503, 'unavailable');
  }
  return result.data;
}

/** Confirm organisation membership and check the origin of writes before issuing a pass. */
async function execute(request: FastifyRequest, config: AuthConfig,
  options?: ProviderOptions): Promise<ChatGptResult> {
  const credentials = readSessionCookie(config, request.headers.cookie);
  if (!credentials) throw new MemberRefusal(401, 'refused');
  if (!config.expectedOrgId) return { status: 'unavailable' };
  if (!isOrganisationSession(config, credentials.session) ||
    (request.method === 'POST' && !sameOrigin(request, config))) {
    throw new MemberAccessRefused();
  }
  const command = commandFor(request, new URL(config.redirectUri).origin, credentials.cookie);
  if (!options) return { status: 'unavailable' };
  if (!options.silo || options.silo !== options.binding.silo) throw new MemberAccessRefused();
  const memberId = await options.feed.memberId(options.silo, config.issuerUrl, credentials.session.sub);
  if (!memberId) throw new MemberAccessRefused();
  await readActiveMember(options.store, options.binding, memberId);
  return sendCommand(options, memberId, command);
}

/** Use the page saved during consent and a known outcome to build a local return URL. */
function destination(result: ChatGptResult) {
  if (result.status === 'redirect') return '/account?chatgpt=failed';
  const page = result.returnTo === 'spending' ? '/org/spending' : '/account';
  const allowed = ['connected', 'cancelled', 'needs_consent', 'failed'];
  return page + '?chatgpt=' + (allowed.includes(result.status) ? result.status : 'failed');
}

/** Keep callback details out of browser caches and onward referrer headers. */
function privateResponse(_request: FastifyRequest, reply: FastifyReply, _payload: unknown, done: () => void) {
  reply.header('cache-control', 'no-store');
  reply.header('referrer-policy', 'no-referrer');
  done();
}

/** Separate member actions from the callback that may carry a private sign-in code. */
export function registerPersonalPlan(app: FastifyInstance, config: AuthConfig, options?: ProviderOptions) {
  app.get(path, { onSend: privateResponse }, handle);
  app.post(path, { onSend: privateResponse, bodyLimit: 1024, errorHandler: invalidBody }, handle);
  app.get(chatGptCallbackPath, { onSend: privateResponse, exposeHeadRoute: false,
    logLevel: 'silent' }, finish);

  /** Limit the browser response to the sign-in URL or safe account status fields. */
  async function handle(request: FastifyRequest, reply: FastifyReply) {
    try {
      const result = await execute(request, config, options);
      if (result.status === 'redirect') return reply.send(result);
      const linked = { status: result.status, ...(result.email ? { email: result.email } : {}) };
      if (request.method !== 'GET' || result.status !== 'connected') return reply.send(linked);
      const usage = currentChatGptUsage(result.usage, Math.floor(Date.now() / 1000));
      return reply.send({ ...linked, usage });
    } catch (error) {
      if (error instanceof MemberRefusal) return reply.code(error.statusCode).send({ status: error.status });
      if (error instanceof MemberAccessRefused) return reply.code(403).send({ status: 'refused' });
      if (error instanceof AuthorityApplying) return reply.code(425).send({ status: 'access_applying' });
      if (error instanceof z.ZodError) return reply.code(400).send({ status: 'refused' });
      return reply.code(503).send({ status: 'unavailable' });
    }
  }

  /** Leave the callback URL immediately and return the browser to a local result page. */
  async function finish(request: FastifyRequest, reply: FastifyReply) {
    try {
      const result = await execute(request, config, options);
      return reply.redirect(destination(result), 303);
    } catch {
      return reply.redirect('/account?chatgpt=failed', 303);
    }
  }

  /** Reject oversized or malformed requests without echoing private input. */
  function invalidBody(error: Error & { statusCode?: number }, _request: FastifyRequest,
    reply: FastifyReply) {
    void reply.code(error.statusCode === 413 ? 413 : 400).send({ status: 'refused' });
  }
}
