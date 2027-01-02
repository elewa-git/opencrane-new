/** @file Save one checked request for control of a desktop, or record why it was refused. */
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';

import { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { computerSummary } from '@opencrane/auth-computers/summary';
import { readyIdentity } from '@opencrane/computers-control-leases/commands';
import { ControlFailure } from '@opencrane/computers-control-leases/types';
import { chatAccess } from '@opencrane/conversations-participation/access';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import {
  TakeoverEvent, TakeoverPreparation, TakeoverRefusal, takeoverRequestedDataSchema,
} from '@opencrane/events-computers-control/control';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

import { affectedTurns, takeComputer } from './computer-control-facts.logic.ts';
import { controlAccess, refusalAccess } from './control-access.procedure-step.ts';
import { requestSchema } from './control-request.schema.ts';
import type { ControlWriteCheck, IntentReview } from './control.types.ts';
import {
  ControlBindingConflict, ControlConflict, ControlUnavailable, RequesterOnly, requesterOnlyMessage,
} from './takeover-errors.ts';
import {
  savedControlRefusal, recordControlRefusal, throwControlRefusal,
} from './takeover-refusals.ts';
import type { ControlRequest } from './models/control-request.model.ts';

/** Give the initial chat and Computer reads one deadline before the short write check. */
const loadControlLimitMs = 10_000;
/** Intercept only this Event Store method when checking the creation record. */
const streamReader = 'readStream';

// Keep HTTP requests disabled until returning control and recovery are available.
/** Check the requester and the selected computer before saving a control request. */
export async function requestControl(options: ChatOptions, memberId: string, raw: ControlRequest)
{
  const input = requestSchema.parse(raw);
  const loaded = await loadControl(options, input.conversationId, input.requesterEventId);
  const { chat, computer: facts, accessOptions } = loaded;
  const accessRequest = { memberId, conversationId: input.conversationId };
  await chatAccess(accessOptions, accessRequest);
  const saved = await savedControlRefusal(options, memberId, input);
  if (saved)
    throwControlRefusal(saved);
  const authority = await refusalAccess(accessOptions, memberId, input, chat, facts);
  const fresh = commandCheck(options, memberId, input, chat, authority);
  try {
    return await checkedControl(options, memberId, input, loaded, fresh);
  } catch (error) {
    if (error instanceof ControlBindingConflict)
      throw error;
    const previous = facts?.control;
    // Preserve an already accepted command when someone reuses its id with changed input.
    if (previous && previous.phase !== ComputerControlPhase.Unverified
      && previous.commandId === input.commandId) {
      throw error;
    }
    if (error instanceof RequesterOnly) {
      return recordControlRefusal(options, memberId, input, TakeoverRefusal.RequesterOnly, fresh);
    }
    if (error instanceof ControlConflict) {
      return recordControlRefusal(options, memberId, input, TakeoverRefusal.ControlConflict, fresh);
    }
    throw error;
  }
}

/** Prevent an accepted command and a refusal from both being recorded. */
function commandCheck(options: ChatOptions, memberId: string, input: ControlRequest,
  chat: ChatFacts, authority: ControlWriteCheck): ControlWriteCheck
{
  /** Check the original command and access again within the same time limit. */
  async function check()
  {
    await authority();
    const refused = await savedControlRefusal(options, memberId, input, authority.deadline);
    if (refused)
      throwControlRefusal(refused);
    const assistantId = chat.created?.['assistantId'];
    if (typeof assistantId === 'string') {
      const computer = await readStreamSummary(options.store, options.silo,
        `computer-${assistantId}`, computerSummary, authority.deadline, takeComputer);
      const control = computer.control;
      if (control && control.phase !== ComputerControlPhase.Unverified
        && control.commandId === input.commandId) {
        throw new ControlBindingConflict(ControlFailure.Conflict);
      }
    }
    await authority();
  }
  // Check both outcomes inside the append. Its global position condition prevents
  // either outcome from being saved between this read and publication.
  return Object.assign(check, { deadline: authority.deadline });
}

/** Refuse a changed message, requester or computer generation. */
async function checkedControl(options: ChatOptions, memberId: string, input: ControlRequest,
  loaded: Awaited<ReturnType<typeof loadControl>>, authority: ControlWriteCheck)
{
  const { chat, computer: facts, accessOptions } = loaded;
  if (chat.latestHuman && chat.latestHuman.id !== input.requesterEventId) {
    throw new ControlConflict(ControlFailure.Conflict);
  }
  if (chat.conversationClosed || chat.latestHuman?.authorId !== memberId) {
    throw new RequesterOnly(requesterOnlyMessage);
  }
  if (facts?.lifecycle?.event.type !== computerReady) {
    throw new ControlUnavailable(ControlFailure.ComputerUnavailable);
  }
  const parsedReady = readyIdentity.safeParse(facts.lifecycle.event.data);
  if (!parsedReady.success) {
    throw new ControlUnavailable(ControlFailure.ComputerUnavailable, { cause: parsedReady.error });
  }
  const ready = parsedReady.data;
  if (ready.generation !== input.generation)
    throw new ControlConflict(ControlFailure.Conflict);
  const affectedTurnIds = affectedTurns(facts, memberId, input.conversationId);
  const validation = { chat, store: options.store, authority };
  await controlAccess(accessOptions, memberId, input, ready, validation);
  const previous = facts.control;
  if (previous) {
    return repeatedRequest(previous, memberId, input);
  }
  const review = { affectedTurnIds, sequence: facts.sequence, fresh: authority };
  return saveIntent(options, memberId, input, ready, review);
}

/** Return an earlier request only if all its identifying fields match. */
function repeatedRequest(previous: NonNullable<ComputerSummary['control']>,
  memberId: string, input: ControlRequest)
{
  if (previous.phase !== ComputerControlPhase.Unverified && previous.commandId === input.commandId &&
      previous.requesterId === memberId && previous.conversationId === input.conversationId &&
      previous.requesterEventId === input.requesterEventId && previous.generation === input.generation) {
    return previous;
  }
  throw new ControlConflict(ControlFailure.Conflict);
}

/** Save one request against the reviewed computer position. */
async function saveIntent(options: ChatOptions, memberId: string, input: ControlRequest,
  ready: z.infer<typeof readyIdentity>, review: IntentReview)
{
  const { affectedTurnIds, sequence, fresh } = review;
  const assistantId = ready.assistantId;
  const subject = `computer-${assistantId}`;
  const requested = { ...ready, conversationId: input.conversationId,
    requesterId: memberId, requesterEventId: input.requesterEventId, takeoverId: input.commandId,
    leaseId: input.commandId, reason: TakeoverPreparation.Requested, affectedTurnIds };
  const data = takeoverRequestedDataSchema.parse(requested);
  const event = envelope(options.silo, subject, TakeoverEvent.Requested, data);
  event.id = sha256HexOfJson([assistantId, input.commandId]);
  event.commandId = input.commandId;
  event.source = EventSource.Server;
  event.principal = { kind: PrincipalKind.Human, id: memberId };
  const command = { event, expectedSequence: sequence, historyChecked: true as const,
    deadline: fresh.deadline, checkAccess: fresh };
  const result = await options.store.append(command);
  if (result.status !== AppendStatus.Appended) {
    const refused = await savedControlRefusal(options, memberId, input, fresh.deadline);
    if (refused)
      throw new ControlBindingConflict(ControlFailure.Conflict);
  }
  if (result.status === AppendStatus.Unavailable)
    throw new ControlUnavailable(ControlFailure.Unavailable);
  if (result.status === AppendStatus.Rejected)
    throw new ControlBindingConflict(ControlFailure.Conflict);
  if (result.status !== AppendStatus.Appended)
    throw new ControlConflict(ControlFailure.Conflict);
  const saved = await readEventAt(options.store, subject, result.sequence, fresh.deadline);
  if (!saved)
    throw new ControlUnavailable(ControlFailure.Unavailable);
  // Compare every binding while retaining the first append's generated time.
  const expected = { ...event, time: saved.event.time };
  if (!isDeepStrictEqual(saved.event, expected)) {
    throw new ControlBindingConflict(ControlFailure.Conflict);
  }
  const savedData = takeoverRequestedDataSchema.parse(saved.event.data);
  return { ...savedData, phase: ComputerControlPhase.Requested, position: result.sequence,
    commandId: saved.event.commandId, requestedAt: saved.event.time };
}

/** Read the chat and computer before the short write check starts. */
export async function loadControl(options: ChatOptions, conversationId: string, turnId: string)
{
  const deadline = performance.now() + loadControlLimitMs;
  const chat = await readChatFacts(options.store, options.silo, conversationId, turnId,
    undefined, undefined, deadline);
  const assistantId = chat.created?.['assistantId'];
  let computer: ReturnType<typeof takeComputer> | undefined;
  if (chat.created?.['mode'] === ConversationMode.Assistant && typeof assistantId === 'string') {
    computer = await readStreamSummary(options.store, options.silo, `computer-${assistantId}`,
      computerSummary, deadline, takeComputer);
  }
  const accessOptions = await creationAccess(options, conversationId, deadline);
  return { chat, computer, accessOptions, deadline };
}

/** Reuse the checked creation event during access checks. */
async function creationAccess(options: ChatOptions, conversationId: string, deadline: number)
{
  const subject = `conversation-${conversationId}`;
  let creation: StoredEvent | undefined;
  for await (const row of options.store.readStream(subject, 1, deadline)) {
    creation = row;
    break;
  }
  // Supply only the immutable creation record to access helpers. Load mutable
  // chat facts before checking access and confirm later activity separately.
  /** Refuse an unexpected history read for the selected conversation. */
  async function* readStream(name: string, from = 1, deadline = Infinity, closes = false,
    through?: number)
  {
    if (name === subject) {
      const creationPosition = creation?.sequence;
      if ((from !== 1 && from !== creationPosition) || closes ||
          (through !== undefined && through !== creationPosition)) {
        throw new ControlUnavailable('Unexpected history read');
      }
      if (creation)
        yield creation;
      return;
    }
    yield* options.store.readStream(name, from, deadline, closes, through);
  }
  /** Preserve the store’s other operations while reusing the creation event. */
  function get(target: EventStore, key: keyof EventStore): EventStore[keyof EventStore]
  {
    if (key === streamReader)
      return readStream;
    return Reflect.get(target, key);
  }
  const handler = { get };
  const store = new Proxy(options.store, handler);
  return { ...options, store };
}
