import { assert, expect, it } from 'vitest';
import { integrationFactsSchema } from '../src/integrations.ts';
import {
  modelAccessCandidatesQuerySchema,
  modelAccessChangeSchema,
  modelAccessCommandSchema,
  modelAccessGrantSchema,
  modelAccessReceiptSchema,
  modelAccessWriteReplySchema,
} from '../src/model-access.ts';

const receipt = {
  status: 'appended', modelId: 'model-a', commandId: 'original',
  operation: 'grant.given', sequence: 9, changeId: 'grant-change',
};

/** The browser needs the complete receipt before checking a saved command. */
function acceptsReceipt()
{
  for (const operation of ['grant.given', 'grant.revoked'])
  {
    const saved = { ...receipt, operation };
    expect(modelAccessWriteReplySchema.parse(saved)).toEqual(saved);
    expect(modelAccessReceiptSchema.parse(saved)).toEqual(saved);
  }
  const applying = { ...receipt, currentSequence: 9, projection: { content: 'current', iam: 'applying' } };
  expect(modelAccessChangeSchema.parse(applying)).toEqual(applying);
}

/** A malformed receipt may supply an error status but never proof of a grant. */
function rejectsFalseReceipts()
{
  const extra = { ...receipt, extra: 'discard this' };
  const wrong = { ...receipt, operation: 'grant.updated' };
  const incomplete = { status: 'appended', commandId: 'original' };
  for (const value of [extra, wrong, incomplete])
  {
    const checked = modelAccessWriteReplySchema.parse(value);
    expect(checked).toEqual({ status: 'appended' });
    expect(modelAccessReceiptSchema.safeParse(value).success).toBe(false);
  }
}

/** Keep a recognised refusal independent of optional extra fields. */
function distinguishesRefusals()
{
  const stale = { status: 'conflict', reason: 'target_changed' };
  expect(modelAccessWriteReplySchema.parse({ ...stale, detail: 'ignored' })).toEqual(stale);
  for (const status of ['no_effect', 'unavailable', 'other'])
    expect(modelAccessWriteReplySchema.parse({ status })).toEqual({ status });
  expect(modelAccessWriteReplySchema.safeParse({ ...stale, reason: 0 }).success).toBe(false);
  expect(modelAccessWriteReplySchema.safeParse({}).success).toBe(false);
}

it('keeps both operations and waits for the two recorded permission updates', acceptsReceipt);
it('never upgrades incomplete proof into a saved model grant', rejectsFalseReceipts);
it('checks the error status and optional reason separately', distinguishesRefusals);

/** Preserve the recipient names used by the model editor and the saved tool audience. */
function checkRecipientChoices()
{
  const recipients = ['member', 'team', 'assistant'];
  const names = { member: 'member', team: 'team', assistant: 'assistant' };
  const allowedFor = integrationFactsSchema.shape.allowedFor;
  const grant = allowedFor.shape.grants.element;
  assert.deepEqual(grant.shape.granteeKind.options, recipients);
  assert.deepEqual(modelAccessCandidatesQuerySchema.shape.kind.options, recipients);
  assert.deepEqual(modelAccessCommandSchema.shape.granteeKind.options, recipients);
  assert.deepEqual(modelAccessGrantSchema.shape.granteeKind.enum, names);
}

it('keeps the recipient choices stable for models and tools', checkRecipientChoices);

/** Preserve the recorded grant operations and the resulting states shown in Web. */
function checkGrantChanges()
{
  const operations = ['grant.given', 'grant.revoked'];
  const states = ['granted', 'revoked'];
  const names = { granted: 'granted', revoked: 'revoked' };
  const allowedFor = integrationFactsSchema.shape.allowedFor;
  const grant = allowedFor.shape.grants.element;
  assert.deepEqual(modelAccessReceiptSchema.shape.operation.options, operations);
  assert.deepEqual(grant.shape.state.options, states);
  assert.deepEqual(modelAccessGrantSchema.shape.state.enum, names);
}

it('distinguishes recorded operations from displayed grant states', checkGrantChanges);

/** Keep the exact command and progress keys used by the browser's model editor. */
function checkAccessChoices()
{
  const sources = ['direct', 'group', 'assistant'];
  const actions = { grant: 'grant', revoke: 'revoke' };
  const progress = { current: 'current', applying: 'applying' };
  const saved = 'appended';
  assert.deepEqual(modelAccessGrantSchema.shape.source.options, sources);
  assert.deepEqual(modelAccessCommandSchema.shape.action.enum, actions);
  assert.deepEqual(modelAccessGrantSchema.shape.projection.enum, progress);
  assert.equal(modelAccessReceiptSchema.shape.status.value, saved);
}

/** Keep dotted model names valid and refuse an incomplete or extended progress report. */
function checkChangeFields()
{
  const modelId = 'provider.model-v1';
  const fields = { ...receipt, modelId, currentSequence: 9 };
  const content = 'current';
  const iam = 'applying';
  const projection = { content, iam };
  const complete = { ...fields, projection };
  const missing = { ...fields, projection: { content } };
  const extra = { ...fields, projection: { ...projection, other: content } };
  const invalid = { ...complete, modelId: 'provider/model-v1' };
  const result = modelAccessChangeSchema.parse(complete);
  assert.deepEqual(result, complete);
  for (const input of [missing, extra, invalid])
  {
    const checked = modelAccessChangeSchema.safeParse(input);
    assert.isFalse(checked.success);
  }
}

it('preserves the access sources, editor commands and change statuses', checkAccessChoices);
it('requires a valid model and both progress fields only', checkChangeFields);
