/** @file Follow saved Computer changes and reconcile each assistant with its Kubernetes Pod. */
import { sha256Hex } from '@opencrane/events-digest';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { IssuedToken, tokenIssuer } from '@opencrane/auth/tokens';
import { readBeforeDeadline, type EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  containsLifecycleEvent, isComputerLifecycle,
} from '@opencrane/events-computers/lifecycle';
import { memberJoinedDataSchema } from '@opencrane/events-people-membership';
import {
  computerLifecyclePrincipal,
  EventSource,
  PrincipalKind,
} from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { computerActivity } from './computer-activity.ts';
import { readEvents } from '@opencrane/projections/runner';
import { isEventInputUnavailable } from '@opencrane/handlers-recovery/event-input';
import { recoverJetStreamOperation } from '@opencrane/handlers-recovery';
import type { JetStreamRecoveryReporter } from '@opencrane/handlers-recovery/types';
import { registerHandler } from '@opencrane/handlers/registration';
import { createLogger } from '@opencrane/observability';
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { SandboxClient } from '@opencrane/isolation-workloads-kubernetes';
import type { SandboxState } from '@opencrane/isolation-workloads-kubernetes/types';

type Store = Pick<EventStore, 'readStream' | 'append'>;
type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;
type IdleCheck = () => Promise<boolean>;
export type CredentialSink = (computerId: string, token: IssuedToken) => Promise<void>;

/** Reject missing or non-text fields before using a saved identity. */
export function field(data: unknown, name: string): string {
  if (typeof data !== 'object' || data === null) throw new Error('Invalid lifecycle event');
  const result: unknown = Reflect.get(data, name);
  if (typeof result !== 'string') throw new Error(`Missing lifecycle ${name}`);
  return result;
}
/** Derive the same computer ID whenever a claim is replayed. */
function stable(prefix: string, ...parts: string[]) {
  return `${prefix}-${sha256Hex(parts.join('\0')).slice(0, 32)}`;
}
/** Read the complete stream, applying the caller’s deadline when supplied. */
export async function history(store: Pick<EventStore, 'readStream'>, subject: string,
  deadline = Infinity, signal?: AbortSignal) {
  /** Keep events in stream order for checks that compare the most recent changes. */
  async function collect() {
    const result: StoredEvent[] = [];
    for await (const item of store.readStream(subject, 1, deadline)) result.push(item);
    return result;
  }
  if (deadline === Infinity) return collect();
  return readBeforeDeadline(collect, deadline, signal);
}
/** Identify membership changes that can prevent a late assistant creation. */
function changesMembership(row: StoredEvent): boolean {
  return ['member.joined', 'silo.owner_bootstrapped', 'member.role_changed',
    'member.removed'].includes(row.event.type);
}
/** Count each saved claim as a separate computer generation. */
function containsClaim(row: StoredEvent): boolean {
  return row.event.type === 'computer.claimed';
}
/** Use the generation from the most recent claim and reject incomplete claims. */
function generation(events: StoredEvent[]): number {
  const data = events.findLast(({ event }) => event.type === 'computer.claimed')?.event.data;
  const value: unknown = typeof data === 'object' && data !== null ? Reflect.get(data, 'generation') : undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new Error('Missing computer generation');
  return value;
}
/** Append at the checked position and confirm the actual saved outcome. */
async function append(store: Store, trigger: EventEnvelope, events: StoredEvent[],
  type: string, subject: string, data: Record<string, unknown>,
  control?: { deadline: number; signal: AbortSignal }) {
  const result = await store.append({ expectedSequence: events.at(-1)?.sequence ?? 0, event: {
    id: randomUUID(), commandId: `${trigger.id}:${type}`, type, subject, silo: trigger.silo,
    source: EventSource.Lifecycle, time: new Date().toISOString(),
    principal: { kind: PrincipalKind.System, id: computerLifecyclePrincipal }, data,
  }, ...(control ? { deadline: control.deadline, signal: control.signal } : {}) });
  if (result.status === 'unavailable') throw new Error('Lifecycle append unavailable', { cause: result.cause });
  if (result.status === 'rejected') throw new Error('Lifecycle append rejected');
  // Read the newest stored event. A repeated command or a competing append may have kept
  // another event instead of the one this handler tried to write.
  return (await history(store, subject, control?.deadline, control?.signal)).at(-1)!.event;
}

