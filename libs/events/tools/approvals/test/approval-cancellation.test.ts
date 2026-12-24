/** @file Preserve the reasons saved by earlier tool approval writers. */
import { assert, it } from 'vitest';

import { approvalCancelledDataSchema } from '../src/approval-cancellation.ts';

const approvalId = 'appr_1';
const reasons = [
  'turn_ended', 'turn_stopped', 'new_message', 'new_turn', 'conversation_closed',
  'unpublished', 'connection_changed', 'policy_changed', 'grant_revoked',
  'schema_changed', 'profile_changed', 'takeover',
] as const;

/** Replay records written before a cancellation carried its reason. */
function withoutReason()
{
  const saved = { approvalId };
  const parsed = approvalCancelledDataSchema.parse(saved);
  assert.deepEqual(parsed, saved);
}

/** Compare literal wire examples with the parsed record, including the reason. */
function withReason(cancelReason: typeof reasons[number])
{
  const saved = { approvalId, cancelReason };
  const parsed = approvalCancelledDataSchema.parse(saved);
  assert.deepEqual(parsed, saved);
}

/** Keep expiry, invalid approval IDs and unexpected fields out of cancellations. */
function rejectOtherRecords()
{
  const expiry = 'expired';
  const permissionToRun = 'allow';
  const cases = [
    { approvalId: '' },
    { approvalId, cancelReason: expiry },
    { approvalId, cancelReason: null },
    { approvalId, decision: permissionToRun },
  ];
  for (const record of cases)
  {
    const result = approvalCancelledDataSchema.safeParse(record);
    assert.isFalse(result.success);
  }
}

it('reads cancellations written without a reason', withoutReason);
it.each(reasons)('preserves the saved cancellation reason %s', withReason);
it('rejects other records', rejectOtherRecords);
