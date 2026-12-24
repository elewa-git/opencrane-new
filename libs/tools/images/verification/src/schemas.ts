/** @file Check the image request, publisher trust, detached signature and signed files. */
import { z } from 'zod';

import { hostedImagePlatformSchema } from '@opencrane/events-tools-registration/platform';
import {
  blob, digest as imageDigestPattern, manifestFormat, maximumLayerBytes, maximumLayers,
} from '@opencrane/tools-images-contracts/settings';

const text = z.string();
const numeric = z.number();
const integer = numeric.int();
const digest = text.regex(imageDigestPattern);
const repositoryPattern = /^[a-z0-9.-]+(?::[0-9]+)?\/[a-z0-9._/-]+$/u;
const repository = text.regex(repositoryPattern);
const maximumRepositoryLength = 512;
const maximumKeyLength = 16_384;
const maximumPayloadLength = 32_768;
const maximumSignatureLength = 16_384;
const encodedSignature = text.regex(/^[A-Za-z0-9+/]+={0,2}$/u);
const signatureClaim = 'cosign container image signature';

/** Identify a specific manifest and platform in a single repository. */
export const requestSchema = z.strictObject({
  repository: repository.max(maximumRepositoryLength),
  imageDigest: digest,
  platform: hostedImagePlatformSchema,
});

/** Check the repository and key that the operator has approved. */
export const trustSchema = z.strictObject({
  version: integer.positive(),
  repository: requestSchema.shape.repository,
  publicKey: text.max(maximumKeyLength),
  revoked: z.boolean(),
});

/** Limit detached payloads and require a base64 signature. */
export const signatureSchema = z.strictObject({
  payload: text.max(maximumPayloadLength),
  signature: encodedSignature.max(maximumSignatureLength),
});

const critical = z.strictObject({
  type: z.literal(signatureClaim),
  identity: z.strictObject({ 'docker-reference': text }),
  image: z.strictObject({ 'docker-manifest-digest': text }),
});

/** Require Cosign to attest the registry address and exact manifest digest. */
export const claimsSchema = z.object({ critical });

const configurationFormat = 'application/vnd.oci.image.config.v1+json';
const layerFormats = [
  'application/vnd.oci.image.layer.v1.tar',
  'application/vnd.oci.image.layer.v1.tar+gzip',
  'application/vnd.oci.image.layer.v1.tar+zstd',
] as const;
const byteCount = integer.nonnegative();
const descriptor = z.object({
  digest: text.regex(blob),
  size: byteCount.max(maximumLayerBytes),
  mediaType: text,
});
const configuration = descriptor.extend({ mediaType: z.literal(configurationFormat) });
const layer = descriptor.extend({ mediaType: z.enum(layerFormats) });
const layers = z.array(layer);
const manifestVersion = 2;

/** Check image type, configuration, layer formats and size limits. */
export const manifestSchema = z.object({
  schemaVersion: z.literal(manifestVersion),
  mediaType: z.literal(manifestFormat),
  config: configuration,
  layers: layers.max(maximumLayers),
});

const operatingSystem = 'linux';
const architectures = ['amd64', 'arm64'] as const;

/** Accept only the supported Linux architectures. */
export const configSchema = z.object({
  os: z.literal(operatingSystem),
  architecture: z.enum(architectures),
});