/** Register the reactions that create assistants and claim their computers. */
export function lifecycleHandlers(store: Store) {
  /** Respect the member’s choice and avoid creating a second personal assistant. */
  async function createPersonalAssistant(event: EventEnvelope) {
    const memberId = field(event.data, 'memberId');
    if (event.type === 'member.joined') {
      const joined = memberJoinedDataSchema.parse(event.data);
      if (joined.personalAssistant === 'none') {
        return;
      }
    }
    const memberEvents = await history(store, event.subject);
    const memberFacts = memberEvents.filter(changesMembership);
    if (memberFacts.at(-1)?.event.type === 'member.removed') {
      return;
    }
    const assistantId = personalAssistantId(event.silo, memberId);
    const subject = `assistant-${assistantId}`;
    const events = await history(store, subject);
    if (events.length) {
      return;
    }
    await append(store, event, events, 'assistant.created', subject,
      { assistantId, ownerId: memberId, kind: 'personal' });
  }
  const createAssistant = registerHandler('create-assistant', createPersonalAssistant);
  /** Claim a computer only for a current assistant or the latest recorded loss. */
  async function claimAssistantComputer(event: EventEnvelope) {
    const assistantId = field(event.data, 'assistantId');
    const subject = `computer-${assistantId}`;
    const events = await history(store, subject);
    const latestLifecycle = events.findLast(containsLifecycleEvent);
    if (events.length && latestLifecycle?.event.id !== event.id) {
      return;
    }
    let assistant = event;
    if (event.type === 'computer.lost') {
      // Read the saved assistant because a loss event carries no owner.
      const assistantEvents = await history(store, `assistant-${assistantId}`);
      /** Recover the owner from the original creation after a computer loss. */
      function created(row: StoredEvent) {
        return row.event.type === 'assistant.created';
      }
      const saved = assistantEvents.find(created);
      if (!saved) {
        throw new Error('Computer assistant unavailable');
      }
      assistant = saved.event;
    }
    if (field(assistant.data, 'kind') === 'personal') {
      const ownerId = field(assistant.data, 'ownerId');
      const memberEvents = await history(store, `member-${ownerId}`);
      /** Refuse a claim for a personal assistant whose owner has left. */
      function removed(row: StoredEvent) {
        return row.event.type === 'member.removed';
      }
      if (memberEvents.some(removed)) {
        return;
      }
    }
    const claims = events.filter(containsClaim);
    const generation = claims.length + 1;
    const computerId = stable('computer', event.silo, assistantId);
    const tokenId = `token:${randomUUID()}`;
    const payload = { assistantId, computerId, generation, tokenId };
    await append(store, event, events, 'computer.claimed', subject, payload);
  }
  const claimComputer = registerHandler('claim-computer', claimAssistantComputer);
  return [createAssistant, claimComputer] as const;
}

export interface ComputerState {
  assistantId: string; computerId: string; latest: EventEnvelope; ready?: EventEnvelope;
}
/** Use the last saved Pod identity to detect a replacement. */
function readyPodUid(state: ComputerState): string | undefined
{
  const data = state.ready?.data;
  if (typeof data !== 'object' || data === null || !('podUid' in data))
    return undefined;
  const podUid = data['podUid'];
  if (typeof podUid === 'string')
    return podUid;
  return undefined;
}
interface ComputerWatchState {
  position: number;
  computers: Map<string, ComputerState>;
  activity: ReturnType<typeof computerActivity>;
  histories: Map<string, StoredEvent[]>;
}
const IDLE_CHECK_INTERVAL_MS = 30_000;
const SUSPENDED_CHECK_INTERVAL_MS = 60_000;

