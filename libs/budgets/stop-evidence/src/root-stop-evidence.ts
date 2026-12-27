/** @file Check the saved reason for stopping spending on a root task and its children. */
import { isDeepStrictEqual } from 'node:util';
import type { AppendBudgetChange } from '@opencrane/budgets-writer/types';
import { foldRoutineHistory } from '@opencrane/authz/routines';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { parseEventByType } from '@opencrane/events/parse';
import {
  routineActivationSchema,
  routineControlSchema,
  routineStopSchema,
} from '@opencrane/events-routines-records';
import type { RoutineState } from '@opencrane/events-routines-state';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readRoutineApproval } from './routine-approval-evidence.ts';
import { currentMembership } from '@opencrane/people-ownership/state';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { data } from '@opencrane/events-envelope/fields';
import { withinBudgetDeadline } from '@opencrane/budgets-writer';

type Root = BudgetState['roots'][number];
export type RootStopReason = 'requester_stop' | 'turn_ended' | 'access_revoked' | 'routine_stop';
type StopEvidence = StoredEvent & { routine?: RoutineState };

/** Load a stop within the deadline and withhold private event details on failure. */
export async function readRootStopEvidence(store: EventStore, subject: string, position: number,
  deadline = performance.now() + 10_000) {
  try {
    if (!Number.isSafeInteger(position) || position < 1) {
      throw new Error('Invalid position');
    }
    const reading = readEvidence(store, subject, position, deadline);
    return await withinBudgetDeadline(reading, deadline);
  } catch {
    // Keep store errors and evidence identities out of the caller's error.
    throw new Error('Root stop evidence refused');
  }
}

/** Check the subject and recover the affected run when a routine stops. */
async function readEvidence(store: EventStore, subject: string, position: number,
  deadline: number): Promise<StopEvidence> {
  const saved = await readEventAt(store, subject, position, deadline);
  const parsed = parseEventByType(saved?.event);
  if (!saved || !parsed.success || parsed.event.subject !== subject) {
    throw new Error('Missing source event');
  }
  const source = { sequence: saved.sequence, event: parsed.event };
  if (source.event.type !== 'routine.run_stop_requested' &&
      !isLifecycleProhibition(source.event)) {
    return source;
  }
  const routine = await readRoutineThroughStop(store, source, deadline);
  return { ...source, routine };
}

/** Recognise a pause or retirement that prevents a routine from continuing. */
function isLifecycleProhibition(event: EventEnvelope) {
  return event.type === 'routine.paused' || event.type === 'routine.retired';
}

/** Identify the run that was active before a pause or retirement. */
function lifecycleRun(state: RoutineState | undefined, event: EventEnvelope) {
  const control = routineControlSchema.parse(event.data);
  const saved = state?.definition;
  const run = state?.activeRun;
  // Bind the prohibition to the run occupied before this lifecycle change was saved.
  if (!saved || !run || state.status === 'retired' ||
      control.affectedRun !== run.occurrenceId ||
      control.definitionRevision !== saved.definitionRevision ||
      control.scheduleRevision !== saved.scheduleRevision ||
      control.controlRevision !== saved.controlRevision + 1) {
    throw new Error('Invalid routine prohibition');
  }
  return { control, state };
}

/** Verify that the saved approval decision applies to the run being stopped. */
async function requireApprovalStop(store: EventStore, state: RoutineState | undefined,
  source: StoredEvent, claimPosition: number, deadline: number) {
  const stop = routineStopSchema.parse(source.event.data);
  if (stop.source !== 'approval') {
    return;
  }
  if (!stop.cause || stop.cause.position >= source.sequence) {
    throw new Error('Invalid routine prohibition');
  }
  const reason = await readRoutineApproval(store, state, stop.cause, claimPosition, deadline);
  if (reason !== stop.reason || stop.affectedRun !== state?.activeRun?.occurrenceId) {
    throw new Error('Invalid routine prohibition');
  }
}

