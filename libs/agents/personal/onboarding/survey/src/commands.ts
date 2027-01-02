/** @file Save one survey answer, revision, approval or restart after checking the member’s progress. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import {
  OnboardingEventType,
  personaRendererVersion,
} from '@opencrane/events-agents-onboarding/names';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex } from '@opencrane/events-digest';
import type { OnboardingOptions } from '@opencrane/agents-personal-onboarding/options';
import { appendOnboarding } from '@opencrane/agents-personal-onboarding/append';
import { SurveyConflict } from '@opencrane/agents-personal-onboarding/refusals';
import { parseEventByType } from '@opencrane/events/parse';
import { personaRevisedDataSchema, personaApprovedDataSchema } from '@opencrane/events-agents-onboarding';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { groupMembership } from '@opencrane/people-access/paying-group';
import { onboardingKeyIdentity } from '@opencrane/projections-conversations-key-custody';
import { chatAccess, writeChatAccess }
  from '@opencrane/conversations-participation/access';
import {
  RevisionMode,
  SurveyOperation,
  SurveyStep,
  surveyStepCount,
} from '@opencrane/protocol-agents-survey/choices';
import type { surveyCommandSchema, personaReviseCommandSchema as revise }
  from '@opencrane/protocol-agents-survey/commands';
import { surveyHistory, savedCommand, checkSavedAnswer, decryptPersona,
  surveyReceipt, personaReceipt, canSkipSurvey } from '@opencrane/agents-personal-onboarding/history';
import { checkedPersona, renderPersona } from '@opencrane/agents-personal-onboarding-persona/persona';

// Finish reading the selected groups before the short check of write access.
const groupReadTimeoutMs = 10_000;

type Input = z.output<typeof surveyCommandSchema>;

/** Encrypt private text with the member’s key and hash the encrypted bytes. */
function encrypt(options: OnboardingOptions, memberId: string, value: string)
{
  const encrypted = options.keys.encrypt(options.silo, onboardingKeyIdentity(memberId), value);
  return { ...encrypted, ciphertextDigest: sha256Hex(Buffer.from(encrypted.ciphertext, 'base64')) };
}
/** Build the change for this survey generation and encrypt any private content. */
function eventData(options: OnboardingOptions, memberId: string, input: Input,
  history: Awaited<ReturnType<typeof surveyHistory>>)
{
  const identity = { schemaVersion: 1, memberId, generation: input.generation };
  if (input.operation === SurveyOperation.Restart) {
    return { ...identity, generation: input.generation + 1 };
  }
  if (input.operation === SurveyOperation.Skip) {
    return identity;
  }
  if (input.operation === SurveyOperation.Approve) {
    return { ...identity, revision: input.revision, revisionId: input.revisionId };
  }
  if (input.operation === SurveyOperation.Revise) {
    const replacement = personaValue(options, memberId, input, history);
    const encrypted = encrypt(options, memberId, replacement);
    return { ...identity, revision: history.revisions.length + 1,
      rendererVersion: personaRendererVersion, mode: input.mode,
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
  input: z.infer<typeof revise>, history: Awaited<ReturnType<typeof surveyHistory>>)
{
  if (input.mode === RevisionMode.Generate) {
    if (input.replacement !== undefined)
      throw new z.ZodError([]);
    return renderPersona(options, memberId, history);
  }
  if (input.replacement === undefined)
    throw new z.ZodError([]);
  return checkedPersona(input.replacement);
}
/** Reject stale changes, gaps in survey steps and approval of an old revision. */
function checkProgress(input: Input,
  history: Awaited<ReturnType<typeof surveyHistory>>)
{
  if (input.expectedPosition !== history.position || input.generation !== history.generation) {
    throw new SurveyConflict();
  }
  if (input.operation === SurveyOperation.Skip && !canSkipSurvey(history)) {
    throw new SurveyConflict();
  }
  if (input.operation === SurveyOperation.SaveAnswer && input.answers.step > history.steps.length + 1) {
    throw new SurveyConflict();
  }
  if (input.operation === SurveyOperation.Revise && history.steps.length !== surveyStepCount) {
    throw new SurveyConflict();
  }
  if (input.operation === SurveyOperation.Approve) {
    const current = history.revisions.at(-1);
    if (history.currentRevision !== input.revision ||
        current?.eventId !== input.revisionId) {
      throw new SurveyConflict();
    }
  }
}
/** Check group membership and record positions so a later change stops the save. */
async function selectedGroupPositions(options: OnboardingOptions, memberId: string,
  input: Input)
{
  const groups = new Map<string, number>();
  if (input.operation !== SurveyOperation.SaveAnswer || input.answers.step !== SurveyStep.Work)
    return groups;
  for (const groupId of input.answers.groupIds) {
    const subject = `team-${groupId}`;
    const deadline = performance.now() + groupReadTimeoutMs;
    const position = await options.store.head(subject, deadline);
    await groupMembership(options.store, options.silo, memberId, groupId,
      { binding: options.binding, deadline });
    groups.set(subject, position);
  }
  return groups;
}
/** Choose the event that records the requested survey or persona change. */
function eventType(input: Input)
{
  if (input.operation === SurveyOperation.SaveAnswer)
    return OnboardingEventType.SurveyStepSaved;
  if (input.operation === SurveyOperation.Revise)
    return OnboardingEventType.PersonaRevised;
  if (input.operation === SurveyOperation.Approve)
    return OnboardingEventType.PersonaApproved;
  if (input.operation === SurveyOperation.Skip) {
    return OnboardingEventType.SurveySkipped;
  }
  return OnboardingEventType.SurveyRestarted;
}
/** Save a validated survey or persona command after Server has checked the member and route. */
export async function surveyCommand(options: OnboardingOptions, memberId: string, input: Input)
{
  const history = await surveyHistory(options, memberId);
  const previous = await savedCommand(options, memberId, input.commandId, history);
  /** Apply the same membership and content checks to a retry and a newly saved command. */
  function confirm(saved: NonNullable<Awaited<ReturnType<typeof savedCommand>>>)
  {
    return checkedReceipt(options, memberId, input, saved);
  }

  if (previous)
    return confirm(previous);
  checkProgress(input, history);
  const groups = await selectedGroupPositions(options, memberId, input);
  if (input.operation === SurveyOperation.Revise && input.mode === RevisionMode.Generate) {
    // Check membership after slow history reads, before opening saved answers.
    await chatAccess(options, { memberId });
  }
  const type = eventType(input);
  const event: EventEnvelope = serverEvent({ commandId: input.commandId, type,
    silo: options.silo,
    subject: `personal-${memberId}`, principal: { kind: PrincipalKind.Human, id: memberId },
    data: eventData(options, memberId, input, history) });
  if (!parseEventByType(event).success)
    throw new z.ZodError([]);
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
  const command = {
    event,
    expectedSequence: history.sequence,
    deadline: fresh.deadline,
    historyChecked: true as const,
  };
  return appendOnboarding(options, memberId, input.commandId, command, confirm);
}

/** Detect a changed retry by comparing the request with the saved operation. */
function matchesSavedCommand(options: OnboardingOptions, memberId: string,
  input: Input, row: NonNullable<Awaited<ReturnType<typeof savedCommand>>>['row'])
{
  if (input.operation === SurveyOperation.SaveAnswer) {
    if (row.event.type !== OnboardingEventType.SurveyStepSaved)
      return false;
    // An invalid saved answer cannot prove a retry matches the original command.
    const answer = checkSavedAnswer(options, memberId, row.event);
    return answer.success && isDeepStrictEqual(answer.data, input.answers);
  }
  if (input.operation === SurveyOperation.Revise) {
    const data = personaRevisedDataSchema.safeParse(row.event.data);
    if (row.event.type !== OnboardingEventType.PersonaRevised || !data.success ||
        data.data.mode !== input.mode)
      return false;
    if (input.mode === RevisionMode.Replace) {
      return decryptPersona(options, memberId, row.event) === input.replacement;
    }
    return input.replacement === undefined;
  }
  if (input.operation === SurveyOperation.Approve) {
    const data = personaApprovedDataSchema.safeParse(row.event.data);
    return row.event.type === OnboardingEventType.PersonaApproved && data.success &&
      data.data.revision === input.revision && data.data.revisionId === input.revisionId;
  }
  return row.event.type === eventType(input);
}

/** Recheck membership before comparing private content and returning a receipt. */
async function checkedReceipt(options: OnboardingOptions, memberId: string,
  input: Input,
  previous: NonNullable<Awaited<ReturnType<typeof savedCommand>>>)
{
  // Check current membership after the saved record loads, before opening private text.
  await chatAccess(options, { memberId });
  const { row, reference } = previous;
  const matches = matchesSavedCommand(options, memberId, input, row);
  if (!matches || reference.previousPosition !== input.expectedPosition ||
    reference.generation !== input.generation)
    throw new SurveyConflict();
  if (row.event.type === OnboardingEventType.PersonaRevised ||
      row.event.type === OnboardingEventType.PersonaApproved)
    return personaReceipt(row);
  return surveyReceipt(row);
}
