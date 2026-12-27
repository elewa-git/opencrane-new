/** @file Name the changes that need cleanup and the store that holds their keys. */
import type {
  memoryForgottenEventSchema, memoryCorrectedEventSchema,
} from '@opencrane/events-memory-records';
import type { memoryKeys } from '@opencrane/projections-memory-key-custody';

/** Check and destroy the keys that open saved facts. */
export type Keys = ReturnType<typeof memoryKeys>;
/** Describe a saved correction or deletion that leaves old content to remove. */
export type MemoryChange = ReturnType<typeof memoryForgottenEventSchema.parse> |
  ReturnType<typeof memoryCorrectedEventSchema.parse>;
