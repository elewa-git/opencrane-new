/**
 * @file Share an answer from a side conversation with its parent chat after the member reviews it.
 *
 * The server's publication route calls review first and publish second. Access to both chats is
 * checked each time, because the parent's audience can change while the member is reading.
 */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex as digest } from '@opencrane/events-digest';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { childResultPublishedDataSchema }
  from '@opencrane/events-conversations-children/publication';
import { authorityFence } from '@opencrane/authz-checks/authority';
import {
  chatAccess,
  conversationParticipation,
} from '@opencrane/conversations-participation/access';
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ParticipationOptions } from '@opencrane/people-groups/options';
import { inheritedChildSubjects } from '@opencrane/conversations-participation/children';
import { chatHistory } from '@opencrane/conversations-writes';
import { participationClosed } from '@opencrane/conversations-participation';
import { PublicationFailure, type Binding, type Loaded, type PublicationAttempt,
  type PublishInput, type ReviewInput } from './publication.types.ts';
import { PublicationConflict } from './publication-refusal.logic.ts';
import { sign, verify } from './review-signature.logic.ts';
import { find, result, currentResult } from './publication-result.logic.ts';
import { verifySaved } from './saved-publication.logic.ts';

/** Check live participation promptly, after reading both histories. */
const accessLimitMs = 2_000;
/** Bound the retry loop and the subsequent receipt read separately. */
const storeLimitMs = 10_000;
/** Let the member review their answer for ten minutes. */
const reviewLifetimeMs = 600_000;
/** Keep the refusal independent of provider and storage details. */
const unavailable = 'Publication unavailable';

/** Check both conversations and load their histories before the timed access check. */
export async function load(options: ParticipationOptions, memberId: string, child: string)
{
  const access = await conversationParticipation(options, memberId, child);
  if (!('contextKind' in access.created))
    throw new ChatRefused();
  const origin = access.created.origin;
  const parent = { memberId, conversationId: origin.parentConversationId };
  await chatAccess(options, parent);
  // Load both histories before opening the short check of who may publish.
  const parentRows = await chatHistory(options.store, options.silo, origin.parentConversationId);
  const childRows = await chatHistory(options.store, options.silo, child);
  return { access, origin, parentRows, childRows, child };
}

/** Require read access for a saved retry and current permission to post for a new publication. */
async function check(options: ParticipationOptions, memberId: string, loaded: Loaded,
  deadline = performance.now() + accessLimitMs, retry = false)
{
  const childAccess = { memberId, conversationId: loaded.child, deadline };
  await chatAccess(options, childAccess);
  const relation = retry ? 'read' as const : 'post' as const;
  const parentAccess = { memberId,
    conversationId: loaded.origin.parentConversationId, relation, deadline };
  const parent = await chatAccess(options, parentAccess);
  if (retry)
    return parent;
  const source = find(loaded.parentRows, loaded.origin.sourceMessageId);
  if (!source || source.sequence !== loaded.origin.sourcePosition ||
      source.event.type !== 'message.posted' || source.sequence < parent.historyPosition)
  {
    throw new ChatRefused();
  }
  if (loaded.parentRows.some(isClosed) || await participationClosed(options.store, options.silo,
    loaded.origin.parentConversationId, deadline))
    throw new PublicationConflict(PublicationFailure.Closed);
  return parent;
}

/** Check for closure even if the read table has yet to catch up. */
function isClosed(row: StoredEvent)
{
  return row.event.type === 'conversation.closed';
}

/** Give the member ten minutes to publish the text for the audience they reviewed. */
export async function review(options: ParticipationOptions, memberId: string, loaded: Loaded,
  input: ReviewInput, secret: string)
{
  const parent = await check(options, memberId, loaded);
  if (input.fileIds !== undefined)
    throw new PublicationConflict(PublicationFailure.Files);
  const selected = result(loaded, input);
  const expiresAt = Date.now() + reviewLifetimeMs;
  const binding: Binding = { silo: options.silo, publishedBy: memberId,
    parentConversationId: loaded.origin.parentConversationId, childConversationId: loaded.child,
    publicationKind: input.publicationKind, ...selected,
    textDigest: digest(input.text), accessPosition: parent.accessPosition, expiresAt };
  return { status: 'reviewed', text: input.text, publicationKind: input.publicationKind,
    parentConversationId: binding.parentConversationId, audience: parent.participantIds,
    publishedBy: memberId, review: sign(secret, binding), expiresAt };
}

