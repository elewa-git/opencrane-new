/** @file Show the signed-in member's account details and where to resume onboarding. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  SurveyConflict, SurveyUnknown,
} from '@opencrane/agents-personal-onboarding/refusals';
import { surveyHistory } from '@opencrane/agents-personal-onboarding/history';
import {
  assistantAssignment, welcomeRequiredStep,
} from '@opencrane/agents-personal-onboarding-welcome/welcome';
import type { AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { savedMemberGroups } from '@opencrane/conversations-groups';
import { memberCandidate } from '@opencrane/conversations-participation/member-session';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import type { MemberAccount } from '@opencrane/people-invitations/account-membership';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import {
  accountResponseSchema, memberAccessApplyingSchema, MemberChangeResult,
} from '@opencrane/protocol-people-members';
import type { AccountResponse } from '@opencrane/protocol-people-members/types';

import type { ChatOptions } from '../chat/options.ts';
import { MemberReadFailure, memberReadFailure } from '../members/directory/read-failure.ts';
import { requireMember } from '../members/guard.ts';
import { memberUnavailable } from '../members/shared/member-http.ts';
import type { OnboardingOptions } from './options.types.ts';

const defaultProviderLabel = 'Single sign-on';
const invalidQuery = 'invalid';
const millisecondsPerSecond = 1_000;
const accountPage = accountResponseSchema.shape.next.unwrap();
const assistant = accountResponseSchema.shape.assistant.enum;
const noQuery = z.strictObject({});
const readCheck = { write: false };
type History = Awaited<ReturnType<typeof surveyHistory>>;
type Groups = Awaited<ReturnType<typeof savedMemberGroups>>;

/** Return only the signed-in member's account facts and available continuation. */
export function registerAccountRoute(app: FastifyInstance, config: AuthConfig,
  chat?: ChatOptions, onboarding?: OnboardingOptions)
{
  const options = onboarding ?? chat;
  app.get('/api/account', account);

  /** Confirm the same session and membership before sharing account data. */
  async function account(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    try {
      const query = noQuery.safeParse(request.query);
      if (!query.success) {
        await requireMember(request, reply, config, options, readCheck);
        const response = { status: invalidQuery };
        reply.code(422);
        return reply.send(response);
      }
      const session = sessionFor(request, config, new Date());
      const candidate = await memberCandidate(session, config, options);
      const identity = { issuer: config.issuerUrl, sub: candidate.session.sub };
      const accountRead = readAccountContent(candidate.options, candidate.memberId, identity,
        onboarding !== undefined);
      const result = await settleAccountContent(accountRead);
      // Check access after content loads, even if one of the content reads failed.
      const current = await requireMember(request, reply, config, options, readCheck);
      if (current.memberId !== candidate.memberId || current.session.sub !== identity.sub) {
        throw new MemberRefusal(403, MemberChangeResult.Refused);
      }
      if (current.session.exp * millisecondsPerSecond <= Date.now())
        throw new MemberRefusal(401, MemberChangeResult.Refused);
      if (result instanceof Error)
        throw result;
      const { assignment, content } = result;
      const provider = config.providerLabel ?? defaultProviderLabel;
      return accountFacts(current.session, provider, assignment, content);
    } catch (error) {
      const failure = error instanceof Error ? error : undefined;
      return accountRefusal(request, reply, failure);
    }
  }
}

/** Finish slow content reads before taking the current assignment and role. */
async function readAccountContent(options: ChatOptions, memberId: string,
  identity: MemberAccount, canContinue: boolean)
{
  const groupRead = savedMemberGroups(options, memberId);
  const historyRead = canContinue ? surveyHistory(options, memberId) : undefined;
  const [groups, history] = await Promise.all([groupRead, historyRead]);
  const assignment = await assistantAssignment(options, memberId, identity);
  return { assignment, content: { groups, history } };
}

/** Defer content failures until the server has checked the current membership. */
async function settleAccountContent(read: ReturnType<typeof readAccountContent>)
{
  try {
    return await read;
  } catch (cause) {
    if (cause instanceof Error)
      return cause;
    return new Error('Account content unavailable', { cause });
  }
}

interface AccountContent
{
  groups: Groups;
  history: History | undefined;
}

/** Assemble verified sign-in details and saved facts without opening private answers. */
function accountFacts(session: SessionData, provider: string,
  assignment: Awaited<ReturnType<typeof assistantAssignment>>,
  { groups, history }: AccountContent): AccountResponse
{
  const name = session.name?.trim() || null;
  const email = session.emailVerified === true ? session.email?.trim() || null : null;
  const next = accountContinuation(history, assignment.status === assistant.assigned);
  const response = {
    name, email, provider, role: assignment.role, groups, assistant: assignment.status, next,
  };
  return accountResponseSchema.parse(response);
}

/** Offer persona review when the survey is ready and otherwise link to unfinished setup. */
function accountContinuation(history: History | undefined, assigned: boolean):
  AccountResponse['next']
{
  if (!history)
    return null;
  const surveyIncomplete = welcomeRequiredStep(history, false) === accountPage.enum.survey;
  if (assigned && (history.currentRevision !== null || !surveyIncomplete))
    return accountPage.enum.persona;
  if (surveyIncomplete && !history.welcome)
    return accountPage.enum.survey;
  return null;
}

/** Reply with stable refusal codes and keep dependency failures in the request log. */
function accountRefusal(request: FastifyRequest, reply: FastifyReply, error: Error | undefined)
{
  if (error instanceof MemberRefusal && error.statusCode !== 503) {
    const response = { status: error.status };
    reply.code(error.statusCode);
    return reply.send(response);
  }
  if (error instanceof AuthorityApplying) {
    const response = { status: memberAccessApplyingSchema.shape.status.value };
    reply.code(425);
    return reply.send(response);
  }
  const reason = accountReadFailure(error);
  const diagnostic = { reason };
  request.log.error(diagnostic, 'Could not read account facts');
  return memberUnavailable(reply);
}

/** Classify assignment and dependency failures without logging their messages. */
function accountReadFailure(error: Error | undefined)
{
  let cause = error;
  if (error instanceof MemberRefusal && error.cause !== null && error.cause !== undefined)
    cause = error.cause instanceof Error ? error.cause : undefined;
  if (cause instanceof SurveyConflict || cause instanceof SurveyUnknown) {
    return 'assignment_unavailable';
  }
  const reason = memberReadFailure(cause);
  if (reason === MemberReadFailure.Unexpected && error instanceof MemberRefusal) {
    return 'membership_unavailable';
  }
  return reason;
}
