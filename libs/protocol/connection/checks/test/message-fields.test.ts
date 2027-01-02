import { expect, it } from 'vitest';
import type { ZodType } from 'zod';
import { parseEventByType } from '@opencrane/events/parse';
import {
  sharedAssistantListSchema, sharedAssistantModelsSchema,
} from '@opencrane/protocol-agents-shared';
import {
  chatRowSchema,
} from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { validateEventMessageSchema } from '../src/checks.ts';
import {
  modelAssistantsSchema,
  modelBindingSchema,
} from '@opencrane/protocol-models-usage';

const details = { enabled: false, revisions: [1, null, 'earlier'] };
const invalidDetails = { revisions: [1, 2n] };

/** Keep nested fields from newer servers and reject a value that JSON cannot carry. */
function checkFields<Output, Input>(
  validator: ZodType<Output, Input>, valid: object, invalid: object,
): void
{
  expect(validator.parse(valid)).toStrictEqual(valid);
  expect(validator.safeParse(invalid).success).toBe(false);
}

/** Leave the event's own keys intact for the separate registry check. */
function checkEvent(): void
{
  const event = { type: 'future.event', data: details, ['__proto__']: 'extra' };
  const request = { type: 'validateEvent', event };
  const invalid = { ...request, event: invalidDetails };
  checkFields(validateEventMessageSchema, request, invalid);
}

/** Allow a future chat event to include fields the current screen does not render. */
function checkChat(): void
{
  const row = { id: 'row', position: 1, time: '2026-10-06T12:00:00Z', type: 'future.event' };
  const valid = { ...row, data: { details } };
  const invalid = { ...row, data: { details: invalidDetails } };
  checkFields(chatRowSchema, valid, invalid);
}

/** Keep a pending row readable before the server sends the saved attachment list. */
function checkPendingMessage(): void
{
  const data: ChatRow['data'] = { text: 'Hello', authorId: 'alice', attachmentIds: undefined };
  const row = {
    id: 'message', position: 0, time: '2026-10-06T12:00:00Z', type: 'message.posted', data,
  };
  expect(chatRowSchema.parse(row)).toStrictEqual(row);
}

/** Check the extra fields in both lists of assistants. */
function checkAssistants(): void
{
  const assistant = {
    assistantId: 'assistant', ownerId: 'owner', kind: 'team', computerId: null,
    generation: 1, status: 'starting', changedAt: '2026-10-26T16:12:00Z',
    canStartSession: false, busy: false, details,
  };
  const valid = { rows: [assistant] };
  const invalid = { rows: [{ ...assistant, details: invalidDetails }] };
  checkFields(sharedAssistantListSchema, valid, invalid);
  checkFields(modelAssistantsSchema, valid, invalid);
}

/** Keep provider details on a model and its binding. */
function checkModels(): void
{
  const model = { id: 'model', details };
  const models = { models: [model] };
  const invalidModels = { models: [{ ...model, details: invalidDetails }] };
  checkFields(sharedAssistantModelsSchema, models, invalidModels);
  const binding = {
    kind: 'assistant', dependantId: 'assistant', task: 'chat', state: 'active',
    model: 'model', assistantCount: 1, details,
  };
  const invalidBinding = { ...binding, details: invalidDetails };
  checkFields(modelBindingSchema, binding, invalidBinding);
}

/** A nested key that resembles an inherited property must still reach the browser. */
function preserveNestedKeys(): void
{
  const extra = { ['__proto__']: details };
  const row = { assistantId: 'assistant', extra };
  const reply = { rows: [row] };
  expect(modelAssistantsSchema.parse(reply)).toStrictEqual(reply);
}

/** The key name must never allow a non-JSON value through the socket check. */
function rejectInvalidOwnKey(): void
{
  const event = { data: { ['__proto__']: invalidDetails } };
  const request = { type: 'validateEvent', event };
  expect(validateEventMessageSchema.safeParse(request).success).toBe(false);
}

/** Keep event selection in Events even if a number has overflowed during JSON parsing. */
function checkRegistryOrder(): void
{
  const event = { type: 'future.event', data: Number.POSITIVE_INFINITY };
  const request = { type: 'validateEvent', event };
  const checked = validateEventMessageSchema.parse(request);
  const result = parseEventByType(checked.event);
  expect(result).toMatchObject({ success: false, reason: 'unknown_event_type' });
}

/** Check nesting without using the JavaScript call stack for each level. */
function checkNestedEvent(): void
{
  let event: object = {};
  for (let depth = 0; depth < 10_000; depth++)
    event = [event];
  const request = { type: 'validateEvent', event };
  expect(validateEventMessageSchema.parse(request).event).toBe(event);
}

/** A value may appear in two fields as long as it does not contain itself. */
function checkSharedData(): void
{
  const event = { first: details, second: details };
  const valid = { type: 'validateEvent', event };
  const cycle: object[] = [];
  cycle.push(cycle);
  const invalid = { ...valid, event: cycle };
  checkFields(validateEventMessageSchema, valid, invalid);
}

it('preserves the event for validation and requires JSON', checkEvent);
it('checks extra chat fields', checkChat);
it('allows a pending message without attachments', checkPendingMessage);
it('checks extra assistant fields', checkAssistants);
it('checks extra model and binding fields', checkModels);
it('keeps nested keys on an assistant row', preserveNestedKeys);
it('checks every own event field', rejectInvalidOwnKey);
it('leaves event selection to the registry', checkRegistryOrder);
it('checks deeply nested events without recursion', checkNestedEvent);
it('accepts shared fields and rejects cycles', checkSharedData);
