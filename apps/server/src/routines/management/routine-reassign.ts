/** @file Transfer a paused routine to another owner at an administrator’s request. */
import { isDeepStrictEqual } from 'node:util';

import type { z } from 'zod';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import { history } from '@opencrane/event-store/event-history';
import { sharedAssistantAuthority } from '@opencrane/conversations-sessions-access/private';
import { RoutineEventType } from '@opencrane/events-routines-records';
import { PrincipalKind } from '@opencrane/events-envelope';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import { MemberEvent, legacyMemberRole } from '@opencrane/events-people-membership/records';
import { AssistantEventType } from '@opencrane/events-agents';
import { AppendStatus } from '@opencrane/event-store-receipts';

import { assistantSchema, settingsSchema, reassignRoutineInput } from '../command-inputs.ts';
import {
  RoutinePermission,
  RoutineReason,
  RoutineReply,
  RoutineSource,
  RoutineStatus,
  evidenceTimeoutMs,
} from '../choices.ts';

const reassignmentSchema = getEventDefinition(RoutineEventType.Reassigned)!.dataSchema;
type Input = z.infer<typeof reassignRoutineInput>;
class ReassignmentConflict extends Error
{
  /** Report a conflict when the saved revisions or command differ from the request. */
  constructor()
  {
    super('Routine reassignment conflict');
  }
}
class ReassignmentRefused extends Error
{
  /** Refuse to reassign a routine when access or its current state prevents the change. */
  constructor()
  {
    super('Routine reassignment refused');
  }
}

/** Identify the saved reassignment event and the change it confirms. */
function receipt(row: StoredEvent, changeId: string)
{
  return { status: RoutineReply.Confirmed, changeId, eventId: row.event.id,
    position: row.sequence };
}

/** Require the expected stream position and all three routine revisions. */
function requireRevisions(input: Input, state: RoutineState | undefined, position: number)
{
  const saved = state?.definition;
  if (!saved || input.expectedPosition !== position ||
      input.expectedDefinitionRevision !== saved.definitionRevision ||
      input.expectedScheduleRevision !== saved.scheduleRevision ||
      input.expectedControlRevision !== saved.controlRevision) {
    throw new ReassignmentConflict();
  }
}

/** Describe the new owner and revisions for an idle, paused routine. */
function reassignmentData(state: RoutineState | undefined, memberId: string,
  ownerId: string, ownerAdmissionId: string)
{
  const saved = state?.definition;
  if (!saved || state.status !== RoutineStatus.Paused || state.activeRun ||
      saved.definition.ownerId === ownerId) {
    throw new ReassignmentRefused();
  }
  const data = { version: 1, routineId: state.routineId,
    definitionRevision: saved.definitionRevision + 1, scheduleRevision: saved.scheduleRevision,
    controlRevision: saved.controlRevision + 1, actorId: memberId,
    source: RoutineSource.Admin, reason: RoutineReason.AdminRequested,
    affectedRun: null, next: saved.next,
    definition: { ...saved.definition, ownerId, ownerAdmissionId } };
  reassignmentSchema.parse(data);
  return data;
}

/** Check that the saved reassignment matches the same routine, requester and command. */
function requireSameReassignment(event: EventEnvelope, input: Input, memberId: string,
  data: ReturnType<typeof reassignmentData>)
{
  const saved = reassignmentSchema.safeParse(event.data);
  if (event.type !== RoutineEventType.Reassigned || event.commandId !== input.changeId ||
      event.subject !== `routine-${input.routineId}` ||
      event.principal?.kind !== PrincipalKind.Human || event.principal.id !== memberId ||
      !saved.success || !isDeepStrictEqual(saved.data, data)) {
    throw new ReassignmentConflict();
  }
}

/** Replay to the original reassignment and return a receipt only for an identical retry. */
function previousReassignment(rows: StoredEvent[], input: Input, memberId: string,
  admissionId: string)
{
  let state: RoutineState | undefined;
  let position = 0;
  const completed = new Map<string, NonNullable<RoutineState['activeRun']>>();
  for (const row of rows) {
    if (row.event.commandId === input.changeId) {
      requireRevisions(input, state, position);
      const data = reassignmentData(state, memberId, input.ownerId, admissionId);
      requireSameReassignment(row.event, input, memberId, data);
      return receipt(row, input.changeId);
    }
    state = foldRoutineHistory(state, row.event, completed);
    position = row.sequence;
  }
  return undefined;
}

/** Refuse reassignment unless the requester still has the administrator role. */
async function requireAdmin(store: EventStore, binding: Binding, memberId: string)
{
  try {
    await readActiveMember(store, binding, memberId, RequiredMemberPermission.Admin);
  } catch {
    throw new ReassignmentRefused();
  }
}

