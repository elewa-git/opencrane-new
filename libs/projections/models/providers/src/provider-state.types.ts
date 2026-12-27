/** @file Name the facts kept about one AI provider as its events are replayed. */
import type { z } from 'zod';

import type { providerRetiredSchema } from '@opencrane/events-models-providers';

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
/** Describe one provider after replaying its events up to `position`. */
export interface ProviderState {
  /** Identify the provider within its installation. */
  providerId: string;
  /** Name the company that supplies the models. */
  provider: 'openai' | 'anthropic';
  /** Show the name an administrator gave this provider. */
  name: string;
  /** Count key and model changes, so a check can name the configuration it tested. */
  revision: number;
  /** Give later commands the last event they must expect on this provider. */
  position: number;
  /** Locate the saved key. Never return this to an administrator or a browser. */
  secretRef?: string;
  /** Record when the current key was saved. */
  saved?: ProviderFact;
  /** Give the latest connection check for the current key. */
  reachable?: ProviderFact | undefined;
  /** Give the latest check that a model answered with the current key. */
  modelAnswer?: ProviderFact | undefined;
  /** Keep the last connection check that passed with the current key. */
  lastReachable?: ProviderFact | undefined;
  /** Keep the last model answer that passed with the current key. */
  lastModelAnswer?: ProviderFact | undefined;
  /** List the models that an administrator has allowed. */
  enabledModels: string[];
  /** Record when the allowed models last changed. */
  modelsChanged?: ProviderFact;
  /** Show that calls through this provider are turned on. */
  managedCallsEnabled?: true;
  /** Stop new calls while those already running finish. */
  managedCallsDraining?: boolean;
  /** Keep the retirement and what each user of this provider moves to. */
  retired?: ProviderFact & {
    /** List the replacement or pause chosen for each user of the retired provider. */
    choices: z.infer<typeof providerRetiredSchema>['choices'];
  };
}
