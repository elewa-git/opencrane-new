/** @file Apply the same request limits to tool owners and the workers that report on a run. */
import { mcpInstanceStartSchema } from '@opencrane/events-tools-instances';

/** Limit commands and worker reports to four KiB each. */
export const instanceBodyLimitBytes = 4096;

/** Accept the lowercase digest that identifies the requested run. */
export const instanceId = mcpInstanceStartSchema.shape.instanceId;
