import { serverEvent } from '@opencrane/event-store';
import { sha256Hex } from '@opencrane/events/digest';
import type { OnboardingOptions } from '../options.ts';
import { z } from 'zod';
import type { AppendCommand } from '@opencrane/event-store';
import { surveyAnswersSchema, parseEventByType, personaRevisedDataSchema,
  personaApprovedDataSchema,
  type EventEnvelope } from '@opencrane/events';
import { groupMembership } from '@opencrane/people';
import { isAuthorityChanged } from '@opencrane/authz';
import { onboardingKeyIdentity } from '@opencrane/projections';
import { chatAccess, isChatRefused, writeChatAccess }
  from '@opencrane/conversations/access';
import { idSchema } from '@opencrane/people';
import { surveyHistory, savedCommand, decryptAnswers, decryptPersona,
  surveyReceipt, personaReceipt, canSkipSurvey } from './history.ts';
import { checkedPersona, renderPersona } from '../persona/persona.ts';

const common = { commandId: idSchema, generation: z.int().positive(),
  expectedPosition: z.int().nonnegative() };
const save = z.strictObject({ ...common, operation: z.literal('save_step'),
  answers: surveyAnswersSchema });
const restart = z.strictObject({ ...common, operation: z.literal('restart') });
const skip = z.strictObject({ ...common, operation: z.literal('skip') });
const revise = z.strictObject({ ...common, operation: z.literal('revise'),
  mode: z.enum(['generate', 'replace']), replacement: z.string().optional() });
const approve = z.strictObject({ ...common, operation: z.literal('approve'),
  revision: z.int().positive(), revisionId: idSchema });
const commandSchema = z.discriminatedUnion('operation', [save, restart, skip, revise, approve]);
export class SurveyConflict extends Error {}
export class SurveyUnknown extends Error {}

/** Encrypt private text with the member’s key and hash the encrypted bytes. */
function encrypt(options: OnboardingOptions, memberId: string, value: string) {
  const encrypted = options.keys.encrypt(options.silo, onboardingKeyIdentity(memberId), value);
  return { ...encrypted, ciphertextDigest: sha256Hex(Buffer.from(encrypted.ciphertext, 'base64')) };
}
/** Build the change for this survey generation and encrypt any private content. */
function eventData(options: OnboardingOptions, memberId: string, input: z.infer<typeof commandSchema>,
  history: Awaited<ReturnType<typeof surveyHistory>>) {
  const identity = { schemaVersion: 1, memberId, generation: input.generation };
  if (input.operation === 'restart') {
    return { ...identity, generation: input.generation + 1 };
  }
  if (input.operation === 'skip') {
    return identity;
  }
  if (input.operation === 'approve') {
    return { ...identity, revision: input.revision, revisionId: input.revisionId };
  }
  if (input.operation === 'revise') {
    const replacement = personaValue(options, memberId, input, history);
    const encrypted = encrypt(options, memberId, replacement);
    return { ...identity, revision: history.revisions.length + 1,
      rendererVersion: 'persona-v1', mode: input.mode,
      encrypted: encrypted.ciphertext, encryptedDigest: encrypted.ciphertextDigest,
      keyRef: encrypted.keyId };
  }
  // Create the key on the first save, including for members who joined before setup was enabled.
  // Leave a missing key visible as a failure once any answer has used it.
  if (!history.hasSavedAnswers) {
    options.keys.provision(options.silo, onboardingKeyIdentity(memberId));
  }
  return { ...identity, step: input.answers.step,
    ...encrypt(options, memberId, JSON.stringify(input.answers)) };
}
/** Generate a persona from saved answers or check the member’s replacement text. */
function personaValue(options: OnboardingOptions, memberId: string,
  input: z.infer<typeof revise>, history: Awaited<ReturnType<typeof surveyHistory>>) {
  if (input.mode === 'generate') {
    if (input.replacement !== undefined) throw new z.ZodError([]);
    return renderPersona(options, memberId, history);
  }
  if (input.replacement === undefined) throw new z.ZodError([]);
  return checkedPersona(input.replacement);
}
/** Reject stale changes, gaps in survey steps and approval of an old revision. */
function checkProgress(input: z.infer<typeof commandSchema>,
  history: Awaited<ReturnType<typeof surveyHistory>>) {
  if (input.expectedPosition !== history.position || input.generation !== history.generation) {
    throw new SurveyConflict();
  }
  if (input.operation === 'skip' && !canSkipSurvey(history)) {
    throw new SurveyConflict();
  }
  if (input.operation === 'save_step' && input.answers.step > history.steps.length + 1) {
    throw new SurveyConflict();
  }
  if (input.operation === 'revise' && history.steps.length !== 4) {
    throw new SurveyConflict();
  }
  if (input.operation === 'approve') {
    const current = history.revisions.at(-1);
    if (history.currentRevision !== input.revision ||
        current?.eventId !== input.revisionId) {
      throw new SurveyConflict();
    }
  }
}
/** Check group membership and record positions so a later change stops the save. */
async function selectedGroupPositions(options: OnboardingOptions, memberId: string,
  input: z.infer<typeof commandSchema>) {
  const groups = new Map<string, number>();
  if (input.operation !== 'save_step' || input.answers.step !== 2) return groups;
  for (const groupId of input.answers.groupIds) {
    const subject = `team-${groupId}`;
    const deadline = performance.now() + 10_000;
    const position = await options.store.head(subject, deadline);
    await groupMembership(options.store, options.silo, memberId, groupId,
      options.binding, deadline);
    groups.set(subject, position);
  }
  return groups;
}
/** Choose the event that records the requested survey or persona change. */
function eventType(input: z.infer<typeof commandSchema>) {
  if (input.operation === 'save_step') return 'onboarding.survey_step_saved';
  if (input.operation === 'revise') return 'onboarding.persona_revised';
  if (input.operation === 'approve') return 'onboarding.persona_approved';
  if (input.operation === 'skip') {
    return 'onboarding.survey_skipped';
  }
  return 'onboarding.survey_restarted';
}
/** Recover a matching receipt or check progress and access before saving a change. */
export async function surveyCommand(options: OnboardingOptions, memberId: string, body: unknown,
  route: 'survey' | 'persona' = 'survey') {
  const input = commandSchema.parse(body);
  const personaOperation = input.operation === 'revise' || input.operation === 'approve';
  if ((route === 'persona') !== personaOperation) throw new z.ZodError([]);
  if (Buffer.byteLength(JSON.stringify(body)) > 16384) throw new z.ZodError([]);
  const history = await surveyHistory(options, memberId);
  const previous = await savedCommand(options, memberId, input.commandId, history);
  if (previous) return await checkedReceipt(options, memberId, input, previous);
  checkProgress(input, history);
  const groups = await selectedGroupPositions(options, memberId, input);
  if (input.operation === 'revise' && input.mode === 'generate') {
    // Check membership after slow history reads, before opening saved answers.
    await chatAccess(options, { memberId });
  }
  const type = eventType(input);
  const event: EventEnvelope = serverEvent({ commandId: input.commandId, type,
    silo: options.silo,
    subject: `personal-${memberId}`, principal: { kind: 'human', id: memberId },
    data: eventData(options, memberId, input, history) });
  if (!parseEventByType(event).success) throw new z.ZodError([]);
  // Finish content and encryption before starting the short membership check.
  const accessRequest = { memberId };
  const fresh = await writeChatAccess(options, accessRequest);
  for (const [subject, position] of groups) {
    fresh.include(subject);
    if (await options.store.head(subject, fresh.deadline) !== position) {
      throw new SurveyConflict();
    }
  }
  await fresh();
  const append = { event, expectedSequence: history.sequence,
    deadline: fresh.deadline, historyChecked: true as const };
  return appendSurvey(options, memberId, input, append);
}

