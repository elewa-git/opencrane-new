/**
 * @file Check what a caller supplies to renew or revoke a personal account.
 */
import { z } from 'zod';
import { inputSchema } from '@opencrane/tools-accounts-oauth-start/request';

/**
 * Name the account generation to renew and its last known position.
 * Revocation uses the same details, so neither can act on a newer credential by mistake.
 */
export const refreshInput = inputSchema.extend({ expectedSequence: z.int().positive(),
  expectedGeneration: z.int().positive() });
