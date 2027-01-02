/** @file Pass a fixed refusal code from the inspection worker to the upload handler. */

import { z } from 'zod';

import { DocumentRefusal } from '@opencrane/events-files/names';

/** Share only these parser messages across the worker boundary. */
export const InspectionMessage = {
  /** Reject an unsupported file format without identifying the content. */
  UnsupportedFormat: 'Unsupported file type',
  /** Refuse active content or a document that exceeds the inspection limits. */
  UnsafeOffice: 'Unsafe Office document',
  /** Tell the caller the Office document could not be read. */
  InvalidOffice: 'Invalid Office document',
} as const;

const inspectionCause = z.object({ reason: z.enum(DocumentRefusal) });
type InspectionReason = z.infer<typeof inspectionCause>['reason'];

/** Reject a file with a reason that survives transfer between worker threads. */
export class InspectionRefusal extends Error
{
  /** Give the uploader a safe explanation without sharing the parser's error. */
  readonly reason: InspectionReason;

  /** Keep the reason available when the worker copies the error. */
  constructor(reason: InspectionReason, label: string = InspectionMessage.UnsafeOffice)
  {
    // Carry only a fixed code through the worker's standard Error serialisation.
    super(label, { cause: { reason } });
    this.reason = reason;
  }
}

/** Accept only known refusal reasons from inspection errors. */
export function inspectionReason(error: Error): InspectionReason
{
  if (!(error instanceof Error))
    return DocumentRefusal.InvalidFile;
  const cause = inspectionCause.safeParse(error.cause);
  if (cause.success)
    return cause.data.reason;
  return DocumentRefusal.InvalidFile;
}
