/** @file Check a pending tool approval against its routine before recording expiry. */
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { readApproval } from '@opencrane/tools-approval-decisions';
import { readRoutineApproval } from '@opencrane/budgets-stop-evidence/routine-approval';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { RoutineEventType } from '@opencrane/events-routines-records';
import { ApprovalEventType } from '@opencrane/events-tools-approvals/decision';
import { ApprovalSettlement } from '@opencrane/protocol-tools-call-status/frames';
import { AppendStatus } from '@opencrane/event-store-receipts';

import { claimId, evidenceReference } from '../command-inputs.ts';
import { RoutineReply, appendTimeoutMs, evidenceTimeoutMs } from '../choices.ts';

const SnapshotMethod = {
  ReadEvent: 'readEvent',
  ReadStream: 'readStream',
  Append: 'append',
} as const;

type ExpiryOptions = { enabled?: boolean; replay?: boolean; now?: () => Date };
const inputSchema = z.strictObject({
  routineId: claimId, occurrenceId: claimId, request: evidenceReference,
});
type Input = z.infer<typeof inputSchema>;
const unchanged = { status: RoutineReply.Unchanged };

// Validate a proposed expiry with the same reader as Stop, without saving it first.
// Limit every read to the captured log position; the proposed row exists only in this view.
/** Expose a fixed view of the log that can also include one proposed expiry. */
function evidenceView(store: EventStore, through: number, proposed?: StoredEvent)
{
  /** Read only events in the snapshot or the single proposed event. */
  async function readEvent(position: number, deadline?: number)
  {
    if (proposed?.sequence === position)
      return proposed;
    if (position > through)
      throw new Error('Evidence outside snapshot');
    return store.readEvent(position, deadline);
  }
  /** Stop at the captured position and include the proposal only on its own stream. */
  async function* readStream(subject: string, from = 1, deadline?: number)
  {
    for await (const row of store.readStream(subject, from, deadline)) {
      if (row.sequence > through)
        break;
      yield row;
    }
    if (proposed?.event.subject === subject && proposed.sequence >= from)
      yield proposed;
  }
  /** Prevent the approval check from saving anything through this view. */
  function refuseAppend(): never
  {
    throw new Error('Read-only evidence');
  }
  /** Route history reads through the snapshot and block appends. */
  function get<Field extends keyof EventStore>(target: EventStore, property: Field)
  {
    if (property === SnapshotMethod.ReadEvent)
      return readEvent;
    if (property === SnapshotMethod.ReadStream)
      return readStream;
    if (property === SnapshotMethod.Append)
      return refuseAppend;
    const value: EventStore[Field] = Reflect.get(target, property);
    return value;
  }
  return new Proxy(store, { get });
}

/** Verify the terminal decision against the routine as it stood before that decision. */
async function validate(store: EventStore, silo: string, input: Input,
  terminal: StoredEvent, deadline: number)
{
  const rows = await history(store, `routine-${input.routineId}`, silo, deadline);
  let state: RoutineState | undefined;
  let claimPosition = 0;
  const completed = new Map<string, NonNullable<RoutineState['activeRun']>>();
  for (const row of rows) {
    if (row.sequence >= terminal.sequence)
      break;
    state = foldRoutineHistory(state, row.event, completed);
    if (row.event.type === RoutineEventType.Due)
      claimPosition = row.sequence;
  }
  if (state?.activeRun?.occurrenceId !== input.occurrenceId) {
    throw new Error('Changed occurrence');
  }
  const cause = { eventId: terminal.event.id, position: terminal.sequence };
  await readRoutineApproval(store, state, cause, claimPosition, deadline);
}

/** Confirm a saved decision or prepare a conditional expiry for the original request. */
async function inspect(store: EventStore, silo: string, input: Input, now: Date,
  deadline: number)
{
  const through = await store.head(undefined, deadline);
  const snapshot = evidenceView(store, through);
  const requested = await snapshot.readEvent(input.request.position, deadline);
  const request = toolApprovalRequestedDataSchema.parse(requested.event.data);
  const subject = `approval-${request.approvalId}`;
  const rows = await history(snapshot, subject, silo, deadline);
  if (requested.event.type !== ApprovalEventType.Requested || requested.event.silo !== silo ||
      requested.event.subject !== subject || requested.event.id !== input.request.eventId ||
      !isDeepStrictEqual(rows[0], requested)) {
    throw new Error('Changed request');
  }
  const current = await readApproval(snapshot, silo, request.approvalId,
    { now, deadline, deferInvalidation: true });
  if (current.state === ApprovalSettlement.Expired || current.state === ApprovalSettlement.Denied) {
    const terminal = rows.at(-1)!;
    await validate(snapshot, silo, input, terminal, deadline);
    return { status: RoutineReply.Confirmed, eventId: terminal.event.id, position: terminal.sequence };
  }
  if (current.invalidation?.type !== ApprovalEventType.Expired)
    return unchanged;
  const event = envelope(silo, subject, ApprovalEventType.Expired, { approvalId: request.approvalId },
    `routine-expiry-${requested.event.id}`, now);
  const proposed = { event, sequence: through + 1 };
  const proposedView = evidenceView(store, through, proposed);
  await validate(proposedView, silo, input, proposed, deadline);
  return { status: RoutineReply.Ready, event, expectedSequence: current.sequence };
}

/** Expire one saved Ask internally. Stop and budget cleanup are separate commands. */
export async function expireRoutineApproval(store: EventStore, silo: string, raw: Input,
  options: ExpiryOptions = {})
{
  if (options.enabled !== true || options.replay === true)
    return { status: RoutineReply.Disabled };
  try {
    const input = inputSchema.parse(raw);
    const now = options.now?.() ?? new Date();
    const deadline = performance.now() + evidenceTimeoutMs;
    const checked = await inspect(store, silo, input, now, deadline);
    if (checked.status !== RoutineReply.Ready)
      return checked;
    const command = { event: checked.event, expectedSequence: checked.expectedSequence,
      deadline: performance.now() + appendTimeoutMs, historyChecked: true as const };
    const result = await store.append(command);
    if (result.status === AppendStatus.Appended && result.outcome?.kind === AppendStatus.Appended) {
      // Keep the acknowledged reference available for Stop even if later reads fail.
      // Require a new append; duplicate recovery does not prove this proposed event was saved.
      return {
        status: RoutineReply.Confirmed,
        eventId: checked.event.id,
        position: result.sequence,
      };
    }
    if (result.status !== AppendStatus.Appended && result.status !== AppendStatus.Conflict) {
      throw new Error('Expiry not saved');
    }
    // Read any competing decision or use. Never make a second append in this command.
    const saved = await inspect(store, silo, input, now, deadline);
    if (saved.status === RoutineReply.Ready)
      return unchanged;
    return saved;
  } catch {
    throw new Error('Routine approval expiry refused');
  }
}
