/** @file Describe the acceptance command and the invitation it names in Server tests. */

import type { memberInvitedDataSchema } from '@opencrane/events-people-membership';
import type { joinInputSchema } from '@opencrane/people-invitations/join-request';

/** Supply a signed-in member’s command without trusting any extra fields sent by the caller. */
export type AcceptanceCommand = ReturnType<typeof joinInputSchema.parse>;

/** Override only fields saved with the invitation, including absent details on older events. */
export type InvitationPatch = Partial<ReturnType<typeof memberInvitedDataSchema.parse>>;
