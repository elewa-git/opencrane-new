/** @file Check and register the private survey, persona and welcome events for a member. */
/// <reference lib="dom" />
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { event } from '@opencrane/events-definitions';
import type { EventDefinition } from '@opencrane/events-definitions/types';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { memoryTextSchema } from '@opencrane/events-memory-text';

import { ciphertextSchema } from './ciphertext.ts';
import {
  OnboardingEventType,
  personaRendererVersion,
  WelcomeAssignment,
  welcomeCompletionPrincipal,
  welcomeConfirmation,
  welcomeScriptVersion,
  WelcomeStep,
  WelcomeVariant,
} from './onboarding.ts';
import {
  answerStep,
  replyLengthSchema,
  revisionModeSchema,
  suggestedTaskSchema,
  toneSchema,
} from './survey-choices.ts';
import type { EncryptedPersonalAnswer, EncryptedSurveyStep } from './encrypted-answer.types.ts';

const encoder = new TextEncoder();
const maximumRecordBytes = 16_384;
const maximumCiphertextCharacters = 16_384;
const maximumSuggestedTasks = 16;
const maximumSelectedGroups = 16;
const maximumNameCharacters = 200;
const maximumPronounCharacters = 100;
const integer = z.int();
const generation = integer.positive();
const positiveStep = integer.min(answerStep.Name.value);
const step = positiveStep.max(answerStep.Tasks.value);
const name = memoryTextSchema.max(maximumNameCharacters);
const pronouns = memoryTextSchema.max(maximumPronounCharacters);
const optionalPronouns = pronouns.nullable();

/** Reject repeated group or task choices within the same answer. */
function distinct(values: string[]): boolean
{
  const selections = new Set(values);
  return selections.size === values.length;
}

const groups = z.array(chatIdSchema);
const boundedGroups = groups.max(maximumSelectedGroups);
const groupIds = boundedGroups.refine(distinct);
const tasks = z.array(suggestedTaskSchema);
const boundedTasks = tasks.max(maximumSuggestedTasks);
const taskChoices = boundedTasks.refine(distinct);
const identity = { schemaVersion: z.literal(1), memberId: chatIdSchema, generation };

/** Check the four answer formats. A preference grants no permissions and gives no instructions. */
export const surveyAnswersSchema = z.discriminatedUnion('step', [
  z.strictObject({ step: answerStep.Name, preferredName: name, pronouns: optionalPronouns }),
  z.strictObject({ step: answerStep.Work, workDescription: memoryTextSchema, groupIds }),
  z.strictObject({
    step: answerStep.Style,
    tone: toneSchema,
    length: replyLengthSchema,
    citations: z.boolean(),
  }),
  z.strictObject({ step: answerStep.Tasks, tasks: taskChoices, ownTask: memoryTextSchema.nullable() }),
]);

const text = z.string();
const surveyCiphertext = ciphertextSchema.max(maximumCiphertextCharacters);
const ciphertextDigest = text.regex(/^[a-f0-9]{64}$/u);
const keyReference = text.regex(/^key:[a-f0-9]{64}$/u);
const revision = integer.positive();
const scriptVersion = z.literal(welcomeScriptVersion);
const variants = Object.values(WelcomeVariant);
const variant = z.enum(variants);
const assignments = Object.values(WelcomeAssignment);
const assignmentStatus = z.enum(assignments);
const steps = Object.values(WelcomeStep);
const welcomeStep = z.enum(steps);

/** Check the digest against the encrypted bytes so replay needs no private key. */
function hasMatchingCiphertextDigest(data: EncryptedSurveyStep): boolean
{
  if (!surveyCiphertext.safeParse(data.ciphertext).success ||
      !ciphertextDigest.safeParse(data.ciphertextDigest).success) {
    // Let the field schemas report invalid formats before comparing their values.
    return true;
  }
  // Hash the decoded encrypted bytes. Replay can check them without reading a private key.
  const decoded = atob(data.ciphertext);
  const encryptedBytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index++) {
    encryptedBytes[index] = decoded.charCodeAt(index);
  }
  const hash = sha256(encryptedBytes);
  const digest = bytesToHex(hash);
  return digest === data.ciphertextDigest;
}

