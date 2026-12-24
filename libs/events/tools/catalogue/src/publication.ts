/** @file Validate a tool publication request and the records that publish or withdraw it. */
import { z } from 'zod';

import { digestSchema, id } from '@opencrane/events-fields';

/** Bind publication to the expected position, reviewed revision and configuration digest. */
export const mcpPublicationIntentDataSchema = z.strictObject({
  serverId: id, publishedBy: id, commandId: id,
  expectedSequence: z.int().nonnegative(), reviewRevision: z.int().positive(),
  fragmentDigest: digestSchema,
});
/** Accept earlier publications that recorded only the server and publisher. */
export const mcpServerPublishedDataSchema = z.union([
  mcpPublicationIntentDataSchema,
  z.strictObject({ serverId: id, publishedBy: id }),
]);

/** Record which administrator withdrew the published server. */
export const mcpServerUnpublishedDataSchema = z
  .object({ serverId: id, unpublishedBy: id })
  .strict();