/** Process new events in order and retain completed work across read failures. */
async function updateComputers(store: EventStore, kube: SandboxClient,
  silo: string, snapshot: ComputerWatchState, signal: AbortSignal) {
  const head = await store.head();
  for await (const row of readEvents(store, snapshot.position + 1, head, signal)) {
    const { event, sequence } = row;
    if (event.silo === silo) {
      snapshot.activity.record(event);
      if (event.subject.startsWith('computer-')) {
        const events = snapshot.histories.get(event.subject) ?? [];
        events.push(row);
        snapshot.histories.set(event.subject, events);
      }
      if (isComputerLifecycle(event.type)) {
        const assistantId = field(event.data, 'assistantId');
        const computerId = field(event.data, 'computerId');
        if (['computer.lost', 'computer.claimed'].includes(event.type)) {
          kube.forgetMode(computerId);
        }
        const previous = snapshot.computers.get(assistantId);
        const current: ComputerState = { ...previous, assistantId, computerId, latest: event };
        if (event.type === 'computer.ready') current.ready = event;
        snapshot.computers.set(assistantId, current);
      }
    }
    // Advance only after processing each event so a failed read can retry the rest.
    snapshot.position = sequence;
  }
}

/** Check for unfinished turns in this generation before pausing or upgrading. */
function hasOpenComputerTurns(events: StoredEvent[]): boolean {
  const openTurns = new Set<string>();
  for (const { event } of events) {
    if (event.type === 'computer.claimed') openTurns.clear();
    if (event.type === 'computer.turn_started') {
      openTurns.add(field(event.data, 'turnId'));
    }
    if (event.type === 'computer.turn_closed') {
      openTurns.delete(field(event.data, 'turnId'));
    }
  }
  return openTurns.size > 0;
}

/** Pause only the same ready computer after confirming all turns are closed. */
export async function suspendComputer(store: Store, state: ComputerState): Promise<EventEnvelope> {
  const subject = `computer-${state.assistantId}`;
  const events = await history(store, subject);
  const current = events.findLast(containsLifecycleEvent)!.event;
  if (current.id !== state.latest.id || current.type !== 'computer.ready'
    || hasOpenComputerTurns(events)) return current;
  return append(store, current, events, 'computer.suspended', subject,
    { assistantId: state.assistantId, computerId: state.computerId });
}

type ResumeControl = { deadline: number; signal: AbortSignal };
type ExpectedComputer = { computerId: string; generation: number };

/** Stop a wake request as soon as it is cancelled or its deadline passes. */
function requireResumeLive(control?: ResumeControl) {
  if (control?.signal.aborted || performance.now() >= (control?.deadline ?? Infinity)) {
    throw new Error('Computer wake cancelled');
  }
}

/** Keep credential issuance within the time left for this wake request. */
async function issueResumePass(tokens: Tokens,
  details: Parameters<Tokens['computer']>[0], control?: ResumeControl) {
  /** Issue a pass for the computer and generation that were checked. */
  function issuePass() {
    return tokens.computer(details);
  }
  if (!control) return issuePass();
  const pass = await readBeforeDeadline(issuePass, control.deadline, control.signal);
  requireResumeLive(control);
  return pass;
}

/** Reject a replacement computer before recording the requested resume. */
function requireExpectedResume(current: EventEnvelope, events: StoredEvent[],
  expected?: ExpectedComputer) {
  if (expected && (field(current.data, 'computerId') !== expected.computerId ||
      generation(events) !== expected.generation)) {
    throw new Error('Computer identity changed');
  }
}

/** Recheck the saved grant and current computer before issuing the pass. */
function requireExpectedPass(latest: EventEnvelope, computerId: string, generation: number,
  expected?: ExpectedComputer) {
  if (expected && (computerId !== expected.computerId ||
      generation !== expected.generation ||
      field(latest.data, 'computerId') !== expected.computerId)) {
    throw new Error('Computer identity changed');
  }
}

