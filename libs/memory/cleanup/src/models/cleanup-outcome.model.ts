/** @file Describe how a deletion ended. */
import type { z } from 'zod';
import type { memoryCleanupRecordedDataSchema } from '@opencrane/events-memory-records';

/** Limit a cleanup record to a result that the event allows. */
export type Outcome = z.infer<typeof memoryCleanupRecordedDataSchema>['outcome'];
