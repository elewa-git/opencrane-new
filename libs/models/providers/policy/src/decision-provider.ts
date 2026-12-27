/**
 * @file Check that a turn may use its chosen provider and read the key for that call.
 *
 * The decision checks call this for each managed model request. They use the returned check again
 * just before sending, so a paused or changed provider cannot take another call.
 */
import { z } from 'zod';
import type { ModelCall } from '@opencrane/budgets-replay/types';
import type { legacyTurnSchema } from '@opencrane/models-decisions-turn-claims/token';
import type { ProviderVerificationOptions } from '@opencrane/models-providers-verification/routes.types';
import { setTimeout as wait } from 'node:timers/promises';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyProvider } from '@opencrane/projections-models-providers/state';
import type { ProviderState } from '@opencrane/projections-models-providers/models/provider-state';
import { providerSecretRef } from '@opencrane/models-providers-registry';
import { chatRouting, managedProviderCallsEnabled } from '@opencrane/models-providers-turns';
import { modelForTask } from '@opencrane/models-routing';
import type { ProviderSecrets } from '@opencrane/secrets-files/provider-secrets.types';
import { isActiveModel } from '@opencrane/models-pricing';
import { readEventFields } from '@opencrane/events-envelope/fields';

// Check only the model in use. Other entries do not change its availability.
const savedSelection = z.object({
  models: z.array(z.string().optional().catch(undefined)),
});

type ProviderSummary = { state?: ProviderState; savedCommandId?: string | undefined };
/** Start each provider summary without assuming a saved connection. */
function emptyProvider(): ProviderSummary {
  return {};
}
/** Apply the next provider change in its recorded order. */
function addProvider(summary: ProviderSummary, row: StoredEvent) {
  summary.state = applyProvider(summary.state, row.event, row.sequence);
  if (row.event.type === 'provider.key_saved') {
    summary.savedCommandId = row.event.commandId;
  }
}
/** Return the provider facts needed to decide this request. */
function takeProvider(summary: ProviderSummary, sequence: number) {
  return { ...structuredClone(summary), sequence };
}
const providerSummary: SummaryKind<ProviderSummary> = {
  name: 'decision-provider', keep: 64, empty: emptyProvider, add: addProvider,
};

type ProviderChoice = { providerId: string; model: string };

/**
 * Check that the chosen model is still enabled and its credential reference belongs to the saved
 * provider command.
 */
async function currentProvider(store: EventStore, silo: string,
  choice: ProviderChoice, historyDeadline: number) {
  const subject = `provider-${choice.providerId}`;
  const current = await readStreamSummary(store, silo, subject,
    providerSummary, historyDeadline, takeProvider);
  const state = current.state;
  if (!state || state.retired || state.providerId !== choice.providerId ||
      state.provider !== 'openai' ||
      !state.secretRef || !current.savedCommandId || !state.enabledModels.includes(choice.model)) {
    return undefined;
  }
  const reference = providerSecretRef(silo, choice.providerId, current.savedCommandId);
  if (reference !== state.secretRef) return undefined;
  return { subject, reference, sequence: current.sequence };
}

/**
 * Tell setup whether the saved provider offers an active model without exposing a credential or
 * its reference.
 */
export async function providerModelAvailable(store: EventStore, silo: string,
  choice: ProviderChoice, deadline: number) {
  if (!isActiveModel(choice.model)) return false;
  const current = await currentProvider(store, silo, choice, deadline);
  return current !== undefined;
}

/** Respect chat pauses for either payer without reading a company key or checking funds. */
export async function chatModelPolicy(store: EventStore, silo: string, assistantId: string,
  deadline: number) {
  const enabled = await managedProviderCallsEnabled(store, silo, deadline);
  const { choice, draining } = await chatRouting(store, silo, assistantId, deadline);
  if (!enabled) {
    const model = draining ? undefined : modelForTask('chat_turn');
    return { enabled, model };
  }
  if (choice?.state !== 'active') return { enabled, model: undefined };
  const available = await providerModelAvailable(store, silo, choice, deadline);
  return { enabled, model: available ? choice.model : undefined };
}

/**
 * Bind credential access to a saved provider choice and give the caller a way to recheck later
 * changes.
 */
export async function decisionProvider(store: EventStore, silo: string,
  choice: ProviderChoice, historyDeadline: number, head: number) {
  const current = await currentProvider(store, silo, choice, historyDeadline);
  if (!current) throw new Error('Provider unavailable');
  const { subject, reference, sequence } = current;
  let position = head;
  /**
   * Check every change since the last read so removing and restoring a model cannot hide the
   * interruption.
   */
  async function confirm(deadline: number)
  {
    const latest = await store.head(subject, deadline);
    if (latest < sequence)
      throw new Error('Provider history changed');
    if (latest <= position)
      return false;
    for await (const row of store.readStream(subject, position + 1, deadline))
    {
      if (row.sequence > latest)
        break;
      if (row.event.silo !== silo)
        throw new Error('Provider unavailable');
      if (row.event.type === 'provider.models_selected')
      {
        const selection = readEventFields(row.event, savedSelection);
        if (!selection.success || !selection.data.models.includes(choice.model))
          throw new Error('Provider model removed');
      }
      if (row.event.type === 'provider.retired')
        throw new Error('Provider unavailable');
    }
    position = latest;
    return true;
  }
  /** Read the credential only for the provider selected for this call. */
  async function credential(secrets: ProviderSecrets | undefined, deadline: number) {
    if (!secrets) throw new Error('Provider custody unavailable');
    const value = await readCredential(secrets, reference, deadline);
    // Reject unusable credentials before holding money or constructing response headers.
    if (!value || /[^\x21-\x7e]/u.test(value) || performance.now() >= deadline) {
      throw new Error('Provider custody unavailable');
    }
    return value;
  }
  return { confirm, credential };
}

/** Bound the secret read by the original decision deadline. */
async function readCredential(secrets: ProviderSecrets, reference: string, deadline: number) {
  const remaining = deadline - performance.now();
  if (remaining <= 0) throw new Error('Provider custody unavailable');
  const cancelled = new AbortController();
  /** Refuse the call if the provider secret is unavailable in time. */
  function expired(): never {
    throw new Error('Provider custody unavailable');
  }
  const timer = wait(remaining, undefined, { signal: cancelled.signal });
  const timeout = timer.then(expired);
  try {
    return await Promise.race([secrets.read(reference), timeout]);
  } finally {
    cancelled.abort();
  }
}

/** Bind model access to the request before permitting a call. */
export async function modelPermission(call: ModelCall, requestId: string,
  turnToken: z.infer<typeof legacyTurnSchema>,
  activity: { provider?: Awaited<ReturnType<typeof decisionProvider>> }, deadline: number,
  providers?: ProviderVerificationOptions) {
  if (activity.provider) {
    call.providerId = turnToken.providerId;
    call.bindingSequence = turnToken.bindingSequence;
  }
  const credential = await activity.provider?.credential(providers?.secrets, deadline);
  return { credential, modelCall: { ...call, requestId } };
}
