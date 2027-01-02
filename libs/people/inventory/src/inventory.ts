/** @file List the access and responsibilities an administrator must review before a member leaves. */

import { sha256HexOfJson } from '@opencrane/events-digest';
import { readFacts, writeFacts } from '@opencrane/events-grants/changes';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import { grantGivenDataSchema } from '@opencrane/events-grants';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { inventoryIndexState } from '@opencrane/projections-people-members/inventory';
import { providerRoutinePresence } from '@opencrane/projections-routines/presence';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { MemberAccessRow } from '@opencrane/protocol-people-inventory/types';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { retainedContent } from './retained-content.ts';
import { routineAbsence, routineSummary, versionAbsence } from './feature-absence.procedure-step.ts';
import type { Assistant, GrantFact } from './models/grant-fact.model.ts';
import { groupFacts, latestGrants } from './recorded-access.logic.ts';
import { completeGrantInputs, recordedInputs, unavailableIndexSections } from './review-inputs.procedure-step.ts';

const supportedGrantResources = new Set([
  'model', 'mcp_server', 'mcp_tool', 'shared_desktop', readFacts, writeFacts,
]);

/** Mark group membership incomplete while a removal is still being applied. */
async function checkGroupRemovals(options: GroupOptions, groups: ReturnType<typeof groupFacts>,
  unavailable: Set<string>, deadline: number) {
  const auth = memberAuthorisation(options.binding);
  for (const removal of groups.removals.values()) {
    if (performance.now() >= deadline) throw new Error('Inventory deadline exceeded');
    if (!await auth.applied(removal.event.id)) unavailable.add('group_membership');
  }
}

/** Check the saved grant receipt before including a supported resource. */
async function includeRecordedGrant(options: GroupOptions, fact: GrantFact,
  unavailable: Set<string>) {
  const auth = memberAuthorisation(options.binding);
  if (!await auth.applied(fact.record.event.id)) unavailable.add('grants');
  if (fact.record.event.type === 'grant.revoked') return false;
  if (!supportedGrantResources.has(fact.grant.resourceType)) {
    unavailable.add('unsupported_grants');
    return false;
  }
  return true;
}

/** Distinguish a denied permission from one whose update is still pending. */
async function checkedPermission(options: GroupOptions, row: StoredEvent,
  permission: Promise<{ status: string; allowed: boolean }>):
  Promise<MemberAccessRow['eligibility']['person']> {
  const answer = await permission;
  const applied = await memberAuthorisation(options.binding).applied(row.event.id);
  if (answer.status === 'unavailable' || !applied) return 'unavailable';
  if (answer.allowed) return 'allowed';
  return 'denied';
}

/** Check the person and each assistant separately for the same resource. */
async function resourceRow(options: GroupOptions, memberId: string, record: StoredEvent,
  assistants: Assistant[], grants: Map<string, GrantFact>,
  deadline: number): Promise<MemberAccessRow> {
  const grant = grantGivenDataSchema.parse(record.event.data);
  const auth = memberAuthorisation(options.binding);
  const person = await checkedPermission(options, record,
    auth.use('person', memberId, grant.resourceType, grant.resourceId));
  const eligibility: MemberAccessRow['eligibility'] = {
    person, assistants: [], availability: 'unavailable',
  };
  for (const assistant of assistants) {
    let status: MemberAccessRow['eligibility']['person'] = 'denied';
    if (performance.now() >= deadline) throw new Error('Inventory deadline exceeded');
    const key = JSON.stringify([grant.resourceType, grant.resourceId, 'assistant',
      assistant.assistantId]);
    const saved = grants.get(key);
    if (saved) {
      status = await checkedPermission(options, saved.record,
        auth.use('assistant', assistant.assistantId, grant.resourceType, grant.resourceId));
    }
    eligibility.assistants.push({ assistantId: assistant.assistantId, grant: status });
  }
  return { resourceType: grant.resourceType, resourceId: grant.resourceId,
    relation: 'use', sources: [], eligibility };
}

