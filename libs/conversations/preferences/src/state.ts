/** @file Save and check a member's read position and archive choice for the current join. */

import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { conversationAccessFence } from '@opencrane/authz-checks/authority';
import { activeChatMember, conversationParticipation } from '@opencrane/conversations-participation/access';
import { inheritedChildSubjects } from '@opencrane/conversations-participation/children';
import { ChatConflict } from '@opencrane/conversations-writes';
import {
  privateSessionCreation,
  requirePrivateReader,
} from '@opencrane/conversations-sessions-access/private';
import type { AppendResult, StoredEvent } from '@opencrane/event-store/contract';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { parseEventByType } from '@opencrane/events/parse';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { conversationPreferenceSubject } from '@opencrane/events-conversations/identity';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import {
  conversationArchiveSetDataSchema,
  conversationReadAdvancedDataSchema,
} from '@opencrane/events-conversations-membership/preferences';
import { sha256HexOfJson as preferenceHash } from '@opencrane/events-digest';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import type { ListState } from '@opencrane/projections-conversations-preferences/types';
import { isHiddenConversationRow } from '@opencrane/projections-conversations-feed';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import { DirectAction } from '@opencrane/protocol-conversations-list/preferences';

import type {
  ArchiveChoice,
  PreferenceCommand,
  PreferenceJoin,
  PreferenceSummary,
  ReadCommand,
  VisiblePreferenceRow,
} from './state.types.ts';

const preferenceDeadlineMs = 10_000;
const maximumAttempts = 3;
const commandBytes = 256;
const archiveBytes = 512;
const retainedSummaries = 64;
const summaryLimitBytes = 8 * 1024 * 1024;
const joinChanged = 'Conversation join changed';
const rowUnavailable = 'Read row is not available';

const projection = chatChangeSchema.shape.projection.shape;
const preferenceData = conversationArchiveSetDataSchema.or(conversationReadAdvancedDataSchema);
const text = z.string();
const conversationReference = z.object({ conversationId: text });
const integer = z.int();
const position = integer.nonnegative();
const savedChoice = z.object({
  archived: z.boolean(),
  archivePosition: position,
  throughPosition: position,
  throughEventId: text.optional(),
});
const listState = savedChoice.nullable();

/** Supply the initial choices when this period of membership has no saved preferences. */
export function listPreference(joinEventId: string, value: ListState | null)
{
  const state = listState.parse(value);
  return {
    joinEventId,
    archived: state?.archived ?? false,
    archivePosition: state?.archivePosition ?? 0,
    throughPosition: state?.throughPosition ?? 0,
    throughEventId: state?.throughEventId,
  };
}

/** Keep choices from an earlier visit separate when someone leaves and rejoins. */
function joinKey(conversationId: string, joinEventId: string)
{
  return JSON.stringify([conversationId, joinEventId]);
}

/** Start a new summary of a member’s archive choices and command positions. */
function emptyState(): PreferenceSummary
{
  return { commands: new Map<string, number>(), archives: new Map<string, ArchiveChoice>() };
}

/** Remember each command for retries and the last archive choice for each join. */
function addState(summary: PreferenceSummary, row: StoredEvent)
{
  const event = row.event;
  if (!parseEventByType(event).success)
    throw new Error('Invalid saved preference');
  const data = preferenceData.parse(event.data);
  const commandId = text.parse(event.commandId);
  summary.commands.set(commandId, row.sequence);
  if ('archived' in data) {
    const archive = { archived: data.archived, position: row.sequence };
    summary.archives.set(joinKey(data.conversationId, data.joinEventId), archive);
  }
}

/** Estimate the space used by a summary so Event Store can limit memory use. */
function stateSize(summary: PreferenceSummary)
{
  return summary.commands.size * commandBytes + summary.archives.size * archiveBytes;
}

const stateKind: SummaryKind<PreferenceSummary> = {
  name: 'chat-preferences',
  keep: retainedSummaries,
  empty: emptyState,
  add: addState,
  budget: { limit: summaryLimitBytes, size: stateSize },
};

/** Read the position of a possible retry and the archive choice for this join. */
function stateFacts(
  options: ChatOptions,
  join: PreferenceJoin,
  commandId: string,
  deadline: number,
)
{
  const { memberId, conversationId, joinEventId } = join;

  /** Return only the command and archive details the caller needs. */
  function take(summary: PreferenceSummary, sequence: number)
  {
    const archive = summary.archives.get(joinKey(conversationId, joinEventId));
    return {
      sequence,
      previous: summary.commands.get(commandId),
      archive: archive ?? { archived: false, position: 0 },
    };
  }
  return readStreamSummary(options.store, options.silo, conversationPreferenceSubject(memberId),
    stateKind, deadline, take);
}

