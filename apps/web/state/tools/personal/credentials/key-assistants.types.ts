/** @file Describe each assistant available for a personal connection. */

/** A personal or shared assistant the member can choose for the current connection. */
export type Assistant = {
  /** Identify the assistant in a saved selection. */
  assistantId: string;
  /** Show the name the member recognises when choosing assistants. */
  name: string;
};

/** Report a failure without including the saved account or its assistants. */
export const ChoiceFailure = {
  /** The server refused the request or could not complete it. */
  Http: 'http',
  /** The receipt did not identify the original change. */
  Receipt: 'receipt_identity',
} as const;

/** Restrict diagnostics to failures with no private details. */
export type ChoiceFailure = typeof ChoiceFailure[keyof typeof ChoiceFailure];
