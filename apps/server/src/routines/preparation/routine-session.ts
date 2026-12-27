/** @file Prepare a private session only for a current, authorised routine occurrence. */
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { parseEventByType } from '@opencrane/events/parse';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { currentMembership } from '@opencrane/people-ownership/state';
import { currentAuthority, ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import { history } from '@opencrane/event-store/event-history';
import { chatCommand } from '@opencrane/conversations-writes';
import { sharedAssistantAuthority } from '@opencrane/conversations-sessions-access/private';
import { RoutineEventType } from '@opencrane/events-routines-records';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { AssistantEventType } from '@opencrane/events-agents';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';

import { assistantSchema, claimId, settingsSchema } from '../command-inputs.ts';
import {
  RoutinePermission,
  RoutineReply,
  RoutineStatus,
  evidenceTimeoutMs,
  routineStartWindowMs,
} from '../choices.ts';

type Run = NonNullable<RoutineState['activeRun']>;
interface Worker {
  silo: string;
  binding: Binding;
  workerId: string;
  // Supply current ownership from the trusted worker, never from saved records or a request.
  checkCurrent: (deadline: number) => Promise<boolean>;
  now?: () => number;
}
const inputSchema = z.strictObject({ routineId: recordIdSchema,
  occurrenceId: claimId });

/** Reject an earlier activation unless this caller is checking an existing attempt. */
function requireUnsent(state: RoutineState | undefined, allowActivation: boolean)
{
  if (state?.activation && !allowActivation) {
    throw new Error('Routine session refused');
  }
}

/** Check the occurrence, active definition, session identity and allowed start interval. */
function requireRun(state: RoutineState | undefined, occurrenceId: string, allowActivation = false)
{
  requireUnsent(state, allowActivation);
  const run = state?.activeRun;
  const saved = state?.definition;
  if (!run || !saved || state.status !== RoutineStatus.Active || state.stopRequested ||
      run.occurrenceId !== occurrenceId ||
      saved.definitionRevision !== run.definitionRevision ||
      saved.scheduleRevision !== run.scheduleRevision ||
      saved.controlRevision !== run.controlRevision ||
      !isDeepStrictEqual(saved.definition, run.definition) ||
      run.conversationId !== `routine-session-${occurrenceId}` ||
      Date.parse(run.startBy) !== Date.parse(run.firedAt) + routineStartWindowMs) {
    throw new Error('Routine session refused');
  }
  return run;
}

/** Rebuild the active run and pair it with the event that claimed its slot. */
function foldPreparation(rows: StoredEvent[], occurrenceId: string, allowActivation = false)
{
  let state: RoutineState | undefined;
  let claim: StoredEvent | undefined;
  const completed = new Map<string, Run>();
  for (const row of rows) {
    state = foldRoutineHistory(state, row.event, completed);
    if (row.event.type === RoutineEventType.Due && state?.activeRun?.occurrenceId === occurrenceId) {
      claim = row;
    }
  }
  const run = requireRun(state, occurrenceId, allowActivation);
  if (!claim || !isDeepStrictEqual(claim.event.data, run)) {
    throw new Error('Routine session refused');
  }
  return { state, completed, claim, run };
}

/** Load the claim and access history before the short write checks begin. */
async function loadPreparation(store: EventStore, worker: Worker,
  input: z.infer<typeof inputSchema>, allowActivation: boolean)
{
  if (worker.binding.silo !== worker.silo) {
    throw new Error('Routine session refused');
  }
  const deadline = performance.now() + evidenceTimeoutMs;
  const rows = await history(store, `routine-${input.routineId}`, worker.silo, deadline);
  if (rows[0]?.event.type !== RoutineEventType.Created) {
    throw new Error('Routine session refused');
  }
  const { state, completed, claim, run } = foldPreparation(rows, input.occurrenceId, allowActivation);
  const ownerId = run.definition.ownerId;
  const auth = memberAuthorisation(worker.binding, store);
  const access = await auth.loadRoutineAccess(ownerId, input.routineId);
  if (access.rows.at(-1)?.sequence !== rows.at(-1)?.sequence) {
    throw new Error('Routine session refused');
  }
  const member = await loadOwnerMembership(store, worker, run);
  const assistantSubject = `assistant-${run.definition.assistantId}`;
  const assistantPosition = await loadAssistantPosition(store, worker, run);
  const positions = new Map(member.positions);
  positions.set(assistantSubject, assistantPosition);
  for (const [subject, position] of access.positions) {
    if (positions.get(subject) !== position) {
      throw new Error('Routine session refused');
    }
  }
  return { rows, run, claim, state, completed, access, positions, position: rows.at(-1)!.sequence };
}

/** Require the same active membership that was recorded in the routine definition. */
async function loadOwnerMembership(store: EventStore, worker: Worker, run: Run)
{
  const member = await currentMembership(store, worker.silo, run.definition.ownerId, undefined,
    performance.now() + evidenceTimeoutMs);
  let admissionId: string | undefined;
  for (const row of member.facts) {
    if (row.event.type === MemberEvent.Joined || row.event.type === MemberEvent.OwnerBootstrapped) {
      admissionId = row.event.id;
    }
  }
  if (!member.role || admissionId !== run.definition.ownerAdmissionId) {
    throw new Error('Routine session refused');
  }
  return member;
}

/** Check the shared assistant and retain its position for later access checks. */
async function loadAssistantPosition(store: EventStore, worker: Worker, run: Run)
{
  const assistantSubject = `assistant-${run.definition.assistantId}`;
  const assistantRows = await history(store, assistantSubject, worker.silo,
    performance.now() + 10_000);
  const creation = assistantRows[0]?.event;
  if (creation?.type !== AssistantEventType.Created) {
    throw new Error('Routine session refused');
  }
  const assistant = assistantSchema.parse(creation.data);
  let active = true;
  for (const row of assistantRows) {
    if (row.event.type === AssistantEventType.SettingsChanged) {
      active = settingsSchema.parse(row.event.data).active ?? active;
    }
  }
  if (!active || assistant.payingGroupId !== run.definition.payingGroupId) {
    throw new Error('Routine session refused');
  }
  return assistantRows.at(-1)!.sequence;
}

/** Prepare only the private session. A receipt never authorises input or execution. */
export async function prepareRoutineSession(store: EventStore,
  worker: Worker, raw: z.input<typeof inputSchema>)
{
  try {
    const saved = await loadRoutinePreparation(store, worker, raw);
    let attemptedAppend = false;
    /** Attach the checked routine claim when saving private session creation. */
    async function append(change: AppendCommand)
    {
      attemptedAppend = true;
      const parsed = parseEventByType(change.event);
      if (!parsed.success)
        throw new Error('Routine session refused');
      // Add the binding only after the trusted worker and current claim have been checked.
      const event = { ...parsed.event, data: saved.expectedCreation };
      const checked = { ...change, event, checkAccess: saved.checkCurrent };
      return store.append(checked);
    }
    const guarded = { readStream: saved.readStream, append, clock: store.clock };
    const result = await chatCommand(guarded, saved.context,
      saved.command, saved.checkFresh);
    if (result.status !== AppendStatus.Appended) {
      throw new Error('Routine session refused');
    }
    // Withhold identifiers if authority changed while the append reply was in flight.
    if (attemptedAppend)
      await saved.checkOwner();
    return { status: RoutineReply.Confirmed, occurrenceId: saved.run.occurrenceId,
      conversationId: saved.run.conversationId, eventId: saved.command.id, position: result.sequence,
      startBy: saved.run.startBy, executionAvailable: false as const };
  } catch {
    throw new Error('Routine session refused');
  }
}

/** Prepare the session command and the access checks required at each later step. */
export async function loadRoutinePreparation(store: EventStore,
  worker: Worker, raw: z.input<typeof inputSchema>, allowActivation = false)
{
  try {
    const input = inputSchema.parse(raw);
    const workerId = recordIdSchema.parse(worker.workerId);
    const saved = await loadPreparation(store, worker, input, allowActivation);
    const run = saved.run;
    const ownerId = run.definition.ownerId;
    const options = { silo: worker.silo, binding: worker.binding, store };
    const now = worker.now ?? Date.now;
    let fresh: Awaited<ReturnType<typeof ownershipWriteAccess>> | undefined;
    /** Recheck the worker, the routine and any access changes since preparation. */
    async function checkCurrent()
    {
      if (!fresh) {
        throw new Error('Routine session refused');
      }
      // Read only new routine facts; growing histories never enter the access watch.
      for await (const row of store.readStream(`routine-${input.routineId}`,
        saved.position + 1, fresh.deadline)) {
        saved.state = foldRoutineHistory(saved.state, row.event, saved.completed);
        saved.position = row.sequence;
      }
      const current = requireRun(saved.state, input.occurrenceId, allowActivation);
      if (!isDeepStrictEqual(current, run) ||
          !(await worker.checkCurrent(fresh.deadline))) {
        throw new Error('Routine session refused');
      }
      await fresh();
      checkTime();
    }
    /** Refuse preparation outside the interval between the run firing and its start deadline. */
    function checkTime()
    {
      if (now() < Date.parse(run.firedAt) || now() >= Date.parse(run.startBy)) {
        throw new Error('Routine session refused');
      }
    }
    /** Verify the owner still has access to the shared assistant and paying group. */
    async function checkOwner()
    {
      if (!fresh || !(await saved.access.check(RoutinePermission.Manage)).allowed) {
        throw new Error('Routine session refused');
      }
      await sharedAssistantAuthority(options, ownerId, run.definition.assistantId,
        run.definition.payingGroupId, fresh);
      await checkCurrent();
    }
    /** Start the short write check once history is loaded and return its deadline. */
    async function checkAccess()
    {
      // Finish history before starting the two-second write check.
      fresh = await ownershipWriteAccess(store, saved.positions);
      await checkOwner();
      return fresh.deadline;
    }
    /** Check the selected model against the owner’s current permissions. */
    async function checkModel(model: string, rows: StoredEvent[])
    {
      if (!fresh)
        throw new Error('Routine session refused');
      await currentAuthority(store, worker.binding, ownerId, run.definition.assistantId,
        run.conversationId, 'model', model, fresh, rows);
    }
    /** Expose the streams that decide access only after the write check starts. */
    function accessSubjects()
    {
      if (!fresh) {
        throw new Error('Routine session refused');
      }
      return fresh.subjects();
    }
    /** Renew the owner and worker checks before using a saved preparation. */
    async function checkFresh()
    {
      return checkAccess();
    }
    const context = { silo: worker.silo, memberId: ownerId };
    const command = { id: `routine-session-create-${run.occurrenceId}`,
      conversationId: run.conversationId, assistantId: run.definition.assistantId,
      mode: ConversationMode.Assistant, payingGroupId: run.definition.payingGroupId };
    const { id: _id, ...creation } = command;
    const routinePreparation = { routineId: input.routineId, occurrenceId: run.occurrenceId,
      claimId: saved.claim.event.id, claimPosition: saved.claim.sequence, workerId };
    const expectedCreation = { ...creation, createdBy: ownerId, routinePreparation };
    /** Reject a private session created for a different owner, claim or assistant. */
    async function* readStream(subject: string, from?: number, deadline?: number)
    {
      for await (const row of store.readStream(subject, from, deadline)) {
        if (row.event.type === ConversationEventType.Created &&
            (row.sequence <= saved.claim.sequence || row.event.commandId !== command.id ||
              row.event.id !== command.id || row.event.silo !== worker.silo ||
              row.event.subject !== `conversation-${run.conversationId}` ||
              row.event.source !== EventSource.Server || row.event.principal?.kind !== PrincipalKind.Human ||
              row.event.principal.id !== ownerId ||
              !isDeepStrictEqual(row.event.data, expectedCreation))) {
          throw new Error('Routine session refused');
        }
        yield row;
      }
    }
    return { run, routineRows: saved.rows, readStream, context, command, expectedCreation, position: saved.position,
      checkAccess, checkFresh, checkOwner, checkCurrent, checkModel, accessSubjects, checkTime };
  } catch {
    // Keep missing access and private history or custody failures indistinguishable.
    throw new Error('Routine session refused');
  }
}