/** Bind an archive or read command to the member, the join and the full request. */
function preferenceEvent(
  options: ChatOptions,
  join: PreferenceJoin,
  input: PreferenceCommand,
): EventEnvelope
{
  const { memberId } = join;
  const id = preferenceId(options.silo, memberId, input.id);
  // Keep the expected position too, so changing any command field cannot reuse its id.
  const request = preferenceHash(input);
  let type: string;
  let data: z.infer<typeof preferenceData>;
  if (input.action === DirectAction.Archive) {
    type = ConversationEventType.ArchiveSet;
    data = { ...join, archived: input.archived };
  } else {
    type = ConversationEventType.ReadAdvanced;
    data = {
      ...join,
      throughPosition: input.throughPosition,
      throughEventId: input.throughEventId,
    };
  }
  return serverEvent({
    id,
    commandId: input.id,
    type,
    data,
    silo: options.silo,
    subject: conversationPreferenceSubject(memberId),
    principal: { kind: PrincipalKind.Human, id: memberId },
    correlation: { request },
  });
}

/** Give retries of the same member command the same event ID. */
function preferenceId(silo: string, memberId: string, commandId: string)
{
  const identity = [silo, memberId, commandId];
  return preferenceHash(identity);
}

/** Refuse a reused command ID when the saved choice differs from this request. */
function verifyRetry(saved: StoredEvent, expected: EventEnvelope)
{
  const event = saved.event;
  if (event.id !== expected.id || event.commandId !== expected.commandId ||
      event.silo !== expected.silo || event.subject !== expected.subject ||
      event.source !== expected.source ||
      event.type !== expected.type || !isDeepStrictEqual(event.principal, expected.principal) ||
      !isDeepStrictEqual(event.data, expected.data) ||
      event.correlation.request !== expected.correlation.request) {
    throw new ChatConflict('Preference command id reused');
  }
}

/** Require a visible row and its matching saved event before advancing a read position. */
async function verifyRead(
  options: ChatOptions,
  conversationId: string,
  input: ReadCommand,
  historyPosition: number,
  deadline: number,
)
{
  if (input.throughPosition < historyPosition)
    throw new ChatConflict('Read precedes this join');
  // Accept only a row that the history reader can already return to this device.
  const visible = await options.db.query<VisiblePreferenceRow>(
    `SELECT f.event_id, f.type, f.data, c.closed_position FROM conversation_feed f
      JOIN conversations c ON c.silo=f.silo AND c.conversation_id=f.conversation_id
      WHERE f.silo=$1 AND f.conversation_id=$2 AND f.position=$3 AND f.event_id=$4`,
    [options.silo, conversationId, input.throughPosition, input.throughEventId]);
  const target = visible.rows[0];
  if (!target)
    throw new ChatConflict(rowUnavailable);
  const closedPosition = Number(target.closed_position ?? 0);
  if (isHiddenConversationRow(target.type, target.data, input.throughPosition, closedPosition)) {
    throw new ChatConflict(rowUnavailable);
  }
  const row = await options.store.readEvent(input.throughPosition, deadline);
  const data = conversationReference.safeParse(row.event.data);
  const subjects = [`conversation-${conversationId}`, `participation-${conversationId}`];
  if (row.sequence !== input.throughPosition || row.event.silo !== options.silo ||
      row.event.id !== input.throughEventId || !subjects.includes(row.event.subject) ||
      !data.success || data.data.conversationId !== conversationId) {
    throw new ChatConflict('Read reference changed');
  }
}

/** Check membership, the current join and private session access before a write or retry. */
async function preferenceWriteAccess(
  options: ChatOptions,
  join: PreferenceJoin,
  session: Awaited<ReturnType<typeof privateSessionCreation>> | undefined,
  inheritedSubjects: string[],
  deadline: number,
)
{
  const { memberId, conversationId, joinEventId } = join;
  const subjects = [`member-${memberId}`, `participation-${conversationId}`, ...inheritedSubjects];
  if (session) {
    subjects.push(`assistant-${session.created.assistantId}`);
    if (session.assistant.kind === AssistantKind.Team)
      subjects.push(`team-${session.assistant.ownerId}`);
  }
  const fresh = await conversationAccessFence(options.store, performance.now(), subjects, deadline);
  await activeChatMember(options, memberId, fresh);
  const current = await conversationParticipation(options, memberId, conversationId, fresh.deadline);
  if (current.joinEventId !== joinEventId)
    throw new ChatConflict(joinChanged);
  if (session)
    await requirePrivateReader(options, memberId, session);
  await fresh();
  return fresh;
}

