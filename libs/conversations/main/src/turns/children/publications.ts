import { serverEvent } from '@opencrane/event-store';
import { sha256Hex as digest } from '@opencrane/events/digest';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readConversationProse } from '@opencrane/events';
import { z } from 'zod';
import { readEventAt, type StoredEvent } from '@opencrane/event-store';
import { childResultPublishedDataSchema, chatIdSchema } from '@opencrane/events';
import { authorityFence } from '@opencrane/authz';
import { chatAccess, conversationParticipation, ChatRefused } from '../../participation/access.ts';
import type { ParticipationOptions } from '../../participation/options.ts';
import { inheritedChildSubjects } from '../child-access.ts';
import { chatHistory } from '../messages/commands.ts';
import { participationClosed } from '../../participation/participation.ts';

const textSchema = z.string().trim().min(1).max(32_000);
const reviewShape = z.strictObject({ publicationKind: z.enum(['final', 'interim']),
  resultEventId: chatIdSchema.optional(), text: textSchema,
  fileIds: z.array(chatIdSchema).optional() });
/** Require the completed assistant message when reviewing a final answer. */
function hasRequiredResult(value: z.infer<typeof reviewShape>) {
  return value.publicationKind === 'interim' || value.resultEventId !== undefined;
}
const reviewInput = reviewShape.refine(hasRequiredResult);
const publishInput = z.strictObject({ id: chatIdSchema, review: z.string().max(8000),
  text: textSchema });
