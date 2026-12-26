/** @file Pin HTTP commands and saved outcomes independently of the onboarding handlers. */

/** Submit a survey, persona or welcome command. */
export const SurveyAction = {
  /** Save one set of answers at the checked position. */
  SaveAnswer: 'save_step',
  /** Begin again from the current survey position. */
  Restart: 'restart',
  /** Save a new version of the proposed text. */
  Revise: 'revise',
  /** Accept one particular revision. */
  Approve: 'approve',
  /** Choose the questions for this member. */
  Start: 'start',
  /** Reply to the current question. */
  Answer: 'answer',
  /** Enter the workspace without answering the survey. */
  Skip: 'skip',
} as const;

/** Check what Server reports about a member’s progress. */
export const SurveyStatus = {
  /** The response was lost or the command was never received. */
  Unconfirmed: 'unknown',
  /** Server can show the saved outcome. */
  Confirmed: 'confirmed',
  /** The member can review their answers. */
  Review: 'review',
  /** The member has yet to begin. */
  NotStarted: 'not_started',
  /** The welcome question is ready to answer. */
  Active: 'welcome_active',
  /** A worker still has to confirm the final answer. */
  Pending: 'completion_pending',
  /** A personal assistant was present at the start. */
  Assigned: 'assigned',
  /** Access has changed and the view still needs updating. */
  Applying: 'access_applying',
  /** The member chose to enter without completing setup. */
  Skipped: 'skipped',
  /** The member cannot read or change this resource. */
  Refused: 'refused',
} as const;

/** Identify the saved change independently of the handler. */
export const SurveyEvent = {
  /** Record an answer for one survey step. */
  StepSaved: 'onboarding.survey_step_saved',
  /** Save an immutable version of the persona. */
  Revised: 'onboarding.persona_revised',
  /** Accept the member’s chosen version. */
  Approved: 'onboarding.persona_approved',
  /** Record the answer before a worker confirms it. */
  Answered: 'onboarding.welcome_answer_recorded',
  /** Save the decision to skip the survey. */
  Skipped: 'onboarding.survey_skipped',
} as const;

/** Expect the member to return to a particular page after signing in. */
export const SetupPage = {
  /** Collect the member’s answers. */
  Survey: 'survey',
  /** Review the proposed assistant text. */
  Persona: 'persona',
  /** Show the saved welcome. */
  Welcome: 'welcome',
  /** Return to the member’s workspace. */
  Workspace: 'workspace',
} as const;

/** Choose when to simulate removal during a receipt lookup. */
export const ReceiptSource = {
  /** Read the previous command result. */
  Retry: 'retry',
  /** Read the result of the new write. */
  Append: 'append',
} as const;

/** Specify how to produce a new persona revision. */
export const DraftMode = {
  /** Build the first text from answers. */
  Generate: 'generate',
  /** Save text supplied by the member. */
  Replace: 'replace',
} as const;

/** Choose the question fixed when the welcome began. */
export const Question = {
  /** Ask to continue without an assistant. */
  Continue: 'continue_to_workspace',
  /** Ask how an assigned assistant can help. */
  WeeklyHelp: 'weekly_help',
} as const;

/** Distinguish a completed welcome from a group conversation. */
export const WelcomeRow = {
  /** List an ordinary group conversation. */
  Conversation: 'conversation',
  /** List a completed welcome beside conversations. */
  Welcome: 'welcome',
} as const;

/** Select the list in which the welcome should appear. */
export const ListSection = {
  /** Show active conversations. */
  Recent: 'recent',
  /** Show conversations set aside by the member. */
  Archived: 'archived',
} as const;

/** Read the signed-in member’s private history. */
export const personalStream = 'personal-alice';

/** Check the current membership before a write. */
export const memberStream = 'member-alice';

/** Look up the first receipt during a retry. */
export const firstReceiptId = 'receipt-first';

/** Look up a second command while saving it. */
export const secondReceiptId = 'receipt-second';

/** Submit a group that the member cannot use. */
export const foreignGroupRequestId = 'group';

/** Create an ordinary conversation beside a welcome. */
export const groupChat = 'group';

/** List all rows before testing a search. */
export const noSearch = '';

/** Use two UTF-8 bytes per letter to fill the persona limit. */
export const maxAccentedLetters = 2048;

/** Exceed the permitted name length by one letter. */
export const overlongNameLength = 201;

/** Send a value longer than the whole survey request allows. */
export const overlongFieldLength = 17_000;

/** Observe which reads run during the short membership check. */
export const accessWindowMs = 2_000;

/** Delay history until a prematurely opened access check would expire. */
export const longHistoryMs = accessWindowMs + 100;

/** Allow the welcome and sign-in cases to run against the local services. */
export const slowSurveyTimeoutMs = 60_000;

/** Start the isolated event store, database and authorisation service. */
export const setupTimeoutMs = 120_000;

/** Hold the receipt read until the simulated membership removal. */
export const savedReadDelayMs = 50;

/** Use the script version issued by the welcome example. */
export const welcomeScript = 'welcome-v1' as const;

/** Choose the questions for the assistant assignment at welcome start. */
export const WelcomeVariant = {
  /** Start the welcome without an assistant. */
  MemberOnly: 'no_assistant',
  /** Use the assistant whose persona the member approved. */
  WithAssistant: 'assistant',
} as const;
