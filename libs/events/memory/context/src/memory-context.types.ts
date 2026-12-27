/** @file Carry the checked revision references between a private turn and its readers. */

import type { z } from 'zod';

import type { memoryContextRecordedDataSchema } from './memory-context.ts';

/** Use the recorded input generation and revisions without copying private fact text. */
export type MemoryContextRecord = z.infer<typeof memoryContextRecordedDataSchema>;
