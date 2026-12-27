import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex, sha256HexOfJson } from '@opencrane/events-digest';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { childStartFailure, childStartState } from './child-failure.ts';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { childRetryInputSchema, childReviewInputSchema } from '@opencrane/protocol-conversations-children';
import { groupMembership } from '@opencrane/people-access/paying-group';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import {
  childRequestedDataSchema,
  childRequestedEventSchema,
  childRetryRequestedEventSchema,
  childRetryRequestedDataSchema,
} from '@opencrane/events-conversations-children/request';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { chatHistory, ChatConflict } from '@opencrane/conversations-writes';
import { chatAccess, conversationParticipation } from '@opencrane/conversations-participation/access';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import type {
  ChildRequestInput, ChildRequestOptions as Options, ChildWrite,
} from './child-requests.types.ts';
import { creationEvent, sharedAssistantAuthority, sharedAssistantRead } from '@opencrane/conversations-sessions-access/private';
import { participationClosed } from '@opencrane/conversations-participation';

export class ChildRequestRefused extends ChatConflict {}
export class ChildRequestClosed extends ChatConflict {}
export class ChildRequestChanged extends ChatConflict {}
export class ChildRequestRace extends ChildRequestChanged {}
export class ChildRequestFailed extends ChatConflict {}

