/**
 * @file
 * Show an administrator what retiring a provider would affect and what could replace it.
 *
 * The preview records nothing. It checks a limited number of replacements and says so when it could
 * not check them all.
 */
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import { recordIdSchema as providerIdSchema } from '@opencrane/events-fields/ids';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ProviderState } from '@opencrane/projections-models-providers/models/provider-state';
import type { Query } from '@opencrane/projections/db';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { isActiveModel } from '@opencrane/models-pricing';
import { ProviderConflict, ProviderRefused, providerPermission,
  providerSecretRef } from '@opencrane/models-providers-registry';
import { choiceKey } from './provider-bindings.ts';
import type { Choice } from './models/provider-choice.model.ts';
import {
  PreviewStatus,
  type Inventory,
  type PreviewSource,
  type RoutinePresence,
} from './models/retirement-source.model.ts';
import { type assistantOwners, retirementRows } from './retirement-dependants.logic.ts';
import type { BudgetStatus } from './models/retirement-budget.model.ts';
import { loadSources, readUnresolvedRoutines } from './retirement-sources.procedure-step.ts';
import { readBudgetStatus, sameBudget } from './retirement-budget.infra.ts';

const sequence = z.int().nonnegative();
type WorkLimit = { remaining: number; deadline: number; incomplete: boolean };

const previewChoiceSchema = z.discriminatedUnion('action', [
  z.object({ kind: z.enum(['assistant', 'silo_default']), dependantId: providerIdSchema,
    task: z.literal('chat_turn'), expectedBindingSequence: sequence,
    action: z.literal('pause') }).strict(),
  z.object({ kind: z.enum(['assistant', 'silo_default']), dependantId: providerIdSchema,
    task: z.literal('chat_turn'), expectedBindingSequence: sequence,
    action: z.literal('replace'), targetProviderId: providerIdSchema,
    targetRevision: z.int().positive(), model: providerModelIdSchema }).strict(),
]);
const previewInputSchema = z.object({ expectedProviderSequence: sequence,
  choices: z.array(previewChoiceSchema).max(200) }).strict();
type PreviewChoice = z.infer<typeof previewChoiceSchema>;

/** Bound the checks for replacement models by count and elapsed time. */
function takeWork(limit: WorkLimit) {
  if (limit.remaining === 0 || performance.now() >= limit.deadline) {
    limit.incomplete = true;
    return false;
  }
  limit.remaining--;
  return true;
}

/** Check the proposed model for the owners affected by this choice. */
async function usableForOwners(binding: Binding, modelId: string,
  choice: Choice, owners: Map<string, { ownerId: string; kind: string }>,
  allBindings: Map<string, Choice>, store: EventStore, limit: WorkLimit) {
  if (choice.kind === 'assistant') {
    return usableOwner(store, binding, owners, choice.dependantId, modelId, limit);
  }
  for (const assistantId of owners.keys()) {
    const own = { kind: 'assistant' as const, dependantId: assistantId, task: choice.task };
    if (allBindings.has(choiceKey(own))) continue;
    if (!await usableOwner(store, binding, owners, assistantId, modelId, limit)) return false;
  }
  return true;
}

/** Avoid inferring permissions for the audience of a shared assistant. */
async function usableOwner(store: EventStore, binding: Binding,
  owners: Map<string, { ownerId: string; kind: string }>, assistantId: string,
  modelId: string, limit: WorkLimit) {
  if (!takeWork(limit)) return false;
  const owner = owners.get(assistantId);
  // A shared assistant's audience is wider than its owner. Do not guess its grants.
  if (!owner || owner.kind !== 'personal') return false;
  return ownerCanUse(store, binding, owner.ownerId, assistantId, modelId, limit.deadline);
}

/** Check the owner's rights to use the proposed model with this assistant. */
async function ownerCanUse(store: EventStore, binding: Binding, ownerId: string,
  assistantId: string, modelId: string, deadline: number) {
  try {
    await readActiveMember(store, binding, ownerId);
  } catch (error) {
    if (error instanceof MemberAccessRefused) return false;
    throw error;
  }
  const subject = grantStream('model', modelId);
  const grantPosition = await store.head(subject, deadline);
  const grants = await history(store, subject, binding.silo, deadline);
  if (!directGrant(grants, 'member', ownerId) ||
    !directGrant(grants, 'assistant', assistantId)) return false;
  const auth = memberAuthorisation(binding);
  const requester = await auth.use('person', ownerId, 'model', modelId);
  const assistant = await auth.use('assistant', assistantId, 'model', modelId);
  if (requester.status !== 'ok' || assistant.status !== 'ok') {
    throw new Error('Model grants unavailable');
  }
  if (!requester.allowed || !assistant.allowed) return false;
  if (await store.head(subject, deadline) !== grantPosition) throw new ProviderConflict();
  return true;
}

