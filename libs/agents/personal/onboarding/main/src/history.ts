/** @file Rebuild survey progress, approved revisions and welcome receipts for the current member. */
import {
  OnboardingEventType,
  welcomeScriptVersion,
  WelcomeAssignment,
  WelcomeStep,
  WelcomeVariant,
} from '@opencrane/events-agents-onboarding/names';
import { onboardingKeyIdentity } from '@opencrane/projections-conversations-key-custody';
import { surveyCanBeSkipped } from '@opencrane/projections-people-settings';
import type { OnboardingOptions } from './options.types.ts';
import type { PersonaReference } from './history.types.ts';
import { parseEventByType } from '@opencrane/events/parse';
import {
  surveyGenerationDataSchema,
  surveyStepSavedDataSchema,
  surveyAnswersSchema,
  personaRevisedDataSchema,
  personaApprovedDataSchema,
  welcomeStartedDataSchema,
  welcomeAnswerRecordedDataSchema,
  onboardingCompletedDataSchema,
  welcomeArchiveSetDataSchema,
} from '@opencrane/events-agents-onboarding';
import { PrincipalKind } from '@opencrane/events-envelope';
import { SurveySaveStatus } from '@opencrane/protocol-agents-survey/choices';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { StoredEvent } from '@opencrane/event-store/contract';
type HistoryOptions = Pick<OnboardingOptions, 'store' | 'silo'>;

type Reference = ReturnType<typeof surveyReceipt> & {
  sequence: number; previousPosition: number; generation: number;
  previousArchivePosition: number | undefined;
};
type Survey = { generation: number; position: number; steps: StoredEvent[];
  commands: Map<string, Reference>; revisions: PersonaReference[];
  currentRevision: number | null; skipped: boolean; hasSavedAnswers: boolean;
  approval: { revision: number; revisionId: string; time: string } | null;
  welcome: { start: StoredEvent; answers: StoredEvent[]; completion: StoredEvent | null;
    archive: { archived: boolean; position: number } } | null };
/** Start each personal history with its own survey answers and command records. */
function empty(): Survey
{
  return { generation: 1, position: 0, steps: [], commands: new Map<string, Reference>(),
    revisions: [], currentRevision: null, skipped: false, hasSavedAnswers: false,
    approval: null, welcome: null };
}
/** Check the welcome against the assignment and any required persona approval. */
function validWelcomeVariant(survey: Survey,
  data: ReturnType<typeof welcomeStartedDataSchema.parse>)
{
  if (data.variant === WelcomeVariant.Assistant) {
    return survey.approval?.revision === data.revision &&
      survey.approval?.revisionId === data.revisionId && Boolean(data.assistantId) &&
      data.assignmentStatus === WelcomeAssignment.Assigned;
  }
  return data.revision === null && data.revisionId === null && data.assistantId === null &&
    data.assignmentStatus !== WelcomeAssignment.Assigned;
}
/** Start one welcome for the current survey after all four steps are saved. */
function addWelcomeStart(survey: Survey, row: StoredEvent)
{
  const data = welcomeStartedDataSchema.parse(row.event.data);
  if (survey.welcome || data.welcomeId !== row.event.id ||
      data.generation !== survey.generation || survey.steps.length !== 4 ||
      !validWelcomeVariant(survey, data)) {
    throw new Error('Invalid welcome start');
  }
  survey.welcome = { start: row, answers: [], completion: null,
    archive: { archived: false, position: 0 } };
}
/** Accept a single answer to the question chosen when this welcome started. */
function addWelcomeAnswer(survey: Survey, row: StoredEvent)
{
  const data = welcomeAnswerRecordedDataSchema.parse(row.event.data);
  const welcome = survey.welcome;
  if (!welcome || welcome.answers.length || welcome.completion ||
      data.generation !== survey.generation ||
      data.welcomeId !== welcome.start.event.id ||
      data.scriptVersion !== welcomeScriptVersion ||
      data.stepId !== (welcomeStartedDataSchema.parse(welcome.start.event.data)
        .variant === WelcomeVariant.Assistant ? WelcomeStep.WeeklyHelp : WelcomeStep.Continue)) {
    throw new Error('Invalid welcome answer');
  }
  welcome.answers.push(row);
}
/** Count completion only when it identifies this welcome and its saved answer. */
function addCompletion(survey: Survey, row: StoredEvent)
{
  const data = onboardingCompletedDataSchema.parse(row.event.data);
  const welcome = survey.welcome;
  const answer = welcome?.answers[0];
  const start = welcome && welcomeStartedDataSchema.parse(welcome.start.event.data);
  if (!welcome || !answer || !start || welcome.completion ||
      data.generation !== start.generation || data.welcomeId !== start.welcomeId ||
      data.scriptVersion !== start.scriptVersion || data.variant !== start.variant ||
      data.finalAnswerId !== answer.event.id) {
    throw new Error('Invalid welcome completion');
  }
  welcome.completion = row;
}
/** Track the archive choice and its position only for the completed welcome. */
function addArchive(survey: Survey, row: StoredEvent)
{
  const data = welcomeArchiveSetDataSchema.parse(row.event.data);
  const welcome = survey.welcome;
  const start = welcome && welcomeStartedDataSchema.parse(welcome.start.event.data);
  if (!welcome?.completion || !start || data.welcomeId !== start.welcomeId ||
      data.generation !== start.generation)
    throw new Error('Invalid welcome archive choice');
  welcome.archive = { archived: data.archived, position: row.sequence };
}
/** Record approval only for the exact current revision of this survey. */
function addApproval(survey: Survey, row: StoredEvent)
{
  const data = personaApprovedDataSchema.parse(row.event.data);
  const candidate = survey.revisions.at(-1);
  if (data.generation !== survey.generation || survey.currentRevision !== data.revision ||
      candidate?.eventId !== data.revisionId) {
    throw new Error('Invalid persona approval');
  }
  survey.approval = { revision: data.revision, revisionId: data.revisionId,
    time: row.event.time };
}
/** Keep revisions in sequence so an earlier persona can still be opened. */
function addRevision(survey: Survey, row: StoredEvent)
{
  const data = personaRevisedDataSchema.parse(row.event.data);
  if (data.generation !== survey.generation || survey.steps.length !== 4 ||
      data.revision !== survey.revisions.length + 1) {
    throw new Error('Invalid persona revision');
  }
  survey.revisions.push({ revision: data.revision, sequence: row.sequence,
    eventId: row.event.id, time: row.event.time, generation: data.generation });
  survey.currentRevision = data.revision;
}
/** Allow a slow history or receipt read to finish before checking current write access. */
const historyReadTimeoutMs = 10_000;

