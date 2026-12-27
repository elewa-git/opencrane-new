/**
 * @file
 * Work out who still depends on a provider that may be retired.
 *
 * An assistant without a choice of its own follows the installation default, so it counts as
 * affected when the default changes.
 */
import { assistantCreatedDataSchema, AssistantEventType } from '@opencrane/events-agents';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ProviderBindingTarget } from '@opencrane/events-models-providers/choices';

import { choiceKey } from './provider-bindings.ts';
import type { Choice } from './models/provider-choice.model.ts';
import type { Inventory } from './models/retirement-source.model.ts';

/** Name the choice that applies to every assistant without one of its own. */
const installationDefault = 'Installation default';

/** Recognise the creation record that identifies each assistant's owner. */
function isAssistantCreation(row: StoredEvent)
{
  return row.event.type === AssistantEventType.Created;
}

/** Find the owners affected by retiring the connection. */
export function assistantOwners(rows: StoredEvent[])
{
  const owners = new Map<string, { ownerId: string; kind: string; name: string | undefined }>();
  for (const row of rows) {
    if (!isAssistantCreation(row))
      continue;
    const created = assistantCreatedDataSchema.parse(row.event.data);
    owners.set(created.assistantId, { ownerId: created.ownerId,
      kind: created.kind, name: created.name });
  }
  return owners;
}

/** List the choices that still depend on the retiring connection. */
export function retirementRows(current: Inventory, assistants: StoredEvent[], providerId: string)
{
  const owners = assistantOwners(assistants);
  const rows: Array<Choice & { assistantCount: number; name: string }> = [];
  for (const choice of current.bindings.values()) {
    if (choice.providerId !== providerId)
      continue;
    let assistantCount = choice.kind === ProviderBindingTarget.Assistant ? 1 : 0;
    if (choice.kind === ProviderBindingTarget.SiloDefault) {
      for (const assistantId of owners.keys()) {
        const own = { kind: ProviderBindingTarget.Assistant, dependantId: assistantId, task: choice.task };
        if (!current.bindings.has(choiceKey(own)))
          assistantCount++;
      }
    }
    const name = choice.kind === ProviderBindingTarget.Assistant
      ? owners.get(choice.dependantId)?.name ?? choice.dependantId : installationDefault;
    rows.push({ ...choice, assistantCount, name });
  }
  /** Give each preview a consistent order for its affected choices. */
  function compareChoices(left: (typeof rows)[number], right: (typeof rows)[number])
  {
    const leftKey = choiceKey(left);
    return leftKey.localeCompare(choiceKey(right));
  }
  rows.sort(compareChoices);
  return { rows, owners };
}
