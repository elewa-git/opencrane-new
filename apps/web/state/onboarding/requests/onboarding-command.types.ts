/** @file Describe the setup commands accepted by the shared sender. */
import type { WelcomeArchiveCommand, WelcomeCommand } from '@opencrane/protocol';
import type { PersonaCommand, SurveyCommand } from '@opencrane/protocol-agents-survey/types';

/** Select a save route by the operation named in a setup command. */
export type Change = SurveyCommand | PersonaCommand | WelcomeCommand;
/** Accept survey, persona, welcome chat and archive commands from their stores. */
export type OnboardingCommand = Change | WelcomeArchiveCommand;

/** Match each setup operation to the command accepted by Server. */
export const SetupAction = {
  /** Record one checked survey answer. */
  SaveAnswer: 'save_step',
  /** Leave setup when Server offers the choice. */
  Skip: 'skip',
  /** Clear the current set of answers after confirmation. */
  Restart: 'restart',
  /** Generate a persona or save a replacement. */
  Revise: 'revise',
  /** Accept the version the member has reviewed. */
  Approve: 'approve',
  /** Open a welcome question for the saved assignment. */
  Start: 'start',
  /** Record the answer to the saved question. */
  Answer: 'answer',
} as const;
