/** @file Describe the setup commands accepted by the shared sender. */
import type {
  PersonaCommand, SurveyCommand, WelcomeArchiveCommand, WelcomeCommand,
} from '@opencrane/protocol';

/** Select a save route by the operation named in a setup command. */
export type Change = SurveyCommand | PersonaCommand | WelcomeCommand;
/** Accept survey, persona, welcome chat and archive commands from their stores. */
export type OnboardingCommand = Change | WelcomeArchiveCommand;
