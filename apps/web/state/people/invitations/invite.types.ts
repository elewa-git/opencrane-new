/** @file Match an invitation draft and its command to a checked reply. */

import type { z } from 'zod';
import type {
  invitationChangeSchema, invitationCommandSchema, invitationEmailInputSchema,
} from '@opencrane/protocol-people-members';

/** Keep the invitation drawer and the command status in step. */
export const InviteStage = {
  /** Check the address before sending an invitation. */
  Form: 'form',
  /** Show a saved invitation with a confirmed expiry. */
  Link: 'link',
  /** Check the pending command without sending it again. */
  Uncertain: 'unknown',
  /** Let the administrator correct the request after a refusal. */
  Refused: 'refused',
} as const;

/** Name the visible steps of the invitation drawer. */
export type InviteStage = typeof InviteStage[keyof typeof InviteStage];

/** Explain only recognised refusal reasons to the administrator. */
export const InviteConflict = {
  /** A second invitation would require a renewal. */
  PendingInvitation: 'identity_mismatch',
  /** The person has already joined the organisation. */
  AlreadyJoined: 'already_member',
  /** The person previously lost their membership. */
  Removed: 'access_removed',
  /** Another change occurred while the invitation was being prepared. */
  ConcurrentChange: 'concurrent_change',
} as const;

/** Keep the member and command ids until the server confirms the outcome. */
export type Pending = {
  /** Look up the invitation for this member. */
  memberId: InvitationCommand['memberId'];
  /** Distinguish this attempt from earlier requests for that person. */
  commandId: InvitationCommand['commandId'];
};
/** Send only fields accepted by the invitation endpoint. */
export type InvitationCommand = z.output<typeof invitationCommandSchema>;
/** Check the email address separately before sending any command. */
export type Address = z.output<typeof invitationEmailInputSchema>;
/** Read the saved result before displaying the link. */
export type Change = z.output<typeof invitationChangeSchema>;
/** Preserve status even when a response body is missing or fails validation. */
export type InviteReply<T> = {
  /** Record whether the service accepted the HTTP request. */
  ok: boolean;
  /** Preserve the response code even when the body is unusable. */
  status: number;
  /** Supply the checked value when the reply can be read. */
  body: T | undefined
};
