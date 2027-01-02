/** @file Check the saved assignment and question before starting a welcome or recording its answer. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex } from '@opencrane/events-digest';
import type { OnboardingOptions } from '@opencrane/agents-personal-onboarding/options';
import { assistantCreatedDataSchema, AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import {
  welcomeStartedDataSchema,
  welcomeAnswerRecordedDataSchema,
} from '@opencrane/events-agents-onboarding';
import {
  memberJoinedDataSchema,
  PersonalAssistantChoice,
  siloOwnerBootstrappedDataSchema,
} from '@opencrane/events-people-membership';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventPayload } from '@opencrane/events-definitions/types';
import {
  computerLifecyclePrincipal,
  EventSource,
  PrincipalKind,
} from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { currentAdmission } from '@opencrane/people-ownership/state';
import { onboardingKeyIdentity } from '@opencrane/projections-conversations-key-custody';
import { chatAccess, writeChatAccess }
  from '@opencrane/conversations-participation/access';
import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import {
  OnboardingEventType,
  WelcomeAssignment,
  WelcomeVariant,
} from '@opencrane/events-agents-onboarding/names';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { SetupPage, WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';
import { surveyStepCount } from '@opencrane/protocol-agents-survey/choices';
import {
  type welcomeCommandSchema as inputSchema,
  welcomeStartSchema as start,
  type welcomeAnswerSchema as answer,
} from '@opencrane/protocol-agents-welcome/commands';
import { sameAccount, type MemberAccount } from '@opencrane/people-invitations/account-membership';
import { surveyHistory, savedCommand, surveyReceipt } from '@opencrane/agents-personal-onboarding/history';
import { appendOnboarding } from '@opencrane/agents-personal-onboarding/append';
import { SurveyConflict, SurveyUnknown } from '@opencrane/agents-personal-onboarding/refusals';

import { welcomeScripts } from './script.ts';

/** Match the start operation against the same value as the request validator. */
const startWelcome = start.shape.operation.value;
/** Limit the time spent finding a member’s current assistant assignment. */
const assignmentTimeoutMs = 10_000;
/** Reject an oversized welcome answer before encrypting it. */
const maximumAnswerBytes = 4_096;

type Input = z.infer<typeof inputSchema>;
type History = Awaited<ReturnType<typeof surveyHistory>>;
type Saved = NonNullable<Awaited<ReturnType<typeof savedCommand>>>;
type AssignmentOptions = Pick<OnboardingOptions, 'store' | 'silo'>;
type Membership = Awaited<ReturnType<typeof currentAdmission>>;
type AssignmentStatus = z.infer<typeof welcomeStartedDataSchema.shape.assignmentStatus>;

/** Honour the latest joining decision about provisioning a personal assistant. */
export async function admissionChoice(options: AssignmentOptions, memberId: string,
  deadline: number)
{
  const membership = await currentAdmission(options.store, options.silo, memberId, deadline);
  return assistantAdmission(membership).choice;
}

/** Read the joining decision for this active admission, including legacy provisioning. */
function assistantAdmission(membership: Membership)
{
  const { joined, role } = membership;
  if (!joined || !role)
    throw new SurveyConflict();
  if (joined.event.type === MemberEvent.OwnerBootstrapped) {
    const { identity } = siloOwnerBootstrappedDataSchema.parse(joined.event.data);
    return { role, identity, choice: PersonalAssistantChoice.Provision };
  }
  const choice = memberJoinedDataSchema.safeParse(joined.event.data);
  if (!choice.success)
    throw new SurveyUnknown();
  const personalAssistant = choice.data.personalAssistant ?? PersonalAssistantChoice.Provision;
  return { role, identity: choice.data.identity, choice: personalAssistant };
}

/** Stop as soon as the first saved assistant event is found. */
async function firstAssistantEvent(options: AssignmentOptions, subject: string, deadline: number)
{
  for await (const row of options.store.readStream(subject, 1, deadline)) return row;
  return undefined;
}

