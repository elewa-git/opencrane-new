/** @file Check public computer details before they appear in the organisation inventory. */
import { z } from 'zod';

/** Show the assistant, owner and current computer without its internal credentials. */
export const computerRowSchema = z.object({
  assistantId: z.string().min(1), ownerId: z.string().min(1),
  kind: z.enum(['personal', 'team']), computerId: z.string().min(1).nullable(),
  generation: z.number().int().nonnegative(),
  status: z.enum(['claiming', 'starting', 'ready', 'suspended', 'lost', 'retired']),
  changedAt: z.iso.datetime({ offset: true }),
}).strict();
/** Pair the complete list with the time Server read it, even when it is empty. */
export const computersResponseSchema = z.object({
  rows: z.array(computerRowSchema), loadedAt: z.iso.datetime({ offset: true }),
}).strict();
/** Describe one computer as an owner or admin may see it. */
export type ComputerRow = z.infer<typeof computerRowSchema>;
/** Describe the organisation list returned after an administrator access check. */
export type ComputersResponse = z.infer<typeof computersResponseSchema>;
