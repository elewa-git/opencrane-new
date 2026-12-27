/** @file Check who requested the work before allowing temporary control of the desktop. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import {
  ComputerControlPhase, computerSummary, type ComputerSummary,
} from '@opencrane/auth-computers/summary';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { grantWriter, renewWriter, returnWriter } from '@opencrane/computers-control-leases';
import { readyIdentity } from '@opencrane/computers-control-leases/commands';
import { WriterSlot } from '@opencrane/computers-control-leases/session';
import {
  ControlFailure, type Grant, type Renew, type Return,
} from '@opencrane/computers-control-leases/types';
import { viewAccess } from '@opencrane/computers-viewing/access';
import { ChatRefused, chatAccess, writeChatAccess } from '@opencrane/conversations-participation/access';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import { privateSessionCreation, writePrivateSession } from '@opencrane/conversations-sessions-access/private';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import {
  TakeoverEvent, TakeoverPreparation, TakeoverRefusal, takeoverRequestedDataSchema,
} from '@opencrane/events-computers-control/control';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { data as eventFields } from '@opencrane/events-envelope/fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

import type { ControlWriteCheck, IntentReview, RequestValidation } from './control.types.ts';
import { controlDesktopAccess, sharedDesktopResource } from './takeover-desktop-access.ts';
import { RequesterOnly, ControlConflict, requesterOnlyMessage } from './takeover-errors.ts';
import {
  savedControlRefusal, recordControlRefusal, throwControlRefusal,
} from './takeover-refusals.ts';

/** Give the initial chat and Computer reads one deadline before the short write check. */
const loadControlLimitMs = 10_000;
/** A delayed authorisation check leaves the decision open for a later retry. */
const permissionUnavailable = 'unavailable';
/** Intercept only this Event Store method when checking the creation record. */
const streamReader = 'readStream';
/** Identify the local permission check without submitting a second control request. */
const writerAccessCommandId = 'writer-access';

/** No one currently has control of the Computer in this conversation. */
const noControl = 'none';
/** Only a conversation with an assistant has a Computer to control. */
const notApplicable = 'not_applicable';
/** The current conversation can show details of its own control request. */
const currentChat = 'this_conversation';
/** Another conversation is using the Computer. Keep its details private. */
const otherWork = 'other_work';
/** Offer the requester the option to take control. */
const requestControlOption = 'request';

class ControlUnavailable extends Error
{
}

class ControlBindingConflict extends ControlConflict
{
}

const id = recordIdSchema;
const generation = z.int();
const computerGeneration = generation.positive();
const requestFields = z.object({
  commandId: id, conversationId: id, requesterEventId: id, generation: computerGeneration,
});
const requestSchema = requestFields.strict();
const writerIdentitySchema = z.object({ requesterId: id, conversationId: id,
  requesterEventId: id, generation: computerGeneration, assistantId: id,
  computerId: id, podUid: id });
type ControlRequest = z.infer<typeof requestSchema>;

const turnOwnerSchema = z.object({ conversationId: id, requesterId: id });

/** Copy the current control state and collect turns that have not finished. */
function takeComputer(summary: ComputerSummary, sequence: number)
{
  const openTurns: { turnId: string; row: StoredEvent }[] = [];
  for (const [turnId, turn] of summary.turns) {
    if (turn.firstStart && !turn.firstClose) {
      const open = { turnId, row: turn.firstStart };
      openTurns.push(open);
    }
  }
  return { control: structuredClone(summary.control), lifecycle: summary.lifecycle,
    openTurns, sequence };
}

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