/** Check the delivery decision against the run that requested it. */
async function requireDeliveryStop(store: EventStore, state: RoutineState | undefined,
  source: StoredEvent, deadline: number) {
  const stop = routineStopSchema.parse(source.event.data);
  if (stop.source !== 'delivery') {
    return;
  }
  if (!stop.cause || stop.cause.position >= source.sequence ||
      stop.reason !== 'start_unconfirmed' || stop.affectedRun !== state?.activeRun?.occurrenceId) {
    throw new Error('Invalid routine prohibition');
  }
  const activation = await readDeliveryAdmission(store, source.event.subject,
    source.event.silo, stop.cause, deadline);
  if (activation.occurrenceId !== stop.occurrenceId ||
      !isDeepStrictEqual(activation, state?.activation)) {
    throw new Error('Invalid routine prohibition');
  }
}

/** Find the saved permission to deliver before accepting a delivery stop. */
async function readDeliveryAdmission(store: EventStore, subject: string, silo: string,
  cause: { eventId: string; position: number }, deadline: number) {
  const saved = await readEventAt(store, subject, cause.position, deadline);
  const parsed = parseEventByType(saved?.event);
  if (!saved || !parsed.success || saved.event.id !== cause.eventId ||
      saved.event.silo !== silo || saved.event.type !== 'routine.run_activation_admitted') {
    throw new Error('Invalid routine prohibition');
  }
  return routineActivationSchema.parse(saved.event.data);
}

/** Validate the run and the authority behind its change of status. */
async function requireLifecycleRun(store: EventStore, state: RoutineState | undefined,
  source: StoredEvent, claimPosition: number, deadline: number) {
  if (source.event.type === 'routine.run_stop_requested') {
    await requireApprovalStop(store, state, source, claimPosition, deadline);
    await requireDeliveryStop(store, state, source, deadline);
    return;
  }
  if (!isLifecycleProhibition(source.event)) {
    return;
  }
  const checked = lifecycleRun(state, source.event);
  const control = checked.control;
  if (control.source === 'access') {
    if (source.event.type !== 'routine.paused' || !control.cause ||
        control.cause.position >= source.sequence) {
      throw new Error('Invalid routine prohibition');
    }
    if (control.reason === 'owner_removed') {
      await readRoutineRemoval(store, state, control.cause, claimPosition, deadline);
    } else if (control.reason === 'assistant_inactive') {
      await readRoutineDeactivation(store, state, control.cause, claimPosition, deadline);
    } else {
      throw new Error('Invalid routine prohibition');
    }
  } else if (control.source === 'admin') {
    await requireAdminPause(store, source, deadline);
  } else if (control.source !== 'owner' ||
      control.actorId !== checked.state.definition!.definition.ownerId) {
    throw new Error('Invalid routine prohibition');
  }
}

/** Verify the administrator’s authority at the time of the pause. */
async function requireAdminPause(store: EventStore, source: StoredEvent, deadline: number) {
  const control = routineControlSchema.parse(source.event.data);
  if (source.event.type !== 'routine.paused' || control.reason !== 'admin_requested') {
    throw new Error('Invalid admin prohibition');
  }
  // Read authority as it stood at the pause. Later demotion must not prevent cleanup.
  async function* readStream(subject: string, from = 1) {
    for await (const row of store.readStream(subject, from, deadline)) {
      if (performance.now() >= deadline) {
        throw new Error('Admin history unavailable');
      }
      if (row.sequence >= source.sequence) {
        return;
      }
      const parsed = parseEventByType(row.event);
      if (!parsed.success || row.event.subject !== subject ||
          (subject.startsWith('member-') && data(row.event)['memberId'] !== control.actorId)) {
        throw new Error('Invalid admin history');
      }
      yield row;
    }
  }
  const history = { readStream };
  const member = await currentMembership(history, source.event.silo, control.actorId,
    undefined, deadline);
  if (!hasActiveAdmission(member.facts, control.actorId) ||
      (member.role !== 'admin' && member.role !== 'owner')) {
    throw new Error('Invalid admin authority');
  }
}

/** Check the member’s admission using the facts available at that position. */
function hasActiveAdmission(facts: StoredEvent[], actorId: string) {
  let active = false;
  for (const row of facts) {
    if (row.event.subject !== `member-${actorId}`) {
      continue;
    }
    if (row.event.type === 'member.joined' || row.event.type === 'silo.owner_bootstrapped') {
      active = true;
    } else if (row.event.type === 'member.removed') {
      active = false;
    } else if (row.event.type === 'member.role_changed' && !active) {
      return false;
    }
  }
  return active;
}