/** Collect direct, group and assistant access with their saved sources. */
async function accessRows(options: GroupOptions, memberId: string, inputs: StoredEvent[],
  assistants: Assistant[], groups: ReturnType<typeof groupFacts>, unavailable: Set<string>,
  deadline: number) {
  const auth = memberAuthorisation(options.binding);
  const rows = new Map<string, MemberAccessRow>();
  const grants = latestGrants(inputs);
  for (const fact of grants.values()) {
    if (performance.now() >= deadline) throw new Error('Inventory deadline exceeded');
    const record = fact.record;
    const grant = fact.grant;
    const direct = grant.granteeKind === 'member' && grant.granteeId === memberId;
    const membership = groups.memberships.get(grant.granteeId);
    const grouped = grant.granteeKind === 'team' && membership !== undefined;
    /** Restrict assistant grants to those connected to this review. */
    function grantsRelevantAssistant(assistant: Assistant) {
      return grant.granteeKind === 'assistant' && grant.granteeId === assistant.assistantId;
    }
    if (!direct && !grouped && !assistants.some(grantsRelevantAssistant)) continue;
    if (!await includeRecordedGrant(options, fact, unavailable)) continue;
    if (grouped && membership) {
      const team = await checkedPermission(options, membership, auth.team(memberId, grant.granteeId));
      if (team !== 'allowed') unavailable.add('group_membership');
    }
    const key = JSON.stringify([grant.resourceType, grant.resourceId]);
    let row = rows.get(key);
    if (!row) {
      row = await resourceRow(options, memberId, record, assistants, grants, deadline);
      rows.set(key, row);
    }
    const source: MemberAccessRow['sources'][number] = {
      kind: 'direct', eventId: record.event.id, sequence: record.sequence,
      recordedAt: record.event.time,
      granteeKind: grant.granteeKind, granteeId: grant.granteeId,
    };
    if (grant.granteeKind === 'assistant') {
      source.kind = 'assistant';
    }
    if (grouped) {
      source.kind = 'group';
      source.groupId = grant.granteeId;
      source.groupName = groups.names.get(grant.granteeId);
    }
    row.sources.push(source);
  }
  await addSharedAssistants(options, memberId, inputs, groups, rows, unavailable, deadline);
  return Array.from(rows.values());
}

/** Check current group membership before reporting access to its assistant. */
async function addSharedAssistants(options: GroupOptions, memberId: string, inputs: StoredEvent[],
  groups: ReturnType<typeof groupFacts>, rows: Map<string, MemberAccessRow>,
  unavailable: Set<string>, deadline: number) {
  const auth = memberAuthorisation(options.binding);
  for (const record of inputs) {
    if (record.event.type !== 'assistant.created') continue;
    const assistant = assistantCreatedDataSchema.parse(record.event.data);
    const membership = groups.memberships.get(assistant.ownerId);
    if (assistant.kind !== 'team' || !membership) continue;
    if (performance.now() >= deadline) throw new Error('Inventory deadline exceeded');
    const team = await checkedPermission(options, membership,
      auth.team(memberId, assistant.ownerId));
    let person: MemberAccessRow['eligibility']['person'] = 'unavailable';
    if (team === 'allowed') {
      person = await checkedPermission(options, record,
        auth.actsFor(memberId, assistant.assistantId));
    } else {
      unavailable.add('group_membership');
    }
    const source = { kind: 'group' as const, groupId: assistant.ownerId,
      groupName: groups.names.get(assistant.ownerId), eventId: record.event.id,
      sequence: record.sequence, recordedAt: record.event.time };
    const eligibility = { person, assistants: [], availability: 'unavailable' as const };
    rows.set(`assistant/${assistant.assistantId}`, { resourceType: 'assistant',
      resourceId: assistant.assistantId, label: assistant.name, relation: 'acts_for',
      sources: [source], eligibility });
  }
}

