/** @file Check the results that callers see after a conditional write to the event log. */
import { deepStrictEqual } from 'node:assert';
import { test } from 'vitest';

import { AppendRecovery, AppendRefusal, AppendStatus } from '../src/append-receipt.ts';

test('a caller can distinguish an uncertain write from a conflict or a refusal', publicResults);

function publicResults()
{
  const example = {
    Appended: 'appended',
    Conflict: 'conflict',
    Unavailable: 'unavailable',
    Rejected: 'rejected',
  };
  deepStrictEqual(AppendStatus, example);
}

test('a refusal explains whether the event or its identifier was invalid', refusalReasons);

function refusalReasons()
{
  const example = {
    InvalidEvent: 'invalid_event',
    DuplicateId: 'duplicate_id',
  };
  deepStrictEqual(AppendRefusal, example);
}

test('recovery distinguishes a saved command, intervening changes and a lost reply', recoveryEvidence);

function recoveryEvidence()
{
  const example = {
    DuplicateSaved: 'duplicate_saved',
    Unchanged: 'conditional_rejection_unchanged',
    Changed: 'conditional_rejection_changed',
    Unconfirmed: 'conditional_rejection_unknown',
    TransportFailure: 'transport_failure',
  };
  deepStrictEqual(AppendRecovery, example);
}
