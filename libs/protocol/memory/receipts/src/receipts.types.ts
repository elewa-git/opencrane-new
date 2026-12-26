/** @file Describe the receipt fields that Web may use after checking a Memory reply. */
import type { z } from 'zod';
import type {
  memoryCorrectionResultSchema,
  memoryForgetResultSchema,
  memorySaveResultSchema,
} from './receipts.ts';

/** Confirm a new fact only after matching the returned collection to the request. */
export type MemorySaveResult = z.infer<typeof memorySaveResultSchema>;
/** Match the corrected fact and revision before refreshing its detail. */
export type MemoryCorrectionResult = z.infer<typeof memoryCorrectionResultSchema>;
/** Hide text on acceptance and keep the cleanup result separate. */
export type MemoryForgetResult = z.infer<typeof memoryForgetResultSchema>;