/** Watch the streams that can invalidate a refusal before recording it. */
async function refusalAccess(options: ChatOptions, memberId: string, input: ControlRequest,
  chat: ChatFacts, facts: ReturnType<typeof takeComputer> | undefined)
{
  const subjects: string[] = [];
  if (chat.created?.['mode'] === ConversationMode.Assistant) {
    const session = await privateSessionCreation(options, input.conversationId);
    subjects.push(`assistant-${session.created.assistantId}`);
    if (session.assistant.kind === AssistantKind.Team)
      subjects.push(`team-${session.assistant.ownerId}`);
    if (session.created.payingGroupId)
      subjects.push(`team-${session.created.payingGroupId}`);
  }
  const ready = readyIdentity.safeParse(facts?.lifecycle?.event.data);
  if (ready.success)
    subjects.push(grantStream(sharedDesktopResource, ready.data.computerId));
  const accessRequest = { memberId, conversationId: input.conversationId };
  const fresh = await writeChatAccess(options, accessRequest);
  fresh.include(...subjects);
  await fresh();
  return fresh;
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

/** Identify the open turns to pause without taking over another member’s work. */
function affectedTurns(facts: ReturnType<typeof takeComputer>, memberId: string,
  conversationId: string)
{
  const affectedTurnIds: string[] = [];
  for (const turn of facts.openTurns) {
    const details = turnOwnerSchema.parse(turn.row.event.data);
    if (details.conversationId === conversationId && details.requesterId !== memberId) {
      throw new RequesterOnly(requesterOnlyMessage);
    }
    affectedTurnIds.push(turn.turnId);
  }
  return affectedTurnIds;
}

/** Check the session, desktop permission and requester together. */
async function controlAccess(options: ChatOptions, memberId: string, input: ControlRequest,
  ready: z.infer<typeof readyIdentity>, validation: RequestValidation)
{
  const { chat, store, authority } = validation;
  const assistantId = ready.assistantId;
  // Load access history before opening the short write check.
  const accessRequest = { memberId, conversationId: input.conversationId,
    relation: 'post' as const, deadline: authority.deadline };
  await viewAccess(options, memberId, input.conversationId);
  const teamFresh = await writePrivateSession(options, memberId, input.conversationId, false);
  const fresh = await writeChatAccess(options, accessRequest);
  fresh.include(`assistant-${assistantId}`, grantStream(sharedDesktopResource, ready.computerId));
  const bounded = { ...options, deadline: fresh.deadline };
  const desktop = await controlDesktopAccess(bounded, memberId, input.conversationId, ready.computerId);
  const auth = memberAuthorisation(options.binding);
  const assistantPermission = await auth.actsFor(memberId, assistantId);
  if (assistantPermission.status === permissionUnavailable)
    throw new ControlUnavailable(ControlFailure.Unavailable);
  if (!assistantPermission.allowed)
    throw new ChatRefused('Assistant refused');
  const desktopPermission = await auth.controlDesktop(
    memberId, input.conversationId, ready.computerId, desktop.receipts);
  if (desktopPermission.status === permissionUnavailable)
    throw new ControlUnavailable(ControlFailure.Unavailable);
  if (!desktopPermission.allowed) {
    throw new ChatRefused('Desktop refused');
  }
  await teamFresh?.();
  await desktop.fresh();
  await fresh();
  await confirmRequest(store, options.silo, input.conversationId, chat.sequence,
    fresh.deadline);
  await desktop.fresh();
  await teamFresh?.();
  await fresh();
}

/** Reject later chat changes that invalidate the reviewed request. */
async function confirmRequest(store: EventStore, silo: string, conversationId: string,
  sequence: number, deadline: number)
{
  const subject = `conversation-${conversationId}`;
  const latest = await store.head(subject, deadline, true);
  if (latest <= sequence)
    return;
  for await (const row of store.readStream(subject, sequence + 1, deadline, true)) {
    if (row.sequence > latest)
      break;
    const details = eventFields(row.event);
    if (row.event.silo !== silo || row.event.type === ConversationEventType.Closed ||
        (row.event.type === ConversationEventType.MessagePosted
          && details['authorKind'] === PrincipalKind.Human)) {
      throw new ControlConflict(ControlFailure.Conflict);
    }
  }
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
async function loadControl(options: ChatOptions, conversationId: string, turnId: string)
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

/** Limit desktop input to the requester while the original grant still holds. */
async function writerAccess(options: ChatOptions, memberId: string,
  raw: z.input<typeof writerIdentitySchema>)
{
  const input = writerIdentitySchema.parse(raw);
  if (input.requesterId !== memberId)
    throw new RequesterOnly(requesterOnlyMessage);
  const loaded = await loadControl(options, input.conversationId, input.requesterEventId);
  const { chat, computer, accessOptions } = loaded;
  const access = { memberId, conversationId: input.conversationId };
  await chatAccess(accessOptions, access);
  if (chat.conversationClosed || chat.latestHuman?.id !== input.requesterEventId
    || chat.latestHuman.authorId !== memberId)
    throw new RequesterOnly(requesterOnlyMessage);
  const ready = writerReady(computer, input);
  const request = { commandId: writerAccessCommandId, conversationId: input.conversationId,
    requesterEventId: input.requesterEventId, generation: input.generation };
  const authority = await refusalAccess(accessOptions, memberId, request, chat, computer);
  const validation = { chat, store: options.store, authority };
  await controlAccess(accessOptions, memberId, request, ready, validation);
  /** Recheck access before recording the writer change. */
  async function checkBeforeAppend()
  {
    await authority();
    await confirmRequest(options.store, options.silo, input.conversationId,
      chat.sequence, authority.deadline);
    await authority();
  }
  return checkBeforeAppend;
}

/** Check the computer identity against the saved writer request. */
function writerReady(computer: ReturnType<typeof takeComputer> | undefined,
  input: z.infer<typeof writerIdentitySchema>)
{
  const ready = readyIdentity.safeParse(computer?.lifecycle?.event.data);
  if (computer?.lifecycle?.event.type !== computerReady || !ready.success
    || ready.data.assistantId !== input.assistantId
    || ready.data.computerId !== input.computerId
    || ready.data.generation !== input.generation || ready.data.podUid !== input.podUid) {
    throw new ControlConflict(ControlFailure.Conflict);
  }
  return ready.data;
}

/** Grant temporary desktop input to the authorised requester. */
export async function startRequesterWriter(options: ChatOptions, memberId: string, raw: Grant)
{
  const checkAccess = await writerAccess(options, memberId, raw);
  return grantWriter(options.store, options.silo, raw, checkAccess);
}

/** Keep the writer active only while its permissions hold. */
export async function renewRequesterWriter(options: ChatOptions, memberId: string, raw: Renew)
{
  const checkAccess = await writerAccess(options, memberId, raw);
  return renewWriter(options.store, options.silo, raw, checkAccess);
}

/** Record the end of the requester’s control. */
export async function returnRequesterWriter(options: ChatOptions, memberId: string, raw: Return)
{
  const checkAccess = await writerAccess(options, memberId, raw);
  return returnWriter(options.store, options.silo, raw, checkAccess);
}

/** Reserve a single writer for the checked computer session. */
export function requesterWriterSlot(options: ChatOptions, memberId: string, raw: Grant)
{
  /** Recheck access for the lifetime of the writer. */
  async function checkAccess()
  {
    const currentCheck = await writerAccess(options, memberId, raw);
    await currentCheck();
  }
  return new WriterSlot(options.store, options.silo, raw, checkAccess);
}

/** Show control status while keeping the requester’s private fields separate. */
export async function controlStatus(options: ChatOptions, memberId: string,
  conversationId: string, requestsEnabled: boolean)
{
  const loaded = await loadControl(options, conversationId, '');
  const { chat, computer, accessOptions, deadline } = loaded;
  const control = computer?.control;
  const privateFields = await requesterFields(options, control, memberId, conversationId, deadline);
  const access = { memberId, conversationId };
  await chatAccess(accessOptions, access);
  const eligibleActions: (typeof requestControlOption)[] = [];
  if (requestsEnabled && canRequest(chat, computer, memberId))
    eligibleActions.push(requestControlOption);
  const phase = control?.phase ?? noControl;
  const status = chat.created?.['mode'] === ConversationMode.Assistant ? phase : notApplicable;
  const sameChat = !control || (control.phase !== ComputerControlPhase.Unverified &&
    control.conversationId === conversationId);
  const scope = sameChat ? currentChat : otherWork;
  const reason = controlReason(control);
  return { status, controlPosition: control?.position ?? 0, reason, scope, eligibleActions,
    ...privateFields };
}

/** Show a reason from the saved request only when the Computer state can be verified. */
function controlReason(control: ComputerSummary['control'])
{
  if (!control)
    return noControl;
  if (control.phase === ComputerControlPhase.Unverified)
    return ComputerControlPhase.Unverified;
  return control.reason;
}

/** Offer control only for a ready computer and the latest human requester. */
function canRequest(chat: ChatFacts, computer: ReturnType<typeof takeComputer> | undefined,
  memberId: string)
{
  if (computer?.lifecycle?.event.type !== computerReady)
    return false;
  const ready = readyIdentity.safeParse(computer.lifecycle.event.data);
  return ready.success && !computer.control && !chat.conversationClosed &&
    chat.latestHuman?.authorId === memberId;
}

/** Limit details of affected turns to the member who requested control. */
async function requesterFields(options: ChatOptions, control: ComputerSummary['control'],
  memberId: string, conversationId: string, deadline: number)
{
  if (!control || control.phase === ComputerControlPhase.Unverified || control.requesterId !== memberId)
    return {};
  const affectedTurnIds: string[] = [];
  for (const turnId of control.affectedTurnIds) {
    const turn = await readChatFacts(options.store, options.silo, conversationId, turnId,
      undefined, undefined, deadline);
    if (turn.message?.authorId === memberId)
      affectedTurnIds.push(turnId);
  }
  return { commandId: control.commandId, affectedTurnIds };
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
