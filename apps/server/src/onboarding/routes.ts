/** @file Check the member before reading saved onboarding progress or accepting a command. */
import { z } from 'zod';
import type { FastifyInstance, FastifyReply, FastifyRequest, FastifyError } from 'fastify';
import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import type { AuthConfig } from '@opencrane/auth/config';
import { AuthorityApplying } from '@opencrane/people/paying-group';
import { isAuthorityChanged } from '@opencrane/authz/checks/authority';
import { onboardingKeyIdentity } from '@opencrane/projections/keys';
import { chatAccess, isChatRefused } from '@opencrane/conversations/access';
import { ParticipationApplying as ChatAccessApplying }
  from '@opencrane/conversations/participation';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { OnboardingRoute } from '@opencrane/protocol-agents-onboarding/routes';
import { MemberRefusal } from '@opencrane/people/member-refusal';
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
import { logCauseSchema } from '@opencrane/observability/sanitize';
import { SurveyOperation } from '@opencrane/protocol-agents-survey/choices';
import { surveyCommandSchema } from '@opencrane/protocol-agents-survey/commands';
import { welcomeArchiveCommandSchema } from '@opencrane/protocol-agents-welcome';
import { welcomeCommandSchema } from '@opencrane/protocol-agents-welcome/commands';

import { requireMember } from '../members/guard.ts';
import type { OnboardingOptions } from './options.ts';

/** Bound both the HTTP request and the UTF-8 representation of a submitted answer. */
const commandLimitBytes = 16_384;

const parameters = z.strictObject({ commandId: idSchema });
const revisionParameters = z.strictObject({ revisionId: idSchema });
const pageParameters = z.strictObject({ limit: z.coerce.number().int().min(1).max(50).optional(),
  before: z.coerce.number().int().positive().optional() });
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
  app.route({ ...writeRoute, url: OnboardingRoute.Persona });
  app.route({ ...writeRoute, url: OnboardingRoute.Welcome });
  app.route({ ...writeRoute, url: OnboardingRoute.Archive });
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
      return reply.code(204).send();
    }
    try {
      const context = await requireMember(request, reply, config, options, { write: false });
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
  let state = 'survey';
  if (history.position === 0)
    state = 'not_started';
  if (steps.length === 4)
    state = 'review';
  if (history.welcome) {
    if (history.welcome.completion)
      state = 'completed';
    else
      state = history.welcome.answers.length ? 'completion_pending' : 'welcome_active';
  }
  let nextStep: number | null = steps.length + 1;
  if (steps.length === 4)
    nextStep = null;
  const references = [...history.commands.values()];
  /** Leave the internal stream positions and generation out of the recent receipt list. */
  function receiptFor(reference: typeof references[number])
  {
    const { sequence: _sequence, previousPosition: _previous, generation: _generation,
      ...receipt } = reference;
    return receipt;
  }
  const recentReferences = references.slice(-20);
  const recentReceipts = recentReferences.map(receiptFor);
  const survey = { generation: history.generation, position: history.position, nextStep, steps };
  const allowedActions = ['save_step', 'restart'];
  if (canSkipSurvey(history)) {
    allowedActions.push('skip');
  }
  if (history.currentRevision !== null) {
    allowedActions.push('approve');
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
      return { status: 'unknown' };
    if (saved.row.event.type === OnboardingEventType.PersonaRevised ||
        saved.row.event.type === OnboardingEventType.PersonaApproved) {
      return personaReceipt(saved.row);
    }
    if (saved.row.event.type === OnboardingEventType.WelcomeStarted ||
        saved.row.event.type === OnboardingEventType.WelcomeAnswerRecorded) {
      return welcomeReceipt(saved.row);
    }
    if (saved.row.event.type === OnboardingEventType.WelcomeArchiveSet) {
      return surveyReceipt(saved.row);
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
    return { status: 'not_started', nextStep: null, answered: 0,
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
  let status = answer ? 'completion_pending' : 'welcome_active';
  if (welcome.completion)
    status = 'completed';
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
  const { limit = 20, before } = pageParameters.parse(request.query);
  /** Omit revisions already returned on a newer page. */
  function isBefore(reference: typeof history.revisions[number])
  {
    return before === undefined || reference.revision < before;
  }
  const selected = history.revisions.filter(isBefore);
  const page = selected.slice(-limit).reverse();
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
    return reply.code(404).send({ status: 'not_found' });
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
    return reply.code(error.statusCode).send({ status: error.status });
  }
  if (error instanceof z.ZodError)
    return reply.code(422).send({ status: 'invalid' });
  if (error instanceof SurveyConflict || isAuthorityChanged(error)) {
    return reply.code(409).send({ status: 'conflict' });
  }
  if (error instanceof WelcomeNotFound) {
    return reply.code(404).send({ status: 'not_found' });
  }
  if (isChatRefused(error))
    return reply.code(403).send({ status: 'refused' });
  if (error instanceof ChatAccessApplying || error instanceof AuthorityApplying) {
    return reply.code(425).send({ status: 'access_applying' });
  }
  request.log.error({ err: error }, 'Could not read or save onboarding');
  if (error instanceof SurveyUnknown)
    return reply.code(503).send({ status: 'unknown' });
  return reply.code(503).send({ status: 'unavailable' });
}

/** Reject invalid or oversized input without echoing the submitted text. */
function bodyRefusal(error: FastifyError, _request: FastifyRequest, reply: FastifyReply)
{
  reply.header('cache-control', 'no-store');
  if (error.statusCode === 400 || error.statusCode === 413) {
    return reply.code(422).send({ status: 'invalid' });
  }
  return reply.code(503).send({ status: 'unavailable' });
}