const reviewFields = childReviewInputSchema.shape;
const inputSchema = z.strictObject({
  conversationId: chatIdSchema,
  sourceMessageId: reviewFields.sourceMessageId,
  requestId: reviewFields.requestId,
  assistantId: reviewFields.assistantId,
  payingGroupId: chatIdSchema,
  participantIds: reviewFields.participantIds,
  allowanceBoundCents: reviewFields.allowanceBoundCents,
});
type Input = z.infer<typeof inputSchema>;
const assistantPayer = sessionAssistantSchema.pick({ kind: true, payingGroupId: true });
const assistantSchema = assistantPayer.extend({
  kind: z.literal('team'), payingGroupId: z.string(),
});
/** Give each stage a stable identity for the original message in this silo. */
export function stageId(options: Options, input: Input, stage: string) {
  const identity = JSON.stringify([options.silo, input.conversationId, input.sourceMessageId]);
  return `${stage}-${sha256Hex(identity)}`;
}
/** Decline the request without revealing which parent record was missing. */
function refused(): never {
  throw new ChildRequestRefused('Child request unavailable');
}
/** Read the parent history and identify the message before checking access. */
async function load(options: Options, memberId: string, value: ChildRequestInput) {
  const parsed = inputSchema.safeParse(value);
  if (!parsed.success) refused();
  const input = parsed.data;
  const rows = await chatHistory(options.store, options.silo, input.conversationId);
  const intentId = stageId(options, input, 'child-intent');
  let source: StoredEvent | undefined;
  let intent: StoredEvent | undefined;
  let sequence = 0;
  let closed = false;
  for (const row of rows) {
    if (row.event.type === 'conversation.closed') closed = true;
    if (row.event.subject === `conversation-${input.conversationId}`) sequence = row.sequence;
    if (row.event.id === input.sourceMessageId) source = row;
    if (row.event.id === intentId) intent = row;
    if (row.event.type === 'conversation.child_requested') {
      const previous = childRequestedDataSchema.parse(row.event.data);
      if (previous.requestId === input.requestId && previous.sourceMessageId !== input.sourceMessageId) {
        throw new ChildRequestChanged('Child request changed');
      }
    }
  }
  requireOwnSource(source, input, memberId);
  const failed = childStartFailure(rows, intentId) !== undefined;
  return { input, source, intent, sequence, failed, closed, rows };
}
/** Allow only the person who posted the human message to start a side chat. */
function requireOwnSource(source: StoredEvent | undefined, input: Input, memberId: string)
  : asserts source is StoredEvent {
  if (!source || source.event.type !== 'message.posted' ||
      source.event.subject !== `conversation-${input.conversationId}` ||
      source.event.principal?.kind !== 'human' || source.event.principal.id !== memberId) refused();
  const posted = messagePostedDataSchema.safeParse(source.event.data);
  if (!posted.success || posted.data.authorKind !== 'human' ||
      posted.data.authorId !== memberId || posted.data.conversationId !== input.conversationId) {
    refused();
  }
}
type Loaded = Awaited<ReturnType<typeof load>>;
/** Wait for a retry after a saved failure. */
function requireUnfailed(loaded: Loaded) {
  if (loaded.failed) throw new ChildRequestFailed('Child request failed');
}
/** Check the assistant, paying group and each person’s access to the original message. */
async function check(options: Options, memberId: string, loaded: Loaded,
  audience: string[], writing = true) {
  const { input, source } = loaded;
  const subjects = [`member-${memberId}`, `participation-${input.conversationId}`];
  for (const participantId of audience) subjects.push(`member-${participantId}`);
  let fresh: Awaited<ReturnType<typeof authorityFence>> | undefined;
  if (writing) fresh = await authorityFence(options.store, performance.now(), subjects);
  const deadline = fresh?.deadline ?? performance.now() + 2000;
  const assistantEvent = await creationEvent(options.store, options.silo,
    `assistant-${input.assistantId}`, 'assistant.created', deadline);
  const assistant = assistantSchema.safeParse(assistantEvent.data);
  if (!assistant.success) refused();
  const configuration = sessionConfiguration({ conversation: input, assistantKind: assistant.data.kind,
    assistantPayingGroupId: assistant.data.payingGroupId, memoryEnabled: false });
  if (!configuration.payerMatchesAssistant) refused();
  if (fresh) {
    await sharedAssistantAuthority(options, memberId, input.assistantId, input.payingGroupId, fresh);
  } else {
    await sharedAssistantRead(options, memberId, input.assistantId, assistantEvent);
    await groupMembership(options.store, options.silo, memberId,
      input.payingGroupId, { binding: options.binding, deadline });
  }
  const initialJoins: ChildRequest['initialJoins'] = [];
  for (const participantId of audience) {
    const request = { memberId: participantId, conversationId: input.conversationId,
      relation: 'post' as const, deadline };
    const access = await chatAccess(options, request);
    if (access.mode !== 'group' || !access.joinEventId ||
        access.joinPosition >= source.sequence) refused();
    initialJoins.push({ participantId, parentJoinEventId: access.joinEventId,
      parentJoinPosition: access.joinPosition });
  }
  // Reveal closure only after checking current access and source visibility.
  await requireOpenParent(options, loaded, deadline);
  await fresh?.();
  requireUnfailed(loaded);
  return { initialJoins, fresh };
}
/** Check for a close in either the conversation or its participation history. */
async function requireOpenParent(options: Options, loaded: Loaded, deadline: number) {
  if (loaded.closed || await participationClosed(options.store, options.silo,
    loaded.input.conversationId, deadline)) {
    throw new ChildRequestClosed('Conversation closed');
  }
}
/** Record the exact people and joins the requester is about to share with. */
async function review(options: Options, memberId: string, loaded: Loaded, writing = true) {
  const { input, source } = loaded;
  const audience = [...input.participantIds].sort();
  if (!audience.includes(memberId) || new Set(audience).size !== audience.length) refused();
  const checked = await check(options, memberId, loaded, audience, writing);
  const candidate = { conversationId: input.conversationId,
    sourceMessageId: input.sourceMessageId, sourcePosition: source.sequence,
    requestId: input.requestId, childConversationId: stageId(options, input, 'child'),
    firstInputId: stageId(options, input, 'child-input'), createdBy: memberId,
    assistantId: input.assistantId, payingGroupId: input.payingGroupId,
    allowanceBoundCents: input.allowanceBoundCents, initialJoins: checked.initialJoins };
  const data = childRequestedDataSchema.parse(candidate);
  return { data, fresh: checked.fresh };
}
/** Show the proposed side chat without starting work or saving a request. */
export async function reviewChildRequest(options: Options, memberId: string, value: ChildRequestInput) {
  const loaded = await load(options, memberId, value);
  const reviewed = await review(options, memberId, loaded, false);
  return reviewed.data;
}
/** Match the request to the choices saved for this source message. */
function savedIntent(options: Options, memberId: string, loaded: Loaded) {
  if (!loaded.intent) refused();
  const parsed = childRequestedEventSchema.safeParse(loaded.intent.event);
  if (!parsed.success) refused();
  const data = parsed.data.data;
  const { input, source } = loaded;
  /** Identify the person named in the original join. */
  function participantId(join: ChildRequest['initialJoins'][number]) {
    return join.participantId;
  }
  const people = data.initialJoins.map(participantId);
  const audience = [...input.participantIds].sort();
  if (parsed.data.silo !== options.silo || data.createdBy !== memberId ||
      data.sourceMessageId !== input.sourceMessageId || data.sourcePosition !== source.sequence ||
      data.assistantId !== input.assistantId || data.payingGroupId !== input.payingGroupId ||
      data.allowanceBoundCents !== input.allowanceBoundCents ||
      data.childConversationId !== stageId(options, input, 'child') ||
      data.firstInputId !== stageId(options, input, 'child-input') ||
      !isDeepStrictEqual(people, audience)) throw new ChildRequestChanged('Child request changed');
  return { row: loaded.intent, data };
}
/** Check permission at publication and verify the result at its saved position. */
export async function save(options: Options, memberId: string, write: ChildWrite) {
  const { id, subject, type, data, sequence, fresh, verify = verifySaved, checkAccess } = write;
  if (!fresh) throw new Error('Child write check unavailable');
  const event = serverEvent({ id, commandId: id, subject, type, data, silo: options.silo,
    principal: { kind: 'human' as const, id: memberId } });
  await fresh();
  const command = { event, expectedSequence: sequence, historyChecked: true as const,
    deadline: fresh.deadline, checkAccess: checkAccess ?? fresh };
  const result = await options.store.append(command);
  if (result.status === 'conflict') throw new ChildRequestRace('Child request changed');
  if (result.status !== 'appended') throw new Error('Child request outcome unavailable');
  const row = await readEventAt(options.store, subject, result.sequence, performance.now() + 10_000);
  if (!row) throw new Error('Child request outcome unavailable');
  verify(row, event);
  return row;
}
/** Reject an earlier event that belongs to a different request or author. */
export function verifySaved(row: StoredEvent, expected: StoredEvent['event']) {
  const saved = row.event;
  if (saved.id !== expected.id || saved.commandId !== expected.commandId ||
      saved.silo !== expected.silo || saved.subject !== expected.subject ||
      saved.type !== expected.type || saved.source !== expected.source || saved.report ||
      !isDeepStrictEqual(saved.principal, expected.principal) ||
      !isDeepStrictEqual(saved.data, expected.data)) throw new ChildRequestChanged('Child request changed');
}
/** Save the reviewed choices once and recognise a lost reply. */
export async function requestChild(options: Options, memberId: string, value: ChildRequestInput,
  expected?: ChildRequest) {
  const loaded = await load(options, memberId, value);
  if (loaded.intent) {
    const saved = savedIntent(options, memberId, loaded);
    await check(options, memberId, loaded, [memberId]);
    return saved.row;
  }
  const reviewed = await review(options, memberId, loaded);
  if (expected && !isDeepStrictEqual(reviewed.data, expected)) {
    throw new ChildRequestChanged('Child review changed');
  }
  const write: ChildWrite = {
    id: stageId(options, loaded.input, 'child-intent'),
    subject: `conversation-${loaded.input.conversationId}`,
    type: 'conversation.child_requested',
    data: reviewed.data,
    sequence: loaded.sequence,
    fresh: reviewed.fresh,
  };
  return save(options, memberId, write);
}
/** Create a side chat from the original joins or confirm its earlier creation. */
export async function createRequestedChild(options: Options, memberId: string, value: ChildRequestInput) {
  const loaded = await load(options, memberId, value);
  const intent = savedIntent(options, memberId, loaded);
  const data = intent.data;
  const childRows = await chatHistory(options.store, options.silo, data.childConversationId);
  const created = childCreation(intent);
  const id = stageId(options, loaded.input, 'child-created');
  const subject = `conversation-${data.childConversationId}`;
  const checked = await check(options, memberId, loaded, [memberId]);
  const previous = childRows[0];
  if (previous) {
    verifyCreation(options, memberId, loaded, intent, previous);
    return previous;
  }
  const write: ChildWrite = {
    id, subject, type: 'conversation.created', data: created, sequence: 0, fresh: checked.fresh,
  };
  return save(options, memberId, write);
}

