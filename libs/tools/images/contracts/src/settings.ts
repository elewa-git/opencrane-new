/** @file Validate the operator settings and the saved attempt before opening image files. */
import { z } from 'zod';

import { AppendStatus } from '@opencrane/event-store-receipts';
import { hostedImagePlatformSchema } from '@opencrane/events-tools-registration/platform';

const scannerProtocol = 'https:';
const scannerRoute = '/scan/image-part';

/** Require the private image route before the worker opens credentials or sends any bytes. */
export function isScannerEndpoint(endpoint: URL): boolean
{
  return endpoint.protocol === scannerProtocol && !endpoint.username && !endpoint.password &&
    !endpoint.search && !endpoint.hash && endpoint.pathname === scannerRoute;
}

/** Tell the private worker whether this caller may begin the saved attempt. */
export const ImageClaimStatus = {
  /** The caller saved its own claim and may start the scan. */
  Claimed: 'claimed',
  /** The same image attempt already has a saved result. */
  Completed: 'completed',
  /** Another worker may own this attempt, or the claim could not be confirmed. */
  Unavailable: AppendStatus.Unavailable,
} as const;

/** Describe the scanner's verdict before it becomes an image receipt. */
export const MalwareVerdict = {
  /** No part reported an infection and the evidence is still valid. */
  Clean: 'clean',
  /** At least one part reported an infection. */
  Infected: 'infected',
  /** No reliable verdict was available for every part. */
  Unavailable: 'unavailable',
} as const;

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

/**
 * Cap the output of a single scanner process.
 * Grype accepts no more inventory bytes than Syft can return.
 */
export const maximumScannerOutputBytes = 16 * 1024 * 1024;

/** Limit each file request or scanner process to one minute. */
export const scannerTimeoutMs = 60_000;

/** Stop trusting scanner data one day after its database was updated, even on a fresh scan. */
export const databaseLifetimeMs = 86_400_000;

/** Identify the Syft release whose inventory the licence receipt and Grype share. */
export const syftVersion = '1.54.0';

/**
 * Name the layer formats a publisher can sign.
 * Each scanner still chooses which formats it can open safely.
 */
export const LayerFormat = {
  /** Store a tar archive without compression. */
  Tar: 'application/vnd.oci.image.layer.v1.tar',
  /** Store a tar archive with gzip compression. */
  Gzip: 'application/vnd.oci.image.layer.v1.tar+gzip',
  /** Recognise Zstandard in a signed manifest even though the malware check refuses it. */
  Zstandard: 'application/vnd.oci.image.layer.v1.tar+zstd',
} as const;

/** Limit a single extracted file before it enters the private image scanner. */
export const maximumPartBytes = 20 * 1024 * 1024;

/** Require version 2 of the image manifest for both verification and scanning. */
export const manifestVersion = 2;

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
