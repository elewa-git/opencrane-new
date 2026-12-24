/** @file Validate the operator settings and the saved attempt before opening image files. */
import { z } from 'zod';

import { hostedImagePlatformSchema } from '@opencrane/events-tools-registration/platform';

/** Match the lowercase digest used in saved attempts and directory names. */
export const digest = /^[a-f0-9]{64}$/u;

/** Require an algorithm prefix on image files named by the manifest. */
export const blob = /^sha256:[a-f0-9]{64}$/u;

const text = z.string();
const digestSchema = text.regex(digest);
const blobSchema = text.regex(blob);
const pathSchema = text.min(1);
const number = z.number();
const integer = number.int();
const positiveNumber = integer.positive();

/** Identify the image, platform and attempt the dispatcher may prepare. */
export const attemptSchema = z.object({
  silo: text,
  serverId: text,
  attemptId: positiveNumber,
  imageDigest: digestSchema,
  platform: hostedImagePlatformSchema,
});

/** Read trusted paths and the publisher, scanner and tool settings for one silo. */
export const configurationSchema = z.object({
  silo: pathSchema,
  bundleDirectory: pathSchema,
  trust: z.object({
    version: positiveNumber,
    repository: pathSchema,
    publicKey: pathSchema,
    revoked: z.literal(false),
  }),
  scanner: z.object({
    url: pathSchema,
    caFile: pathSchema,
    privateKeyPath: pathSchema,
    issuer: pathSchema,
    imageDigest: blobSchema,
    manifestDigest: blobSchema,
  }),
  tools: z.object({
    cosign: pathSchema,
    syft: pathSchema,
    osiPath: pathSchema,
    reviewPath: pathSchema,
    binaryPath: pathSchema,
    databasePath: pathSchema,
    databaseDigest: digestSchema,
  }),
});

const maximumLayers = 64;
const layerSchema = z.object({
  digest: blobSchema,
  mediaType: text,
  size: integer.nonnegative(),
});
const layers = z.array(layerSchema);
const requiredLayers = layers.min(1);

/** Bound the number of layers and check how each layer names its file. */
export const manifestSchema = z.object({ layers: requiredLayers.max(maximumLayers) });

/** Read the ordered digests for the uncompressed image layers. */
export const imageConfigSchema = z.object({ rootfs: z.object({ diff_ids: z.array(text) }) });