/** Resume a suspended computer and issue a pass for the saved generation. */
export async function resumeComputer(store: Store, tokens: Tokens,
  silo: string, assistantId: string,
  expected?: ExpectedComputer,
  control?: ResumeControl): Promise<IssuedToken> {
  const subject = `computer-${assistantId}`;
  requireResumeLive(control);
  let events = await history(store, subject, control?.deadline, control?.signal);
  requireResumeLive(control);
  const current = events.findLast(containsLifecycleEvent)?.event;
  if (!current || current.silo !== silo) throw new Error('Computer not found');
  requireExpectedResume(current, events, expected);
  if (current.type === 'computer.suspended') {
    requireResumeLive(control);
    await append(store, current, events, 'computer.resumed', subject,
      { assistantId, computerId: field(current.data, 'computerId'), generation: generation(events),
        tokenId: `token:${randomUUID()}` }, control);
    requireResumeLive(control);
    events = await history(store, subject, control?.deadline, control?.signal);
    requireResumeLive(control);
  }
  const latest = events.findLast(containsLifecycleEvent)!.event;
  if (!['computer.resumed', 'computer.ready'].includes(latest.type)) throw new Error('Computer is not running');
  const grant = events.findLast(({ event }) => ['computer.claimed', 'computer.resumed'].includes(event.type))!.event;
  const currentComputerId = field(grant.data, 'computerId');
  const currentGeneration = generation(events);
  requireExpectedPass(latest, currentComputerId, currentGeneration, expected);
  requireResumeLive(control);
  const details = { generation: currentGeneration, silo, computerId: currentComputerId,
    assistantId, tokenId: field(grant.data, 'tokenId') };
  return issueResumePass(tokens, details, control);
}

/** Pause the workload and wait for its Pod to disappear before upgrading it. */
async function suspendSandbox(kube: SandboxClient, state: ComputerState,
  allowUpgrade: boolean, checkDrift: boolean) {
  const sandbox = await kube.state(state.computerId);
  if (!sandbox) await kube.claim(state.computerId, state.assistantId);
  if (checkDrift && sandbox && !sandbox.suspended) kube.forgetMode(state.computerId);
  await kube.mode(state.computerId, 'Suspended');
  if (sandbox?.outdated && sandbox.suspended && !sandbox.podUid && allowUpgrade) {
    await kube.upgrade(state.computerId, state.assistantId);
    return false;
  }
  return sandbox?.suspended === true;
}

/** Apply the latest saved state and leave a new change for the next check. */
async function reconcileComputer(store: EventStore, kube: SandboxClient,
  state: ComputerState, events: StoredEvent[], tokens: Tokens, sink: CredentialSink,
  checkIdle: IdleCheck, checkSuspended: boolean) {
  const latest = events.findLast(containsLifecycleEvent);
  if (latest?.event.id !== state.latest.id)
    return true;
  const allowUpgrade = !hasOpenComputerTurns(events);
  if (state.latest.type === 'computer.suspended') {
    return suspendSandbox(kube, state, allowUpgrade, checkSuspended);
  }
  if (['computer.lost', 'computer.retired'].includes(state.latest.type)) return true;
  if (state.latest.type === 'computer.ready') {
    await reconcileReadyComputer(store, kube, state, events, tokens, sink, checkIdle);
    return true;
  }
  await reconcileStartingComputer(store, kube, state, events, tokens, sink, checkIdle,
    allowUpgrade);
  return true;
}

/** Compare the observed Pod with the saved identity before renewing its credentials. */
async function reconcileReadyComputer(store: EventStore, kube: SandboxClient,
  state: ComputerState, events: StoredEvent[], tokens: Tokens, sink: CredentialSink,
  checkIdle: IdleCheck) {
  const sandbox = await kube.state(state.computerId, readyPodUid(state));
  if (sandbox && !sandbox.outdated) {
    if (sandbox.suspended) kube.forgetMode(state.computerId);
    await kube.mode(state.computerId, 'Running');
  }
  // Keep a running computer until its next committed suspension.
  await observeReady(store, state, events, sandbox, tokens, sink, checkIdle);
}

/** Wait for a new ready Pod and deliver its pass before recording readiness. */
async function reconcileStartingComputer(store: EventStore, kube: SandboxClient,
  state: ComputerState, events: StoredEvent[], tokens: Tokens, sink: CredentialSink,
  checkIdle: IdleCheck, allowUpgrade: boolean) {
  if (state.latest.type === 'computer.claimed') {
    await kube.claim(state.computerId, state.assistantId);
  }
  const sandbox = await kube.state(state.computerId);
  if (sandbox?.outdated && sandbox.suspended && !sandbox.podUid && allowUpgrade) {
    await kube.upgrade(state.computerId, state.assistantId);
    // Re-read on the next pass. Admission may have changed while the update was in flight.
    return;
  }
  // Repair missing bindings through the loss reaction, which rotates the computer grant.
  if (!sandbox) {
    await observeReady(store, state, events, sandbox, tokens, sink, checkIdle);
    return;
  }
  if (sandbox.podUid && sandbox.podUid === readyPodUid(state)) {
    await kube.mode(state.computerId, 'Suspended');
    return;
  }
  if (sandbox.suspended) kube.forgetMode(state.computerId);
  await kube.mode(state.computerId, 'Running');
  if (sandbox.ready && sandbox.podUid) {
    const data = { assistantId: state.assistantId, computerId: state.computerId };
    const credentialRequest = {
      silo: state.latest.silo, ...data, generation: generation(events),
      tokenId: field(state.latest.data, 'tokenId'),
    };
    const credential = await tokens.computer(credentialRequest);
    await sink(state.computerId, credential);
    const readyData = {
      ...data, generation: generation(events), podUid: sandbox.podUid, sandboxUid: sandbox.uid,
    };
    await append(store, state.latest, events, 'computer.ready', `computer-${state.assistantId}`,
      readyData);
  }
}

