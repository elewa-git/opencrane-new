import type { AuthConfig, SessionData } from '@opencrane/auth';
import { AuthorisationUnavailable } from '@opencrane/authz';
import { isEventStoreUnavailable } from '@opencrane/event-store';
import { accountResponseSchema, type AccountResponse } from '@opencrane/protocol';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ChatOptions } from '../chat/access.ts';
import { savedMemberGroups } from '../chat/groups.ts';
import { MemberRefusal, requireMember } from '../members/guard.ts';
import { surveyHistory } from './history.ts';
import { assistantAssignment, welcomeRequiredStep } from './welcome.ts';

const noQuery = z.strictObject({});
type History = Awaited<ReturnType<typeof surveyHistory>>;

/** Return only the signed-in member's account facts and available continuation. */
export function registerAccountRoute(app: FastifyInstance, config: AuthConfig,
  options?: ChatOptions) {
  app.get('/api/account', account);

  /** Check the current session and membership before reading account details. */
  async function account(request: FastifyRequest, reply: FastifyReply) {
    try {
      const context = await requireMember(request, reply, config, options, { write: false });
      if (!noQuery.safeParse(request.query).success) {
        return reply.code(422).send({ status: 'invalid' });
      }
      return await readAccount(context.options, context.memberId, context.session, config);
    } catch (error) {
      return accountRefusal(request, reply, error);
    }
  }
}

/** Assemble sign-in details and saved facts without opening private survey answers. */
async function readAccount(options: ChatOptions, memberId: string, session: SessionData,
  config: AuthConfig): Promise<AccountResponse> {
  const identity = { issuer: config.issuerUrl, sub: session.sub };
  const assignment = await assistantAssignment(options, memberId, identity);
  const provider = config.providerLabel ?? 'Single sign-on';
  const groupRead = savedMemberGroups(options, memberId);
  const historyRead = surveyHistory(options, memberId);
  const [groups, history] = await Promise.all([groupRead, historyRead]);
  const name = session.name?.trim() || null;
  const email = session.emailVerified === true ? session.email?.trim() || null : null;
  const next = accountContinuation(history, assignment.status === 'assigned');
  return accountResponseSchema.parse({
    name, email, provider, role: assignment.role, groups, assistant: assignment.status, next,
  });
}

/** Link to a reviewable persona or let the member choose to finish their survey. */
function accountContinuation(history: History, assigned: boolean): AccountResponse['next'] {
  if (assigned && history.currentRevision !== null) return 'persona';
  if (history.welcome) return null;
  const step = welcomeRequiredStep(history, assigned);
  return step === 'survey' ? step : null;
}

/** Reply with stable refusal codes and keep dependency failures in the request log. */
function accountRefusal(request: FastifyRequest, reply: FastifyReply, error: unknown) {
  if (error instanceof MemberRefusal && error.statusCode !== 503) {
    return reply.code(error.statusCode).send({ status: error.status });
  }
  const reason = accountReadFailure(error);
  request.log.error({ reason }, 'Could not read account facts');
  return reply.code(503).send({ status: 'unavailable' });
}

/** Classify dependency failures without logging saved data or provider error messages. */
function accountReadFailure(error: unknown) {
  const cause = error instanceof MemberRefusal ? error.cause ?? error : error;
  if (cause instanceof AuthorisationUnavailable) return 'iam_unavailable';
  if (isEventStoreUnavailable(cause)) return 'event_store_unavailable';
  if (cause instanceof z.ZodError) return 'invalid_saved_data';
  if (error instanceof MemberRefusal) return 'membership_unavailable';
  return 'account_read_failed';
}