/** Apply explicit grants and removals for one subject in order. */
function directGrant(rows: StoredEvent[], kind: string, id: string) {
  let allowed = false;
  for (const row of rows) {
    if (row.event.type !== 'grant.given' && row.event.type !== 'grant.revoked') continue;
    const data = z.object({ granteeKind: z.string().optional(),
      granteeId: z.string() }).parse(row.event.data);
    if (data.granteeId === id && (data.granteeKind === kind ||
      (row.event.type === 'grant.revoked' && data.granteeKind === undefined))) {
      allowed = row.event.type === 'grant.given';
    }
  }
  return allowed;
}

/**
 * Find active alternatives that the affected owners can use, stopping when the preview reaches
 * its work limit.
 */
async function replacements(store: EventStore, current: Inventory, binding: Binding, memberId: string,
  providerId: string, choice: Choice, owners: Map<string, { ownerId: string; kind: string }>,
  limit: WorkLimit) {
  const available = [];
  for (const [targetProviderId, state] of current.providers) {
    if (limit.incomplete) break;
    if (targetProviderId === providerId || !readyTarget(state)) continue;
    if (!takeWork(limit)) break;
    if (!await eligibleTarget(current, binding, memberId, targetProviderId)) continue;
    for (const modelId of state.enabledModels) {
      if (!takeWork(limit)) break;
      if (!isActiveModel(modelId)) continue;
      const usable = await usableForOwners(binding, modelId, choice, owners,
        current.bindings, store, limit);
      if (limit.incomplete) break;
      if (!usable) continue;
      available.push({ providerId: targetProviderId, revision: state.revision, model: modelId });
    }
  }
  return available;
}

/** Exclude retired or unverified connections from the replacement list. */
function readyTarget(state: ProviderState) {
  return Boolean(!state.retired && state.secretRef && state.saved &&
    state.provider === 'openai' &&
    state.reachable?.outcome === 'pass' && state.reachable.revision === state.revision);
}

/** Confirm the target's saved key and the reviewer's access to that connection. */
async function eligibleTarget(current: Inventory, binding: Binding,
  memberId: string, providerId: string) {
  /** Select events from the proposed replacement connection. */
  function belongs(row: StoredEvent) {
    return row.event.subject === `provider-${providerId}`;
  }
  /** Recognise the saved key record needed for this replacement. */
  function isSavedKey(row: StoredEvent) {
    return row.event.type === 'provider.key_saved';
  }
  const rows = current.rows.filter(belongs);
  const savedKey = rows.findLast(isSavedKey);
  const state = current.providers.get(providerId);
  if (!savedKey?.event.commandId || state?.secretRef !==
    providerSecretRef(binding.silo, providerId, savedKey.event.commandId)) return false;
  try {
    await providerPermission(binding, memberId, rows);
  } catch (error) {
    if (error instanceof ProviderRefused) return false;
    throw error;
  }
  return true;
}

/** Check that the proposed replacement is among the available choices. */
function matchesReplacement(input: PreviewChoice, pairs: Awaited<ReturnType<typeof replacements>>) {
  if (input.action === 'pause') return true;
  const target = input;
  /** Compare the provider and model against one eligible pair. */
  function matches(pair: (typeof pairs)[number]) {
    return pair.providerId === target.targetProviderId &&
      pair.revision === target.targetRevision && pair.model === target.model;
  }
  return pairs.some(matches);
}

/** Require the proposal to cover the reviewed choices. */
function validateChoices(choices: PreviewChoice[], rows: ReturnType<typeof retirementRows>['rows'],
  pairs: Map<string, Awaited<ReturnType<typeof replacements>>>) {
  if (choices.length !== rows.length) throw new ProviderConflict();
  const seen = new Set<string>();
  for (const choice of choices) {
    const key = choiceKey(choice);
    if (seen.has(key)) throw new ProviderConflict();
    seen.add(key);
    /** Find the affected task and dependant named in the proposal. */
    function matches(row: (typeof rows)[number]) {
      return choiceKey(row) === key;
    }
    const saved = rows.find(matches);
    if (!saved || saved.position !== choice.expectedBindingSequence ||
      !matchesReplacement(choice, pairs.get(key) ?? [])) throw new ProviderConflict();
  }
}

/** Collect eligible replacements separately for each affected choice. */
async function collectPairs(store: EventStore, current: Inventory, binding: Binding,
  memberId: string, providerId: string,
  rows: ReturnType<typeof retirementRows>['rows'],
  owners: ReturnType<typeof assistantOwners>, limit: WorkLimit) {
  const pairs = new Map<string, Awaited<ReturnType<typeof replacements>>>();
  for (const row of rows) {
    pairs.set(choiceKey(row), await replacements(store, current, binding,
      memberId, providerId, row, owners, limit));
  }
  return pairs;
}

