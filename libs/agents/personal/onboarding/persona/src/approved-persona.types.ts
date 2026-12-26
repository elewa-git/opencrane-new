/** @file Describe what a chat turn must supply to request the member’s approved instructions. */
import type { OnboardingOptions } from '@opencrane/agents-personal-onboarding/options';
import type { sharedOnly, TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';

/** Limit the persona reader to the member’s silo, saved events and keys. */
export type PersonaOptions = Pick<OnboardingOptions, 'store' | 'silo' | 'keys'>;

/** Identify the turn and its participants before looking up personal instructions. */
export type AssistantIdentityRequest = {
  /** Identify the member who owns the personal assistant. */
  requesterId: string;
  /** Match the requested assistant against the member’s saved assignment. */
  assistantId: string;
  /** Carry the restrictions selected for this turn independently of persona approval. */
  executionMode: typeof TurnExecutionMode[keyof typeof TurnExecutionMode];
  /** Exclude private instructions when the turn is limited to shared information. */
  sharingClass?: typeof sharedOnly;
};
