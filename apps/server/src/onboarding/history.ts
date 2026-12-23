import { onboardingKeyIdentity, surveyCanBeSkipped } from '@opencrane/projections';
import type { OnboardingOptions } from '@opencrane/agents';
import { parseEventByType, surveyGenerationDataSchema, surveyStepSavedDataSchema,
  personaRevisedDataSchema, personaApprovedDataSchema,
  welcomeStartedDataSchema, welcomeAnswerRecordedDataSchema, onboardingCompletedDataSchema,
  welcomeArchiveSetDataSchema,
  type EventEnvelope } from '@opencrane/events';
import { readStreamSummary, readEventAt, type StoredEvent, type SummaryKind }
  from '@opencrane/event-store';
type HistoryOptions = Pick<OnboardingOptions, 'store' | 'silo'>;

type Reference = ReturnType<typeof surveyReceipt> & {
  sequence: number; previousPosition: number; generation: number;
  previousArchivePosition: number | undefined;
};
export type PersonaReference = { revision: number; sequence: number; eventId: string;
  time: string; generation: number };
type Survey = { generation: number; position: number; steps: StoredEvent[];
  commands: Map<string, Reference>; revisions: PersonaReference[];
  currentRevision: number | null; skipped: boolean; hasSavedAnswers: boolean;
  approval: { revision: number; revisionId: string; time: string } | null;
  welcome: { start: StoredEvent; answers: StoredEvent[]; completion: StoredEvent | null;
    archive: { archived: boolean; position: number } } | null };
