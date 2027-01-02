/** @file Share the checked owner list and change details between Web and its fixtures. */
import type { z } from 'zod';
import type {
  ownershipCommandSchema, ownershipChangeSchema, ownershipOwnerSchema, ownershipResponseSchema,
} from './ownership.ts';

/** Name one owner in the latest list. */
export type OwnershipOwner = z.infer<typeof ownershipOwnerSchema>;
/** Keep the reviewed list and its position together. */
export type OwnershipResponse = z.infer<typeof ownershipResponseSchema>;
/** Include a successor only when appointing an owner. */
export type OwnershipCommand = z.infer<typeof ownershipCommandSchema>;
/** Match the saved action to its event data. */
export type OwnershipChange = z.infer<typeof ownershipChangeSchema>;