/** Record a lost Pod, pause an idle computer or renew a matching Pod’s pass. */
async function observeReady(store: EventStore, state: ComputerState, events: StoredEvent[],
  sandbox: SandboxState | undefined, tokens: Tokens, sink: CredentialSink, checkIdle: IdleCheck) {
  const subject = `computer-${state.assistantId}`;
  const data = { assistantId: state.assistantId, computerId: state.computerId };
  const previousPodUid = readyPodUid(state);
  if (!sandbox?.podUid || (previousPodUid !== undefined && sandbox.podUid !== previousPodUid)) {
    await append(store, state.latest, events, 'computer.lost', subject, data);
  } else if (await checkIdle()) {
    await suspendComputer(store, state);
  } else if (sandbox.ready) {
    const grant = events.findLast(({ event }) => ['computer.claimed', 'computer.resumed'].includes(event.type))!.event;
    await sink(state.computerId, await tokens.computer({ silo: state.latest.silo, ...data, generation: generation(events), tokenId: field(grant.data, 'tokenId') }));
    // Upgrade old readiness events without inventing a Pod loss.
    if (!previousPodUid || (typeof state.ready?.data === 'object' && state.ready.data !== null && !('generation' in state.ready.data))) await append(store, state.latest, events, 'computer.ready', subject,
      { ...data, generation: generation(events), podUid: sandbox.podUid, sandboxUid: sandbox.uid });
  }
}

/** Limit repeated checks of unchanged computers according to their state. */
function skipComputerCheck(state: ComputerState, stable: boolean, eventsMoved: boolean,
  lastCheckAt: number, checkedAt: number): boolean {
  if (!stable) return false;
  if (['computer.lost', 'computer.retired'].includes(state.latest.type)) return true;
  const elapsedMs = checkedAt - lastCheckAt;
  if (state.latest.type === 'computer.suspended') {
    return elapsedMs < SUSPENDED_CHECK_INTERVAL_MS;
  }
  return state.latest.type === 'computer.ready' && !eventsMoved &&
    elapsedMs < IDLE_CHECK_INTERVAL_MS;
}

export type ComputerWatchOptions = {
  silo: string;
  idleMs: number;
  signal: AbortSignal;
  reportRecovery?: JetStreamRecoveryReporter;
};

/** Share a single refresh while the watcher reads new events and retries brief interruptions. */
function computerEventUpdates(store: EventStore, kube: SandboxClient,
  snapshot: ComputerWatchState, options: ComputerWatchOptions, logger: Logger) {
  const { silo, signal, reportRecovery } = options;
  const recovery = { operation: 'Computer watcher read' as const, signal, logger,
    isUnavailable: isEventInputUnavailable, report: reportRecovery };
  let refresh: Promise<void> | undefined;
  /** Resume the read after the last event that was applied successfully. */
  function readNewEvents() {
    return updateComputers(store, kube, silo, snapshot, signal);
  }
  /** Wait for a shared read and let the next caller start a new one when it ends. */
  return async function refreshComputers() {
    if (!refresh) {
      refresh = recoverJetStreamOperation(readNewEvents, recovery);
    }
    const currentRefresh = refresh;
    try {
      await currentRefresh;
    } finally {
      if (refresh === currentRefresh) {
        refresh = undefined;
      }
    }
  };
}

