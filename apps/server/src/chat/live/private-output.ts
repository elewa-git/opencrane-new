/** @file Deliver a private reply once to its requester and never store the text. */
import type { RawData, WebSocket } from 'ws';
import { z } from 'zod';

import { decisionAuthorityFence, authorityFence } from '@opencrane/authz-checks/authority';
import type { TurnHistoryOptions } from '@opencrane/conversations-admission/types';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { requireAdmission, savedBinding } from '@opencrane/conversations-history-replies/private';
import type { ReplyIdentity } from '@opencrane/conversations-history-replies/private/types';
import { computerFrameSchema } from '@opencrane/conversations-frames';
import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { approvalActivity } from '@opencrane/models-decisions-activity';
import { changesDecisionActivity } from '@opencrane/models-decisions-activity/activity-changes';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { privateReplySchema, privateOutputClearedSchema } from '@opencrane/protocol-chat-feed';

import type { ChatOptions } from '../options.ts';
import type { BridgeInput, PrivateReplyCheck, PrivateReplyConnection } from '../reports/reports.types.ts';

type Options = TurnHistoryOptions & Partial<Pick<ChatOptions, 'binding'>>;
type Subscriber = { store: ChatOptions['store']; silo: string; memberId: string;
  conversationId: string; socket: WebSocket; current(): boolean; confirm(): Promise<boolean> };
const subscribers = new Set<Subscriber>();
let retained = 0;
const maximumSubscribers = 4096;
const maximumDeliveredReplies = 64;
const maximumRetainedReplies = 64;
const maximumRecipients = 32;
const maximumPendingReplies = 2;
const maximumReplyBytes = 24 * 1024;
const maximumFrameBytes = 64 * 1024;
const replyTimeoutMs = 10_000;
const memoryCurrent = 'current';
const memoryCustody = 'event-only';
const replyChanged = 'Reply changed';
const privateReplyType = privateReplySchema.shape.type;
const integer = z.int();
const textField = z.string();
const replySchema = z.strictObject({
  type: privateReplyType,
  sequence: integer.positive(),
  previousSequence: integer.nonnegative(),
  conversationId: recordIdSchema,
  turnId: recordIdSchema,
  threadId: recordIdSchema,
  generation: integer.positive(),
  inputGeneration: recordIdSchema,
  text: textField.max(maximumReplyBytes),
});
const savedStop = z.object({ turnId: textField });
const interruption = z.object({
  type: z.enum([ComputerReportType.TurnFailed, ComputerReportType.TurnStarted]),
  conversationId: textField,
  turnId: textField,
});
type Reply = Omit<z.infer<typeof replySchema>, 'text'>;
type Pending = { reply: Reply; bytes: Buffer; recipients: Subscriber[]; clear(): void };
type Clearance = z.infer<typeof privateOutputClearedSchema>;
type Delivered = { frame: Clearance; recipient: Subscriber; remove(): void };

/** Match a reply by its complete identity, not by its turn alone. */
function sameReply(left: ReplyIdentity, right: ReplyIdentity)
{
  return left.conversationId === right.conversationId && left.turnId === right.turnId &&
    left.threadId === right.threadId && left.generation === right.generation &&
    left.inputGeneration === right.inputGeneration;
}

/** Ask the reader to remove a reply that is no longer current. */
function notifyClearance(entry: Delivered)
{
  entry.remove();
  const recipient = entry.recipient;
  if (!subscribers.has(recipient) || recipient.socket.readyState !== recipient.socket.OPEN)
    return;
  try {
    // Send withdrawal without asking for the access that may just have been removed.
    recipient.socket.send(JSON.stringify(entry.frame));
  } catch {
    recipient.socket.terminate();
  }
}