/** Treat missing or inconsistent assignment history as unavailable. */
function checkedAssistant(creation: StoredEvent | undefined,
  options: AssignmentOptions, memberId: string, assistantId: string, position: number)
{
  if (!position)
    return false;
  if (!creation || creation.event.type !== AssistantEventType.Created ||
      creation.event.silo !== options.silo ||
      creation.event.source !== EventSource.Lifecycle ||
      creation.event.principal?.kind !== PrincipalKind.System ||
      creation.event.principal.id !== computerLifecyclePrincipal ||
      !parseEventByType(creation.event).success) {
    throw new SurveyUnknown();
  }
  const assistant = assistantCreatedDataSchema.parse(creation.event.data);
  if (assistant.kind !== AssistantKind.Personal || assistant.ownerId !== memberId ||
      assistant.assistantId !== assistantId)
    throw new SurveyUnknown();
  return true;
}

/** Resolve current membership and the saved assistant assignment before any computer starts. */
export async function assistantAssignment(options: AssignmentOptions, memberId: string,
  expectedIdentity?: MemberAccount)
{
  const assistantId = personalAssistantId(options.silo, memberId);
  const subject = `assistant-${assistantId}`;
  const deadline = performance.now() + assignmentTimeoutMs;
  const membership = await currentAdmission(options.store, options.silo, memberId, deadline);
  if (expectedIdentity && !membership.role)
    throw new MemberRefusal(403, MemberAccessStatus.Refused);
  const { choice, role, identity } = assistantAdmission(membership);
  // For a legacy join, the member guard has checked the accepted invitation's binding.
  if (expectedIdentity && identity && !sameAccount(identity, expectedIdentity)) {
    throw new MemberRefusal(403, MemberAccessStatus.Refused);
  }
  const position = await options.store.head(subject, deadline);
  const creation = position ? await firstAssistantEvent(options, subject, deadline) : undefined;
  const assigned = checkedAssistant(creation, options, memberId, assistantId, position);
  if (choice === PersonalAssistantChoice.None && assigned)
    throw new SurveyConflict();
  let status: AssignmentStatus = WelcomeAssignment.Provisioning;
  if (assigned)
    status = WelcomeAssignment.Assigned;
  else if (choice === PersonalAssistantChoice.None)
         status = WelcomeAssignment.NotRequested;
  return { assistantId, subject, position, status, role };
}

/** Use the saved assignment to choose which welcome can start. */
export async function welcomeAssistantAssigned(options: OnboardingOptions, memberId: string)
{
  const assignment = await assistantAssignment(options, memberId);
  return assignment.status === WelcomeAssignment.Assigned;
}

/** Find the first unmet prerequisite for starting the offered welcome. */
export function welcomeRequiredStep(history: History, assistantAssigned: boolean):
  typeof SetupPage.Survey | typeof SetupPage.Persona | null
{
  if (history.steps.length !== surveyStepCount)
    return SetupPage.Survey;
  if (assistantAssigned && !history.approval)
    return SetupPage.Persona;
  return null;
}

/**
 * Require all four saved survey steps and no current welcome. A survey edit can
 * clear an unfinished welcome. Require the approved revision number and id for
 * the assistant variant. Leave both out of a start without an assistant.
 */
function checkStart(input: z.infer<typeof start>, history: History)
{
  if (welcomeRequiredStep(history, input.variant === WelcomeVariant.Assistant) || history.welcome) {
    throw new SurveyConflict();
  }
  if (input.variant === WelcomeVariant.Assistant &&
      (history.approval?.revision !== input.revision ||
       history.approval?.revisionId !== input.revisionId))
    throw new SurveyConflict();
  if (input.variant === WelcomeVariant.WithoutAssistant &&
      (input.revision !== undefined || input.revisionId !== undefined)) {
    throw new SurveyConflict();
  }
}