const personalEventTypes = Object.values(OnboardingEventType);
const personalTypes = new Set<string>(personalEventTypes);
/** Apply each onboarding event using the rules for that stage of setup. */
function applyChange(survey: Survey, row: StoredEvent)
{
  switch (row.event.type) {
    case OnboardingEventType.SurveyRestarted:
      restartSurvey(survey, row);
      return;
    case OnboardingEventType.SurveySkipped:
      saveSkip(survey, row);
      return;
    case OnboardingEventType.WelcomeStarted:
      addWelcomeStart(survey, row);
      return;
    case OnboardingEventType.WelcomeAnswerRecorded:
      addWelcomeAnswer(survey, row);
      return;
    case OnboardingEventType.Completed:
      addCompletion(survey, row);
      return;
    case OnboardingEventType.WelcomeArchiveSet:
      addArchive(survey, row);
      return;
    case OnboardingEventType.PersonaApproved:
      addApproval(survey, row);
      return;
    case OnboardingEventType.PersonaRevised:
      addRevision(survey, row);
      return;
    case OnboardingEventType.SurveyStepSaved:
      saveStep(survey, row);
      return;
    default:
      throw new Error('Unsupported onboarding event');
  }
}

/** Clear unfinished progress while keeping past approvals and a completed welcome. */
function restartSurvey(survey: Survey, row: StoredEvent)
{
  const data = surveyGenerationDataSchema.parse(row.event.data);
  if (data.generation !== survey.generation + 1) {
    throw new Error('Invalid generation');
  }
  survey.generation = data.generation;
  survey.steps = [];
  survey.currentRevision = null;
  if (!survey.welcome?.completion) {
    survey.welcome = null;
  }
}

/** Record a skip only if it is still available for the current survey. */
function saveSkip(survey: Survey, row: StoredEvent)
{
  const data = surveyGenerationDataSchema.parse(row.event.data);
  if (data.generation !== survey.generation || !canSkipSurvey(survey)) {
    throw new Error('Invalid survey skip');
  }
  survey.skipped = true;
}

/** Discard later steps and any unfinished welcome when saving an answer. */
function saveStep(survey: Survey, row: StoredEvent)
{
  const data = surveyStepSavedDataSchema.parse(row.event.data);
  if (data.generation !== survey.generation || data.step > survey.steps.length + 1) {
    throw new Error('Invalid progress');
  }
  survey.steps = survey.steps.slice(0, data.step - 1);
  survey.steps.push(row);
  survey.hasSavedAnswers = true;
  survey.currentRevision = null;
  if (!survey.welcome?.completion) {
    survey.welcome = null;
  }
}

/** Offer a skip only until the member skips or completes the welcome. */
export function canSkipSurvey(survey: Survey)
{
  return surveyCanBeSkipped(survey.skipped, Boolean(survey.welcome?.completion));
}

