/** @file Identify the initial hosted image check requested by a tool registration. */
import { z } from 'zod';

import { egressDestinationDataSchema } from '@opencrane/events-egress';

import { hostedImagePlatformSchema } from './platform.ts';

/** Require the first attempt to name the platform and the exact upstream host and port. */
export const hostedImageInstallationSchema = z.strictObject({
  attemptId: z.literal(1),
  platform: hostedImagePlatformSchema,
  upstream: egressDestinationDataSchema.pick({ host: true, port: true }),
});
