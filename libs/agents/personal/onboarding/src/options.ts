import type { ParticipationOptions } from '@opencrane/people/group-options';
import type { conversationKeys } from '@opencrane/projections/keys';

/** Protect a member’s answers with the keys for the same silo as the access check. */
export interface OnboardingOptions extends ParticipationOptions {
  keys: ReturnType<typeof conversationKeys>;
}

/** Return only the persona approved for this member and assistant. */
export type ReadApprovedPersona = (
  memberId: string,
  assistantId: string,
) => Promise<string | undefined>;
