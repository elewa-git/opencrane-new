/**
 * @file Check the session and account details that every step of a personal sign-in receives.
 *
 * Renewal, consent and revocation build on the same rules.
 */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';

const id = recordIdSchema;

/** Tie a sign-in to one browser session and to the member's access when it began. */
export const sessionSchema = z.strictObject({ siloId: id, userId: id,
  sessionDigest: z.string().regex(/^[a-f0-9]{64}$/u), memberRevision: z.int().positive() });

/** Name the new account to create. It must not have any saved history yet. */
export const inputSchema = z.strictObject({ userId: id, serverId: id, connectionId: id, profileId: id,
  changeRef: id, expectedSequence: z.literal(0) });

/** Session details after they have been checked. */
export type Session = z.infer<typeof sessionSchema>;

/** Account details after they have been checked. */
export type Input = z.infer<typeof inputSchema>;
