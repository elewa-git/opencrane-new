/** @file Describe the setup commands accepted by the shared sender. */
import { SurveyOperation } from '@opencrane/protocol-agents-survey/choices';
import type {
  WelcomeArchiveCommand, WelcomeCommand,
} from '@opencrane/protocol-agents-welcome/types';
import type { PersonaCommand, SurveyCommand } from '@opencrane/protocol-agents-survey/types';

/** Select a save route by the operation named in a setup command. */
export type Change = SurveyCommand | PersonaCommand | WelcomeCommand;
/** Accept survey, persona, welcome chat and archive commands from their stores. */
export type OnboardingCommand = Change | WelcomeArchiveCommand;

/** Match each setup operation to the command accepted by Server. */
export const SetupAction = {
  ...SurveyOperation,
  /** Open a welcome question for the saved assignment. */
  Start: 'start',
  /** Record the answer to the saved question. */
  Answer: 'answer',
} as const;
