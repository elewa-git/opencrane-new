/** @file Check saved model connections, provider choices and verification attempts during replay. */
import { z } from 'zod';

import { secretRefSchema } from '@opencrane/events-connections/secret-reference';
import { event } from '@opencrane/events-definitions';
import { centsSchema } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';

import {
  ProviderBindingState,
  ProviderBindingTarget,
  ProviderCheckKind,
  ProviderCheckOutcome,
  ProviderEventType,
  ProviderService,
  providerBindingStateSchema,
  providerBindingTargetSchema,
  providerServiceSchema,
} from './choices.ts';
import { providerModelIdSchema } from './ids.ts';
import { chatTask } from './turn-binding.ts';

const maximumNameLength = 200;
const maximumModelCount = 11;
const maximumRetirementChoices = 200;
/** Keep the saved pause reason identical in commands, validation and replay. */
export const administratorPause = 'Paused by an administrator';
const invalidChoice = 'Invalid retirement choice';

const integer = z.int();
const revision = integer.positive();
const sequence = integer.nonnegative();
const text = z.string();
const trimmed = text.trim();
const nonEmpty = trimmed.min(1);
const modelList = z.array(providerModelIdSchema);
const pauseReason = z.literal(administratorPause);

const providerCreatedSchema = z.strictObject({
  providerId: recordIdSchema,
  provider: providerServiceSchema,
  name: nonEmpty.max(maximumNameLength),
  revision,
  changedBy: recordIdSchema,
});

const connection = {
  providerId: recordIdSchema,
  revision,
  changedBy: recordIdSchema,
};

/** Accept a reference to the key saved for this provider revision. */
export const providerKeySchema = z.strictObject({
  ...connection,
  secretRef: secretRefSchema,
});

/** Read the selected models for a revision without granting anyone access. */
export const providerModelsSchema = z.strictObject({
  ...connection,
  models: modelList.max(maximumModelCount),
});

const bindingTarget = {
  kind: providerBindingTargetSchema,
  dependantId: recordIdSchema,
  task: z.literal(chatTask),
};

/** Check a saved model choice or pause for one assistant or the silo default. */
export const providerBindingSchema = z.strictObject({
  ...connection,
  ...bindingTarget,
  expectedProviderSequence: sequence,
  sourceRevision: revision.optional(),
  previousBindingSequence: sequence,
  state: providerBindingStateSchema,
  model: providerModelIdSchema,
  reason: pauseReason.optional(),
});

const managedCalls = { ...connection, expectedProviderSequence: sequence };
const managedCallsSchema = z.strictObject(managedCalls);

/** Check when an administrator started or cancelled a pause before retirement. */
export const providerDrainSchema = z.strictObject({
  ...managedCalls,
  expectedDrainSequence: sequence,
  draining: z.boolean(),
});

const previousBinding = z.strictObject({
  providerId: recordIdSchema,
  model: providerModelIdSchema,
  state: providerBindingStateSchema,
  bindingSequence: revision,
});
const pausedBinding = z.strictObject({
  state: z.literal(ProviderBindingState.Paused),
  model: providerModelIdSchema,
});
const activeBinding = z.strictObject({
  state: z.literal(ProviderBindingState.Active),
  providerId: recordIdSchema,
  model: providerModelIdSchema,
  revision,
});
const retirementChoice = z.strictObject({
  ...bindingTarget,
  old: previousBinding,
  next: z.discriminatedUnion('state', [pausedBinding, activeBinding]),
});
const choices = z.array(retirementChoice);
const providerRetiredFieldsSchema = z.strictObject({
  ...managedCalls,
  choices: choices.max(maximumRetirementChoices),
});

/** Reject duplicate choices, a changed model on pause or a replacement on the retired provider. */
function validateRetirementChoices(
  payload: z.infer<typeof providerRetiredFieldsSchema>,
  context: z.RefinementCtx,
)
{
  const seen = new Set<string>();
  for (const [index, choice] of payload.choices.entries())
  {
    const key = JSON.stringify([choice.kind, choice.dependantId, choice.task]);
    const invalidSource = choice.old.providerId !== payload.providerId;
    const invalidPause = choice.next.state === ProviderBindingState.Paused &&
      choice.next.model !== choice.old.model;
    const invalidReplacement = choice.next.state === ProviderBindingState.Active &&
      choice.next.providerId === payload.providerId;
    if (seen.has(key) || invalidSource || invalidPause || invalidReplacement)
    {
      const issue = { code: 'custom' as const, path: ['choices', index], message: invalidChoice };
      context.addIssue(issue);
    }
    seen.add(key);
  }
}

