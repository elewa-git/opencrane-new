/**
 * @file
 * List the choices that depend on one provider.
 *
 * Administrators see this before they change or retire the provider.
 */
import { ProviderBindingTarget } from '@opencrane/events-models-providers/choices';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { providerRoutinePresence } from '@opencrane/projections-routines/presence';
import { providerPermission } from '@opencrane/models-providers-registry';

import type { Inventory } from './models/retirement-source.model.ts';
import {
  bindingChoice,
  chatDefaultIdentity,
  checkedHistory,
  choiceKey,
  inventory,
  isAssistantCreation,
  providerCreation,
} from './provider-bindings.ts';

/** Gather provider dependencies before the final permission check. */
async function prepareDependencies(store: EventStore, db: Query, silo: string) {
  const current = await inventory(store, silo);
  const deadline = performance.now() + 10_000;
  const assistants = await checkedHistory(store, silo, 'assistant-*', deadline);
  const routines = await providerRoutinePresence(store, db, silo, deadline);
  if (await store.head('provider-*', deadline) !== current.position) {
    throw new Error('Provider history changed');
  }
  return { current, assistants, routines };
}

/** Check current access before returning dependencies or a failed read. */
export async function providerDependencies(store: EventStore, binding: Binding,
  memberId: string, providerId: string, db: Query)
{
  const creation = providerCreation(store, binding.silo, providerId);
  const [provider] = await Promise.allSettled([creation]);
  const loading = prepareDependencies(store, db, binding.silo);
  const [prepared] = await Promise.allSettled([loading]);
  await readActiveMember(store, binding, memberId, RequiredMemberPermission.Admin);
  if (provider.status === 'rejected') {
    throw new Error('Provider dependencies unavailable');
  }
  await providerPermission(binding, memberId, provider.value);
  // Check current rights before disclosing any failed dependency preparation.
  if (prepared.status === 'rejected') {
    throw new Error('Provider dependencies unavailable');
  }
  const { current, assistants, routines } = prepared.value;
  const assistantIds = new Set<string>();
  for (const row of assistants) {
    if (isAssistantCreation(row)) {
      assistantIds.add(assistantCreatedDataSchema.parse(row.event.data).assistantId);
    }
  }
  const rows = [];
  for (const choice of current.bindings.values()) {
    if (choice.providerId !== providerId) {
      continue;
    }
    let assistantCount = choice.kind === ProviderBindingTarget.Assistant ? 1 : 0;
    if (choice.kind === ProviderBindingTarget.SiloDefault) {
      for (const assistantId of assistantIds) {
        const own = { kind: ProviderBindingTarget.Assistant, dependantId: assistantId, task: choice.task };
        if (!current.bindings.has(choiceKey(own))) {
          assistantCount++;
        }
      }
    }
    rows.push({ ...choice, assistantCount });
  }
  return {
    rows, expectedProviderSequence: current.position, ordinaryCallsAvailable: false,
    chatDefault: chatDefaultPosition(current, binding.silo, providerId),
    routines: { status: routines.status, position: routines.position },
  };
}

/** Include the previous connection revision when moving the default choice. */
function chatDefaultPosition(current: Inventory, silo: string, providerId: string) {
  const identity = chatDefaultIdentity(silo);
  const choice = bindingChoice(current, identity);
  if (!choice) {
    return null;
  }
  if (choice.providerId === providerId) {
    return { position: choice.position };
  }
  const source = current.providers.get(choice.providerId);
  return { position: choice.position, sourceRevision: source?.revision };
}