/** Keep the positions before each change so retries can be checked against them. */
function add(survey: Survey, row: StoredEvent)
{
  const event = row.event;
  if (!personalTypes.has(event.type))
    return;
  if (!parseEventByType(event).success || !event.commandId) {
    throw new Error('Invalid survey event');
  }
  const reference = { ...surveyReceipt(row), sequence: row.sequence,
    previousPosition: survey.position, generation: survey.generation,
    previousArchivePosition: survey.welcome?.archive.position };
  applyChange(survey, row);
  if (event.type !== OnboardingEventType.Completed)
    survey.commands.set(event.commandId, reference);
  survey.position = row.sequence;
}
/** Estimate how much of the summary cache this member’s history uses. */
function size(survey: Survey)
{
  return Buffer.byteLength(JSON.stringify(survey.steps)) + survey.commands.size * 512 +
    survey.revisions.length * 256 + Buffer.byteLength(JSON.stringify(survey.welcome));
}
const kind: SummaryKind<Survey> = { name: 'http-survey', keep: 32, empty, add,
  budget: { limit: 16 * 1024 * 1024, size } };
/** Rebuild the member’s current survey from saved generations and steps. */
/** Read saved setup progress without opening the member’s private answers. */
export function surveyHistory(options: HistoryOptions, memberId: string)
{
  /** Copy the collections so later events cannot change the caller’s view of progress. */
  function take(survey: Survey, sequence: number)
  {
    return { ...survey, steps: [...survey.steps], commands: new Map(survey.commands),
      revisions: [...survey.revisions],
      welcome: survey.welcome ? { start: survey.welcome.start,
        answers: [...survey.welcome.answers], completion: survey.welcome.completion,
        archive: { ...survey.welcome.archive } } : null,
      sequence };
  }
  return readStreamSummary(options.store, options.silo, `personal-${memberId}`,
    kind, performance.now() + historyReadTimeoutMs, take);
}
/** Confirm the saved operation and its position without returning private answers. */
export function surveyReceipt(row: StoredEvent)
{
  const event = row.event;
  return { status: SurveySaveStatus.Confirmed, commandId: event.commandId, eventId: event.id,
    operation: event.type, time: event.time, position: row.sequence } as const;
}
/** Identify the persona revision that the member saved or approved. */
export function personaReceipt(row: StoredEvent)
{
  const receipt = surveyReceipt(row);
  let data: { revision: number; revisionId: string };
  if (row.event.type === OnboardingEventType.PersonaApproved) {
    data = personaApprovedDataSchema.parse(row.event.data);
  } else {
    const revised = personaRevisedDataSchema.parse(row.event.data);
    data = { revision: revised.revision, revisionId: row.event.id };
  }
  return { ...receipt, revision: data.revision, revisionId: data.revisionId };
}
/** Check the recorded command and member before returning a result for a retry. */
/** Verify the command and member at the recorded position before accepting a retry. */
export async function savedCommand(options: HistoryOptions, memberId: string, commandId: string,
  history: Awaited<ReturnType<typeof surveyHistory>>)
{
  const reference = history.commands.get(commandId);
  if (!reference)
    return undefined;
  const row = await readEventAt(options.store, `personal-${memberId}`,
    reference.sequence, performance.now() + historyReadTimeoutMs);
  const event = row?.event;
  if (!event || event.commandId !== commandId || event.principal?.id !== memberId ||
      event.principal.kind !== PrincipalKind.Human || !parseEventByType(event).success) {
    throw new Error('Saved command unavailable');
  }
  return { row, reference };
}
/**
 * Check each answer as soon as it is decrypted. A retry, a draft persona and the
 * member’s progress must agree on which fields belong to this step.
 */
export function checkSavedAnswer(options: OnboardingOptions, memberId: string, event: EventEnvelope)
{
  const data = surveyStepSavedDataSchema.parse(event.data);
  const text = options.keys.decrypt(options.silo, onboardingKeyIdentity(memberId), data);
  return surveyAnswersSchema.safeParse(JSON.parse(text));
}

/** Progress and persona rendering both require a valid answer before returning any text. */
export function decryptAnswers(options: OnboardingOptions, memberId: string, event: EventEnvelope)
{
  const answer = checkSavedAnswer(options, memberId, event);
  if (!answer.success)
    throw answer.error;
  return answer.data;
}
/** Use the saved key reference to open the member’s encrypted persona revision. */
export function decryptPersona(options: Pick<OnboardingOptions, 'keys' | 'silo'>,
  memberId: string, event: EventEnvelope)
{
  const data = personaRevisedDataSchema.parse(event.data);
  const encrypted = { ciphertext: data.encrypted, keyId: data.keyRef };
  return options.keys.decrypt(options.silo, onboardingKeyIdentity(memberId), encrypted);
}
/** Check the revision ID at its saved position before opening the persona. */
export async function personaEvent(options: HistoryOptions, memberId: string,
  reference: PersonaReference)
{
  const row = await readEventAt(options.store, `personal-${memberId}`,
    reference.sequence, performance.now() + historyReadTimeoutMs);
  if (!row || row.event.id !== reference.eventId ||
      row.event.type !== OnboardingEventType.PersonaRevised ||
      !parseEventByType(row.event).success) {
    throw new Error('Persona revision unavailable');
  }
  return row;
}
