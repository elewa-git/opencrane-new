/** @file Check the model editor can distinguish a saved grant from an incomplete reply. */
import { assert, it } from 'vitest';

import {
  modelAccessChangeSchema,
  modelAccessCommandSchema,
  modelAccessGrantSchema,
  modelAccessReceiptSchema,
  modelAccessWriteReplySchema,
} from '@opencrane/protocol-models-access';

const appended = 'appended';
const given = 'grant.given';
const revoked = 'grant.revoked';
const operations = [given, revoked] as const;
const receipt = {
  status: appended,
  modelId: 'model-a',
  commandId: 'original',
  operation: given,
  sequence: 9,
  changeId: 'grant-change',
} as const;

/** The browser needs the complete receipt before checking a saved command. */
function acceptsReceipt()
{
  for (const operation of operations)
  {
    const saved = { ...receipt, operation };
    const writeReply = modelAccessWriteReplySchema.parse(saved);
    const checked = modelAccessReceiptSchema.parse(saved);
    assert.deepEqual(writeReply, saved);
    assert.deepEqual(checked, saved);
  }
  const projection = { content: 'current', iam: 'applying' } as const;
  const applying = { ...receipt, currentSequence: 9, projection };
  const change = modelAccessChangeSchema.parse(applying);
  assert.deepEqual(change, applying);
}

/** A malformed receipt may supply an error status but never proof of a grant. */
function rejectsFalseReceipts()
{
  const unexpected = 'grant.updated';
  const extra = { ...receipt, extra: 'discard this' };
  const wrong = { ...receipt, operation: unexpected };
  const incomplete = { status: appended, commandId: 'original' };
  const unconfirmed = { status: appended };
  for (const value of [extra, wrong, incomplete])
  {
    const checked = modelAccessWriteReplySchema.parse(value);
    const proof = modelAccessReceiptSchema.safeParse(value);
    assert.deepEqual(checked, unconfirmed);
    assert.isFalse(proof.success);
  }
}

/** Keep a recognised refusal independent of optional extra fields. */
function distinguishesRefusals()
{
  const conflict = 'conflict';
  const targetChanged = 'target_changed';
  const stale = { status: conflict, reason: targetChanged };
  const extra = { ...stale, detail: 'ignored' };
  const checked = modelAccessWriteReplySchema.parse(extra);
  assert.deepEqual(checked, stale);
  const replies = ['no_effect', 'unavailable', 'other'];
  for (const status of replies)
  {
    const reply = { status };
    const refusal = modelAccessWriteReplySchema.parse(reply);
    assert.deepEqual(refusal, reply);
  }
  const malformed = { ...stale, reason: 0 };
  const invalidReason = modelAccessWriteReplySchema.safeParse(malformed);
  const missingStatus = modelAccessWriteReplySchema.safeParse({});
  assert.isFalse(invalidReason.success);
  assert.isFalse(missingStatus.success);
}

it('keeps both operations and waits for the two recorded permission updates', acceptsReceipt);
it('never upgrades incomplete proof into a saved model grant', rejectsFalseReceipts);
it('checks the error status and optional reason separately', distinguishesRefusals);

/** Keep the exact command and progress keys used by the browser's model editor. */
function checkAccessChoices()
{
  const sources = ['direct', 'group', 'assistant'];
  const actions = { grant: 'grant', revoke: 'revoke' };
  const progress = { current: 'current', applying: 'applying' };
  assert.deepEqual(modelAccessGrantSchema.shape.source.options, sources);
  assert.deepEqual(modelAccessCommandSchema.shape.action.enum, actions);
  assert.deepEqual(modelAccessGrantSchema.shape.projection.enum, progress);
  assert.equal(modelAccessReceiptSchema.shape.status.value, appended);
}

/** Keep dotted model names valid and refuse an incomplete or extended progress report. */
function checkChangeFields()
{
  const modelId = 'provider.model-v1';
  const fields = { ...receipt, modelId, currentSequence: 9 };
  const content = 'current';
  const iam = 'applying';
  const projection = { content, iam } as const;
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