const bindingShape = reviewShape.omit({ text: true, fileIds: true }).extend({
  silo: chatIdSchema, publishedBy: chatIdSchema, parentConversationId: chatIdSchema,
  childConversationId: chatIdSchema, resultPosition: z.int().positive().optional(),
  turnId: chatIdSchema.optional(),
  textDigest: z.string(), accessPosition: z.int().nonnegative(), expiresAt: z.int().positive(),
});
type Binding = z.infer<typeof bindingShape>;
/** Keep the turn, message and sequence together when the review names a source. */
function hasCompleteSource(value: Binding) {
  if (value.resultEventId === undefined) {
    return value.publicationKind === 'interim' && value.resultPosition === undefined &&
      value.turnId === undefined;
  }
  return value.resultPosition !== undefined && value.turnId !== undefined;
}
const bindingSchema = bindingShape.refine(hasCompleteSource);
export class PublicationConflict extends Error {}
/** Keep these reviews distinct from other uses of the signing key. */
function signature(secret: string, encoded: string) {
  const hmac = createHmac('sha256', secret);
  hmac.update(`child-publication:${encoded}`);
  return hmac.digest();
}
/** Bind the selected answer to its audience, reviewer and expiry. */
function sign(secret: string, binding: Binding) {
  const encoded = Buffer.from(JSON.stringify(binding)).toString('base64url');
  return `${encoded}.${signature(secret, encoded).toString('base64url')}`;
}
/** Verify the signature before trusting any part of the review. */
function verify(secret: string, review: string) {
  try {
    const [encoded, supplied, extra] = review.split('.');
    if (!encoded || !supplied || extra !== undefined) throw new ChatRefused();
    const expected = signature(secret, encoded);
    const bytes = Buffer.from(supplied, 'base64url');
    if (bytes.length !== expected.length || !timingSafeEqual(bytes, expected)) {
      throw new ChatRefused();
    }
    const value: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    return bindingSchema.parse(value);
  } catch {
    throw new ChatRefused();
  }
}
/** Check both conversations and load their histories before the timed access check. */
export async function load(options: ParticipationOptions, memberId: string, child: string) {
  const access = await conversationParticipation(options, memberId, child);
  if (!('contextKind' in access.created)) throw new ChatRefused();
  const origin = access.created.origin;
  await chatAccess(options, { memberId, conversationId: origin.parentConversationId });
  // Load both histories before opening the short check of who may publish.
  const parentRows = await chatHistory(options.store, options.silo, origin.parentConversationId);
  const childRows = await chatHistory(options.store, options.silo, child);
  return { access, origin, parentRows, childRows, child };
}
type Loaded = Awaited<ReturnType<typeof load>>;
/** Require read access for a saved retry and current permission to post for a new publication. */
async function check(options: ParticipationOptions, memberId: string, loaded: Loaded,
  deadline = performance.now() + 2000, retry = false) {
  await chatAccess(options, { memberId, conversationId: loaded.child, deadline });
  const parent = await chatAccess(options, { memberId,
    conversationId: loaded.origin.parentConversationId, relation: retry ? 'read' : 'post', deadline });
  if (retry) return parent;
  const source = find(loaded.parentRows, loaded.origin.sourceMessageId);
  if (!source || source.sequence !== loaded.origin.sourcePosition ||
      source.event.type !== 'message.posted' || source.sequence < parent.historyPosition) {
    throw new ChatRefused();
  }
  if (loaded.parentRows.some(isClosed) || await participationClosed(options.store, options.silo,
    loaded.origin.parentConversationId, deadline)) throw new PublicationConflict('parent_closed');
  return parent;
}
/** Check for closure even if the read table has yet to catch up. */
function isClosed(row: StoredEvent) {
  return row.event.type === 'conversation.closed';
}
/** Locate the recorded result or publication by its original event ID. */
function find(rows: StoredEvent[], id: string) {
  /** Compare identifiers within this conversation only. */
  function matches(row: StoredEvent) {
    return row.event.id === id;
  }
  return rows.find(matches);
}
/** Check the selected turn against later completion, loss and failure events. */
function result(loaded: Loaded, selection: Pick<Binding, 'publicationKind' | 'resultEventId'>) {
  if (selection.resultEventId === undefined) return {};
  const selected = find(loaded.childRows, selection.resultEventId);
  if (!selected || selected.event.type !== 'agent.message_completed' ||
      selected.sequence < loaded.access.historyPosition) {
    throw new PublicationConflict('review_stale');
  }
  const fields = z.object({ turnId: chatIdSchema }).parse(selected.event.data);
  let shared = false;
  let completed = false;
  for (const row of loaded.childRows) {
    const data = z.record(z.string(), z.unknown()).parse(row.event.data);
    if (data['turnId'] !== fields.turnId) continue;
    if (row.event.type === 'agent.output_lost' || row.event.type === 'agent.turn_failed') {
      throw new PublicationConflict('review_stale');
    }
    if (row.event.type === 'agent.turn_completed') completed = true;
    if (row.event.type === 'agent.turn_started') {
      shared = data['sharingClass'] === 'shared_only' && data['executionMode'] === 'restricted';
    }
  }
  const needsCompletion = selection.publicationKind === 'final';
  if (!shared || completed !== needsCompletion) throw new PublicationConflict('review_stale');
  return { resultEventId: selected.event.id, resultPosition: selected.sequence, turnId: fields.turnId };
}
/** Give the member ten minutes to publish the text for the audience they reviewed. */
export async function review(options: ParticipationOptions, memberId: string, loaded: Loaded,
  value: unknown, secret: string) {
  const input = reviewInput.parse(value);
  const parent = await check(options, memberId, loaded);
  if (input.fileIds !== undefined) throw new PublicationConflict('files_unavailable');
  const selected = result(loaded, input);
  const expiresAt = Date.now() + 600_000;
  const binding: Binding = { silo: options.silo, publishedBy: memberId,
    parentConversationId: loaded.origin.parentConversationId, childConversationId: loaded.child,
    publicationKind: input.publicationKind, ...selected,
    textDigest: digest(input.text), accessPosition: parent.accessPosition, expiresAt };
  return { status: 'reviewed', text: input.text, publicationKind: input.publicationKind,
    parentConversationId: binding.parentConversationId, audience: parent.participantIds,
    publishedBy: memberId, review: sign(secret, binding), expiresAt };
}
/** Return an earlier publication only if the command, person and reviewed text match. */
function verifySaved(row: StoredEvent, options: ParticipationOptions, binding: Binding,
  input: z.infer<typeof publishInput>) {
  const event = row.event;
  const parsed = childResultPublishedDataSchema.safeParse(event.data);
  if (!parsed.success || event.id !== input.id || event.silo !== options.silo ||
      event.subject !== `conversation-${binding.parentConversationId}` ||
      event.type !== 'conversation.child_result_published' ||
      event.principal?.kind !== 'human' || event.principal.id !== binding.publishedBy ||
      parsed.data.publishedBy !== binding.publishedBy ||
      parsed.data.conversationId !== binding.parentConversationId ||
      parsed.data.childConversationId !== binding.childConversationId ||
      parsed.data.reviewDigest !== digest(input.review) ||
      readConversationProse(parsed.data) !== input.text) {
    throw new PublicationConflict('review_stale');
  }
  return { status: 'appended', sequence: row.sequence };
}
/** Reject an expired review or a change to the text or its source. */
function currentResult(loaded: Loaded, binding: Binding, text: string) {
  const selected = result(loaded, binding);
  if (binding.expiresAt <= Date.now() || binding.textDigest !== digest(text) ||
      binding.resultPosition !== selected.resultPosition || binding.turnId !== selected.turnId) {
    throw new PublicationConflict('review_stale');
  }
  return selected;
}
/** Use the last position belonging to the selected conversation. */
function streamPosition(rows: StoredEvent[], subject: string) {
  let position = 0;
  for (const row of rows) {
    if (row.event.subject === subject) position = row.sequence;
  }
  return position;
}
/** Read only new rows from the same silo under the original deadline. */
async function refreshHistory(options: ParticipationOptions, rows: StoredEvent[], subject: string,
  deadline: number) {
  const position = streamPosition(rows, subject);
  const laterRows = options.store.readStream(subject, position + 1, deadline);
  for await (const row of laterRows) {
    if (row.event.silo !== options.silo) throw new Error('Conversation silo mismatch');
    rows.push(row);
  }
}
/** Check existing results before attempting a new conditional append. */
export async function publish(options: ParticipationOptions, memberId: string, loaded: Loaded,
  value: unknown, secret: string) {
  const input = publishInput.parse(value);
  const binding = verify(secret, input.review);
  if (binding.silo !== options.silo || binding.publishedBy !== memberId ||
      binding.childConversationId !== loaded.child ||
      binding.parentConversationId !== loaded.origin.parentConversationId) throw new ChatRefused();
  await check(options, memberId, loaded, undefined, true);
  const previous = find(loaded.parentRows, input.id);
  if (previous) {
    return verifySaved(previous, options, binding, input);
  }
  const deadline = performance.now() + 10_000;
  while (performance.now() < deadline) {
    // Bind the following reads to the NATS append, including changes after the last read.
    const expectedGlobalSequence = await options.store.head(undefined, deadline);
    await refreshHistory(options, loaded.childRows, `conversation-${loaded.child}`, deadline);
    await refreshHistory(options, loaded.parentRows,
      `conversation-${binding.parentConversationId}`, deadline);
    const saved = find(loaded.parentRows, input.id);
    if (saved) return verifySaved(saved, options, binding, input);
    const response = await appendPublication(options, memberId, loaded, binding, input,
      expectedGlobalSequence, deadline);
    if (response) return response;
    // Retry only a definite conflict. Read new rows and check access again on the next attempt.
  }
  throw new Error('Publication unavailable');
}
/** Recheck access and the source before saving the reviewed answer in the parent chat. */
async function appendPublication(options: ParticipationOptions, memberId: string, loaded: Loaded,
  binding: Binding, input: z.infer<typeof publishInput>, expectedGlobalSequence: number,
  deadline: number) {
  const selected = currentResult(loaded, binding, input.text);
  const subjects = [`member-${memberId}`, `participation-${loaded.child}`,
    ...inheritedChildSubjects(loaded.access), `participation-${binding.parentConversationId}`];
  const fresh = await authorityFence(options.store, performance.now(), subjects);
  const parent = await check(options, memberId, loaded, fresh.deadline);
  if (parent.accessPosition !== binding.accessPosition) throw new PublicationConflict('review_stale');
  const prose = { utterance: input.text };
  const data = childResultPublishedDataSchema.parse({
    conversationId: binding.parentConversationId, publishedBy: memberId,
    childConversationId: loaded.child, publicationKind: binding.publicationKind,
    ...selected, reviewDigest: digest(input.review),
    ...prose, contentType: 'text' });
  const subject = `conversation-${binding.parentConversationId}`;
  const expectedSequence = streamPosition(loaded.parentRows, subject);
  const event = serverEvent({ id: input.id, commandId: input.id, type: 'conversation.child_result_published',
    subject, silo: options.silo,
    principal: { kind: 'human' as const, id: memberId }, data });
  await fresh();
  if (binding.expiresAt <= Date.now()) throw new PublicationConflict('review_stale');
  const command = { event, expectedSequence, expectedGlobalSequence,
    historyChecked: true as const, deadline: Math.min(fresh.deadline, deadline) };
  const saved = await options.store.append(command);
  if (saved.status === 'conflict') return undefined;
  if (saved.status === 'rejected') throw new PublicationConflict('review_stale');
  if (saved.status !== 'appended') throw new Error('Publication unavailable');
  const row = await readEventAt(options.store, subject, saved.sequence, performance.now() + 10_000);
  if (!row) throw new Error('Publication unavailable');
  return verifySaved(row, options, binding, input);
}
