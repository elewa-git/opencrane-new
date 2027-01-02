/** @file Describe the settings, turns and spending checked before managed calls are turned on. */
import type { z } from 'zod';

import type { providerBindingSchema } from '@opencrane/events-models-providers';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ProviderState } from '@opencrane/projections-models-providers/models/provider-state';

/** Hold a saved model choice and how it was made. */
export type Choice = z.infer<typeof providerBindingSchema> & {
  /** Show that setup made this choice, so an administrator still has to confirm it. */
  automatic: boolean;
};

/** Collect the provider settings that decide whether managed calls can start. */
export type Configuration = {
  /** Keep the current facts for each provider by its id. */
  providers: Map<string, ProviderState>;
  /** Keep the event that created each provider, which decides who may manage it. */
  creations: Map<string, StoredEvent>;
  /** Remember earlier commands, so none can be reused for switch-on. */
  ids: Set<string>;
  /** Keep the latest choice for each assistant and for the installation. */
  choices: Map<string, Choice>;
  /** Show that new work is paused while earlier turns finish. */
  draining: boolean;
  /** Give the event that last started or cancelled that pause, or zero. */
  drainSequence: number;
};

/**
 * List each computer's turns that began without a provider choice, and whether each is still open.
 */
export type Legacy = Map<string, Map<string, boolean>>;

/** Collect the spending that must be settled before switch-on. */
export type Budget = {
  /** Keep the saved switch-on once it has happened. */
  marker?: StoredEvent;
  /** Remember earlier spending commands, so a repeated switch-on is recognised. */
  ids: Set<string>;
  /** List money still held for calls. */
  reservations: Set<string>;
  /** List calls that were sent and have no final cost yet. */
  dispatches: Set<string>;
};