const surveyAnswer = z.strictObject({
  ...identity, step, ciphertext: surveyCiphertext, ciphertextDigest,
  keyId: keyReference,
});
const ciphertextMismatch = {
  path: ['ciphertextDigest'], message: 'Ciphertext digest does not match encrypted bytes',
};

/** Check the saved step, its encrypted answer and the key reference needed to read it. */
export const surveyStepSavedDataSchema = surveyAnswer.refine(
  hasMatchingCiphertextDigest,
  ciphertextMismatch,
);
/** Check the member and generation shared by restarts and skipped surveys. */
export const surveyGenerationDataSchema = z.strictObject(identity);

/** Keep the published restart name bound to the same generation check. */
export { surveyGenerationDataSchema as surveyRestartedDataSchema };

/** Check an encrypted revision or welcome answer against its recorded digest. */
function hasMatchingPersonaDigest(data: EncryptedPersonalAnswer): boolean
{
  const ciphertext = data.encrypted;
  const ciphertextDigest = data.encryptedDigest;
  return hasMatchingCiphertextDigest({ ciphertext, ciphertextDigest });
}

const personaRevision = z.strictObject({
  ...identity, revision, rendererVersion: z.literal(personaRendererVersion),
  mode: revisionModeSchema, encrypted: surveyCiphertext,
  encryptedDigest: ciphertextDigest, keyRef: keyReference,
});
const personalAnswerMismatch = {
  path: ['encryptedDigest'], message: 'Digest does not match encrypted bytes',
};

/** Check the encrypted content and version of one saved persona revision. */
export const personaRevisedDataSchema = personaRevision.refine(
  hasMatchingPersonaDigest,
  personalAnswerMismatch,
);

/** Identify the exact revision the member approved for their assistant. */
export const personaApprovedDataSchema = z.strictObject({
  ...identity, revision, revisionId: chatIdSchema,
});

/** Keep the script, assignment and approved revision fixed while the member answers. */
export const welcomeStartedDataSchema = z.strictObject({
  ...identity, welcomeId: chatIdSchema, scriptVersion,
  variant,
  assignmentStatus,
  revision: revision.nullable(), revisionId: chatIdSchema.nullable(),
  assistantId: chatIdSchema.nullable(),
});

const welcomeAnswer = z.strictObject({
  ...identity, welcomeId: chatIdSchema, scriptVersion,
  stepId: welcomeStep, stepNumber: z.literal(1),
  encrypted: surveyCiphertext, encryptedDigest: ciphertextDigest,
  keyRef: keyReference,
});

/** Check the encrypted answer against its welcome session and script step. */
export const welcomeAnswerRecordedDataSchema = welcomeAnswer.refine(
  hasMatchingPersonaDigest,
  personalAnswerMismatch,
);

/** Link completion to the saved final answer that allowed the worker to confirm it. */
export const onboardingCompletedDataSchema = z.strictObject({
  ...identity, welcomeId: chatIdSchema, scriptVersion,
  variant, finalAnswerId: chatIdSchema,
  confirmationRef: z.literal(welcomeConfirmation),
});

/** Record whether the member wants this welcome conversation in their archive. */
export const welcomeArchiveSetDataSchema = z.strictObject({
  ...identity, welcomeId: chatIdSchema, archived: z.boolean(),
});
const personalIdentitySchema = z.object({ memberId: chatIdSchema });
const surveyPrefix = 'onboarding.survey_';
const personalEventTypes = new Set<string>([
  OnboardingEventType.PersonaRevised, OnboardingEventType.PersonaApproved,
  OnboardingEventType.WelcomeStarted, OnboardingEventType.WelcomeAnswerRecorded,
  OnboardingEventType.Completed,
  OnboardingEventType.WelcomeArchiveSet,
]);