/** Remember which live recipients must clear a reply when the computer disconnects. */
function deliveredReplies()
{
  const delivered = new Set<Delivered>();
  const removals = new Map<Subscriber, () => void>();
  /** Drop the close listener after the last reply for this reader is gone. */
  function releaseSubscription(recipient: Subscriber)
  {
    for (const entry of delivered) {
      if (entry.recipient === recipient)
        return;
    }
    const remove = removals.get(recipient);
    if (remove)
      recipient.socket.off('close', remove);
    removals.delete(recipient);
  }
  /** Withdraw every delivered reply when the Computer disconnects. */
  function clearAll()
  {
    for (const entry of delivered)
      notifyClearance(entry);
  }
  /** Retain only the reply identity and its recipient after the one permitted delivery. */
  function remember(binding: ReplyIdentity, recipient: Subscriber)
  {
    if (delivered.size >= maximumDeliveredReplies) {
      const entries = delivered.values();
      const oldest = entries.next().value;
      if (oldest)
        notifyClearance(oldest);
    }
    // Copy only identity fields. Never keep a delivery buffer or its text in this record.
    const candidate = { version: 1, topic: 'conversation',
      type: privateOutputClearedSchema.shape.type.value,
      conversationId: binding.conversationId, turnId: binding.turnId, threadId: binding.threadId,
      generation: binding.generation, inputGeneration: binding.inputGeneration };
    const frame = privateOutputClearedSchema.parse(candidate);
    /** Forget this reply and release its reader when none remain. */
    function remove()
    {
      delivered.delete(entry);
      releaseSubscription(recipient);
    }
    const entry = { frame, recipient, remove };
    delivered.add(entry);
    if (!removals.has(recipient)) {
      /** Forget all replies held for a reader who has disconnected. */
      function removeRecipient()
      {
        for (const entry of delivered) {
          if (entry.recipient === recipient)
            entry.remove();
        }
      }
      removals.set(recipient, removeRecipient);
      recipient.socket.once('close', removeRecipient);
    }
  }
  /** Withdraw one reply from the member who asked for it. */
  function clear(binding: ReplyIdentity & { requesterId: string })
  {
    for (const entry of delivered) {
      if (entry.recipient.memberId === binding.requesterId && sameReply(entry.frame, binding)) {
        notifyClearance(entry);
      }
    }
  }
  return { remember, clear, clearAll };
}


/** Join the forms in which a socket can deliver one message. */
function messageBytes(raw: RawData)
{
  if (Buffer.isBuffer(raw))
    return raw;
  if (Array.isArray(raw))
    return Buffer.concat(raw);
  return Buffer.from(raw);
}


/** Register a connected reader, up to a fixed limit. */
export function subscribePrivateOutput(subscriber: Subscriber)
{
  if (subscribers.size >= maximumSubscribers)
    return;
  subscribers.add(subscriber);
  /** Stop offering replies to a closed socket. */
  function remove()
  {
    subscribers.delete(subscriber);
  }
  subscriber.socket.once('close', remove);
}

/** Keep no reply bytes after the single release attempt. A fresh connection cannot recover them. */
export function privateOutput(options: Options, computer: Pick<BridgeInput, 'computerId' | 'assistantId'>,
  socket: WebSocket)
{
  /** Refuse delivery if the opening position could not be read. */
  function unavailablePosition()
  {
    return Infinity;
  }
  // Keep a slow position read from delaying Stop or other bridge controls.
  const readingPosition = options.store.head(undefined, performance.now() + replyTimeoutMs);
  const openedPosition = readingPosition.catch(unavailablePosition);
  const pending = new Map<number, Pending>();
  const delivered = deliveredReplies();
  /** Use one close listener for every reply on this connection, including both pending slots. */
  function clear()
  {
    delivered.clearAll();
    for (const entry of pending.values())
      entry.clear();
  }
  socket.once('close', clear);
  /** Withdraw a reply whether it is waiting or already delivered. */
  function clearBinding(binding: ReplyIdentity & { requesterId: string })
  {
    for (const entry of pending.values()) {
      if (sameReply(entry.reply, binding))
        entry.clear();
    }
    delivered.clear(binding);
  }
  /** Keep the complete frame for strict checks but queue only a loss report for a private reply. */
  function capture(raw: RawData)
  {
    const rawBytes = messageBytes(raw);
    const value = computerFrameSchema.parse(JSON.parse(rawBytes.toString()));
    if (value.type !== privateReplyType.value) {
      discardInterrupted(value, pending);
      return { value, bytes: rawBytes };
    }
    const parsed = replySchema.parse(value);
    const { text, ...reply } = parsed;
    if (Buffer.byteLength(text) > maximumReplyBytes || pending.size >= maximumPendingReplies ||
        retained >= maximumRetainedReplies || pending.has(reply.sequence))
      throw new Error('Private reply limit');
    const bytes = Buffer.from(text);
    const recipients: Subscriber[] = [];
    for (const subscriber of subscribers) {
      if (subscriber.store === options.store && subscriber.silo === options.silo &&
          subscriber.conversationId === reply.conversationId && recipients.length < maximumRecipients) {
        recipients.push(subscriber);
      }
    }
    /** Wipe the bytes on expiry, withdrawal or disconnection of a recipient. */
    function discard()
    {
      if (!pending.delete(reply.sequence))
        return;
      bytes.fill(0);
      retained--;
      clearTimeout(timer);
      for (const recipient of recipients)
        recipient.socket.off('close', discard);
    }
    const timer = setTimeout(discard, replyTimeoutMs);
    timer.unref();
    const entry = { reply, bytes, recipients, clear: discard };
    pending.set(reply.sequence, entry);
    retained++;
    for (const recipient of recipients)
      recipient.socket.once('close', discard);
    const loss = { type: ComputerReportType.OutputLost, sequence: reply.sequence,
      previousSequence: reply.previousSequence, conversationId: reply.conversationId,
      turnId: reply.turnId, assistantId: computer.assistantId };
    return { value: loss, bytes: rawBytes };
  }
  const connection = { computer, socket, openedPosition };
  const release = releasePrivateReply(options, connection, pending, delivered);
  return { capture, release, clearBinding };
}