/** Save a validated preference for the signed-in member. Retry only stream conflicts. */
export async function stateCommand(
  options: ChatOptions,
  memberId: string,
  conversationId: string,
  input: PreferenceCommand,
)
{
  const deadline = performance.now() + preferenceDeadlineMs;
  const access = await conversationParticipation(options, memberId, conversationId, deadline);
  if (access.joinEventId !== input.joinEventId)
    throw new ChatConflict(joinChanged);
  let session: Awaited<ReturnType<typeof privateSessionCreation>> | undefined;
  if (access.created.mode === ConversationMode.Assistant && !('contextKind' in access.created)) {
    session = await privateSessionCreation(options, conversationId, access.creation.event);
    await requirePrivateReader(options, memberId, session);
  }
  if (input.action === DirectAction.Read) {
    await verifyRead(options, conversationId, input, access.historyPosition, deadline);
  }
  const inheritedSubjects = inheritedChildSubjects(access);
  const join: PreferenceJoin = { conversationId, memberId, joinEventId: input.joinEventId };
  const event = preferenceEvent(options, join, input);
  for (let attempt = 0; attempt < maximumAttempts; attempt++) {
    const facts = await stateFacts(options, join, input.id, deadline);
    let previous: StoredEvent | undefined;
    if (facts.previous !== undefined) {
      previous = await options.store.readEvent(facts.previous, deadline);
      verifyRetry(previous, event);
    }
    if (!previous && input.action === DirectAction.Archive &&
        input.expectedArchivePosition !== facts.archive.position &&
        input.archived !== facts.archive.archived) {
      throw new ChatConflict('Archive choice changed');
    }
    const fresh = await preferenceWriteAccess(options, join, session, inheritedSubjects, deadline);
    if (previous)
      return { status: AppendStatus.Appended, sequence: previous.sequence } satisfies AppendResult;
    const command = {
      event,
      expectedSequence: facts.sequence,
      historyChecked: true as const,
      deadline: fresh.deadline,
    };
    const result = await options.store.append(command);
    if (result.status === AppendStatus.Conflict)
      continue;
    if (result.status === AppendStatus.Appended) {
      const saved = await options.store.readEvent(result.sequence, deadline);
      verifyRetry(saved, event);
    }
    return result;
  }
  throw new ChatConflict('Preference changed; retry the original command');
}

/** Return progress only for a saved choice belonging to this member and join. */
export async function stateChange(
  options: ChatOptions,
  memberId: string,
  conversationId: string,
  commandId: string,
  joinEventId: string,
)
{
  const deadline = performance.now() + preferenceDeadlineMs;
  const join: PreferenceJoin = { conversationId, memberId, joinEventId };
  const facts = await stateFacts(options, join, commandId, deadline);
  if (facts.previous === undefined)
    return undefined;
  const saved = await options.store.readEvent(facts.previous, deadline);
  const event = saved.event;
  const data = preferenceData.parse(event.data);
  if (event.id !== preferenceId(options.silo, memberId, commandId) ||
      event.silo !== options.silo || event.subject !== conversationPreferenceSubject(memberId) ||
      event.commandId !== commandId || event.principal?.kind !== PrincipalKind.Human ||
      event.principal.id !== memberId || data.memberId !== memberId ||
      data.conversationId !== conversationId || data.joinEventId !== joinEventId)
    return undefined;
  const checkpoint = await options.db.query<{ sequence: string }>(
    "SELECT sequence FROM projection_checkpoints WHERE name='conversations'");
  const applied = Number(checkpoint.rows[0]?.sequence) >= saved.sequence;
  const content = applied ? projection.content.enum.current : projection.content.enum.applying;
  return {
    status: AppendStatus.Appended,
    conversationId,
    commandId,
    type: event.type,
    sequence: saved.sequence,
    projection: { content, iam: projection.iam.enum.current },
  } satisfies z.output<typeof chatChangeSchema>;
}
