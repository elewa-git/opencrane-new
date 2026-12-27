/** @file Describe the details saved when an invitation was sent. */
import type { z } from 'zod';
import type { memberInvitedDataSchema } from '@opencrane/events-people-membership';

/** Give the details recorded when the invitation was sent. */
export type Invitation = z.infer<typeof memberInvitedDataSchema>;
