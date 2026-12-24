/** @file Validate the operator settings and the saved attempt before opening image files. */
import { z } from 'zod';

import { hostedImagePlatformSchema } from '@opencrane/events-tools-registration/platform';

/** Stop a signature file before it exceeds the trusted reader's byte limit. */
export const maximumSignatureBytes = 64 * 1024;

/** Limit each manifest and configuration file independently. */
export const maximumDescriptorBytes = 1024 * 1024;

/** Limit a single layer before reading its contents. */
export const maximumLayerBytes = 32 * 1024 * 1024;

/** Reject images whose checked bytes exceed the worker's allowance. */
export const maximumImageBytes = 128 * 1024 * 1024;

/** Keep the worker and the verifier within the same layer count. */
export const maximumLayers = 64;

/** Require a manifest for one image when verifying it and when rebuilding the licence scan. */
export const manifestFormat = 'application/vnd.oci.image.manifest.v1+json';

/** Identify the detached signature when the verifier asks the reader for a file. */
export const signatureResource = 'signature';

/** Keep the algorithm with a blob digest until looking up its local file. */
export const blobPrefix = 'sha256:';

/** Identify the check that refused the image, including when a later check repeats it. */
export const HostedImageRefusal = {
  /** The publisher, signature or signed image identity did not match. */
  Signature: 'signature_refused',
  /** The image contents did not match the signed manifest. */
  Image: 'image_refused',
  /** The package inventory or its licence review failed. */
  Licence: 'licence_refused',
} as const;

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
