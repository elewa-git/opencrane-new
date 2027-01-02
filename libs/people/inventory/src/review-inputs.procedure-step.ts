/** @file Read the records behind a member access review and say whether they are complete. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  readInventoryReferences, inventoryCategoryPositions, inventoryIndexState,
} from '@opencrane/projections-people-members/inventory';
import {
  inventoryCategories, categoryNames,
} from '@opencrane/projections-people-members/inventory-categories';
import type { GroupOptions } from '@opencrane/people-groups/options';

/** Recheck access when any stream that may grant a member permission changes. */
const grantCategories = new Set<string>([
  categoryNames.Team, categoryNames.Assistant, categoryNames.Grant,
]);

/** Check each indexed reference against the event stream before reviewing access. */
export async function recordedInputs(options: GroupOptions, memberId: string, deadline: number)
{
  const exclusions = { excludeRoutines: true };
  const indexedPositions = await inventoryCategoryPositions(options.db, options.silo, exclusions);
  const categoryPositions: Record<string, number> = {};
  let current = indexedPositions.backfilled;
  let grantInputsCurrent = indexedPositions.backfilled;
  for (const category of inventoryCategories) {
    if (category === categoryNames.Routine)
      continue;
    const subject = `${category}-*`;
    const position = await options.store.head(subject, deadline);
    categoryPositions[subject] = position;
    if (position !== (indexedPositions.positions[subject] ?? 0)) {
      current = false;
      if (grantCategories.has(category)) {
        grantInputsCurrent = false;
      }
    }
  }
  const indexed = await readInventoryReferences(options.db, options.silo, memberId, exclusions);
  const rows: StoredEvent[] = [];
  const positions: Record<string, number> = {};
  for (const reference of indexed.references) {
    const subject = reference.subject;
    const position = await options.store.head(subject, deadline);
    positions[subject] = position;
    let fromSequence = 1;
    const separator = subject.indexOf('-');
    const category = subject.slice(0, separator);
    if (separator < 0 || !grantCategories.has(category)) {
      fromSequence = position;
    }
    for await (const row of options.store.readStream(subject, fromSequence, deadline)) {
      if (row.sequence > position)
        break;
      if (row.event.silo !== options.silo || rows.length >= 10_000) {
        throw new Error('Inventory cannot be read completely');
      }
      rows.push(row);
    }
  }
  /** Apply changes from different streams in saved order. */
  function eventOrder(first: StoredEvent, second: StoredEvent)
  {
    return first.sequence - second.sequence;
  }
  rows.sort(eventOrder);
  return { rows, positions, categoryPositions, current, grantInputsCurrent,
    withinLimits: indexed.complete, generation: indexedPositions.generation };
}

/** Identify why the index could not support a complete review. */
export function unavailableIndexSections(
  inputs: Pick<Awaited<ReturnType<typeof recordedInputs>>, 'current' | 'withinLimits'>)
{
  const unavailable = new Set<string>();
  if (!inputs.current) {
    unavailable.add('inventory_index');
  }
  if (!inputs.withinLimits) {
    unavailable.add('inventory_limits');
  }
  return unavailable;
}

/** Verify grant positions separately from unrelated parts of the review. */
export async function completeGrantInputs(options: GroupOptions,
  inputs: Awaited<ReturnType<typeof recordedInputs>>, unavailable: Set<string>, deadline: number)
{
  if (!inputs.grantInputsCurrent || !inputs.withinLimits) {
    return false;
  }
  const indexed = await inventoryIndexState(options.db);
  if (!indexed.backfilled || indexed.generation !== inputs.generation) {
    return false;
  }
  for (const category of grantCategories) {
    const subject = `${category}-*`;
    const position = await options.store.head(subject, deadline);
    if (position !== inputs.categoryPositions[subject]) {
      return false;
    }
  }
  const grantSections = [
    'grants', 'group_membership', 'unsupported_grants', 'unsupported_ownership',
  ];
  for (const section of grantSections) {
    if (unavailable.has(section)) {
      return false;
    }
  }
  return true;
}
