/** @file Rebuild what a person can see about a tool approval from its saved history. */
import {
  ApprovalChoice,
  ApprovalEventType,
  approvalDecidedDataSchema,
  approvalUsedDataSchema,
} from '@opencrane/events-tools-approvals/decision';
import { approvalCancelledDataSchema } from '@opencrane/events-tools-approvals';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { approvalCardsSchema } from '@opencrane/protocol-tools-approvals';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';

const states = approvalCardsSchema.element.shape.state.enum;

type RecordFields = Pick<ApprovalCard,
  'state' | 'requestedAt' | 'decidedAt' | 'usedAt' | 'endedAt' | 'cancelReason'>;

/** Show the time in UTC and keep the fractional seconds recorded in the original event. */
export function utcInstant(savedTime: string)
{
  if (savedTime.endsWith('Z'))
    return savedTime;
  const fractionMatch = savedTime.match(/\.(\d+)(?=[+-]\d{2}:\d{2}$)/u);
  const savedFraction = fractionMatch?.[1];
  const convertedTime = new Date(savedTime).toISOString();
  if (savedFraction === undefined)
    return convertedTime;
  const utcDateAndTime = convertedTime.slice(0, -5);
  return `${utcDateAndTime}.${savedFraction}Z`;
}

/** Read the request first, then apply decisions, uses and cancellations in stream order. */
export function approvalRecord(rows: StoredEvent[])
{
  const record: RecordFields = { state: states.requested,
    requestedAt: utcInstant(rows[0]!.event.time) };
  const uses: NonNullable<ApprovalCard['uses']> = [];
  let permitId: string | undefined;
  for (const { event } of rows.slice(1)) {
    const time = utcInstant(event.time);
    if (event.type === ApprovalEventType.Decided) {
      const { decision } = approvalDecidedDataSchema.parse(event.data);
      record.decidedAt ??= time;
      record.state = states.approved;
      if (decision === ApprovalChoice.Rejected) {
        record.state = states.denied;
        record.endedAt = time;
      }
    }
    if (event.type === ApprovalEventType.Used) {
      permitId = approvalUsedDataSchema.parse(event.data).permitId;
      record.state = states.outcome_unknown;
      // Keep the first use visible when a later attempt gets another permit.
      record.usedAt ??= time;
      uses.push({ permitId, usedAt: time });
    }
    if (event.type === ApprovalEventType.RetryRequested)
      record.state = states.approved;
    if (event.type === ApprovalEventType.Expired || event.type === ApprovalEventType.Cancelled) {
      record.state = event.type === ApprovalEventType.Expired ? states.expired : states.cancelled;
      record.endedAt = time;
      if (event.type === ApprovalEventType.Cancelled) {
        const { cancelReason } = approvalCancelledDataSchema.parse(event.data);
        if (cancelReason)
          record.cancelReason = cancelReason;
      }
    }
  }
  return { ...record, uses, permitId };
}
