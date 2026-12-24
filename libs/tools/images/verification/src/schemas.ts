/** @file Check the image request, publisher trust, detached signature and signed files. */
import { z } from 'zod';

import { hostedImagePlatformSchema } from '@opencrane/events-tools-registration/platform';
import {
  blob, digest as imageDigestPattern, maximumLayerBytes, maximumLayers,
} from '@opencrane/tools-images-contracts/settings';

const digest = z.string().regex(imageDigestPattern);
/** Identify a specific manifest and platform in a single repository. */
const requestSchema = z.strictObject({
  repository: z.string().regex(/^[a-z0-9.-]+(?::[0-9]+)?\/[a-z0-9._/-]+$/u).max(512),
  imageDigest: digest, platform: hostedImagePlatformSchema,
});
/** Check the repository and key that the operator has approved. */
const trustSchema = z.strictObject({ version: z.number().int().positive(),
  repository: requestSchema.shape.repository, publicKey: z.string().max(16_384),
  revoked: z.boolean() });
/** Limit detached payloads and require a base64 signature. */
const signatureSchema = z.strictObject({ payload: z.string().max(32_768),
  signature: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/u).max(16_384) });
/** Require Cosign to attest the registry address and exact manifest digest. */
const claimsSchema = z.object({ critical: z.strictObject({
  type: z.literal('cosign container image signature'),
  identity: z.strictObject({ 'docker-reference': z.string() }),
  image: z.strictObject({ 'docker-manifest-digest': z.string() }),
}) });
const descriptor = z.object({ digest: z.string().regex(blob),
  size: z.number().int().nonnegative().max(maximumLayerBytes), mediaType: z.string() });
/** Check image type, configuration, layer formats and size limits. */
const manifestSchema = z.object({ schemaVersion: z.literal(2),
  mediaType: z.literal('application/vnd.oci.image.manifest.v1+json'),
  config: descriptor.extend({ mediaType: z.literal('application/vnd.oci.image.config.v1+json') }),
  layers: z.array(descriptor.extend({ mediaType: z.enum([
    'application/vnd.oci.image.layer.v1.tar', 'application/vnd.oci.image.layer.v1.tar+gzip',
    'application/vnd.oci.image.layer.v1.tar+zstd',
  ]) })).max(maximumLayers),
});
/** Accept only the supported Linux architectures. */
const configSchema = z.object({ os: z.literal('linux'), architecture: z.enum(['amd64', 'arm64']) });

export { requestSchema, trustSchema, signatureSchema, claimsSchema, manifestSchema, configSchema };
