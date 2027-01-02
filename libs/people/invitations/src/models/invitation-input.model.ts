/** @file Describe a checked request to invite someone. */
import type { z } from 'zod';
import type { invitationCommandSchema } from '@opencrane/protocol-people-members';

/** Carry a checked request to invite someone or renew their invitation. */
export type Input = z.infer<typeof invitationCommandSchema>;
