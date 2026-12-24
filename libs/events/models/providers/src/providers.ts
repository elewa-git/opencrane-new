/** @file Check saved model connections, provider choices and verification attempts during replay. */

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { centsSchema } from '@opencrane/events-fields';
import { secretRefSchema } from '@opencrane/events-connections/secret-reference';
import { z } from 'zod';
import { event } from '@opencrane/events-definitions';

/** Use a record ID to identify the connection that supplies a model. */
export const providerIdSchema = recordIdSchema;
/** Allow dots in the model names selected on a provider connection. */
export const providerModelIdSchema = z.string().regex(/^[\w.-]{1,200}$/u);
const id = providerIdSchema;
const modelId = providerModelIdSchema;
const revision = z.int().positive();
const providerCreatedSchema = z.object({
  providerId: id, provider: z.enum(['openai', 'anthropic']),
  name: z.string().trim().min(1).max(200), revision, changedBy: id,
}).strict();
const base = { providerId: id, revision, changedBy: id };
/** Accept a reference to the key saved for this provider revision. */
export const providerKeySchema = z.strictObject({
  ...base,
  secretRef: secretRefSchema,
});
/** Read the selected models for a revision without granting anyone access. */
export const providerModelsSchema = z.object({ ...base,
  models: z.array(modelId).max(11) }).strict();
/** Check a saved model choice or pause for one assistant or the silo default. */
export const providerBindingSchema = z.object({ ...base,
  kind: z.enum(['assistant', 'silo_default']), dependantId: id, task: z.literal('chat_turn'),
  expectedProviderSequence: z.int().nonnegative(), sourceRevision: revision.optional(),
  previousBindingSequence: z.int().nonnegative(), state: z.enum(['active', 'paused']),
  model: modelId, reason: z.literal('Paused by an administrator').optional(),
}).strict();
const managedCallsSchema = z.object({ ...base,
  expectedProviderSequence: z.int().nonnegative(),
}).strict();
/** Check when an administrator started or cancelled a pause before retirement. */
export const providerDrainSchema = z.object({ ...base,
  expectedProviderSequence: z.int().nonnegative(), expectedDrainSequence: z.int().nonnegative(),
  draining: z.boolean(),
}).strict();
const retirementChoice = z.object({
  kind: z.enum(['assistant', 'silo_default']), dependantId: id, task: z.literal('chat_turn'),
  old: z.object({ providerId: id, model: modelId, state: z.enum(['active', 'paused']),
    bindingSequence: z.int().positive() }).strict(),
  next: z.discriminatedUnion('state', [
    z.object({ state: z.literal('paused'), model: modelId }).strict(),
    z.object({ state: z.literal('active'), providerId: id, model: modelId,
      revision }).strict(),
  ]),
}).strict();
const providerRetiredFieldsSchema = z.object({ ...base,
  expectedProviderSequence: z.int().nonnegative(),
  choices: z.array(retirementChoice).max(200),
}).strict();
/** Reject duplicate choices, a changed model on pause or a replacement on the retired provider. */
function validateRetirementChoices(payload: z.infer<typeof providerRetiredFieldsSchema>,
  context: z.RefinementCtx) {
  const seen = new Set<string>();
  for (const [index, choice] of payload.choices.entries()) {
    const key = JSON.stringify([choice.kind, choice.dependantId, choice.task]);
    const invalidSource = choice.old.providerId !== payload.providerId;
    const invalidPause = choice.next.state === 'paused' &&
      choice.next.model !== choice.old.model;
    const invalidReplacement = choice.next.state === 'active' &&
      choice.next.providerId === payload.providerId;
    if (seen.has(key) || invalidSource || invalidPause || invalidReplacement) {
      context.addIssue({ code: 'custom', path: ['choices', index],
        message: 'Invalid retirement choice' });
    }
    seen.add(key);
  }
}
/** Keep each reviewed choice with the provider revision that was retired. */
export const providerRetiredSchema = providerRetiredFieldsSchema.superRefine(
  validateRetirementChoices);
const verification = { ...base, attemptId: id, kind: z.enum(['reachability', 'model']),
  model: modelId.optional(), reservedCents: centsSchema.optional() };
/** Validate a request to check one provider revision and its optional spending limit. */
export const providerRequestedSchema = z.object(verification).strict();
/** Tie a dispatched check to its attempt and any spending reservation. */
export const providerDispatchedSchema = z.object({ ...verification,
  reservationId: z.uuid().optional() }).strict();
/** Check the recorded outcome and any cost in euro cents for a provider check. */
export const providerResultSchema = z.object({ ...verification,
  reservationId: z.uuid().optional(), settledCents: centsSchema.optional(),
  outcome: z.enum(['pass', 'fail', 'unknown', 'skipped', 'budget_refused']),
}).strict();
const verificationExample = { providerId: 'primary', revision: 2, changedBy: 'owner',
  attemptId: 'verify-primary', kind: 'reachability' as const };
const example = {
  providerId: 'primary', provider: 'openai' as const, name: 'Primary', revision: 1,
  changedBy: 'owner',
};
/** Register the provider and budget records with their accepted fields and examples. */
export const providerEvents = [
  event('provider.created', 'provider', 'An admin named a provider connection.',
    providerCreatedSchema, example),
  event('provider.key_saved', 'provider', 'A key reference was saved; old evidence is invalid.',
    providerKeySchema, { providerId: 'primary', revision: 2, changedBy: 'owner',
      secretRef: `secret:provider-${'0'.repeat(64)}` }),
  event('provider.models_selected', 'provider', 'An admin selected registry models without grants.',
    providerModelsSchema, { providerId: 'primary', revision: 3, changedBy: 'owner',
      models: ['gpt-6.1-sol'] }),
  event('provider.model_binding_set', 'provider', 'An admin recorded a provider choice or pause.',
    providerBindingSchema, { ...baseExample(), kind: 'silo_default', dependantId: 'acme',
      task: 'chat_turn', expectedProviderSequence: 0, previousBindingSequence: 0, state: 'active', model: 'gpt-6.1-sol' }),
  event('provider.managed_calls_drain_set', 'provider', 'An admin started or cancelled a drain.',
    providerDrainSchema, { ...baseExample(), expectedProviderSequence: 0,
      expectedDrainSequence: 0, draining: true }),
  event('provider.managed_calls_enabled', 'budget', 'Managed provider calls were switched on.',
    managedCallsSchema, { ...baseExample(), expectedProviderSequence: 0 }),
  event('provider.retired', 'provider', 'An admin retired a connection with reviewed choices.',
    providerRetiredSchema, { ...baseExample(), expectedProviderSequence: 0, choices: [] }),
  event('provider.verification_requested', 'provider', 'An admin requested a revision-bound check.',
    providerRequestedSchema, verificationExample),
  event('provider.verification_dispatched', 'provider', 'A check consumed its single dispatch.',
    providerDispatchedSchema, verificationExample),
  event('provider.verification_recorded', 'provider', 'Safe dated check evidence was recorded.',
    providerResultSchema, { ...verificationExample, outcome: 'pass' }),
];

/** Keep the third revision of the example provider consistent across the saved changes. */
function baseExample() { return { providerId: 'primary', revision: 3, changedBy: 'owner' }; }
