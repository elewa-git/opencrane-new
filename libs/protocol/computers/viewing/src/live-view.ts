/** @file Keep the desktop viewer and Server on the same ticket and permission time limits. */
import { z } from 'zod';

import { viewLeaseMs, ViewLeaseStatus } from './lease-values.ts';

/** Only Server can issue a viewing ticket for the current conversation. */
export const liveViewAdmissionSchema = z.object({
  ticket: z.string().min(1),
  sessionId: z.string().min(1),
});

const paused = z.strictObject({ lease: z.literal(ViewLeaseStatus.Paused) });
const permitted = z.strictObject({
  lease: z.literal(ViewLeaseStatus.Valid),
  at: z.int().nonnegative(),
  until: z.int().positive(),
});

/** Measure the permission period on Server's clock, independent of transport delay. */
function _withinLease(notice: z.infer<typeof permitted>): boolean
{
  const remaining = notice.until - notice.at;
  return remaining > 0 && remaining <= viewLeaseMs;
}

const notices = [paused, permitted.refine(_withinLease)] as const;

/** Reject extra fields or invalid times before renewing permission to show the desktop. */
export const viewLeaseNoticeSchema = z.discriminatedUnion('lease', notices);