/**
 * Accept the first answer only for the saved welcome and its scripted question.
 * Limit it to 4,096 UTF-8 bytes. Require the scripted acknowledgement without an assistant.
 */
function checkAnswer(input: z.infer<typeof answer>, history: History)
{
  const current = history.welcome;
  if (!current || current.answers.length || current.start.event.id !== input.welcomeId) {
    throw new SurveyConflict();
  }
  const frozen = welcomeStartedDataSchema.parse(current.start.event.data);
  const question = welcomeScripts[frozen.scriptVersion][frozen.variant];
  if (frozen.generation !== input.generation || question.stepId !== input.stepId) {
    throw new SurveyConflict();
  }
  if (Buffer.byteLength(input.answer, 'utf8') > maximumAnswerBytes ||
      (frozen.variant === WelcomeVariant.WithoutAssistant && input.answer !== question.question)) {
    throw new z.ZodError([]);
  }
}

/**
 * Require the current survey generation and survey position for a new command.
 * The survey position advances when the member's history records an onboarding event.
 */
function checkInput(input: Input, history: History)
{
  if (input.generation !== history.generation || input.expectedPosition !== history.position) {
    throw new SurveyConflict();
  }
  if (input.operation === startWelcome)
    checkStart(input, history);
  else
    checkAnswer(input, history);
}

/** Use the member's personal key and return a digest of the encrypted bytes for verification. */
function encryptedAnswer(options: OnboardingOptions, memberId: string, value: string)
{
  const encrypted = options.keys.encrypt(options.silo, onboardingKeyIdentity(memberId), value);
  const bytes = Buffer.from(encrypted.ciphertext, 'base64');
  const encryptedDigest = sha256Hex(bytes);
  return { encrypted: encrypted.ciphertext, encryptedDigest, keyRef: encrypted.keyId };
}

/** Save the frozen assignment and the private scripted answer in the welcome record. */
function buildEvent(options: OnboardingOptions, memberId: string, input: Input,
  assignment: Awaited<ReturnType<typeof assistantAssignment>> | null)
{
  const id = randomUUID();
  let type: typeof OnboardingEventType.WelcomeAnswerRecorded |
    typeof OnboardingEventType.WelcomeStarted = OnboardingEventType.WelcomeAnswerRecorded;
  let data: EventPayload;
  const identity = { schemaVersion: 1, memberId, generation: input.generation,
    scriptVersion: input.scriptVersion };
  if (input.operation === startWelcome) {
    if (!assignment)
      throw new SurveyUnknown();
    type = OnboardingEventType.WelcomeStarted;
    const assigned = input.variant === WelcomeVariant.Assistant;
    data = { ...identity, welcomeId: id, variant: input.variant,
      assignmentStatus: assignment.status,
      revision: assigned ? input.revision : null,
      revisionId: assigned ? input.revisionId : null,
      assistantId: assigned ? assignment.assistantId : null };
  } else {
    data = { ...identity, welcomeId: input.welcomeId, stepId: input.stepId,
      stepNumber: input.stepNumber, ...encryptedAnswer(options, memberId, input.answer) };
  }
  const event: EventEnvelope = serverEvent({ id, commandId: input.commandId, type,
    silo: options.silo,
    subject: `personal-${memberId}`, principal: { kind: PrincipalKind.Human, id: memberId },
    data });
  if (!parseEventByType(event).success)
    throw new z.ZodError([]);
  return event;
}

/**
 * Return the welcome id for a saved start. Report a saved answer as pending
 * because a separate worker confirms completion.
 */
function receipt(row: NonNullable<Awaited<ReturnType<typeof savedCommand>>>['row'])
{
  const base = surveyReceipt(row);
  if (row.event.type === OnboardingEventType.WelcomeStarted) {
    return { ...base, welcomeId: row.event.id };
  }
  return { ...base, status: WelcomeStatus.Pending } as const;
}

