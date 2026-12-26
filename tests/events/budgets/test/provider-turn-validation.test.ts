/** @file Check provider choices when a turn starts, closes or reserves a paid call. */

import { assert, it } from 'vitest';

import { computerTurnStartedDataSchema, computerTurnClosedDataSchema }
  from '@opencrane/events-computers-turns';
import { getEventDefinition } from '@opencrane/events/event-lookup';

const completed = 'completed';

const turn = {
  assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
  turnId: 'turn', threadId: 'thread', requesterId: 'alice', task: 'chat_turn',
};
const choice = { providerId: 'primary', bindingSequence: 42 };
const schemas = [computerTurnStartedDataSchema, computerTurnClosedDataSchema];
const malformedChoices = [
  { ...choice, providerId: 'bad/provider' },
  { ...choice, providerId: 'x'.repeat(201) },
  { ...choice, bindingSequence: 1.5 },
  { ...choice, bindingSequence: Number.MAX_SAFE_INTEGER + 1 },
];

function checksTurnModels(schema: typeof schemas[number])
{
  const legacy = { ...turn, status: completed };
  const fields = schema === computerTurnStartedDataSchema ? turn : legacy;
  assert.isTrue(schema.safeParse(fields).success);
  const bound = { ...fields, ...choice, model: 'gpt-6-luna' };
  assert.isTrue(schema.safeParse(bound).success);
  const missingModel = { ...fields, ...choice };
  assert.isFalse(schema.safeParse(missingModel).success);
  const modelWithoutProvider = { ...fields, model: 'gpt-6-luna' };
  assert.isFalse(schema.safeParse(modelWithoutProvider).success);
}
const checkSchemas = it.each(schemas);
checkSchemas('requires a model exactly when a turn record names a provider (%#)',
  checksTurnModels);

const incompleteChoices = [
  { providerId: 'primary', model: 'gpt-6-luna' },
  { bindingSequence: 42 },
];
function refusesIncompleteClosure(patch: (typeof incompleteChoices)[number])
{
  const closed = { ...turn, status: completed, ...patch };
  assert.isFalse(computerTurnClosedDataSchema.safeParse(closed).success);
}
const checkIncompleteChoices = it.each(incompleteChoices);
checkIncompleteChoices('refuses an incomplete provider choice on closure %j',
  refusesIncompleteClosure);

function refusesMalformedStoredChoice(patch: (typeof malformedChoices)[number])
{
  const started = { ...turn, ...patch, model: 'gpt-6-luna' };
  const closed = { ...started, status: completed };
  assert.isFalse(computerTurnStartedDataSchema.safeParse(started).success);
  assert.isFalse(computerTurnClosedDataSchema.safeParse(closed).success);
  const modelCall = {
    ...patch, model: 'gpt-6-luna', priceTableId: 'tariff', computerId: 'computer',
    assistantId: 'assistant', requesterId: 'alice', conversationId: 'conversation',
    turnId: 'turn', threadId: 'thread', contextDigest: 'a'.repeat(64),
  };
  const reservation = {
    reservationId: 'reservation', permitId: 'permit', amountCents: 12, modelCall,
    payingGroupId: 'group', assistantId: 'assistant',
  };
  const definition = getEventDefinition('budget.reserved');
  assert.isDefined(definition);
  assert.isFalse(definition.dataSchema.safeParse(reservation).success);
}
const checkMalformedChoices = it.each(malformedChoices);
checkMalformedChoices('refuses malformed provider identity in stored records %j',
  refusesMalformedStoredChoice);
