/**
 * @file Check the details saved while a member is away at the provider's sign-in page.
 */
import {
  inputSchema as personalOAuthInputSchema, sessionSchema as personalOAuthSessionSchema,
} from '@opencrane/tools-accounts-oauth-start/request';
import { z } from 'zod';

/** Accept only the saved account, session and selection details for this consent attempt. */
export const handoffSchema = z.strictObject({ session: personalOAuthSessionSchema,
  input: personalOAuthInputSchema, selectionRevision: z.int().nonnegative(),
  cancelled: z.boolean().optional() });
