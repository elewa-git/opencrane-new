import type { z } from 'zod';
import type { memberRemovalCommandSchema } from './members.ts';

/** Retain the exact departure review and command id for a safe status check. */
export type MemberRemovalCommand = z.infer<typeof memberRemovalCommandSchema>;
