/** @file Describe one thing that happened to an AI provider, such as a saved key or a check. */

/** Remember when something happened to a provider and how it ended. */
export interface ProviderFact {
  /** Identify the event that recorded this fact. */
  changeId: string;
  /** Show when the event was recorded. */
  time: string;
  /** Name the configuration that was current for this fact. */
  revision: number;
  /** Give the result of a check, or `recorded` for an ordinary change. */
  outcome: string;
  /** Join the start and result of the same check. */
  attemptId?: string | undefined;
  /** Name the model used in the check. */
  model?: string | undefined;
  /** Find the money held for a check that costs something. */
  reservationId?: string | undefined;
  /** Show how much was held before the check. */
  reservedCents?: number | undefined;
  /** Show what the check finally cost. */
  settledCents?: number | undefined;
}
