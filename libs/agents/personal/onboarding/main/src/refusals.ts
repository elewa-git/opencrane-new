/** @file Distinguish a conflicting onboarding command from a reply lost after a possible save. */
/** Ask the caller to reload progress when a command conflicts with a saved change. */
export class SurveyConflict extends Error
{}
/** Tell the caller to check the original command when its outcome cannot be confirmed. */
export class SurveyUnknown extends Error
{}