/** Give the authenticated Computer one chance to release each confirmed private reply. */
function releasePrivateReply(
  options: Options, connection: PrivateReplyConnection,
  pending: Map<number, Pending>, delivered: ReturnType<typeof deliveredReplies>,
)
{
  const { computer, socket, openedPosition } = connection;
  /** Confirm the saved loss report and current reader before attempting delivery once. */
  async function release(sequence: number, recorded: boolean)
  {
    const candidate = pending.get(sequence);
    if (!candidate)
      return;
    const entry: Pending = candidate;
    try {
      if (!recorded)
        return;
      const connectionPosition = await openedPosition;
      const binding = await savedBinding(options, computer, entry.reply, connectionPosition);
      for (const recipient of entry.recipients) {
        if (recipient.memberId !== binding.requesterId || !subscribers.has(recipient))
          continue;
        /** Consume the pending reply before sending so a second tab cannot claim it. */
        function send()
        {
          if (pending.get(sequence) !== entry || socket.readyState !== socket.OPEN)
            return false;
          if (recipient.socket.readyState !== recipient.socket.OPEN ||
              recipient.socket.bufferedAmount !== 0)
            return false;
          const data = { text: entry.bytes.toString(), turnId: binding.turnId };
          const frame = { version: 1, topic: 'conversation', type: privateReplyType.value,
            conversationId: binding.conversationId, turnId: binding.turnId,
            threadId: binding.threadId, generation: binding.generation,
            inputGeneration: binding.inputGeneration, data };
          const checkedFrame = privateReplySchema.parse(frame);
          const encoded = JSON.stringify(checkedFrame);
          if (Buffer.byteLength(encoded) > maximumFrameBytes || !recipient.current())
            return false;
          entry.clear();
          delivered.remember(binding, recipient);
          recipient.socket.send(encoded);
          return true;
        }
        if (await confirmRelease(options, binding, recipient, send))
          return;
      }
    } catch {
      // Keep failed checks and transport errors free of private content.
    } finally {
      entry.clear();
    }
  }
  return release;
}

type Binding = Awaited<ReturnType<typeof savedBinding>>;
/** Check the turn, the reader and the Memory used before one delivery. */
async function confirmRelease(options: Options, binding: Binding, recipient: Subscriber,
  release: () => boolean)
{
  const deadline = performance.now() + replyTimeoutMs;
  const activity = await approvalActivity(options.store, options.silo, binding.assistantId,
    binding.conversationId, binding.turnId, deadline);
  requireAdmission(activity, binding, binding, 0);
  const claims = { silo: options.silo, requester: binding.requesterId, assistant: binding.assistantId,
    computer: binding.computerId, generation: binding.generation, conversation: binding.conversationId,
    turn: binding.turnId, thread: binding.threadId };
  for (const row of activity.conversation) {
    if (row.event.type === ConversationEventType.TurnStopRequested &&
        savedStop.parse(row.event.data).turnId === binding.turnId) {
      throw new Error('Reply stopped');
    }
  }
  const memory = await prepareLoadedMemory(options.store, options.binding, claims,
    activity.conversation, deadline);
  const chat = await readChatFacts(options.store, options.silo, binding.conversationId, binding.turnId);
  if (chat.turnEnded || chat.conversationClosed || activity.computer.firstClose) {
    throw new Error('Reply ended');
  }
  const references = chat.memoryContext?.references ?? [];
  const scopes = await scopeHistories(options, references, deadline);
  const watched = new Set([`member-${binding.requesterId}`, `assistant-${binding.assistantId}`]);
  const started = performance.now();
  const authority = await decisionAuthorityFence(options.store, started, [...watched],
    binding.requesterId, binding.assistantId);
  /** Add the streams whose changes must also refuse this delivery. */
  function include(...subjects: string[])
  {
    for (const subject of subjects)
      watched.add(subject);
    authority.include(...subjects);
  }
  /** Check the turn again and then the access it depends on. */
  async function confirm()
  {
    // Check new turn events once. Harmless messages must not restart this check.
    await activity.confirm(authority.deadline, false, true);
    await authority();
  }
  const snapshot = { include, head: authority.head, deadline: authority.deadline };
  const fresh = Object.assign(confirm, snapshot);
  const before = await options.store.head(undefined, fresh.deadline);
  if (!await recipient.confirm())
    throw new Error('Reader refused');
  await memory.confirm(fresh);
  const access = { watched, scopes, deadline: fresh.deadline };
  const positions = await readyPositions(options, binding, before, access);
  const subjects = [...positions.keys()];
  const delivery = await authorityFence(options.store, started, subjects, fresh.deadline, positions);
  await activity.confirm(fresh.deadline, false, true);
  await delivery();
  if (performance.now() >= fresh.deadline)
    throw new Error('Reply expired');
  for (const reference of references) {
    const rows = scopes.get(reference.scopeId)!;
    const validator = memoryReferences(rows, options.silo, reference.scopeId, memoryCustody);
    if (validator.current(reference, Date.now()) !== memoryCurrent)
      throw new Error('Memory changed');
  }
  return release();
}

