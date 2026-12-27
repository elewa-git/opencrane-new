/** @file Describe an invitation attempt when deciding whether to record a refusal. */

import type { InvitationEmailOptions } from '@opencrane/people-invitations/access';
import type { invitationCommandSchema } from '@opencrane/protocol-people-members';

/** Keep the request and its caller together when access or a command check fails. */
export type InvitationAttempt = {
  /** Use the same silo and event store that handled the original command. */
  options: InvitationEmailOptions;
  /** Only an identified member can receive a recorded refusal. */
  actor: string | undefined;
  /** Record a refusal only for a command that passed the invitation form checks. */
  input: ReturnType<typeof invitationCommandSchema.safeParse>;
  /** Date the refusal using the server clock at the time of the failure. */
  time: Date;
};