/** Read back the saved event in case another device used the same command ID. */
async function appendSurvey(options: OnboardingOptions, memberId: string,
  input: z.infer<typeof commandSchema>, command: AppendCommand) {
  try {
    const result = await options.store.append(command);
    if (result.status === 'conflict' || result.status === 'rejected') throw new SurveyConflict();
    if (result.status !== 'appended') throw new SurveyUnknown();
    // Read the saved event because another device may have used this command id first.
    const updated = await surveyHistory(options, memberId);
    const saved = await savedCommand(options, memberId, input.commandId, updated);
    if (!saved || saved.row.sequence !== result.sequence) throw new SurveyUnknown();
    return await checkedReceipt(options, memberId, input, saved);
  } catch (error) {
    if (error instanceof SurveyConflict || isAuthorityChanged(error) || isChatRefused(error)) {
      throw error;
    }
    throw new SurveyUnknown(undefined, { cause: error });
  }
}

/** Detect a changed retry by comparing the request with the saved operation. */
function matchesSavedCommand(options: OnboardingOptions, memberId: string,
  input: z.infer<typeof commandSchema>, row: NonNullable<Awaited<ReturnType<typeof savedCommand>>>['row']) {
  if (input.operation === 'save_step') {
    return row.event.type === 'onboarding.survey_step_saved' &&
      JSON.stringify(decryptAnswers(options, memberId, row.event)) ===
      JSON.stringify(input.answers);
  }
  if (input.operation === 'revise') {
    const data = personaRevisedDataSchema.safeParse(row.event.data);
    if (row.event.type !== 'onboarding.persona_revised' || !data.success ||
        data.data.mode !== input.mode) return false;
    if (input.mode === 'replace') {
      return decryptPersona(options, memberId, row.event) === input.replacement;
    }
    return input.replacement === undefined;
  }
  if (input.operation === 'approve') {
    const data = personaApprovedDataSchema.safeParse(row.event.data);
    return row.event.type === 'onboarding.persona_approved' && data.success &&
      data.data.revision === input.revision && data.data.revisionId === input.revisionId;
  }
  return row.event.type === eventType(input);
}

/** Recheck membership before comparing private content and returning a receipt. */
async function checkedReceipt(options: OnboardingOptions, memberId: string,
  input: z.infer<typeof commandSchema>,
  previous: NonNullable<Awaited<ReturnType<typeof savedCommand>>>) {
  // Check current membership after the saved record loads, before opening private text.
  await chatAccess(options, { memberId });
  const { row, reference } = previous;
  const matches = matchesSavedCommand(options, memberId, input, row);
  if (!matches || reference.previousPosition !== input.expectedPosition ||
    reference.generation !== input.generation) throw new SurveyConflict();
  if (row.event.type === 'onboarding.persona_revised' ||
      row.event.type === 'onboarding.persona_approved') return personaReceipt(row);
  return surveyReceipt(row);
}
