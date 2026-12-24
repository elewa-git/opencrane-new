/** @file Check saved human decisions independently of the approval card or permission rules. */
import { assert, it } from 'vitest';

import { approvalDecidedDataSchema } from '../src/approval-decision.ts';
import type { ApprovalDecidedData } from '../src/approval-decision.types.ts';

const identity = { approvalId: 'appr_1', decidedBy: 'mem_1' };
const approved = { ...identity, decision: 'approved' } as const satisfies ApprovalDecidedData;
const rejected = {
  ...identity, decision: 'rejected', reason: 'The quote has changed.',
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
  const invalid = [
    { ...approved, approvalId: '' },
    { ...approved, decidedBy: '' },
    { ...rejected, reason: '' },
    { ...identity, decision: 'cancelled' },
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