/** Link the side chat to the exact parent message and request. */
function childCreation(intent: ReturnType<typeof savedIntent>) {
  const data = intent.data;
  const candidate = { conversationId: data.childConversationId,
    mode: 'agent_session', contextKind: 'shared_child', createdBy: data.createdBy,
    assistantId: data.assistantId, payingGroupId: data.payingGroupId, initialJoins: data.initialJoins,
    origin: { parentConversationId: data.conversationId, sourceMessageId: data.sourceMessageId,
      sourcePosition: data.sourcePosition, intentEventId: intent.row.event.id,
      intentPosition: intent.row.sequence, requestId: data.requestId, firstInputId: data.firstInputId } };
  return conversationCreatedDataSchema.parse(candidate);
}
/** Check the saved creator and original audience before reusing this chat. */
function verifyCreation(options: Options, memberId: string, loaded: Loaded,
  intent: ReturnType<typeof savedIntent>, previous: StoredEvent) {
  const id = stageId(options, loaded.input, 'child-created');
  const expected = serverEvent({ ...previous.event, id, commandId: id, silo: options.silo,
    subject: `conversation-${intent.data.childConversationId}`, type: 'conversation.created',
    data: childCreation(intent),
    principal: { kind: 'human' as const, id: memberId } });
  verifySaved(previous, expected);
}
/** Keep a failure to read the original text separate from an access refusal. */
function inputText(data: MessagePostedData) {
  try {
    return conversationUtteranceSchema.parse(data);
  } catch (cause) {
    // Keep malformed source data retryable; it is not a proven access refusal.
    throw new ChatConflict('Child input unavailable', { cause });
  }
}
/** Verify creation, access and any earlier copy of the source message. */
export async function checkedChildInput(options: Options, memberId: string, value: ChildRequestInput) {
  const loaded = await load(options, memberId, value);
  const intent = savedIntent(options, memberId, loaded);
  const { childConversationId, firstInputId } = intent.data;
  const rows = await chatHistory(options.store, options.silo, childConversationId);
  const creation = rows[0];
  if (!creation) refused();
  verifyCreation(options, memberId, loaded, intent, creation);
  for (const row of rows) {
    if (row.event.type === 'conversation.closed') throw new ChildRequestClosed('Conversation closed');
  }
  const checked = await check(options, memberId, loaded, [memberId]);
  const fresh = checked.fresh;
  if (!fresh) throw new Error('Child write check unavailable');
  fresh.include(`participation-${childConversationId}`);
  await conversationParticipation(options, memberId, childConversationId, fresh.deadline, 'post');
  if (await participationClosed(options.store, options.silo, childConversationId,
    fresh.deadline)) throw new ChildRequestClosed('Conversation closed');
  const source = messagePostedDataSchema.parse(loaded.source.event.data);
  const text = inputText(source);
  const data = { conversationId: childConversationId, authorId: memberId,
    authorKind: 'human', contentType: source.contentType } satisfies Omit<MessagePostedData, 'utterance'>;
  /** Check the saved text as well as the identity of the first input. */
  function verifyInput(row: StoredEvent, expected: StoredEvent['event']) {
    const parsed = messagePostedDataSchema.safeParse(row.event.data);
    if (!parsed.success || inputText(parsed.data) !== text ||
        !isDeepStrictEqual(row.event.correlation, {})) {
      throw new ChildRequestChanged('Child input changed');
    }
    // Compare the copied prose and identity with the reviewed source.
    const expectedData = { ...data, utterance: text };
    verifySaved(row, { ...expected, data: expectedData });
  }
  /** Find the original copy of the parent message. */
  function isFirstInput(row: StoredEvent) {
    return row.event.id === firstInputId;
  }
  const previous = rows.find(isFirstInput);
  const subject = `conversation-${childConversationId}`;
  if (previous) {
    const expected = serverEvent({ ...previous.event, id: firstInputId, commandId: firstInputId,
      subject, silo: options.silo, type: 'message.posted', data,
      principal: { kind: 'human' as const, id: memberId } });
    verifyInput(previous, expected);
    await fresh();
  }
  return { loaded, intent, rows, creation, previous, subject, data, text, fresh, verifyInput };
}
/** Copy the source message only once after checking the requester’s access. */
export async function addChildFirstInput(options: Options, memberId: string, value: ChildRequestInput) {
  const checked = await checkedChildInput(options, memberId, value);
  if (checked.previous) return checked.previous;
  const { intent, subject, creation, fresh, verifyInput } = checked;
  const data = { ...checked.data, utterance: checked.text };
  const write: ChildWrite = {
    id: intent.data.firstInputId,
    subject,
    type: 'message.posted',
    data,
    sequence: creation.sequence,
    fresh,
    verify: verifyInput,
  };
  return save(options, memberId, write);
}

