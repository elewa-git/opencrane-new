import type { z } from 'zod';
import type {
  providerRowSchema as providerSchema, providerRegistrySchema as registrySchema,
} from '@opencrane/protocol';

/** Follow a checked connection through setup and the table of enabled models. */
export type ProviderRow = z.infer<typeof providerSchema>;

/** Match each task to the model selected in the saved registry. */
export type TaskRouting = z.infer<typeof registrySchema>['taskRouting'];
