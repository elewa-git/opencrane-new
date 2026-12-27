/** @file Check that a selected payer or assistant can still receive a spending limit. */

import {
  readStreamSummary,
  WrongSiloError,
  type SummaryKind,
} from '@opencrane/event-store-reads-summary';
import { wireSubject, type StoredEvent } from '@opencrane/event-store/contract';
import {
  AssistantEventType, assistantCreatedDataSchema, assistantSettingsChangedDataSchema,
} from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { computerRetired } from '@opencrane/events-computers/lifecycle';
import { BudgetScope } from '@opencrane/events-fields/budget';
import { teamCreated, teamCreatedDataSchema } from '@opencrane/events-people-membership';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';

import {
  ResourceStream, type ChoiceKind, type ResourceChoice, type ResourceFacts, type ResourceLookup,
} from './budget-resource.types.ts';
import { spendingChoiceUnavailable } from './refusal.ts';

const summaryOverheadBytes = 512;
const retainedSizeFactor = 2;
const maximumSummaries = 64;
const maximumSummaryBytes = 2 * 1024 * 1024;

/**
 * Start each spending choice with no recorded owner or identity until its creation event arrives.
 */
function emptyResource(): ResourceFacts
{
  return { active: true, personal: false, retired: false };
}

/**
 * Track the selected resource’s identity and lifecycle, rejecting changes that belong to a
 * different resource.
 */
function addResource(facts: ResourceFacts, row: StoredEvent, subject: string, id: string)
{
  const { event } = row;
  if (event.subject !== subject)
    throw new MemberAccessRefused(spendingChoiceUnavailable);
  if (event.type === teamCreated)
  {
    const group = teamCreatedDataSchema.parse(event.data);
    if (group.teamId !== id)
      throw new MemberAccessRefused(spendingChoiceUnavailable);
    facts.group = group;
  }
  if (event.type === AssistantEventType.Created)
  {
    const assistant = assistantCreatedDataSchema.parse(event.data);
    if (assistant.assistantId !== id)
      throw new MemberAccessRefused(spendingChoiceUnavailable);
    facts.assistant = assistant;
    if (assistant.kind === AssistantKind.Personal)
      facts.personal = true;
  }
  if (event.type === AssistantEventType.SettingsChanged)
  {
    const settings = assistantSettingsChangedDataSchema.parse(event.data);
    if (settings.assistantId !== id)
      throw new MemberAccessRefused(spendingChoiceUnavailable);
    if (settings.active !== undefined)
      facts.active = settings.active;
  }
  // Keep retirement even if a later lifecycle record appears in the same stream.
  if (event.type === computerRetired)
    facts.retired = true;
}

/**
 * Estimate memory used by each saved summary so the cache accounts for longer names and
 * identifiers.
 */
function resourceSize(facts: ResourceFacts)
{
  // Include variable-length saved names and ids in the retained memory allowance.
  const serialised = JSON.stringify(facts);
  const bytes = Buffer.byteLength(serialised);
  return summaryOverheadBytes + bytes * retainedSizeFactor;
}

/** Read one spending choice and remember its log position so later checks can detect a change. */
async function readResource(lookup: ResourceLookup, category: ResourceStream, id: string)
{
  const { store, silo, deadline, positions } = lookup;
  const subject = `${category}-${id}`;
  wireSubject(subject);
  /** Bind each update to the category and identifier requested by this lookup. */
  function add(facts: ResourceFacts, row: StoredEvent)
  {
    addResource(facts, row, subject, id);
  }
  /**
   * Copy the resource details with their position so later updates cannot change an earlier
   * result.
   */
  function take(facts: ResourceFacts, sequence: number)
  {
    const saved = structuredClone(facts);
    return { facts: saved, sequence };
  }
  const summary: SummaryKind<ResourceFacts> = {
    name: `budget-resource-${category}`,
    keep: maximumSummaries,
    empty: emptyResource,
    add,
    budget: { limit: maximumSummaryBytes, size: resourceSize },
  };
  try
  {
    const result = await readStreamSummary(store, silo, subject, summary, deadline, take);
    const currentPosition = await store.head(subject, deadline);
    if (currentPosition < result.sequence)
    {
      throw new MemberAccessRefused(spendingChoiceUnavailable);
    }
    positions.set(subject, result.sequence);
    return result;
  }
  catch (error)
  {
    if (error instanceof WrongSiloError)
    {
      throw new MemberAccessRefused(spendingChoiceUnavailable);
    }
    throw error;
  }
}

/**
 * Offer known paying groups and active shared assistants whose owner still exists and whose
 * computer has not retired.
 */
export async function readBudgetResource(
  lookup: ResourceLookup, kind: ChoiceKind, id: string,
): Promise<ResourceChoice | undefined>
{
  if (kind === BudgetScope.PayingGroup)
  {
    const resource = await readResource(lookup, ResourceStream.Team, id);
    if (!resource.facts.group)
      return undefined;
    return { id, displayName: resource.facts.group.name, sequence: resource.sequence };
  }
  const resource = await readResource(lookup, ResourceStream.Assistant, id);
  const { assistant, active, personal } = resource.facts;
  if (!assistant || personal || !active)
    return undefined;
  const computer = await readResource(lookup, ResourceStream.Computer, id);
  if (computer.facts.retired)
    return undefined;
  const group = await readBudgetResource(lookup, BudgetScope.PayingGroup, assistant.ownerId);
  if (!group)
    return undefined;
  return { id, displayName: assistant.name ?? id, sequence: resource.sequence };
}
