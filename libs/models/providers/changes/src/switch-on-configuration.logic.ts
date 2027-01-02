/**
 * @file
 * Check that the saved providers and model choices are ready for managed calls.
 *
 * Every active choice needs a working connection, otherwise its chats would stop at switch-on.
 */
import type { ProviderSwitchOnCommand } from '@opencrane/protocol-models-chat-default/types';
import {
  providerBindingSchema,
  providerDrainSchema,
  providerRetiredSchema,
} from '@opencrane/events-models-providers';
import type { SummaryKind } from '@opencrane/event-store-reads-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyProvider, retirementBinding } from '@opencrane/projections-models-providers/state';
import type { ProviderState } from '@opencrane/projections-models-providers/models/provider-state';
import { models } from '@opencrane/models-pricing';
import { ProviderConflict } from '@opencrane/models-providers-registry';
import {
  ProviderBindingState, ProviderService, ProviderBindingTarget, ProviderEventType,
} from '@opencrane/events-models-providers/choices';

import { automaticDefaultCommandId } from './binding-command.schema.ts';
import type { Choice, Configuration } from './models/switch-on.model.ts';

/** Keep separate initial settings for each provider summary. */
function emptyConfiguration(): Configuration {
  return { providers: new Map<string, ProviderState>(), creations: new Map<string, StoredEvent>(), ids: new Set(), choices: new Map<string, Choice>(),
    draining: false, drainSequence: 0 };
}

/** Track the provider choices that switch-on would activate. */
function addConfiguration(summary: Configuration, row: StoredEvent)
{
  const event = row.event;
  const changeIdentity = JSON.stringify([event.subject, event.commandId]);
  summary.ids.add(changeIdentity);
  const providerId = event.subject.slice('provider-'.length);
  const state = applyProvider(summary.providers.get(providerId), event, row.sequence);
  summary.providers.set(providerId, state);
  if (event.type === ProviderEventType.Created) {
    summary.creations.set(providerId, row);
  }
  if (event.type === ProviderEventType.ManagedCallsDrainSet) {
    summary.draining = providerDrainSchema.parse(event.data).draining;
    summary.drainSequence = row.sequence;
  }
  if (event.type === ProviderEventType.ModelBindingSet) {
    const data = providerBindingSchema.parse(event.data);
    const identity = JSON.stringify([data.kind, data.dependantId]);
    const choice = { ...data, automatic: event.commandId === automaticDefaultCommandId };
    summary.choices.set(identity, choice);
  }
  if (event.type === ProviderEventType.Retired) {
    const retirement = providerRetiredSchema.parse(event.data);
    for (const reviewed of retirement.choices) {
      const identity = JSON.stringify([reviewed.kind, reviewed.dependantId]);
      const binding = retirementBinding(retirement, reviewed, row.sequence);
      summary.choices.set(identity, { ...binding, automatic: false });
    }
  }
}

/** Read the provider settings once and add only later changes. */
export const configuration: SummaryKind<Configuration> = {
  name: 'provider-switch-configuration', keep: 4, empty: emptyConfiguration, add: addConfiguration,
};

/** Copy the configuration facts used to validate the active choices. */
export function takeConfiguration(summary: Configuration, sequence: number)
{
  return { ...structuredClone(summary), sequence };
}

/** Check that active bindings can still use their selected provider and model. */
export function validChoices(current: Configuration, silo: string, providerId: string)
{
  const fallback = current.choices.get(JSON.stringify([ProviderBindingTarget.SiloDefault, silo]));
  if (!fallback || fallback.state !== ProviderBindingState.Active || fallback.providerId !== providerId ||
    fallback.automatic) {
    return false;
  }
  for (const choice of current.choices.values()) {
    if (choice.state === ProviderBindingState.Paused) {
      continue;
    }
    const connection = current.providers.get(choice.providerId);
    /** Match a model that the connection still supports. */
    function supported(model: (typeof models)[number])
    {
      return model.id === choice.model && !model.retired;
    }
    if (!connection || connection.retired || connection.provider !== ProviderService.OpenAI ||
      !connection.saved ||
      !connection.secretRef || !connection.lastReachable ||
      !connection.enabledModels.includes(choice.model) || !models.some(supported)) {
      return false;
    }
  }
  return true;
}

/** Require the reviewed provider and spending positions. */
export function requirePositions(current: Configuration & { sequence: number },
  input: ProviderSwitchOnCommand, providerId: string)
{
  if (current.sequence !== input.expectedProviderSequence ||
    current.drainSequence !== input.expectedDrainSequence ||
    current.providers.get(providerId)?.revision !== input.expectedRevision) {
    throw new ProviderConflict();
  }
}
