/** @file Choose the page to open after sign-in from the member’s saved onboarding progress. */
import { surveyHistory } from '@opencrane/agents-personal-onboarding/history';
import type { OnboardingOptions } from '@opencrane/agents-personal-onboarding/options';
import { SetupPage } from '@opencrane/protocol-agents-onboarding/entry';

import { welcomeRequiredStep } from './welcome.ts';

/** Use saved progress to resume setup or open the workspace after a skip or completion. */
export async function onboardingDestination(options: OnboardingOptions, memberId: string)
{
  const history = await surveyHistory(options, memberId);
  if (history.skipped || history.welcome?.completion) {
    return SetupPage.Workspace;
  }
  if (history.welcome) {
    return SetupPage.Welcome;
  }
  // Send members to the persona page, where they can continue without an assistant.
  return welcomeRequiredStep(history, true) ?? SetupPage.Welcome;
}
