/** @file Add Server’s member lookup to the inputs required by the onboarding handlers. */
import type {
  OnboardingOptions as MemberOnboarding,
} from '@opencrane/agents-personal-onboarding/options';
import type { ChatOptions } from '../chat/options.ts';

/** Server needs the feed to identify the signed-in member before calling Agents. */
export type OnboardingOptions = MemberOnboarding & Pick<ChatOptions, 'feed'>;