/** Limit the work spent checking replacements and flag an incomplete review. */
async function preparePairs(store: EventStore, current: Inventory, binding: Binding,
  memberId: string, providerId: string, rows: ReturnType<typeof retirementRows>['rows'],
  owners: ReturnType<typeof assistantOwners>, budget: BudgetStatus,
  source: PreviewSource, blockers: string[]) {
  if (!budget.configured || source.assistants !== 'complete') {
    return new Map<string, Awaited<ReturnType<typeof replacements>>>();
  }
  const limit: WorkLimit = { remaining: 200, deadline: performance.now() + 10_000,
    incomplete: false };
  const pairs = await collectPairs(store, current, binding, memberId,
    providerId, rows, owners, limit);
  if (limit.incomplete) {
    source.assistants = 'unavailable';
    blockers.push('Could not check every replacement');
  }
  return pairs;
}

/** Check the proposal against the current dependencies and available choices. */
function checkProposal(proposal: unknown, current: Inventory, source: PreviewSource,
  rows: ReturnType<typeof retirementRows>['rows'],
  pairs: Awaited<ReturnType<typeof collectPairs>>) {
  const input = previewInputSchema.parse(proposal);
  if (input.expectedProviderSequence !== current.position ||
    source.assistants !== 'complete' || source.routines !== 'complete') {
    throw new ProviderConflict();
  }
  validateChoices(input.choices, rows, pairs);
}

/** Refuse a continuation when the reviewed positions have changed. */
function checkPage(after: number, current: Inventory, routinePosition: number | null,
  expectedPositions?: { provider: number; routine: number }) {
  if (!Number.isSafeInteger(after) || after < 0) throw new ProviderConflict();
  if (after === 0) return;
  if (!expectedPositions || expectedPositions.provider !== current.position ||
    expectedPositions.routine !== routinePosition) throw new ProviderConflict();
}

/** Include unresolved routines when the review cannot determine their providers. */
async function unresolvedRoutinePage(db: Query, silo: string, after: number,
  source: PreviewSource, blockers: string[], routine?: RoutinePresence)
{
  const empty = { rows: [], nextCursor: null };
  if (source.routines !== PreviewStatus.NotAvailable || !routine)
    return empty;
  try {
    return await readUnresolvedRoutines(db, silo, after, routine);
  } catch {
    source.routines = 'unavailable';
    blockers.push('Could not load routine dependencies');
    return empty;
  }
}

/** Show the effects of retirement without recording a provider change. */
export async function providerRetirementPreview(store: EventStore, binding: Binding,
  memberId: string, providerId: string, db: Query, after = 0, proposal?: unknown,
  expectedPositions?: { provider: number; routine: number }) {
  providerIdSchema.parse(providerId);
  const prepared = await loadSources(store, binding, memberId, providerId, db);
  const { current, assistants, routine, source, blockers } = prepared;
  const budget = await readBudgetStatus(store, binding.silo);
  const routinePosition = routine?.position ?? null;
  checkPage(after, current, routinePosition, expectedPositions);
  const { rows, owners } = retirementRows(current, assistants, providerId);
  if (proposal !== undefined && rows.length > 200) throw new ProviderConflict();
  const page = rows.slice(after, after + 50);
  const candidates = proposal === undefined ? page : rows;
  const pairs = await preparePairs(store, current, binding, memberId,
    providerId, candidates, owners, budget, source, blockers);
  if (rows.length > 200) blockers.push('Too many dependencies to review at once');
  blockers.push('Retirement is not available yet');
  const unresolvedRoutines = await unresolvedRoutinePage(db, binding.silo, after,
    source, blockers, routine);
  const latestBudget = await readBudgetStatus(store, binding.silo);
  if (!sameBudget(budget, latestBudget)) {
    source.assistants = 'unavailable';
    blockers.push('Spending settings changed during the review');
  }
  if (routine && !await routine.checkCurrent(performance.now() + 10_000)) {
    source.routines = 'unavailable';
    blockers.push('Could not load routine dependencies');
  }
  if (proposal !== undefined) checkProposal(proposal, current, source, rows, pairs);
  /** Pair each affected choice with its possible replacements. */
  function dependency(row: (typeof page)[number]) {
    return { ...row, replacements: pairs.get(choiceKey(row)) ?? [],
      pauseAvailable: true };
  }
  const dependencies = page.map(dependency);
  const nextCursor = after + page.length < rows.length ? after + page.length : null;
  await readActiveMember(store, binding, memberId, 'admin');
  if (await store.head('provider-*') !== current.position) throw new ProviderConflict();
  return { providerId, revision: current.providers.get(providerId)?.revision,
    expectedProviderSequence: current.position, loadedAt: new Date().toISOString(),
    sources: source, dependencies, nextCursor, total: rows.length, blockers,
    routinePosition, unresolvedRoutines: unresolvedRoutines.rows,
    routineNextCursor: unresolvedRoutines.nextCursor,
    choicesValid: proposal !== undefined, canRetire: false };
}