/** Use the last position belonging to the selected conversation. */
function streamPosition(rows: StoredEvent[], subject: string)
{
  let position = 0;
  for (const row of rows)
  {
    if (row.event.subject === subject)
      position = row.sequence;
  }
  return position;
}

/** Read only new rows from the same silo under the original deadline. */
async function refreshHistory(options: ParticipationOptions, rows: StoredEvent[], subject: string,
  deadline: number)
{
  const position = streamPosition(rows, subject);
  const laterRows = options.store.readStream(subject, position + 1, deadline);
  for await (const row of laterRows)
  {
    if (row.event.silo !== options.silo)
      throw new Error('Conversation silo mismatch');
    rows.push(row);
  }
}

/** Check existing results before attempting a new conditional append. */
export async function publish(options: ParticipationOptions, memberId: string, loaded: Loaded,
  input: PublishInput, secret: string)
{
  const binding = verify(secret, input.review);
  if (binding.silo !== options.silo || binding.publishedBy !== memberId ||
      binding.childConversationId !== loaded.child ||
      binding.parentConversationId !== loaded.origin.parentConversationId)
    throw new ChatRefused();
  await check(options, memberId, loaded, undefined, true);
  const previous = find(loaded.parentRows, input.id);
  if (previous)
  {
    return verifySaved(previous, options, binding, input);
  }
  const deadline = performance.now() + storeLimitMs;
  while (performance.now() < deadline)
  {
    // Bind the following reads to the NATS append, including changes after the last read.
    const expectedGlobalSequence = await options.store.head(undefined, deadline);
    await refreshHistory(options, loaded.childRows, `conversation-${loaded.child}`, deadline);
    await refreshHistory(options, loaded.parentRows,
      `conversation-${binding.parentConversationId}`, deadline);
    const saved = find(loaded.parentRows, input.id);
    if (saved)
      return verifySaved(saved, options, binding, input);
    const attempt = { binding, input, expectedGlobalSequence, deadline };
    const response = await appendPublication(options, memberId, loaded, attempt);
    if (response)
      return response;
    // Retry only a definite conflict. Read new rows and check access again on the next attempt.
  }
  throw new Error(unavailable);
}

/** Recheck access and the source before saving the reviewed answer in the parent chat. */
async function appendPublication(options: ParticipationOptions, memberId: string, loaded: Loaded,
  attempt: PublicationAttempt)
{
  const { binding, input, expectedGlobalSequence, deadline } = attempt;
  const selected = currentResult(loaded, binding, input.text);
  const subjects = [`member-${memberId}`, `participation-${loaded.child}`,
    ...inheritedChildSubjects(loaded.access), `participation-${binding.parentConversationId}`];
  const fresh = await authorityFence(options.store, performance.now(), subjects);
  const parent = await check(options, memberId, loaded, fresh.deadline);
  if (parent.accessPosition !== binding.accessPosition)
    throw new PublicationConflict(PublicationFailure.Stale);
  const prose = { utterance: input.text };
  const content = {
    conversationId: binding.parentConversationId, publishedBy: memberId,
    childConversationId: loaded.child, publicationKind: binding.publicationKind,
    ...selected, reviewDigest: digest(input.review),
    ...prose, contentType: 'text' };
  const data = childResultPublishedDataSchema.parse(content);
  const subject = `conversation-${binding.parentConversationId}`;
  const expectedSequence = streamPosition(loaded.parentRows, subject);
  const publication = {
    id: input.id, commandId: input.id, type: 'conversation.child_result_published',
    subject, silo: options.silo,
    principal: { kind: 'human' as const, id: memberId }, data };
  const event = serverEvent(publication);
  await fresh();
  if (binding.expiresAt <= Date.now())
    throw new PublicationConflict(PublicationFailure.Stale);
  const command = { event, expectedSequence, expectedGlobalSequence,
    historyChecked: true as const, deadline: Math.min(fresh.deadline, deadline) };
  const saved = await options.store.append(command);
  if (saved.status === 'conflict')
    return undefined;
  if (saved.status === 'rejected')
    throw new PublicationConflict(PublicationFailure.Stale);
  if (saved.status !== 'appended')
    throw new Error(unavailable);
  const row = await readEventAt(options.store, subject, saved.sequence, performance.now() + storeLimitMs);
  if (!row)
    throw new Error(unavailable);
  return verifySaved(row, options, binding, input);
}
