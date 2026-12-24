/** @file Validate the operator settings and the saved attempt before opening image files. */
import { z } from 'zod';
import { hostedImagePlatformSchema } from '@opencrane/events-tools-registration/platform';

/** Match the lowercase digest used in saved attempts and directory names. */
const digest = /^[a-f0-9]{64}$/u;
/** Require an algorithm prefix on image files named by the manifest. */
const blob = /^sha256:[a-f0-9]{64}$/u;
/** Check a digest supplied by the operator or saved attempt. */
const digestSchema = z.string().regex(digest);
/** Reject an empty path or required setting before the worker starts a scan. */
const pathSchema = z.string().min(1);
/** Identify the image, platform and attempt the dispatcher may prepare. */
const attemptSchema = z.object({ silo: z.string(), serverId: z.string(),
  attemptId: z.number().int().positive(), imageDigest: digestSchema,
  platform: hostedImagePlatformSchema });
/** Identify the saved attempt whose image bytes the worker may request. */
type Attempt = z.infer<typeof attemptSchema>;
/** Read trusted paths and the publisher, scanner and tool settings for one silo. */
const configurationSchema = z.object({
  silo: pathSchema, bundleDirectory: pathSchema,
  trust: z.object({ version: z.number().int().positive(), repository: pathSchema,
    publicKey: pathSchema, revoked: z.literal(false) }),
  scanner: z.object({ url: pathSchema, caFile: pathSchema, privateKeyPath: pathSchema,
    issuer: pathSchema, imageDigest: z.string().regex(blob),
    manifestDigest: z.string().regex(blob) }),
  tools: z.object({ cosign: pathSchema, syft: pathSchema, osiPath: pathSchema,
    reviewPath: pathSchema, binaryPath: pathSchema, databasePath: pathSchema,
    databaseDigest: digestSchema }),
});
/** Describe the operator settings validated before opening the local image bundle. */
type Configuration = z.infer<typeof configurationSchema>;
/** Bound the number of layers and check how each layer names its file. */
const manifestSchema = z.object({ layers: z.array(z.object({
  digest: z.string().regex(blob), mediaType: z.string(), size: z.number().int().nonnegative(),
})).min(1).max(64) });
/** Read the ordered digests for the uncompressed image layers. */
const imageConfigSchema = z.object({ rootfs: z.object({ diff_ids: z.array(z.string()) }) });

export { digest, blob, attemptSchema, configurationSchema, manifestSchema, imageConfigSchema };
export type { Attempt, Configuration };
