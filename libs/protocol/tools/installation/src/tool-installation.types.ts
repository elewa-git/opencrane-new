/** @file Keep search rows and discovery details in step with the replies the stores check. */
import type { z } from 'zod';

import type { mcpDiscoveryStatusSchema, registrySearchReplySchema } from './tool-installation.ts';

/** Describe one checked name, version, description and source address. */
export type RegistryEntry = z.infer<typeof registrySearchReplySchema>['rows'][number];

/** Describe the state Web can display while it waits for a tool review. */
export type DiscoveryStatus = z.infer<typeof mcpDiscoveryStatusSchema>;
