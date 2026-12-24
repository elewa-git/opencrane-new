import type { AuthConfig, SessionData } from '@opencrane/auth';
import { AuthorityApplying } from '@opencrane/people';
import { accountResponseSchema } from '@opencrane/protocol-people-members';
import type { AccountResponse } from '@opencrane/protocol-people-members/types';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ChatOptions } from '../chat/options.ts';
import { savedMemberGroups } from '@opencrane/conversations';
import type { MemberAccount } from '@opencrane/people';
import { memberCandidate } from '@opencrane/conversations/member-session';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember } from '../members/guard.ts';
import { memberReadFailure } from '../members/directory/read-failure.ts';
import { sessionFor } from '@opencrane/auth/request-session';
import {
  SurveyConflict,
  SurveyUnknown,
} from '@opencrane/agents-personal-onboarding/survey/commands';
import { surveyHistory } from '@opencrane/agents-personal-onboarding/survey/history';
import type { OnboardingOptions } from './options.ts';
import {
  assistantAssignment,
  welcomeRequiredStep,
} from '@opencrane/agents-personal-onboarding/welcome/welcome';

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
    reply.header('cache-control', 'no-store');
    try {
      if (!noQuery.safeParse(request.query).success) {
        await requireMember(request, reply, config, options, readCheck);
        return reply.code(422).send({ status: 'invalid' });
      }
      const session = sessionFor(request, config, new Date());
      const candidate = await memberCandidate(session, config, options);
      const identity = { issuer: config.issuerUrl, sub: candidate.session.sub };
      const accountRead = readAccountContent(candidate.options, candidate.memberId, identity,
        onboarding !== undefined);
      const [result] = await Promise.allSettled([accountRead]);
      // Check access after content loads, even if one of the content reads failed.
      const current = await requireMember(request, reply, config, options, readCheck);
      if (current.memberId !== candidate.memberId || current.session.sub !== identity.sub) {
        throw new MemberRefusal(403, 'refused');
      }
      if (current.session.exp * 1000 <= Date.now()) throw new MemberRefusal(401, 'refused');
      const { assignment, content } = settledValue(result);
      const provider = config.providerLabel ?? 'Single sign-on';
      return accountFacts(current.session, provider, assignment, content);
    } catch (error) {
      return accountRefusal(request, reply, error);
    }
  }
}

/** Finish slow content reads before taking the current assignment and role. */
async function readAccountContent(options: ChatOptions, memberId: string,
  identity: MemberAccount, canContinue: boolean) {
  const groupRead = savedMemberGroups(options, memberId);
  const historyRead = canContinue ? surveyHistory(options, memberId) : undefined;
  const [groups, history] = await Promise.all([groupRead, historyRead]);
  const assignment = await assistantAssignment(options, memberId, identity);
  return { assignment, content: { groups, history } };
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
  const failure = cause instanceof Error ? cause : undefined;
  const reason = memberReadFailure(failure);
  if (reason === 'unexpected_error' && error instanceof MemberRefusal) {
    return 'membership_unavailable';
  }
  return reason;
}
