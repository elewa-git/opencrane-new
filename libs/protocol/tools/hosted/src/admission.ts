/** @file Check the image admission reply shared by Server, Ops and the installation screen. */
import { z } from 'zod';

import { hostedImageCheckedSchema } from '@opencrane/events-tools-images';

/** Identify the queued image and include its check results when the scanner has replied. */
export const hostedAdmissionSchema = z.strictObject({
  ...hostedImageCheckedSchema.shape,
  queuedAt: z.iso.datetime(),
  status: z.enum(['checking', 'rejected', 'unavailable', 'admitted', 'expired']),
  checks: hostedImageCheckedSchema.shape.checks.optional(),
});
