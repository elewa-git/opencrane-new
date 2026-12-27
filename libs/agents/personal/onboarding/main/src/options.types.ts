/** @file Share the member access and encryption inputs needed to resume onboarding. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { ParticipationOptions } from '@opencrane/people-groups/options';
import type { conversationKeys } from '@opencrane/projections-conversations-key-custody';

/** Protect a member’s answers with the keys for the same silo as the access check. */
export interface OnboardingOptions extends ParticipationOptions {
  /** Open answers and revisions only with the keys belonging to the member’s silo. */
  keys: ReturnType<typeof conversationKeys>;
}

/** Return only the persona approved for this member and assistant. */
export type ReadApprovedPersona = (
  memberId: string,
  assistantId: string,
) => Promise<string | undefined>;

/** Keep one personal change with the history position and short access deadline it was checked against. */
export interface OnboardingWrite {
  /** Save this validated command result on the member’s personal stream. */
  event: EventEnvelope;
  /** Refuse the write if the personal stream moved after the history read. */
  expectedSequence: number;
  /** Stop the attempt when the caller’s access check expires. */
  deadline: number;
  /** Confirm that the caller has already looked for the command in the member’s history. */
  historyChecked: true;
}
