/** @file Report what the event log confirmed, keeping retry history out of serialised replies. */
import { types } from 'node:util';

import { AppendRecovery, AppendStatus } from '@opencrane/event-store-receipts';
import type {
  AppendFailure,
  AppendRefusalReason,
  CheckedRejection,
} from '@opencrane/event-store-receipts/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import { sameCommand, type StoredEvent } from './contract.ts';
import type { AppendOutcome, AppendResult } from './models/append-result.model.ts';

/** Describe an uncertain write without converting arbitrary cancellation data to text. */
const unavailableMessage = 'Event append unavailable';

/** Confirm the new position acknowledged by the event log. */
export function confirmedAppend(sequence: number): AppendResult
{
  const result = { status: AppendStatus.Appended, sequence };
  const outcome = { kind: AppendStatus.Appended };
  return appendResult(result, outcome);
}

/** Return the original position when a retry finds the same command. */
export function savedAppend(saved: StoredEvent): AppendResult
{
  const result = { status: AppendStatus.Appended, sequence: saved.sequence };
  const outcome = { kind: AppendRecovery.DuplicateSaved, saved };
  return appendResult(result, outcome);
}

/** Keep a failed read or publish uncertain until the caller can recover the command. */
export function unavailableAppend(cause: unknown, possiblyPublished: boolean,
  kind: AppendFailure = AppendRecovery.TransportFailure): AppendResult
{
  // A revoked proxy throws if we inspect its prototype or try to convert it to text.
  let reason: Error | string;
  if (typeof cause === 'string' || types.isNativeError(cause))
    reason = cause;
  else if (cause === undefined)
    reason = new Error(unavailableMessage);
  else
    reason = new Error(unavailableMessage, { cause });
  const result = { status: AppendStatus.Unavailable, cause: reason };
  const outcome = { kind, possiblyPublished };
  return appendResult(result, outcome);
}

/** Explain a refusal without discarding evidence of an earlier publish. */
export function rejectedAppend(reason: AppendRefusalReason,
  possiblyPublished = false): AppendResult
{
  const result = { status: AppendStatus.Rejected, reason };
  const outcome = { kind: AppendStatus.Rejected, reason, possiblyPublished };
  return appendResult(result, outcome);
}

/** Look up a matching command before publishing the event a second time. */
export async function previousAppend(rows: AsyncIterable<StoredEvent>, event: EventEnvelope)
{
  for await (const row of rows) {
    if (sameCommand(row.event, event)) {
      return savedAppend(row);
    }
  }
  return undefined;
}

/** Collect intervening events after a failed condition and recover any earlier success. */
export async function recoverAppend(rows: AsyncIterable<StoredEvent>, event: EventEnvelope,
  expectedSequence: number, possiblyPublished: boolean): Promise<AppendResult>
{
  const changes: StoredEvent[] = [];
  try {
    for await (const row of rows) {
      if (sameCommand(row.event, event)) {
        return savedAppend(row);
      }
      if (row.sequence > expectedSequence)
        changes.push(row);
    }
    let kind: CheckedRejection;
    if (changes.length > 0) {
      kind = AppendRecovery.Changed;
    } else {
      kind = AppendRecovery.Unchanged;
    }
    const outcome = { kind, rows: changes, possiblyPublished } as const;
    if (possiblyPublished) {
      const cause = new Error('Earlier publish unresolved');
      const result = { status: AppendStatus.Unavailable, cause };
      return appendResult(result, outcome);
    }
    const result = { status: AppendStatus.Conflict };
    return appendResult(result, outcome);
  } catch (cause) {
    // Preserve earlier lost replies even though this particular attempt was rejected.
    return unavailableAppend(cause, possiblyPublished, AppendRecovery.Unconfirmed);
  }
}

/** Keep evidence for local recovery out of the receipt sent to callers. */
function appendResult(result: AppendResult, outcome: AppendOutcome): AppendResult
{
  const descriptor = { value: outcome, enumerable: false };
  Object.defineProperty(result, 'outcome', descriptor);
  return result;
}
