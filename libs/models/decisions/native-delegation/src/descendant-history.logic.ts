/**
 * @file
 * Keep a short summary of the turns and delegated work on each computer.
 *
 * Admission and later calls read this summary to find the original turn, its delegated work and how
 * much of it is still open.
 */
import { isDeepStrictEqual } from 'node:util';

import {
  ComputerTurnEventType,
  nativeDelegationTask,
} from '@opencrane/events-computers/delegation';
import { computerSummary } from '@opencrane/auth-computers/summary';
import {
  computerTurnStartedDataSchema,
  computerTurnClosedDataSchema,
} from '@opencrane/events-computers-turns';
import { parseEventByType } from '@opencrane/events/parse';
import type { SummaryKind } from '@opencrane/event-store-reads-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';

import type { AdmissionSummary, SavedDescendant } from './native-call.types.ts';

/** Report a saved record that disagrees with the one now requested. */
export const admissionConflictMessage = 'Admission conflict';

/** Report a saved delegation that cannot be read. */
export const invalidDescendantMessage = 'Invalid descendant record';

/** Identify signed delegation decisions and their history summary. */
export const descendantAdmission = 'descendant-admission';

/** Start each computer’s admission history with no delegated turns. */
function emptyAdmissions(): AdmissionSummary
{
  return { computer: computerSummary.empty(), descendants: new Map<string, SavedDescendant>() };
}

/** Keep each delegated start and accept a close only for the same saved details. */
function addAdmission(summary: AdmissionSummary, row: StoredEvent)
{
  computerSummary.add(summary.computer, row);
  const type = row.event.type;
  if (type !== ComputerTurnEventType.Started && type !== ComputerTurnEventType.Closed) {
    return;
  }
  const fields = computerTurnStartedDataSchema.safeParse(row.event.data);
  if (type === ComputerTurnEventType.Started && fields.success &&
      fields.data.task === nativeDelegationTask) {
    if (!parseEventByType(row.event).success) {
      throw new Error(invalidDescendantMessage);
    }
    const previous = summary.descendants.get(fields.data.delegationId);
    if (previous) {
      if (!isDeepStrictEqual(previous.binding, fields.data)) {
        throw new Error(admissionConflictMessage);
      }
      return;
    }
    const descendant = { start: row, binding: fields.data, closed: false };
    summary.descendants.set(fields.data.delegationId, descendant);
    return;
  }
  if (type !== ComputerTurnEventType.Closed) {
    return;
  }
  const closed = computerTurnClosedDataSchema.parse(row.event.data);
  if (closed.task !== nativeDelegationTask) {
    return;
  }
  if (!parseEventByType(row.event).success) {
    throw new Error(invalidDescendantMessage);
  }
  const { status, ...binding } = closed;
  const previous = summary.descendants.get(binding.delegationId);
  if (!previous || !isDeepStrictEqual(previous.binding, binding)) {
    throw new Error('Descendant close binding mismatch');
  }
  previous.closed = true;
}

/** Estimate the memory needed to retain this computer’s turn history. */
function admissionSize(summary: AdmissionSummary)
{
  const turnBytes = summary.computer.turns.size * 4_096;
  const descendantBytes = summary.descendants.size * 8_192;
  return turnBytes + descendantBytes;
}

/** Retain recent Computer turns and delegation records for checks and retry recovery. */
export const admissions: SummaryKind<AdmissionSummary> = {
  name: descendantAdmission, keep: 64,
  empty: emptyAdmissions, add: addAdmission,
  budget: { limit: 48 * 1024 * 1024, size: admissionSize } };
