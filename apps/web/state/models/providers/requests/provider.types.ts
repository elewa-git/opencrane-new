/** @file Use checked provider details to describe connections, model grants and task routing. */

import type { z } from 'zod';
import { modelAccessGrantSchema } from '@opencrane/protocol-models-access';
import {
  providerRowSchema as providerSchema,
  type providerRegistrySchema as registrySchema,
} from '@opencrane/protocol-models-providers/registry';

/** Use the same provider names as the checked registry. */
export const ProviderKind = providerSchema.shape.provider.enum;

/** A recorded grant can still be waiting for the access list to update. */
export const GrantProjection = modelAccessGrantSchema.shape.projection.enum;

/** Follow a checked connection through setup and the table of enabled models. */
export type ProviderRow = z.infer<typeof providerSchema>;

/** Match each task to the model selected in the saved registry. */
export type TaskRouting = z.infer<typeof registrySchema>['taskRouting'];