/** Check the personal stream, writer and size of a record when it belongs to onboarding. */
export function validSurveyEvent(record: EventEnvelope): boolean
{
  if (!record.type.startsWith(surveyPrefix) &&
      !personalEventTypes.has(record.type)) {
    return true;
  }
  const parsed = personalIdentitySchema.safeParse(record.data);
  if (!parsed.success) {
    return false;
  }
  const fields = parsed.data;
  const bytes = encoder.encode(JSON.stringify(record));
  const isCompletion = record.type === OnboardingEventType.Completed;
  const source = isCompletion ? EventSource.Ops : EventSource.Server;
  const kind = isCompletion ? PrincipalKind.System : PrincipalKind.Human;
  const principalId = isCompletion ? welcomeCompletionPrincipal : fields.memberId;
  return record.subject === `personal-${fields.memberId}` &&
    record.source === source && record.principal?.kind === kind &&
    record.principal.id === principalId && Boolean(record.commandId) &&
    bytes.byteLength <= maximumRecordBytes;
}
const exampleIdentity = { schemaVersion: 1 as const, memberId: 'alice', generation: 1 };
const savedExample = { ...exampleIdentity, step: 1,
  ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  ciphertextDigest: '11e431c215c5bd334cecbd43148274edf3ffdbd6cd6479fe279577fbe5f52ce6',
  keyId: `key:${'a'.repeat(64)}` };

/** Register the validators and examples for replay of the member’s onboarding history. */
export const surveyEvents: readonly EventDefinition[] = [
  event(OnboardingEventType.SurveyStepSaved, 'personal',
    'A member saved one encrypted survey step.', surveyStepSavedDataSchema, savedExample),
  event(OnboardingEventType.SurveyRestarted, 'personal',
    'A member started a new survey generation.', surveyGenerationDataSchema, exampleIdentity),
  event(OnboardingEventType.SurveySkipped, 'personal',
    'A member chose to go straight to the workspace.', surveyGenerationDataSchema, exampleIdentity),
  event(OnboardingEventType.PersonaRevised, 'personal',
    'A member saved one encrypted, immutable persona revision.', personaRevisedDataSchema,
    { ...exampleIdentity, revision: 1, rendererVersion: personaRendererVersion,
      mode: revisionModeSchema.enum.generate,
      encrypted: savedExample.ciphertext, encryptedDigest: savedExample.ciphertextDigest,
      keyRef: savedExample.keyId }),
  event(OnboardingEventType.PersonaApproved, 'personal',
    'A member approved one exact saved persona revision.', personaApprovedDataSchema,
    { ...exampleIdentity, revision: 1, revisionId: 'persona-revision-1' }),
  event(OnboardingEventType.WelcomeStarted, 'personal',
    'A member saved one frozen scripted welcome reference.', welcomeStartedDataSchema,
    { ...exampleIdentity, welcomeId: 'welcome-1', scriptVersion: welcomeScriptVersion,
      variant: WelcomeVariant.WithoutAssistant, assignmentStatus: WelcomeAssignment.NotRequested,
      revision: null, revisionId: null, assistantId: null }),
  event(OnboardingEventType.WelcomeAnswerRecorded, 'personal',
    'A member saved one encrypted welcome answer in order.', welcomeAnswerRecordedDataSchema,
    { ...exampleIdentity, welcomeId: 'welcome-1', scriptVersion: welcomeScriptVersion,
      stepId: WelcomeStep.Continue, stepNumber: 1, encrypted: savedExample.ciphertext,
      encryptedDigest: savedExample.ciphertextDigest, keyRef: savedExample.keyId }),
  event(OnboardingEventType.Completed, 'personal',
    'The system confirmed the saved final answer without starting work.',
    onboardingCompletedDataSchema,
    { ...exampleIdentity, welcomeId: 'welcome-1', scriptVersion: welcomeScriptVersion,
      variant: WelcomeVariant.WithoutAssistant, finalAnswerId: 'answer-1',
      confirmationRef: welcomeConfirmation }),
  event(OnboardingEventType.WelcomeArchiveSet, 'personal',
    'A member changed the archive choice for their completed welcome.',
    welcomeArchiveSetDataSchema,
    { ...exampleIdentity, welcomeId: 'welcome-1', archived: true }),
];