/**
 * Report the result of the original start or answer. Pass a checked welcome
 * event. An answer keeps its original pending status even after completion.
 */
export function welcomeReceipt(row: NonNullable<Awaited<ReturnType<typeof savedCommand>>>['row'])
{
  return receipt(row);
}

/** Match the original start even after the assignment or persona changes. */
function matchesStart(input: z.infer<typeof start>, saved: Saved)
{
  const event = saved.row.event;
  const data = welcomeStartedDataSchema.safeParse(event.data);
  return event.type === OnboardingEventType.WelcomeStarted && data.success &&
    data.data.variant === input.variant && data.data.scriptVersion === input.scriptVersion &&
    data.data.revision === (input.revision ?? null) &&
    data.data.revisionId === (input.revisionId ?? null);
}

/**
 * Compare the answer text and question with the saved event to detect a changed retry.
 * Check current membership before calling because this opens the saved answer.
 */
function matchesAnswer(options: OnboardingOptions, memberId: string,
  input: z.infer<typeof answer>, saved: Saved)
{
  const event = saved.row.event;
  const data = welcomeAnswerRecordedDataSchema.safeParse(event.data);
  if (event.type !== OnboardingEventType.WelcomeAnswerRecorded || !data.success ||
      data.data.welcomeId !== input.welcomeId ||
      data.data.scriptVersion !== input.scriptVersion ||
      data.data.stepId !== input.stepId || data.data.stepNumber !== input.stepNumber) {
    return false;
  }
  const savedAnswer = options.keys.decrypt(options.silo, onboardingKeyIdentity(memberId),
    { ciphertext: data.data.encrypted, keyId: data.data.keyRef });
  return savedAnswer === input.answer;
}

/**
 * Return a receipt only if the member still has access and the command
 * matches the saved event and its original survey position and generation.
 */
async function checkedReceipt(options: OnboardingOptions, memberId: string, input: Input,
  saved: Saved)
{
  // Check membership after the point read, before opening a saved answer.
  await chatAccess(options, { memberId });
  if (saved.reference.previousPosition !== input.expectedPosition ||
      saved.reference.generation !== input.generation)
    throw new SurveyConflict();
  const matches = input.operation === startWelcome ? matchesStart(input, saved) :
    matchesAnswer(options, memberId, input, saved);
  if (!matches)
    throw new SurveyConflict();
  return receipt(saved.row);
}

/** Validate, then append at most one scripted welcome change. */
export async function welcomeCommand(options: OnboardingOptions, memberId: string, input: Input)
{
  const history = await surveyHistory(options, memberId);
  const prior = await savedCommand(options, memberId, input.commandId, history);
  /** Apply the same membership and content checks to a retry and a newly saved command. */
  function confirm(saved: Saved)
  {
    return checkedReceipt(options, memberId, input, saved);
  }

  if (prior)
    return confirm(prior);
  checkInput(input, history);
  const assignment = input.operation === startWelcome ?
    await assistantAssignment(options, memberId) : null;
  const assigned = assignment?.status === WelcomeAssignment.Assigned;
  if (input.operation === startWelcome && assigned !== (input.variant === WelcomeVariant.Assistant)) {
    throw new SurveyConflict();
  }
  const event = buildEvent(options, memberId, input, assignment);
  // Finish history and encryption before opening the short access check.
  const fresh = await writeChatAccess(options, { memberId });
  if (assignment) {
    fresh.include(assignment.subject);
    const position = await options.store.head(assignment.subject, fresh.deadline);
    if (position !== assignment.position)
      throw new SurveyConflict();
  }
  await fresh();
  const command = {
    event,
    expectedSequence: history.sequence,
    deadline: fresh.deadline,
    historyChecked: true as const,
  };
  return appendOnboarding(options, memberId, input.commandId, command, confirm);
}
