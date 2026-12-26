/** @file Share the member access and encryption inputs needed to resume onboarding. */
import type { ParticipationOptions } from '@opencrane/people/group-options';
import type { conversationKeys } from '@opencrane/projections/keys';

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
