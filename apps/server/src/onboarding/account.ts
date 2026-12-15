import type { AuthConfig, SessionData } from '@opencrane/auth';
import { AuthorityApplying } from '@opencrane/models';
import { accountResponseSchema, type AccountResponse } from '@opencrane/protocol';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ChatOptions } from '../chat/access.ts';
import { savedMemberGroups } from '../chat/groups.ts';
import { MemberRefusal, requireMember } from '../members/guard.ts';
import { memberReadFailure } from '../members/read-failure.ts';
import { SurveyConflict, SurveyUnknown } from './commands.ts';
import { surveyHistory } from './history.ts';
import type { OnboardingOptions } from './options.ts';
import { assistantAssignment, welcomeRequiredStep } from './welcome.ts';

const noQuery = z.strictObject({});
const readCheck = { write: false };
type History = Awaited<ReturnType<typeof surveyHistory>>;
type Groups = Awaited<ReturnType<typeof savedMemberGroups>>;

/** Return only the signed-in member's account facts and available continuation. */
export function registerAccountRoute(app: FastifyInstance, config: AuthConfig,
  chat?: ChatOptions, onboarding?: OnboardingOptions) {
  const options = onboarding ?? chat;
  app.get('/api/account', account);

  /** Confirm the same session and membership before sharing account data. */
  async function account(request: FastifyRequest, reply: FastifyReply) {
    try {
      const context = await requireMember(request, reply, config, options, readCheck);
      if (!noQuery.safeParse(request.query).success) {
        return reply.code(422).send({ status: 'invalid' });
      }
      const accountRead = readAccount(context.options, context.memberId, context.session,
        config, onboarding !== undefined);
      const [result] = await Promise.allSettled([accountRead]);
      // A lost session or membership takes precedence over a content failure.
      const current = await requireMember(request, reply, config, options, readCheck);
      if (current.memberId !== context.memberId || current.session.sub !== context.session.sub) {
        throw new MemberRefusal(403, 'refused');
      }
      return settledValue(result);
    } catch (error) {
      return accountRefusal(request, reply, error);
    }
  }
}

/** Finish slow content reads before taking the current assignment and role. */
async function readAccount(options: ChatOptions, memberId: string, session: SessionData,
  config: AuthConfig, canContinue: boolean): Promise<AccountResponse> {
  const groupRead = savedMemberGroups(options, memberId);
  const historyRead = canContinue ? surveyHistory(options, memberId) : undefined;
  const [groups, history] = await Promise.all([groupRead, historyRead]);
  const content = { groups, history };
  const identity = { issuer: config.issuerUrl, sub: session.sub };
  const assignment = await assistantAssignment(options, memberId, identity);
  const provider = config.providerLabel ?? 'Single sign-on';
  return accountFacts(session, provider, assignment, content);
}

/** Keep dependency failures available for classification after the membership check. */
function settledValue<Value>(result: PromiseSettledResult<Value>): Value {
  if (result.status === 'fulfilled') return result.value;
  const cause: unknown = result.reason;
  if (cause instanceof Error) throw cause;
  throw new Error('Account content unavailable', { cause });
}

interface AccountContent {
  groups: Groups;
  history: History | undefined;
}

/** Assemble verified sign-in details and saved facts without opening private answers. */
function accountFacts(session: SessionData, provider: string,
  assignment: Awaited<ReturnType<typeof assistantAssignment>>,
  { groups, history }: AccountContent): AccountResponse {
  const name = session.name?.trim() || null;
  const email = session.emailVerified === true ? session.email?.trim() || null : null;
  const next = accountContinuation(history, assignment.status === 'assigned');
  return accountResponseSchema.parse({
    name, email, provider, role: assignment.role, groups, assistant: assignment.status, next,
  });
}

/** Offer persona review when the survey is ready and otherwise link to unfinished setup. */
function accountContinuation(history: History | undefined, assigned: boolean):
  AccountResponse['next'] {
  if (!history) return null;
  const surveyIncomplete = welcomeRequiredStep(history, false) === 'survey';
  if (assigned && (history.currentRevision !== null || !surveyIncomplete)) return 'persona';
  if (surveyIncomplete && !history.welcome) return 'survey';
  return null;
}

/** Reply with stable refusal codes and keep dependency failures in the request log. */
function accountRefusal(request: FastifyRequest, reply: FastifyReply, error: unknown) {
  if (error instanceof MemberRefusal && error.statusCode !== 503) {
    return reply.code(error.statusCode).send({ status: error.status });
  }
  if (error instanceof AuthorityApplying) {
    return reply.code(425).send({ status: 'access_applying' });
  }
  const reason = accountReadFailure(error);
  request.log.error({ reason }, 'Could not read account facts');
  return reply.code(503).send({ status: 'unavailable' });
}

/** Classify assignment and dependency failures without logging their messages. */
function accountReadFailure(error: unknown) {
  const cause = error instanceof MemberRefusal ? error.cause ?? error : error;
  if (cause instanceof SurveyConflict || cause instanceof SurveyUnknown) {
    return 'assignment_unavailable';
  }
  const reason = memberReadFailure(cause);
  if (reason === 'unexpected_error' && error instanceof MemberRefusal) {
    return 'membership_unavailable';
  }
  return reason;
}