/** Review current grants, retained content and routines before a possible removal. */
export async function memberInventory(options: GroupOptions, memberId: string, deadline: number) {
  const presence = providerRoutinePresence(options.store, options.db, options.silo, deadline);
  const [routineCheck] = await Promise.allSettled([presence]);
  const inputs = await recordedInputs(options, memberId, deadline);
  const unavailable = unavailableIndexSections(inputs);
  const groups = groupFacts(inputs.rows, memberId);
  await checkGroupRemovals(options, groups, unavailable, deadline);
  for (const groupId of groups.memberships.keys()) {
    if (!groups.names.has(groupId)) unavailable.add('unsupported_ownership');
  }
  const assistants: Assistant[] = [];
  for (const row of inputs.rows) {
    if (row.event.type !== 'assistant.created') continue;
    const assistant = assistantCreatedDataSchema.parse(row.event.data);
    if (assistant.kind === 'team' && !groups.names.has(assistant.ownerId)) {
      unavailable.add('unsupported_ownership');
    }
    if (assistant.kind === 'personal' && assistant.ownerId === memberId ||
        assistant.kind === 'team' && groups.memberships.has(assistant.ownerId)) {
      assistants.push(assistant);
    }
  }
  const rows = await accessRows(options, memberId, inputs.rows, assistants, groups, unavailable, deadline);
  recordUnavailablePermissions(rows, unavailable);
  const content = await retainedContent(options, memberId, inputs, deadline);
  if (!content.current) unavailable.add('retained_content');
  /** Refuse a review when its index, saved positions or routine evidence changes. */
  async function checkCurrent(checkDeadline: number, allowPendingRead = true) {
    if (routineCheck.status === 'rejected') {
      return false;
    }
    const indexed = await inventoryIndexState(options.db);
    if (!indexed.backfilled || indexed.generation !== inputs.generation) {
      return false;
    }
    for (const [subject, position] of Object.entries(inputs.categoryPositions)) {
      const currentPosition = await options.store.head(subject, checkDeadline);
      if (currentPosition !== position) {
        return false;
      }
    }
    if (!await content.checkCurrent(checkDeadline, allowPendingRead)) return false;
    return routineCheck.value.checkCurrent(checkDeadline);
  }
  const unchanged = await checkCurrent(deadline);
  if (!unchanged) {
    unavailable.add('changed_inventory');
  }
  const grantInputsComplete = await completeGrantInputs(options, inputs, unavailable, deadline);
  const absenceChecked = inputs.current && inputs.withinLimits && unchanged;
  const personalConnections = versionAbsence(inputs.rows, 'connection', unavailable, absenceChecked);
  const routine = await routineSummary(routineCheck, deadline);
  const routines = routineAbsence(routine.status, unavailable, absenceChecked);
  const reviewedInputs = [3, inputs.positions, inputs.categoryPositions, inputs.generation,
    routine.version, content];
  /** Identify the assistants covered by this review. */
  function assistantId(assistant: Assistant) {
    return assistant.assistantId;
  }
  const assistantIds = assistants.map(assistantId);
  return { rows, assistantIds, grantInputsComplete, complete: unavailable.size === 0,
    unavailableSections: Array.from(unavailable),
    reviewRevision: sha256HexOfJson(reviewedInputs), checkCurrent, ownedSharedWork: [],
    personalConnections, routines,
    personalComputer: content.computers, retainedHistory: content.history };
}

/** Keep the review incomplete while any requested permission is unavailable. */
function recordUnavailablePermissions(rows: MemberAccessRow[], unavailable: Set<string>) {
  for (const row of rows) {
    if (row.eligibility.person === 'unavailable') unavailable.add('permissions');
    for (const assistant of row.eligibility.assistants) {
      if (assistant.grant === 'unavailable') unavailable.add('permissions');
    }
  }
}

/** Tie the review to the checked member and ownership positions. */
export function reviewedRevision(inventoryRevision: string, memberSequence: number,
  ownershipSequence: number) {
  return sha256HexOfJson([inventoryRevision, memberSequence, ownershipSequence]);
}
