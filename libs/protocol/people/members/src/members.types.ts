/** @file Give Web and Server the account and departure fields checked by the member replies. */

import type { z } from 'zod';

import type { accountResponseSchema, memberRemovalReceiptSchema } from './members.ts';

/** Details that the signed-in person may read about their own account. */
export type AccountResponse = z.infer<typeof accountResponseSchema>;

/** Evidence that access was revoked at the recorded time. */
export type MemberRemovalReceipt = z.infer<typeof memberRemovalReceiptSchema>;
