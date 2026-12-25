/** @file Describe which fields tests can change in the catalogue's welcome examples. */

/** Identify a saved survey step or the answers for one member's welcome. */
export interface WelcomeOverrides {
  /** Select the position of a saved answer in this survey. */
  step?: number;
  /** Keep the welcome, its answer and its completion in the same session. */
  welcomeId?: string;
  /** Link completion to the answer that the worker checked. */
  finalAnswerId?: string;
}
