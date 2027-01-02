/** @file Check the member before reading saved onboarding progress or accepting a command. */
import { z } from 'zod';
import type { FastifyInstance, FastifyReply, FastifyRequest, FastifyError } from 'fastify';
import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import type { AuthConfig } from '@opencrane/auth/config';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { onboardingKeyIdentity } from '@opencrane/projections-conversations-key-custody';
import { chatAccess } from '@opencrane/conversations-participation/access';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import {
  ParticipationApplying as ChatAccessApplying,
} from '@opencrane/conversations-participation/refusals';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { OnboardingRoute } from '@opencrane/protocol-agents-onboarding/routes';
import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import { onboardingDestination } from '@opencrane/agents-personal-onboarding-welcome/entry';
import { surveyCommand } from '@opencrane/agents-personal-onboarding-survey/commands';
import { SurveyConflict, SurveyUnknown } from '@opencrane/agents-personal-onboarding/refusals';
import {
  surveyHistory,
  savedCommand,
  decryptAnswers,
  decryptPersona,
  personaEvent,
  personaReceipt,
  surveyReceipt,
  canSkipSurvey,
} from '@opencrane/agents-personal-onboarding/history';
import {
  welcomeAssistantAssigned,
  welcomeCommand,
  welcomeReceipt,
  welcomeRequiredStep,
} from '@opencrane/agents-personal-onboarding-welcome/welcome';
import { welcomeScripts } from '@opencrane/agents-personal-onboarding-welcome/script';
import {
  welcomeArchiveCommand,
  WelcomeNotFound,
} from '@opencrane/agents-personal-onboarding-welcome/archive';
import {
  welcomeStartedDataSchema,
  welcomeAnswerRecordedDataSchema,
} from '@opencrane/events-agents-onboarding';
import { logCauseSchema } from '@opencrane/observability-sanitisation';
import { WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';
import { OnboardingState } from '@opencrane/protocol-agents-progress';
import {
  SurveyOperation,
  SurveySaveStatus,
  surveyStepCount,
} from '@opencrane/protocol-agents-survey/choices';
import { surveyCommandSchema } from '@opencrane/protocol-agents-survey/commands';
import { welcomeArchiveCommandSchema } from '@opencrane/protocol-agents-welcome';
import { welcomeCommandSchema } from '@opencrane/protocol-agents-welcome/commands';

import { requireMember } from '../members/guard.ts';
import type { OnboardingOptions } from './options.types.ts';

/** Bound both the HTTP request and the UTF-8 representation of a submitted answer. */
const commandLimitBytes = 16_384;

const parameters = z.strictObject({ commandId: idSchema });
const revisionParameters = z.strictObject({ revisionId: idSchema });
/** Keep recent receipts small when a survey has been edited many times. */
const recentReceiptLimit = 20;

/** Return this many revisions when the member opens the list without a page size. */
const defaultPageSize = 20;

/** Limit the number of revision summaries a member can request in one page. */
const maximumPageSize = 50;

const pageNumber = z.coerce.number();
const integer = pageNumber.int();
const minimumSize = integer.min(1);
const pageSize = minimumSize.max(maximumPageSize);
const positiveRevision = integer.positive();
const pageParameters = z.strictObject({
  limit: pageSize.optional(),
  before: positiveRevision.optional(),
});

/** Explain why this form could not be read or saved without returning any private details. */
const FormProblem = {
  /** The body or selected route does not describe an allowed command. */
  Invalid: 'invalid',
  /** The saved record has changed since the member last saw it. */
  Conflict: 'conflict',
  /** The requested revision or completed welcome is missing. */
  NotFound: 'not_found',
} as const;

type ProgressState = typeof OnboardingState[keyof typeof OnboardingState];
type WelcomeState = typeof WelcomeStatus[keyof typeof WelcomeStatus];
type AllowedAction = typeof SurveyOperation[keyof typeof SurveyOperation];
type AccessStatus = typeof MemberAccessStatus[keyof typeof MemberAccessStatus];
type FormStatus = typeof FormProblem[keyof typeof FormProblem] | AccessStatus |
  typeof SurveySaveStatus.Unconfirmed;

/** Keep all command refusals to the same status-only reply. */
function sendStatus(reply: FastifyReply, code: number, status: FormStatus)
{
  reply.code(code);
  const result = { status };
  return reply.send(result);
}

/** Expose the member’s saved progress, revisions, receipts and welcome commands. */
export function registerSurveyRoutes(app: FastifyInstance, config: AuthConfig, options?: OnboardingOptions)
{
  registerEntryRoute(app, config, options);
  app.get(OnboardingRoute.Progress, handler);
  app.get(OnboardingRoute.Receipt, handler);
  app.get(OnboardingRoute.Revisions, handler);
  app.get(OnboardingRoute.Revision, handler);
  app.get(OnboardingRoute.Welcome, handler);
  const writeRoute = { method: 'POST' as const, url: OnboardingRoute.Survey,
    bodyLimit: commandLimitBytes, errorHandler: bodyRefusal, handler };
  app.route(writeRoute);
  const persona = { ...writeRoute, url: OnboardingRoute.Persona };
  const welcome = { ...writeRoute, url: OnboardingRoute.Welcome };
  const archive = { ...writeRoute, url: OnboardingRoute.Archive };
  app.route(persona);
  app.route(welcome);
  app.route(archive);
  /** Check access before routing a write and again before returning private content. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    try {
      const checks = { write: request.method === 'POST' };
      const context = await requireMember(request, reply, config, options, checks);
      const configured = context.options;
      const memberId = context.memberId;
      if (checks.write) {
        return await writeOnboardingRoute(request, configured, memberId);
      }
      const history = await surveyHistory(configured, memberId);
      if (request.routeOptions.url === OnboardingRoute.Revision) {
        return await readRevision(request, reply, configured, memberId, history);
      }
      const assistantAssigned = await readWelcomeAssignment(request, configured,
        memberId, history);
      // Check membership again after slow content reads, before returning private text.
      const accessRequest = { memberId };
      await chatAccess(configured, accessRequest);
      if (request.routeOptions.url === OnboardingRoute.Welcome) {
        return readWelcome(configured, memberId, history, assistantAssigned);
      }
      const special = await readSpecial(request, configured, memberId, history);
      if (special !== undefined)
        return special;
      return readProgress(configured, memberId, history);
    } catch (error) {
      const cause = logCauseSchema.parse(error);
      return surveyRefusal(request, reply, cause);
    }
  }
}

/** Let Web restore the next step without loading private survey answers. */
function registerEntryRoute(app: FastifyInstance, config: AuthConfig, options?: OnboardingOptions)
{
  app.get(OnboardingRoute.Entry, entry);
  /** Return no destination when this installation does not offer onboarding. */
  async function entry(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    if (!options) {
      reply.code(204);
      return reply.send();
    }
    try {
      const access = { write: false };
      const context = await requireMember(request, reply, config, options, access);
      const next = await onboardingDestination(context.options, context.memberId);
      return { next };
    } catch (error) {
      const cause = logCauseSchema.parse(error);
      return surveyRefusal(request, reply, cause);
    }
  }
}

/** Check the original JSON after validation, before any transformation can change its length. */
function checkCommandSize(request: FastifyRequest): void
{
  const original = JSON.stringify(request.body);
  if (Buffer.byteLength(original) > commandLimitBytes)
    throw new z.ZodError([]);
}

/** Route only a checked member command. A valid change for a different form is still invalid. */
function writeOnboardingRoute(request: FastifyRequest, options: OnboardingOptions,
  memberId: string)
{
  const path = request.routeOptions.url;
  if (path === OnboardingRoute.Archive) {
    const archive = welcomeArchiveCommandSchema.parse(request.body);
    return welcomeArchiveCommand(options, memberId, archive);
  }
  if (path === OnboardingRoute.Welcome) {
    const welcome = welcomeCommandSchema.parse(request.body);
    checkCommandSize(request);
    return welcomeCommand(options, memberId, welcome);
  }

  const change = surveyCommandSchema.parse(request.body);
  const persona = change.operation === SurveyOperation.Revise ||
    change.operation === SurveyOperation.Approve;
  const expected = persona ? OnboardingRoute.Persona : OnboardingRoute.Survey;
  if (path !== expected)
    throw new z.ZodError([]);
  checkCommandSize(request);
  return surveyCommand(options, memberId, change);
}

type History = Awaited<ReturnType<typeof surveyHistory>>;
/** Return only current steps after the route has rechecked membership. */
function readProgress(options: OnboardingOptions, memberId: string, history: History)
{
  /** Keep the checked answer with its original save receipt. */
  function readStep(row: typeof history.steps[number])
  {
    const answers = decryptAnswers(options, memberId, row.event);
    return { ...surveyReceipt(row), answers };
  }
  const steps = history.steps.map(readStep);
  let state: ProgressState = OnboardingState.Survey;
  if (history.position === 0)
    state = OnboardingState.NotStarted;
  if (steps.length === surveyStepCount)
    state = OnboardingState.Review;
  if (history.welcome) {
    if (history.welcome.completion)
      state = OnboardingState.Completed;
    else
      state = history.welcome.answers.length ? OnboardingState.Pending : OnboardingState.Active;
  }
  let nextStep: number | null = steps.length + 1;
  if (steps.length === surveyStepCount)
    nextStep = null;
  const references = [...history.commands.values()];
  /** Leave the internal stream positions and generation out of the recent receipt list. */
  function receiptFor(reference: typeof references[number])
  {
    const { sequence: _sequence, previousPosition: _previous, generation: _generation,
      ...receipt } = reference;
    return receipt;
  }
  const recentReferences = references.slice(-recentReceiptLimit);
  const recentReceipts = recentReferences.map(receiptFor);
  const survey = { generation: history.generation, position: history.position, nextStep, steps };
  const allowedActions: AllowedAction[] = [SurveyOperation.SaveAnswer, SurveyOperation.Restart];
  if (canSkipSurvey(history)) {
    allowedActions.push(SurveyOperation.Skip);
  }
  if (history.currentRevision !== null) {
    allowedActions.push(SurveyOperation.Approve);
  }
  return { state, allowedActions, recentReceipts, survey,
    currentRevision: history.currentRevision, approval: history.approval };
}

/** Check the current assignment only when no saved welcome has fixed the choice. */
async function readWelcomeAssignment(request: FastifyRequest, options: OnboardingOptions,
  memberId: string, history: History): Promise<boolean | null>
{
  if (request.routeOptions.url !== OnboardingRoute.Welcome || history.welcome)
    return null;
  return welcomeAssistantAssigned(options, memberId);
}
/** Look up a saved change or a persona revision before serving the general progress view. */
async function readSpecial(request: FastifyRequest, options: OnboardingOptions,
  memberId: string, history: History)
{
  const path = request.routeOptions.url;
  if (path === OnboardingRoute.Receipt) {
    const { commandId } = parameters.parse(request.params);
    const saved = await savedCommand(options, memberId, commandId, history);
    if (!saved)
      return { status: SurveySaveStatus.Unconfirmed };
    if (saved.row.event.type === OnboardingEventType.PersonaRevised ||
        saved.row.event.type === OnboardingEventType.PersonaApproved) {
      return personaReceipt(saved.row);
    }
    if (saved.row.event.type === OnboardingEventType.WelcomeStarted ||
        saved.row.event.type === OnboardingEventType.WelcomeAnswerRecorded) {
      return welcomeReceipt(saved.row);
    }
    return surveyReceipt(saved.row);
  }
  if (path === OnboardingRoute.Revisions) {
    return listRevisions(request, history);
  }
  return undefined;
}
/** Return the saved question, answer and completion for this member. */
function readWelcome(options: OnboardingOptions, memberId: string, history: History,
  assistantAssigned: boolean | null)
{
  const welcome = history.welcome;
  if (!welcome) {
    if (assistantAssigned === null)
      throw new Error('Missing assistant assignment');
    const requiredStep = welcomeRequiredStep(history, assistantAssigned);
    return { status: WelcomeStatus.NotStarted, nextStep: null, answered: 0,
      assistantAssigned, requiredStep };
  }
  const start = welcomeStartedDataSchema.parse(welcome.start.event.data);
  const question = welcomeScripts[start.scriptVersion][start.variant];
  const answer = welcome.answers[0];
  let savedAnswer: string | null = null;
  if (answer) {
    const data = welcomeAnswerRecordedDataSchema.parse(answer.event.data);
    savedAnswer = options.keys.decrypt(options.silo, onboardingKeyIdentity(memberId),
      { ciphertext: data.encrypted, keyId: data.keyRef });
  }
  let status: WelcomeState = answer ? WelcomeStatus.Pending : WelcomeStatus.Active;
  if (welcome.completion)
    status = WelcomeStatus.Completed;
  const nextStep = answer ? null : question.stepId;
  return { status, welcomeId: welcome.start.event.id, scriptVersion: start.scriptVersion,
    variant: start.variant, revision: start.revision, revisionId: start.revisionId,
    assistantId: start.assistantId, assignmentStatus: start.assignmentStatus,
    startedAt: welcome.start.event.time,
    completedAt: welcome.completion?.event.time ?? null,
    position: history.position, answered: welcome.answers.length, nextStep,
    question: answer ? null : question.question, answer: savedAnswer };
}
/** Page through the member’s drafts without opening any private text. */
function listRevisions(request: FastifyRequest, history: History)
{
  const { limit = defaultPageSize, before } = pageParameters.parse(request.query);
  /** Omit revisions already returned on a newer page. */
  function isBefore(reference: typeof history.revisions[number])
  {
    return before === undefined || reference.revision < before;
  }
  const selected = history.revisions.filter(isBefore);
  const page = selected.slice(-limit);
  page.reverse();
  /** Show which revision is current and when it was approved. */
  function metadata(reference: typeof page[number])
  {
    return { revision: reference.revision, revisionId: reference.eventId,
      position: reference.sequence, generation: reference.generation,
      time: reference.time, current: reference.revision === history.currentRevision,
      approved: reference.revision === history.approval?.revision,
      approvedTime: reference.revision === history.approval?.revision ?
        history.approval.time : null };
  }
  const revisions = page.map(metadata);
  const last = page.at(-1);
  let nextBefore: number | null = null;
  if (last && selected.length > page.length)
    nextBefore = last.revision;
  return { revisions, nextBefore, currentRevision: history.currentRevision,
    approval: history.approval };
}
/** Check access after loading the selected record and before opening its text. */
async function readRevision(request: FastifyRequest, reply: FastifyReply,
  options: OnboardingOptions, memberId: string, history: History)
{
  const { revisionId } = revisionParameters.parse(request.params);
  /** Support an event identifier or the original numeric revision. */
  function matchesId(reference: typeof history.revisions[number])
  {
    return reference.eventId === revisionId || String(reference.revision) === revisionId;
  }
  const reference = history.revisions.find(matchesId);
  const row = reference ? await personaEvent(options, memberId, reference) : undefined;
  // Check membership after the selected record loads, before opening its private text.
  const accessRequest = { memberId };
  await chatAccess(options, accessRequest);
  if (!reference || !row)
    return sendStatus(reply, 404, FormProblem.NotFound);
  const replacement = decryptPersona(options, memberId, row.event);
  return { ...personaReceipt(row), generation: reference.generation,
    current: reference.revision === history.currentRevision,
    approved: reference.revision === history.approval?.revision,
    approvedTime: reference.revision === history.approval?.revision ?
      history.approval.time : null, replacement };
}

/** Translate an access or save failure into a safe response for the member. */
function surveyRefusal(request: FastifyRequest, reply: FastifyReply,
  error: z.output<typeof logCauseSchema>)
{
  if (error instanceof MemberRefusal) {
    if (error.statusCode === 503) {
      request.log.error({ err: error }, 'Could not check onboarding access');
    }
    return sendStatus(reply, error.statusCode, error.status);
  }
  if (error instanceof z.ZodError)
    return sendStatus(reply, 422, FormProblem.Invalid);
  if (error instanceof Error && (error instanceof SurveyConflict || isAuthorityChanged(error))) {
    return sendStatus(reply, 409, FormProblem.Conflict);
  }
  if (error instanceof WelcomeNotFound) {
    return sendStatus(reply, 404, FormProblem.NotFound);
  }
  if (error instanceof Error && isChatRefused(error))
    return sendStatus(reply, 403, MemberAccessStatus.Refused);
  if (error instanceof ChatAccessApplying || error instanceof AuthorityApplying) {
    return sendStatus(reply, 425, MemberAccessStatus.Applying);
  }
  request.log.error({ err: error }, 'Could not read or save onboarding');
  if (error instanceof SurveyUnknown)
    return sendStatus(reply, 503, SurveySaveStatus.Unconfirmed);
  return sendStatus(reply, 503, MemberAccessStatus.Unavailable);
}

/** Reject invalid or oversized input without echoing the submitted text. */
function bodyRefusal(error: FastifyError, _request: FastifyRequest, reply: FastifyReply)
{
  reply.header('cache-control', 'no-store');
  if (error.statusCode === 400 || error.statusCode === 413) {
    return sendStatus(reply, 422, FormProblem.Invalid);
  }
  return sendStatus(reply, 503, MemberAccessStatus.Unavailable);
}
