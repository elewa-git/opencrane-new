/** @file Identify a member’s saved onboarding changes, script and welcome assignment. */

/** Name the records shared by personal commands, replay and the welcome worker. */
export const OnboardingEventType = {
  /** Record the member’s answer to one survey step. */
  SurveyStepSaved: 'onboarding.survey_step_saved',
  /** Start another survey generation. */
  SurveyRestarted: 'onboarding.survey_restarted',
  /** Leave the remaining answers blank. */
  SurveySkipped: 'onboarding.survey_skipped',
  /** Keep a new encrypted version of the assistant instructions. */
  PersonaRevised: 'onboarding.persona_revised',
  /** Approve the exact version reviewed by the member. */
  PersonaApproved: 'onboarding.persona_approved',
  /** Keep the assignment and script fixed for a welcome conversation. */
  WelcomeStarted: 'onboarding.welcome_started',
  /** Save the member’s answer before a worker checks it. */
  WelcomeAnswerRecorded: 'onboarding.welcome_answer_recorded',
  /** Confirm that the worker checked the saved final answer. */
  Completed: 'onboarding.completed',
  /** Record whether the member archived the welcome. */
  WelcomeArchiveSet: 'onboarding.welcome_archive_set',
} as const;

/** Preserve the question selected when the welcome began. */
export const WelcomeVariant = {
  /** Ask what help the member wants from the assigned assistant. */
  Assistant: 'assistant',
  /** Ask for an acknowledgement before opening the workspace. */
  WithoutAssistant: 'no_assistant',
} as const;

/** Identify the recorded step independently of the displayed question. */
export const WelcomeStep = {
  /** Ask the member about the coming week. */
  WeeklyHelp: 'weekly_help',
  /** Acknowledge the welcome before entering the workspace. */
  Continue: 'continue_to_workspace',
} as const;

/** Describe the assistant assignment at the start of the welcome. */
export const WelcomeAssignment = {
  /** The member has an assistant. */
  Assigned: 'assigned',
  /** No assistant was requested for this member. */
  NotRequested: 'not_requested',
  /** Provisioning has yet to finish. */
  Provisioning: 'provisioning',
} as const;

/** Pin the renderer that produced the saved assistant instructions. */
export const personaRendererVersion = 'persona-v1';

/** Match questions to the original script even when the member returns later. */
export const welcomeScriptVersion = 'welcome-v1';

/** Identify the worker permitted to confirm a saved answer. */
export const welcomeCompletionPrincipal = 'onboarding-completion';

/** Record which script finished without including the member’s private answer. */
export const welcomeConfirmation = 'welcome-v1-complete';
