/** @file Describe the member details required by a group participant check. */

import type { z } from 'zod';
import type { chatParticipantCommandSchema } from '@opencrane/protocol-chat-participants';
import { ReadState } from '../../read-state.types';
import { ChangeState } from '../requests/chat-api.types';

/** Distinguish reading a group from applying a membership change. */
export const ParticipantState = {
  /** Keep participant information out of the page until requested. */
  Closed: 'closed',
  /** Wait for the latest membership. */
  Loading: ReadState.Loading,
  /** Let the member review the current list. */
  Ready: ReadState.Ready,
  /** Wait for the new permissions to take effect. */
  Applying: ChangeState.Applying,
  /** Offer a status check after an interrupted request. */
  Unconfirmed: ChangeState.Unconfirmed,
  /** Offer a new read after losing a reply. */
  Failed: ReadState.Failed,
} as const;

/** Restrict the participant panel to its supported states. */
export type ParticipantState = typeof ParticipantState[keyof typeof ParticipantState];

/** Name the change being checked, including an empty selection before submission. */
export const MembershipAction = {
  /** No command is pending. */
  None: '',
  /** Add an eligible colleague. */
  Add: 'add',
  /** Remove another participant. */
  Remove: 'remove',
  /** End the current member's participation. */
  Leave: 'leave',
} as const;

/** Check posted actions against the participant command contract. */
export type MembershipAction = z.infer<typeof chatParticipantCommandSchema>['action']
  | typeof MembershipAction.None;

/** Supply another member's id only when changing their membership. */
export type MembershipChange =
  | {
      /** Ask to change someone else's access. */
      action: typeof MembershipAction.Add | typeof MembershipAction.Remove;
      /** Identify the participant being added or removed. */
      participantId: string;
    }
  | {
      /** Remove the current member from this group. */
      action: typeof MembershipAction.Leave;
    };

/** Match membership by id even when a displayed name has changed. */
export interface ParticipantIdentity
{
  /** Identify the colleague or existing participant. */
  memberId: string;
}
