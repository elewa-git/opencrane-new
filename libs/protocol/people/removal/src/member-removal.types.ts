/** @file Carry the reviewed removal fields from Web state to the member API. */

import type { z } from 'zod';
import type { memberRemovalCommandSchema } from './member-removal.ts';

/** Retain the exact departure review and command id for a safe status check. */
export type MemberRemovalCommand = z.infer<typeof memberRemovalCommandSchema>;
