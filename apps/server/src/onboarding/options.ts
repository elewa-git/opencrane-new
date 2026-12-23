import type { OnboardingOptions as MemberOnboarding } from '@opencrane/agents';
import type { ChatOptions } from '../chat/options.ts';

/** Server needs the feed to identify the signed-in member before calling Agents. */
export type OnboardingOptions = MemberOnboarding & Pick<ChatOptions, 'feed'>;
