/** @file Check saved human decisions independently of the approval card or permission rules. */
import { assert, it } from 'vitest';

import {
  approvalDecidedDataSchema,
  approvalExpiredDataSchema,
  approvalUsedDataSchema,
} from '../src/approval-decision.ts';
import type { ApprovalDecidedData } from '../src/approval-decision.types.ts';

const accepted = 'approved';
const refused = 'rejected';
const explanation = 'The quote has changed.';
const identity = { approvalId: 'appr_1', decidedBy: 'mem_1' };
const approved = { ...identity, decision: accepted } as const satisfies ApprovalDecidedData;
const rejected = {
  ...identity, decision: refused, reason: explanation,
} as const satisfies ApprovalDecidedData;

/** Keep the optional explanation and the original member identifier on replay. */
function acceptDecision(record: ApprovalDecidedData)
{
  const saved = approvalDecidedDataSchema.parse(record);
  assert.deepEqual(saved, record);
}

/** Refuse missing details, a cancellation and fields from another kind of record. */
function rejectInvalidDecisions()
{
  const emptyExplanation = '';
  const cancellation = 'cancelled';
  const invalid = [
    { ...approved, approvalId: '' },
    { ...approved, decidedBy: '' },
    { ...rejected, reason: emptyExplanation },
    { ...identity, decision: cancellation },
    { ...approved, permitId: 'permit_1' },
  ];
  for (const record of invalid)
  {
    const result = approvalDecidedDataSchema.safeParse(record);
    assert.isFalse(result.success);
  }
}

const decisions = [approved, rejected];

it.each(decisions)('keeps a saved $decision decision readable', acceptDecision);
it('rejects incomplete decisions and unrelated fields', rejectInvalidDecisions);

function checksUseAndExpiry()
{
  const expired = { approvalId: 'appr_1' };
  const used = { ...expired, permitId: 'permit_1' };
  assert.deepEqual(approvalExpiredDataSchema.parse(expired), expired);
  assert.deepEqual(approvalUsedDataSchema.parse(used), used);
  assert.isFalse(approvalExpiredDataSchema.safeParse(used).success);
  assert.isFalse(approvalUsedDataSchema.safeParse(expired).success);
}

it('requires a permit only on the record of use', checksUseAndExpiry);