/** Load the new owner’s membership and access to the assistant and paying group. */
async function recipient(store: EventStore, binding: Binding, ownerId: string,
  definition: NonNullable<RoutineState['definition']>['definition'])
{
  const deadline = performance.now() + evidenceTimeoutMs;
  const members = await history(store, `member-${ownerId}`, binding.silo, deadline);
  let role: ReturnType<typeof legacyMemberRole>;
  let admissionId: string | undefined;
  for (const row of members) {
    role = legacyMemberRole(row.event) ?? role;
    if (row.event.type === MemberEvent.Joined || row.event.type === MemberEvent.OwnerBootstrapped) {
      admissionId = row.event.id;
    }
  }
  // Keep saved removal decisive before reading another dependency.
  if (!role || !admissionId)
    throw new ReassignmentRefused();
  const subject = `assistant-${definition.assistantId}`;
  const assistants = await history(store, subject, binding.silo, deadline);
  const created = assistants[0]?.event;
  if (created?.type !== AssistantEventType.Created)
    throw new ReassignmentRefused();
  const assistant = assistantSchema.parse(created.data);
  let active = true;
  for (const row of assistants) {
    if (row.event.type === AssistantEventType.SettingsChanged) {
      active = settingsSchema.parse(row.event.data).active ?? active;
    }
  }
  if (!active || assistant.payingGroupId !== definition.payingGroupId) {
    throw new ReassignmentRefused();
  }
  const positions = new Map<string, number>();
  positions.set(`member-${ownerId}`, members.at(-1)!.sequence);
  positions.set(subject, assistants.at(-1)!.sequence);
  return { admissionId, positions };
}

/** Recheck both members’ authority and reject concurrent changes before the write. */
async function reassignmentAccess(store: EventStore, binding: Binding,
  memberId: string, input: Input)
{
  // Keep admin refusals decisive before preparing routine access can fail.
  await requireAdmin(store, binding, memberId);
  const auth = memberAuthorisation(binding, store);
  const saved = await auth.loadRoutineAccess(memberId, input.routineId);
  // Check metadata and the separate admin role before revealing conflicts or receipts.
  if (!(await saved.check(RoutinePermission.ReadMetadata)).allowed) {
    throw new ReassignmentRefused();
  }
  const state = saved.state;
  const definition = state?.definition;
  if (!definition) {
    throw new ReassignmentRefused();
  }
  let successor: Awaited<ReturnType<typeof recipient>>;
  try {
    successor = await recipient(store, binding, input.ownerId, definition.definition);
  } catch {
    throw new ReassignmentRefused();
  }
  const positions = new Map(saved.positions);
  for (const [subject, position] of successor.positions) {
    const earlier = positions.get(subject);
    if (earlier !== undefined && earlier !== position)
      throw new ReassignmentRefused();
    positions.set(subject, position);
  }
  // Finish routine history before starting the original two-second access limit.
  const fresh = await ownershipWriteAccess(store, positions);
  const options = { silo: binding.silo, store, binding };
  try {
    await sharedAssistantAuthority(options, input.ownerId, definition.definition.assistantId,
      definition.definition.payingGroupId, fresh);
  } catch {
    throw new ReassignmentRefused();
  }
  if (!(await saved.check(RoutinePermission.ReadMetadata)).allowed ||
      !(await auth.check(memberId, RequiredMemberPermission.Admin)).allowed) {
    throw new ReassignmentRefused();
  }
  await fresh();
  return { saved, successor, fresh };
}

/** Change only the owner of paused work after its occupied run has ended. */
export async function reassignRoutine(store: EventStore, binding: Binding,
  memberId: string, raw: Input)
{
  try {
    const input = reassignRoutineInput.parse(raw);
    const { saved, successor, fresh } = await reassignmentAccess(store, binding, memberId, input);
    // Check recipient authority too before revealing saved receipts or conflicts.
    if (!input.changeId.startsWith(`${input.routineId}:`))
      throw new ReassignmentConflict();
    const previous = previousReassignment(saved.rows, input, memberId, successor.admissionId);
    if (previous)
      return previous;
    // Require paused, unoccupied work only when saving a new reassignment.
    const data = reassignmentData(saved.state, memberId, input.ownerId, successor.admissionId);
    const position = saved.rows.at(-1)?.sequence ?? 0;
    requireRevisions(input, saved.state, position);
    const event: EventEnvelope = serverEvent({ commandId: input.changeId,
      type: RoutineEventType.Reassigned, silo: binding.silo,
      subject: `routine-${input.routineId}`, principal: { kind: PrincipalKind.Human, id: data.actorId },
      data });
    const change = { event, expectedSequence: position, deadline: fresh.deadline,
      historyChecked: true as const, checkAccess: fresh };
    const result = await store.append(change);
    if (result.status === AppendStatus.Conflict || result.status === AppendStatus.Rejected) {
      throw new ReassignmentConflict();
    }
    if (result.status !== AppendStatus.Appended) {
      throw new Error('Append unavailable');
    }
    // Compare the saved change because a concurrent request may have used this id first.
    const row = await store.readEvent(result.sequence, performance.now() + evidenceTimeoutMs);
    requireSameReassignment(row.event, input, memberId, data);
    return receipt(row, input.changeId);
  } catch (error) {
    if (error instanceof ReassignmentConflict || error instanceof ReassignmentRefused) {
      throw error;
    }
    // eslint-disable-next-line preserve-caught-error -- Keep private service details out of replies.
    throw new Error('Routine reassignment unavailable');
  }
}
