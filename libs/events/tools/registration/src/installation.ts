/** @file Identify the initial hosted image check requested by a tool registration. */
import { z } from 'zod';

import { egressDestinationDataSchema } from '@opencrane/events-egress';

// Keep the whole request together so older registrations cannot look newly queued.
/** Require the first attempt to name the platform and the exact upstream host and port. */
export const hostedImageInstallationSchema = z.strictObject({
  attemptId: z.literal(1),
  platform: z.enum(['linux/amd64', 'linux/arm64']),
  upstream: egressDestinationDataSchema.pick({ host: true, port: true }),
});
