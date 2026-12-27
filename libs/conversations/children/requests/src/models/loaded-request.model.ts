/** @file Describe the parent chat and saved events read for a side chat request. */
import type { load } from '../child-request-source.procedure-step.ts';

/** Hold the parent history, source message and saved request that the later checks share. */
export type Loaded = Awaited<ReturnType<typeof load>>;
