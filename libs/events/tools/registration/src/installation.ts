/** @file Identify the initial hosted image check requested by a tool registration. */
import { z } from 'zod';

import { egressDestinationDataSchema } from '@opencrane/events-egress';

/** Name the platforms that a hosted tool image can target inside the silo. */
export const HostedImagePlatform = {
  /** Run a 64-bit x86 Linux image. */
  LinuxAmd64: 'linux/amd64',
  /** Run a 64-bit Arm Linux image. */
  LinuxArm64: 'linux/arm64',
} as const;

const supportedPlatforms = Object.values(HostedImagePlatform);

/** Require the first attempt to name the platform and the exact upstream host and port. */
export const hostedImageInstallationSchema = z.strictObject({
  attemptId: z.literal(1),
  platform: z.enum(supportedPlatforms),
  upstream: egressDestinationDataSchema.pick({ host: true, port: true }),
});
