/** @file Identify the Linux image architectures a hosted tool can run on. */
import { z } from 'zod';

/** Name the platforms that a hosted tool image can target inside the silo. */
export const HostedImagePlatform = {
  /** Run a 64-bit x86 Linux image. */
  LinuxAmd64: 'linux/amd64',
  /** Run a 64-bit Arm Linux image. */
  LinuxArm64: 'linux/arm64',
} as const;

const supportedPlatforms = Object.values(HostedImagePlatform);

/** Check that a scan and the resulting workload target a supported Linux architecture. */
export const hostedImagePlatformSchema = z.enum(supportedPlatforms);