/** Compare the active run’s definition with the saved routine. */
function sameFrozenDefinition(state: RoutineState) {
  const run = state.activeRun!;
  const saved = state.definition!;
  return saved.definition.ownerId === run.definition.ownerId &&
    saved.definition.ownerAdmissionId === run.definition.ownerAdmissionId &&
    saved.definitionRevision === run.definitionRevision &&
    saved.scheduleRevision === run.scheduleRevision && saved.controlRevision === run.controlRevision;
}
/** Tie an access pause to the run already claimed at that position. */
function accessPauseRun(state: RoutineState | undefined, position: number, claimPosition: number) {
  if (!state?.activeRun || !state.definition || state.status === 'retired' || claimPosition < 1 ||
      position <= claimPosition || position <= (state.activation?.admission.position ?? 0) ||
      !sameFrozenDefinition(state)) {
    throw new Error('Invalid routine removal');
  }
  return state.activeRun;
}
/** Reject membership evidence from another stream or after the deadline. */
function requireMemberRow(row: StoredEvent, silo: string, subject: string, deadline: number) {
  const parsed = parseEventByType(row.event);
  if (!parsed.success || row.event.silo !== silo || row.event.subject !== subject ||
      performance.now() >= deadline) {
    throw new Error('Invalid routine removal');
  }
  return data(parsed.event);
}
/** Verify removal of the membership recorded by this still-occupied occurrence. */
export async function readRoutineRemoval(store: EventStore, state: RoutineState | undefined,
  cause: { eventId: string; position: number }, claimPosition: number, deadline: number) {
  const run = accessPauseRun(state, cause.position, claimPosition);
  const subject = `member-${run.definition.ownerId}`;
  let admissionId: string | undefined;
  let verified = false;
  let position = 0;
  for await (const row of store.readStream(subject, 1, deadline)) {
    const fields = requireMemberRow(row, state!.silo, subject, deadline);
    position = row.sequence;
    // Keep later membership changes from erasing removal of the original admission.
    if (row.sequence > cause.position) {
      continue;
    }
    if (fields['memberId'] !== run.definition.ownerId) {
      throw new Error('Invalid routine removal');
    }
    if (row.sequence === cause.position) {
      if (row.event.id !== cause.eventId || row.event.type !== 'member.removed' ||
          admissionId !== run.definition.ownerAdmissionId) {
        break;
      }
      verified = true;
    }
    if (row.event.type === 'member.joined' || row.event.type === 'silo.owner_bootstrapped') {
      admissionId = row.event.id;
    } else if (row.event.type === 'member.removed') {
      admissionId = undefined;
    }
  }
  if (verified) {
    return new Map([[subject, position]]);
  }
  throw new Error('Invalid routine removal');
}

/** Verify the saved deactivation without letting later reactivation erase it. */
export async function readRoutineDeactivation(store: EventStore, state: RoutineState | undefined,
  cause: { eventId: string; position: number }, claimPosition: number, deadline: number) {
  const run = accessPauseRun(state, cause.position, claimPosition);
  const assistantId = run.definition.assistantId;
  const subject = `assistant-${assistantId}`;
  const saved = await readEventAt(store, subject, cause.position, deadline);
  const parsed = parseEventByType(saved?.event);
  if (!saved || !parsed.success || saved.event.id !== cause.eventId ||
      saved.event.silo !== state!.silo || saved.event.subject !== subject ||
      saved.event.type !== 'assistant.settings_changed' ||
      state!.definition!.definition.assistantId !== assistantId || performance.now() >= deadline) {
    throw new Error('Invalid routine deactivation');
  }
  const fields = data(parsed.event);
  if (fields['assistantId'] !== assistantId || fields['active'] !== false) {
    throw new Error('Invalid routine deactivation');
  }
  const position = await store.head(subject, deadline);
  return new Map([[subject, position]]);
}

/** Replay only as far as the recorded stop to identify its original run. */
async function readRoutineThroughStop(store: EventStore, source: StoredEvent, deadline: number) {
  let routine: RoutineState | undefined;
  let claimPosition = 0;
  const completedRuns = new Map<string, NonNullable<RoutineState['activeRun']>>();
  for await (const row of store.readStream(source.event.subject, 1, deadline)) {
    if (performance.now() >= deadline || row.sequence > source.sequence) {
      break;
    }
    if (row.sequence === source.sequence && row.event.id === source.event.id) {
      await requireLifecycleRun(store, routine, row, claimPosition, deadline);
    }
    routine = foldRoutineHistory(routine, row.event, completedRuns);
    if (row.event.type === 'routine.due') {
      claimPosition = row.sequence;
    }
    if (row.sequence === source.sequence && row.event.id === source.event.id) {
      return routine;
    }
  }
  throw new Error('Missing routine history');
}

