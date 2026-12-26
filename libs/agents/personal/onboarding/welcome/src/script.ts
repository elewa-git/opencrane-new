/** @file Match the saved welcome variant to its original question and answer step. */
import {
  welcomeScriptVersion,
  WelcomeStep,
  WelcomeVariant,
} from '@opencrane/events-agents-onboarding/names';

/** Ask the assigned assistant’s question or offer the direct route to the workspace. */
export const welcomeScripts = {
  /** Keep the original question and step for welcomes saved with this script version. */
  [welcomeScriptVersion]: {
    [WelcomeVariant.Assistant]: {
      stepId: WelcomeStep.WeeklyHelp,
      question: 'What would make this week easier?',
    },
    [WelcomeVariant.WithoutAssistant]: {
      stepId: WelcomeStep.Continue,
      question: 'Continue to workspace',
    },
  },
} as const;
