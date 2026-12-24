/** @file Describe each assistant available for a personal connection. */

/** A personal or shared assistant the member can choose for the current connection. */
export type Assistant = {
  /** Identify the assistant in a saved selection. */
  assistantId: string;
  /** Show the name the member recognises when choosing assistants. */
  name: string;
};