/** Check that the stopped routine was paying for this root. */
function matchesRoutineStop(root: Root, source: StopEvidence) {
  const routine = source.routine;
  const run = routine?.activeRun;
  // Validate repeated completions and the Stop against their original runs while reading history.
  // Match that frozen run to the allocated budget root through its turn and people.
  const prohibited = isLifecycleProhibition(source.event) ||
    (source.event.type === 'routine.run_stop_requested' && routine?.stopRequested === true);
  return prohibited &&
    run !== null && run !== undefined && matchesTurn(root, run) &&
    run.definition.ownerId === root.requesterId &&
    run.definition.assistantId === root.assistantId &&
    run.definition.payingGroupId === root.payingGroupId;
}

/** Match the turn recorded when the root was opened. */
function matchesTurn(root: Root, fields: Record<string, unknown>) {
  return fields['conversationId'] === root.conversationId && fields['turnId'] === root.turnId;
}
/** Confirm that the requester stopped the same turn. */
function matchesRequesterStop(root: Root, event: EventEnvelope) {
  const fields = data(event);
  return event.subject === `conversation-${root.conversationId}` &&
    event.type === 'agent.turn_stop_requested' && matchesTurn(root, fields) &&
    fields['requestedBy'] === root.requesterId;
}
/** Recognise a terminal event for the turn using this root. */
function matchesTurnEnd(root: Root, event: EventEnvelope) {
  const fields = data(event);
  if (!matchesTurn(root, fields)) return false;
  if (event.type === 'computer.turn_closed') {
    return event.subject === `computer-${root.assistantId}` && fields['task'] === 'chat_turn' &&
      fields['assistantId'] === root.assistantId && fields['computerId'] === root.computerId &&
      fields['requesterId'] === root.requesterId;
  }
  return event.subject === `conversation-${root.conversationId}` &&
    (event.type === 'agent.turn_completed' || event.type === 'agent.turn_failed');
}
/** Check whether access was withdrawn from a participant in this root. */
function matchesAccessLoss(root: Root, event: EventEnvelope) {
  const fields = data(event);
  if (event.type === 'member.removed') {
    return event.subject === `member-${root.requesterId}` && fields['memberId'] === root.requesterId;
  }
  if (event.subject !== `participation-${root.conversationId}` ||
      fields['conversationId'] !== root.conversationId) {
    return false;
  }
  return event.type === 'conversation.closed' ||
    (event.type === 'participant.removed' && fields['participantId'] === root.requesterId);
}
/** Require the kind of evidence appropriate to the requested stop. */
function matchesReason(root: Root, reason: RootStopReason, source: StopEvidence) {
  const event = source.event;
  switch (reason) {
    case 'requester_stop': return matchesRequesterStop(root, event);
    case 'turn_ended': return matchesTurnEnd(root, event);
    case 'access_revoked': return matchesAccessLoss(root, event);
    case 'routine_stop': return matchesRoutineStop(root, source);
    default: return false;
  }
}
/** Reject unrelated evidence and keep the first valid reason for stopping the root. */
export async function saveRootStop(state: BudgetState, silo: string, rootId: string,
  reason: RootStopReason, source: StopEvidence, append: AppendBudgetChange) {
  /** Find the spending limit covered by the stop request. */
  function matchesRoot(root: Root) {
    return root.rootId === rootId;
  }
  const root = state.roots.find(matchesRoot);
  if (!root || source.event.silo !== silo || !matchesReason(root, reason, source)) {
    throw new Error('Root stop evidence refused');
  }
  // Reject access loss from before this root existed, including removal before re-invitation.
  if (reason === 'access_revoked' && source.sequence < root.position) {
    throw new Error('Root stop evidence refused');
  }
  // Keep the first saved reason even when a later valid source gives another reason.
  if (root.stop) return root.stop;
  const stop = { rootId, reason, sourceSubject: source.event.subject,
    sourcePosition: source.sequence, sourceEventId: source.event.id };
  await append('budget.root_stopped', stop);
  return root.stop!;
}