/** Read the saved outcome again if another process saved the retry first. */
export async function retryChildRequest<Body>(options: Options, memberId: string,
  conversationId: string, requestId: string, value: Body) {
  try {
    return await saveRetry(options, memberId, conversationId, requestId, value);
  } catch (error) {
    if (!(error instanceof ChildRequestRace)) throw error;
    return saveRetry(options, memberId, conversationId, requestId, value);
  }
}
/** Allow one new attempt per saved failure, up to three attempts in total. */
async function saveRetry<Body>(options: Options, memberId: string,
  conversationId: string, requestId: string, value: Body) {
  const retry = childRetryInputSchema.parse(value);
  const intent = await retryIntent(options, memberId, conversationId, requestId);
  /** Identify the person named in the original join. */
  function participantId(join: ChildRequest['initialJoins'][number]) {
    return join.participantId;
  }
  const participantIds = intent.initialJoins.map(participantId);
  const input = { conversationId, requestId, participantIds,
    sourceMessageId: intent.sourceMessageId, assistantId: intent.assistantId,
    payingGroupId: intent.payingGroupId, allowanceBoundCents: intent.allowanceBoundCents };
  const loaded = await load(options, memberId, input);
  const saved = savedIntent(options, memberId, loaded);
  const retrying = { ...loaded, failed: false };
  const checked = await check(options, memberId, retrying, [memberId]);
  const id = `child-retry-${sha256HexOfJson([options.silo, conversationId, requestId, retry.retryId])}`;
  const subject = `conversation-${conversationId}`;
  let previous: StoredEvent | undefined;
  for (const row of loaded.rows) {
    if (row.event.type !== 'conversation.child_retry_requested') continue;
    const event = childRetryRequestedEventSchema.parse(row.event);
    if (event.data.requestId !== requestId) continue;
    if (event.data.retryId === retry.retryId) {
      const data = { ...event.data, ...retry, conversationId, requestId };
      const expected = { ...event, id, commandId: id, data, subject, silo: options.silo,
        principal: { kind: 'human' as const, id: memberId } };
      verifySaved(row, expected);
      return data;
    }
    if (event.data.failureEventId === retry.failureEventId) previous = row;
  }
  const current = childStartState(loaded.rows, saved.row.event.id);
  const failed = current.failure;
  if (previous && !failed) {
    const receipt = childRetryRequestedDataSchema.parse(previous.event.data);
    if (receipt.attempt === current.attempt) return receipt;
  }
  if (!failed || failed.id !== retry.failureEventId || failed.data.attempt >= 3) {
    throw new ChildRequestChanged('Child retry unavailable');
  }
  const data = { conversationId, requestId, ...retry, attempt: failed.data.attempt + 1 };
  const write: ChildWrite = {
    id, subject, type: 'conversation.child_retry_requested', data,
    sequence: loaded.sequence, fresh: checked.fresh,
  };
  const receipt = await save(options, memberId, write);
  return childRetryRequestedDataSchema.parse(receipt.event.data);
}

/** Find the original request without exposing another member’s choices. */
async function retryIntent(options: Options, memberId: string,
  conversationId: string, requestId: string) {
  const rows = await chatHistory(options.store, options.silo, conversationId);
  let intent: ChildRequest | undefined;
  for (const row of rows) {
    if (row.event.type !== 'conversation.child_requested') continue;
    const event = childRequestedEventSchema.parse(row.event);
    if (event.data.requestId === requestId) intent = event.data;
  }
  if (!intent || intent.createdBy !== memberId) refused();
  return intent;
}
