/** @file Describe the list of tools that a server reported when it was inspected. */
import type { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';

/** Give the checked contents of one saved inspection. */
export type Catalogue = ReturnType<typeof mcpServerDiscoveredDataSchema.parse>;