/** Keep each reviewed choice with the provider revision that was retired. */
export const providerRetiredSchema = providerRetiredFieldsSchema.superRefine(
  validateRetirementChoices,
);

const verification = {
  ...connection,
  attemptId: recordIdSchema,
  kind: z.enum(Object.values(ProviderCheckKind)),
  model: providerModelIdSchema.optional(),
  reservedCents: centsSchema.optional(),
};

/** Validate a request to check one provider revision and its optional spending limit. */
export const providerRequestedSchema = z.strictObject(verification);

const reservation = z.uuid();
const dispatched = { ...verification, reservationId: reservation.optional() };

/** Tie a dispatched check to its attempt and any spending reservation. */
export const providerDispatchedSchema = z.strictObject(dispatched);

/** Check the recorded outcome and any cost in euro cents for a provider check. */
export const providerResultSchema = z.strictObject({
  ...dispatched,
  settledCents: centsSchema.optional(),
  outcome: z.enum(Object.values(ProviderCheckOutcome)),
});

const exampleProvider = 'primary';
const exampleOwner = 'owner';
const exampleModel = 'gpt-6.1-sol';
const created = {
  providerId: exampleProvider,
  provider: ProviderService.OpenAI,
  name: 'Primary',
  revision: 1,
  changedBy: exampleOwner,
};
const savedKey = {
  providerId: exampleProvider,
  revision: 2,
  changedBy: exampleOwner,
  secretRef: `secret:provider-${'0'.repeat(64)}`,
};
const selected = { providerId: exampleProvider, revision: 3, changedBy: exampleOwner };
const models = { ...selected, models: [exampleModel] };
const binding = {
  ...selected,
  kind: ProviderBindingTarget.SiloDefault,
  dependantId: 'acme',
  task: chatTask,
  expectedProviderSequence: 0,
  previousBindingSequence: 0,
  state: ProviderBindingState.Active,
  model: exampleModel,
} as const;
const enabled = { ...selected, expectedProviderSequence: 0 };
const drain = { ...enabled, expectedDrainSequence: 0, draining: true };
const retired = { ...enabled, choices: [] };
const check = {
  providerId: exampleProvider,
  revision: 2,
  changedBy: exampleOwner,
  attemptId: 'verify-primary',
  kind: ProviderCheckKind.Reachability,
};
const result = { ...check, outcome: ProviderCheckOutcome.Pass };
const providerStream = 'provider';
const budgetStream = 'budget';

/** Register the provider and budget records with their accepted fields and examples. */
export const providerEvents = [
  event(
    ProviderEventType.Created,
    providerStream,
    'An admin named a provider connection.',
    providerCreatedSchema,
    created,
  ),
  event(
    ProviderEventType.KeySaved,
    providerStream,
    'A key reference was saved; old evidence is invalid.',
    providerKeySchema,
    savedKey,
  ),
  event(
    ProviderEventType.ModelsSelected,
    providerStream,
    'An admin selected registry models without grants.',
    providerModelsSchema,
    models,
  ),
  event(
    ProviderEventType.ModelBindingSet,
    providerStream,
    'An admin recorded a provider choice or pause.',
    providerBindingSchema,
    binding,
  ),
  event(
    ProviderEventType.ManagedCallsDrainSet,
    providerStream,
    'An admin started or cancelled a drain.',
    providerDrainSchema,
    drain,
  ),
  event(
    ProviderEventType.ManagedCallsEnabled,
    budgetStream,
    'Managed provider calls were switched on.',
    managedCallsSchema,
    enabled,
  ),
  event(
    ProviderEventType.Retired,
    providerStream,
    'An admin retired a connection with reviewed choices.',
    providerRetiredSchema,
    retired,
  ),
  event(
    ProviderEventType.VerificationRequested,
    providerStream,
    'An admin requested a revision-bound check.',
    providerRequestedSchema,
    check,
  ),
  event(
    ProviderEventType.VerificationDispatched,
    providerStream,
    'A check consumed its single dispatch.',
    providerDispatchedSchema,
    check,
  ),
  event(
    ProviderEventType.VerificationRecorded,
    providerStream,
    'Safe dated check evidence was recorded.',
    providerResultSchema,
    result,
  ),
];
