/** @file Describe a checked viewing ticket and the notices Web uses to expire an image. */
import type { z } from 'zod';
import type { liveViewAdmissionSchema, viewLeaseNoticeSchema } from './live-view.ts';

/** Use the ticket only with the session returned by the same admission. */
export type LiveViewAdmission = z.infer<typeof liveViewAdmissionSchema>;

/** Only a valid lease carries the two times needed to calculate local expiry. */
export type LeaseNotice = z.infer<typeof viewLeaseNoticeSchema>;
