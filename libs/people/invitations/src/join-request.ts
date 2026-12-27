/** @file Check the details a person sends when accepting an invitation. */
import { z } from 'zod';

/** Check a request to join. The person's identity comes from their session, never from here. */
export const joinInputSchema = z.object({
  memberId: z.string().min(1).max(200).regex(/^[^.*>\s]+$/u),
  invitationId: z.string().min(1).max(200),
  commandId: z.string().min(1).max(200),
  displayName: z.string().trim().min(1).max(200),
}).strict();

/** Name the invitation being accepted and the name the person chose. */
export type JoinInput = z.infer<typeof joinInputSchema>;