function empty(): Survey {
  return { generation: 1, position: 0, steps: [], commands: new Map(),
    revisions: [], currentRevision: null, skipped: false, hasSavedAnswers: false,
    approval: null, welcome: null };
}
function validWelcomeVariant(survey: Survey,
  data: ReturnType<typeof welcomeStartedDataSchema.parse>) {
  if (data.variant === 'assistant') {
    return survey.approval?.revision === data.revision &&
      survey.approval?.revisionId === data.revisionId && Boolean(data.assistantId) &&
      data.assignmentStatus === 'assigned';
  }
  return data.revision === null && data.revisionId === null && data.assistantId === null &&
    data.assignmentStatus !== 'assigned';
}
function addWelcomeStart(survey: Survey, row: StoredEvent) {
  const data = welcomeStartedDataSchema.parse(row.event.data);
  if (survey.welcome || data.welcomeId !== row.event.id ||
      data.generation !== survey.generation || survey.steps.length !== 4 ||
      !validWelcomeVariant(survey, data)) {
    throw new Error('Invalid welcome start');
  }
  survey.welcome = { start: row, answers: [], completion: null,
    archive: { archived: false, position: 0 } };
}
function addWelcomeAnswer(survey: Survey, row: StoredEvent) {
  const data = welcomeAnswerRecordedDataSchema.parse(row.event.data);
  const welcome = survey.welcome;
  if (!welcome || welcome.answers.length || welcome.completion ||
      data.generation !== survey.generation ||
      data.welcomeId !== welcome.start.event.id ||
      data.scriptVersion !== 'welcome-v1' ||
      data.stepId !== (welcomeStartedDataSchema.parse(welcome.start.event.data)
        .variant === 'assistant' ? 'weekly_help' : 'continue_to_workspace')) {
    throw new Error('Invalid welcome answer');
  }
  welcome.answers.push(row);
}
function addCompletion(survey: Survey, row: StoredEvent) {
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
function addArchive(survey: Survey, row: StoredEvent) {
  const data = welcomeArchiveSetDataSchema.parse(row.event.data);
  const welcome = survey.welcome;
  const start = welcome && welcomeStartedDataSchema.parse(welcome.start.event.data);
  if (!welcome?.completion || !start || data.welcomeId !== start.welcomeId ||
      data.generation !== start.generation) throw new Error('Invalid welcome archive choice');
  welcome.archive = { archived: data.archived, position: row.sequence };
}
function addApproval(survey: Survey, row: StoredEvent) {
  const data = personaApprovedDataSchema.parse(row.event.data);
  const candidate = survey.revisions.at(-1);
  if (data.generation !== survey.generation || survey.currentRevision !== data.revision ||
      candidate?.eventId !== data.revisionId) {
    throw new Error('Invalid persona approval');
  }
  survey.approval = { revision: data.revision, revisionId: data.revisionId,
    time: row.event.time };
}
function addRevision(survey: Survey, row: StoredEvent) {
  const data = personaRevisedDataSchema.parse(row.event.data);
  if (data.generation !== survey.generation || survey.steps.length !== 4 ||
      data.revision !== survey.revisions.length + 1) {
    throw new Error('Invalid persona revision');
  }
  survey.revisions.push({ revision: data.revision, sequence: row.sequence,
    eventId: row.event.id, time: row.event.time, generation: data.generation });
  survey.currentRevision = data.revision;
}
const personalTypes = new Set(['onboarding.survey_step_saved', 'onboarding.survey_restarted',
  'onboarding.survey_skipped',
  'onboarding.persona_revised', 'onboarding.persona_approved',
  'onboarding.welcome_started', 'onboarding.welcome_answer_recorded',
  'onboarding.completed', 'onboarding.welcome_archive_set']);
function applyChange(survey: Survey, row: StoredEvent) {
  switch (row.event.type) {
    case 'onboarding.survey_restarted':
      restartSurvey(survey, row);
      return;
    case 'onboarding.survey_skipped':
      saveSkip(survey, row);
      return;
    case 'onboarding.welcome_started':
      addWelcomeStart(survey, row);
      return;
    case 'onboarding.welcome_answer_recorded':
      addWelcomeAnswer(survey, row);
      return;
    case 'onboarding.completed':
      addCompletion(survey, row);
      return;
    case 'onboarding.welcome_archive_set':
      addArchive(survey, row);
      return;
    case 'onboarding.persona_approved':
      addApproval(survey, row);
      return;
    case 'onboarding.persona_revised':
      addRevision(survey, row);
      return;
    case 'onboarding.survey_step_saved':
      saveStep(survey, row);
      return;
    default:
      throw new Error('Unsupported onboarding event');
  }
}

function restartSurvey(survey: Survey, row: StoredEvent) {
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

function saveSkip(survey: Survey, row: StoredEvent) {
  const data = surveyGenerationDataSchema.parse(row.event.data);
  if (data.generation !== survey.generation || !canSkipSurvey(survey)) {
    throw new Error('Invalid survey skip');
  }
  survey.skipped = true;
}

function saveStep(survey: Survey, row: StoredEvent) {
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

export function canSkipSurvey(survey: Survey) {
  return surveyCanBeSkipped(survey.skipped, Boolean(survey.welcome?.completion));
}

function add(survey: Survey, row: StoredEvent) {
  const event = row.event;
  if (!personalTypes.has(event.type)) return;
  if (!parseEventByType(event).success || !event.commandId) {
    throw new Error('Invalid survey event');
  }
  const reference = { ...surveyReceipt(row), sequence: row.sequence,
    previousPosition: survey.position, generation: survey.generation,
    previousArchivePosition: survey.welcome?.archive.position };
  applyChange(survey, row);
  if (event.type !== 'onboarding.completed') survey.commands.set(event.commandId, reference);
  survey.position = row.sequence;
}
function size(survey: Survey) {
  return Buffer.byteLength(JSON.stringify(survey.steps)) + survey.commands.size * 512 +
    survey.revisions.length * 256 + Buffer.byteLength(JSON.stringify(survey.welcome));
}
const kind: SummaryKind<Survey> = { name: 'http-survey', keep: 32, empty, add,
  budget: { limit: 16 * 1024 * 1024, size } };
/** Rebuild the member’s current survey from saved generations and steps. */
export function surveyHistory(options: HistoryOptions, memberId: string) {
  function take(survey: Survey, sequence: number) {
    return { ...survey, steps: [...survey.steps], commands: new Map(survey.commands),
      revisions: [...survey.revisions],
      welcome: survey.welcome ? { start: survey.welcome.start,
        answers: [...survey.welcome.answers], completion: survey.welcome.completion,
        archive: { ...survey.welcome.archive } } : null,
      sequence };
  }
  return readStreamSummary(options.store, options.silo, `personal-${memberId}`,
    kind, performance.now() + 10_000, take);
}
export function surveyReceipt(row: StoredEvent) {
  const event = row.event;
  return { status: 'confirmed' as const, commandId: event.commandId, eventId: event.id,
    operation: event.type, time: event.time, position: row.sequence };
}
export function personaReceipt(row: StoredEvent) {
  const receipt = surveyReceipt(row);
  let data: { revision: number; revisionId: string };
  if (row.event.type === 'onboarding.persona_approved') {
    data = personaApprovedDataSchema.parse(row.event.data);
  } else {
    const revised = personaRevisedDataSchema.parse(row.event.data);
    data = { revision: revised.revision, revisionId: row.event.id };
  }
  return { ...receipt, revision: data.revision, revisionId: data.revisionId };
}
/** Check the recorded command and member before returning a result for a retry. */
export async function savedCommand(options: HistoryOptions, memberId: string, commandId: string,
  history: Awaited<ReturnType<typeof surveyHistory>>) {
  const reference = history.commands.get(commandId);
  if (!reference) return undefined;
  const row = await readEventAt(options.store, `personal-${memberId}`,
    reference.sequence, performance.now() + 10_000);
  const event = row?.event;
  if (!event || event.commandId !== commandId || event.principal?.id !== memberId ||
      event.principal.kind !== 'human' || !parseEventByType(event).success) {
    throw new Error('Saved command unavailable');
  }
  return { row, reference };
}
export function decryptAnswers(options: OnboardingOptions, memberId: string, event: EventEnvelope) {
  const data = surveyStepSavedDataSchema.parse(event.data);
  const text = options.keys.decrypt(options.silo, onboardingKeyIdentity(memberId), data);
  const answers: unknown = JSON.parse(text);
  return answers;
}
export function decryptPersona(options: Pick<OnboardingOptions, 'keys' | 'silo'>,
  memberId: string, event: EventEnvelope) {
  const data = personaRevisedDataSchema.parse(event.data);
  const encrypted = { ciphertext: data.encrypted, keyId: data.keyRef };
  return options.keys.decrypt(options.silo, onboardingKeyIdentity(memberId), encrypted);
}
/** Load the recorded revision for the member before decrypting its contents. */
export async function personaEvent(options: HistoryOptions, memberId: string,
  reference: PersonaReference) {
  const row = await readEventAt(options.store, `personal-${memberId}`,
    reference.sequence, performance.now() + 10_000);
  if (!row || row.event.id !== reference.eventId ||
      row.event.type !== 'onboarding.persona_revised' ||
      !parseEventByType(row.event).success) {
    throw new Error('Persona revision unavailable');
  }
  return row;
}