/** Fix the checked positions so any later change refuses the reply. */
async function readyPositions(options: Options, binding: Binding, before: number,
  access: PrivateReplyCheck)
{
  const { watched, scopes, deadline } = access;
  const relevant = [...watched];
  for (const scope of scopes.keys()) {
    relevant.push(`scope-${scope}`);
  }
  const subjects = [...watched, `conversation-${binding.conversationId}`,
    `computer-${binding.assistantId}`];
  for (const scope of scopes.keys()) {
    subjects.push(`scope-${scope}`);
  }
  const checkedPositions = new Map<string, number>();
  for (const subject of subjects) {
    checkedPositions.set(subject, before);
  }
  // Check changes during permissions, then changes saved while those rows were read.
  await releaseChanges(options, binding, checkedPositions, subjects, access);
  await releaseChanges(options, binding, checkedPositions, subjects, access);
  /** Pair each stream with its latest position. */
  async function readPosition(subject: string)
  {
    const position = await options.store.head(subject, deadline);
    return { subject, position };
  }
  const positionReads = relevant.map(readPosition);
  const currentPositions = await Promise.all(positionReads);
  const positions = new Map<string, number>();
  for (const current of currentPositions) {
    if (current.position > checkedPositions.get(current.subject)!) {
      throw new Error(replyChanged);
    }
    positions.set(current.subject, current.position);
  }
  // Keep these positions fixed for the shared authority check. Conversation activity
  // is checked separately because ordinary messages do not withdraw a private reply.
  return positions;
}

/** Refuse the reply if access or the turn changed since the last check. */
async function releaseChanges(options: Options, binding: Binding,
  positions: Map<string, number>, subjects: string[], access: PrivateReplyCheck)
{
  const { watched, scopes, deadline } = access;
  // Read changes after the last access await, without replaying conversation history.
  for (const subject of subjects) {
    const before = positions.get(subject)!;
    for await (const row of options.store.readStream(subject, before + 1, deadline,
      subject === `conversation-${binding.conversationId}`)) {
      const scope = scopes.get(subject.slice('scope-'.length));
      if (scope) {
        if (row.sequence > (scope.at(-1)?.sequence ?? 0))
          scope.push(row);
      }
      else if (watched.has(subject) ||
          changesDecisionActivity(row.event, binding.turnId, false, true)) {
        throw new Error(replyChanged);
      }
      positions.set(subject, row.sequence);
    }
  }
}

/** Read each Memory scope used in the reply once. */
async function scopeHistories(options: Options, references: Binding['additions'], deadline: number)
{
  const scopes = new Map<string, StoredEvent[]>();
  for (const reference of references) {
    if (scopes.has(reference.scopeId))
      continue;
    const rows = await history(options.store, `scope-${reference.scopeId}`, options.silo, deadline);
    scopes.set(reference.scopeId, rows);
  }
  return scopes;
}

/** Drop the pending reply when its turn fails or a new turn replaces it. */
function discardInterrupted(value: ComputerFrame, pending: Map<number, Pending>)
{
  const report = interruption.safeParse(value);
  if (!report.success)
    return;
  for (const entry of pending.values()) {
    if (entry.reply.conversationId !== report.data.conversationId)
      continue;
    const sameTurn = entry.reply.turnId === report.data.turnId;
    if (report.data.type === ComputerReportType.TurnFailed && sameTurn)
      entry.clear();
    if (report.data.type === ComputerReportType.TurnStarted && !sameTurn)
      entry.clear();
  }
}