/** Follow saved changes and keep each assistant’s computer in the requested state. */
export function watchComputers(store: EventStore, kube: SandboxClient,
  tokens: Tokens, sink: CredentialSink, options: ComputerWatchOptions) {
  const { idleMs, signal } = options;
  const logger = createLogger('computer-lifecycle');
  const snapshot: ComputerWatchState = {
    position: 0, computers: new Map(), activity: computerActivity(), histories: new Map(),
  };
  const applied = new Map<string, string>();
  const idleChecks = new Map<string, number>();
  const podChecks = new Map<string, number>();
  const retries = new Map<string, { eventId: string; delayMs: number; nextAttemptAt: number }>();
  const inFlight = new Map<string, Promise<void>>();
  const refreshComputers = computerEventUpdates(store, kube, snapshot, options, logger);
  /** Track failures separately so one slow computer cannot delay another. */
  async function checkComputer(state: ComputerState, stable: boolean, checkedAt: number) {
    const retry = retries.get(state.computerId);
    /** Check for new messages before treating a ready computer as idle. */
    async function checkIdleness() {
      const checkedAt = Date.now();
      const lastCheckAt = idleChecks.get(state.computerId) ?? -Infinity;
      if (checkedAt - lastCheckAt < IDLE_CHECK_INTERVAL_MS) return false;
      idleChecks.set(state.computerId, checkedAt);
      // Read messages that arrived during the Kubernetes call before deciding to suspend.
      await refreshComputers();
      const readyAt = state.ready?.time;
      return Boolean(readyAt && snapshot.activity.isIdle(state.assistantId, readyAt,
        checkedAt, idleMs));
    }
    try {
      const storedEvents = snapshot.histories.get(`computer-${state.assistantId}`) ?? [];
      const events = [...storedEvents];
      const checkSuspended = stable && state.latest.type === 'computer.suspended';
      const settled = await reconcileComputer(store, kube, state, events, tokens, sink,
        checkIdleness, checkSuspended);
      retries.delete(state.computerId);
      if (settled === false) applied.delete(state.computerId);
      else applied.set(state.computerId, state.latest.id);
      podChecks.set(state.computerId, checkedAt);
    } catch (error) {
      applied.delete(state.computerId);
      const retryState = computerRetry(state.latest.id, retry?.delayMs);
      retries.set(state.computerId, retryState);
      const logFields = { err: error, computerId: state.computerId, retryInMs: retryState.delayMs };
      logger.error(logFields, 'Computer reconciliation failed; waiting before retry');
    } finally {
      inFlight.delete(state.computerId);
    }
  }
  /** Poll changes, schedule each computer once and finish pending checks on shutdown. */
  async function pollComputers() {
    try {
      while (!signal.aborted) {
        const previousPosition = snapshot.position;
        await refreshComputers();
        const eventsMoved = snapshot.position !== previousPosition;
        for (const state of snapshot.computers.values()) {
          if (inFlight.has(state.computerId)) continue;
          const previous = applied.get(state.computerId);
          const stable = previous === state.latest.id;
          const checkedAt = Date.now();
          const retry = retries.get(state.computerId);
          if (retry?.eventId === state.latest.id && checkedAt < retry.nextAttemptAt) continue;
          if (retry && retry.eventId !== state.latest.id) retries.delete(state.computerId);
          const lastPodCheck = podChecks.get(state.computerId) ?? -Infinity;
          if (skipComputerCheck(state, stable, eventsMoved, lastPodCheck, checkedAt)) continue;
          // Run each computer independently. A slow upgrade must not hold up another resume.
          const work = checkComputer(state, stable, checkedAt);
          inFlight.set(state.computerId, work);
        }
        const delayOptions = { signal };
        await delay(250, undefined, delayOptions);
      }
    } catch (error) {
      if (!signal.aborted || !(error instanceof Error) || error.name !== 'AbortError') {
        throw error;
      }
    } finally {
      await Promise.all(inFlight.values());
    }
  }
  return pollComputers();
}

/** Double the delay after each failed check for up to one minute. */
function computerRetry(eventId: string, previousDelayMs = 500) {
  const delayMs = Math.min(previousDelayMs * 2, 60_000);
  const nextAttemptAt = Date.now() + delayMs;
  return { eventId, delayMs, nextAttemptAt };
}
