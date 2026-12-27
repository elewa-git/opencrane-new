/** @file Save and check a member's read position and archive choice for the current join. */

import { conversationPreferenceSubject } from '@opencrane/events-conversations/identity';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson as preferenceHash } from '@opencrane/events-digest';
import { inheritedChildSubjects } from '@opencrane/conversations/children/access';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  conversationArchiveSetDataSchema,
  conversationReadAdvancedDataSchema,
} from '@opencrane/events-conversations-membership/preferences';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { conversationAccessFence } from '@opencrane/authz/checks/authority';
import { chatStateCommandSchema } from '@opencrane/protocol-conversations-list/preferences';
import type { ListState } from '@opencrane/projections/conversation-list-state.types';
import { isHiddenConversationRow } from '@opencrane/projections/conversations';
import { activeChatMember, conversationParticipation } from '@opencrane/conversations/access';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people/group-options';
import { privateSessionCreation, requirePrivateReader } from '@opencrane/conversations/private-session';
import { ChatConflict } from '@opencrane/conversations/commands';
import type {
  ArchiveChoice,
  PreferenceCommand,
  PreferenceJoin,
  PreferenceSummary,
  ReadCommand,
  VisiblePreferenceRow,
} from './state.types.ts';

const preferenceData = conversationArchiveSetDataSchema.or(conversationReadAdvancedDataSchema);
const listState = z.object({ archived: z.boolean(), archivePosition: z.int().nonnegative(),
  throughPosition: z.int().nonnegative(), throughEventId: z.string().optional() }).nullable();

/** Supply the initial choices when this period of membership has no saved preferences. */
export function listPreference(joinEventId: string, value: ListState | null) {
  const state = listState.parse(value);
  return { joinEventId, archived: state?.archived ?? false,
    archivePosition: state?.archivePosition ?? 0, throughPosition: state?.throughPosition ?? 0,
    throughEventId: state?.throughEventId };
}

/** Keep choices from an earlier visit separate when someone leaves and rejoins. */
function joinKey(conversationId: string, joinEventId: string) {
  return JSON.stringify([conversationId, joinEventId]);
}
/** Start a new summary of a member’s archive choices and command positions. */
function emptyState(): PreferenceSummary {
  return { commands: new Map<string, number>(), archives: new Map<string, ArchiveChoice>() };
}
/** Remember each command for retries and the last archive choice for each join. */
function addState(summary: PreferenceSummary, row: StoredEvent) {
  const event = row.event;
  if (!parseEventByType(event).success) throw new Error('Invalid saved preference');
  const data = preferenceData.parse(event.data);
  summary.commands.set(z.string().parse(event.commandId), row.sequence);
  if ('archived' in data) {
    const archive = { archived: data.archived, position: row.sequence };
    summary.archives.set(joinKey(data.conversationId, data.joinEventId), archive);
  }
}
/** Estimate the space used by a summary so Event Store can limit memory use. */
function stateSize(summary: PreferenceSummary) {
  return summary.commands.size * 256 + summary.archives.size * 512;
}
const stateKind: SummaryKind<PreferenceSummary> = {
  name: 'chat-preferences', keep: 64, empty: emptyState, add: addState,
  budget: { limit: 8 * 1024 * 1024, size: stateSize },
};

/** Read the position of a possible retry and the archive choice for this join. */
function stateFacts(options: ChatOptions, memberId: string, conversationId: string,
  joinEventId: string, commandId: string, deadline: number) {
  /** Return only the command and archive details the caller needs. */
  function take(summary: PreferenceSummary, sequence: number) {
    const archive = summary.archives.get(joinKey(conversationId, joinEventId));
    return { sequence, previous: summary.commands.get(commandId),
      archive: archive ?? { archived: false, position: 0 } };
  }
  return readStreamSummary(options.store, options.silo, conversationPreferenceSubject(memberId),
    stateKind, deadline, take);
}

/** Bind an archive or read command to the member, the join and the full request. */
function preferenceEvent(options: ChatOptions, memberId: string,
  conversationId: string, input: PreferenceCommand): EventEnvelope {
  const id = preferenceId(options.silo, memberId, input.id);
  // Keep the expected position too, so changing any command field cannot reuse its id.
  const request = preferenceHash(input);
  const common: PreferenceJoin = { conversationId, memberId, joinEventId: input.joinEventId };
  let type: string;
  let data: z.infer<typeof preferenceData>;
  if (input.action === 'archive') {
    type = ConversationEventType.ArchiveSet;
    data = { ...common, archived: input.archived };
  } else {
    type = ConversationEventType.ReadAdvanced;
    data = { ...common, throughPosition: input.throughPosition,
      throughEventId: input.throughEventId };
  }
  return serverEvent({ id, commandId: input.id, type, data, silo: options.silo,
    subject: conversationPreferenceSubject(memberId),
    principal: { kind: 'human', id: memberId }, correlation: { request } });
}

/** Give retries of the same member command the same event ID. */
function preferenceId(silo: string, memberId: string, commandId: string) {
  const identity = [silo, memberId, commandId];
  return preferenceHash(identity);
}

/** Refuse a reused command ID when the saved choice differs from this request. */
function verifyRetry(saved: StoredEvent, expected: EventEnvelope) {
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
async function verifyRead(options: ChatOptions, conversationId: string,
  input: ReadCommand, historyPosition: number, deadline: number) {
  if (input.throughPosition < historyPosition) throw new ChatConflict('Read precedes this join');
  // Accept only a row that the history reader can already return to this device.
  const visible = await options.db.query<VisiblePreferenceRow>(
    `SELECT f.event_id, f.type, f.data, c.closed_position FROM conversation_feed f
      JOIN conversations c ON c.silo=f.silo AND c.conversation_id=f.conversation_id
      WHERE f.silo=$1 AND f.conversation_id=$2 AND f.position=$3 AND f.event_id=$4`,
    [options.silo, conversationId, input.throughPosition, input.throughEventId]);
  const target = visible.rows[0];
  if (!target) throw new ChatConflict('Read row is not available');
  const closedPosition = Number(target.closed_position ?? 0);
  if (isHiddenConversationRow(target.type, target.data, input.throughPosition, closedPosition)) {
    throw new ChatConflict('Read row is not available');
  }
  const row = await options.store.readEvent(input.throughPosition, deadline);
  const data = z.object({ conversationId: z.string() }).safeParse(row.event.data);
  const subjects = [`conversation-${conversationId}`, `participation-${conversationId}`];
  if (row.sequence !== input.throughPosition || row.event.silo !== options.silo ||
      row.event.id !== input.throughEventId || !subjects.includes(row.event.subject) ||
      !data.success || data.data.conversationId !== conversationId) {
    throw new ChatConflict('Read reference changed');
  }
}

/** Check membership, the current join and private session access before a write or retry. */
async function preferenceWriteAccess(options: ChatOptions, memberId: string,
  conversationId: string, input: PreferenceCommand,
  session: Awaited<ReturnType<typeof privateSessionCreation>> | undefined,
  inheritedSubjects: string[], deadline: number) {
  const subjects = [`member-${memberId}`, `participation-${conversationId}`, ...inheritedSubjects];
  if (session) {
    subjects.push(`assistant-${session.created.assistantId}`);
    if (session.assistant.kind === 'team') subjects.push(`team-${session.assistant.ownerId}`);
  }
  const fresh = await conversationAccessFence(options.store, performance.now(), subjects, deadline);
  await activeChatMember(options, memberId, fresh);
  const current = await conversationParticipation(options, memberId, conversationId, fresh.deadline);
  if (current.joinEventId !== input.joinEventId) throw new ChatConflict('Conversation join changed');
  if (session) await requirePrivateReader(options, memberId, session);
  await fresh();
  return fresh;
}

/** Save a personal choice once and retry only conflicts at the checked stream position. */
export async function stateCommand(options: ChatOptions, memberId: string,
  conversationId: string, value: unknown) {
  const input = chatStateCommandSchema.parse(value);
  const deadline = performance.now() + 10_000;
  const access = await conversationParticipation(options, memberId, conversationId, deadline);
  if (access.joinEventId !== input.joinEventId) throw new ChatConflict('Conversation join changed');
  let session: Awaited<ReturnType<typeof privateSessionCreation>> | undefined;
  if (access.created.mode === 'agent_session' && !('contextKind' in access.created)) {
    session = await privateSessionCreation(options, conversationId, access.creation.event);
    await requirePrivateReader(options, memberId, session);
  }
  if (input.action === 'read') {
    await verifyRead(options, conversationId, input, access.historyPosition, deadline);
  }
  const inheritedSubjects = inheritedChildSubjects(access);
  const event = preferenceEvent(options, memberId, conversationId, input);
  for (let attempt = 0; attempt < 3; attempt++) {
    const facts = await stateFacts(options, memberId, conversationId,
      input.joinEventId, input.id, deadline);
    let previous: StoredEvent | undefined;
    if (facts.previous !== undefined) {
      previous = await options.store.readEvent(facts.previous, deadline);
      verifyRetry(previous, event);
    }
    if (!previous && input.action === 'archive' &&
        input.expectedArchivePosition !== facts.archive.position &&
        input.archived !== facts.archive.archived) {
      throw new ChatConflict('Archive choice changed');
    }
    const fresh = await preferenceWriteAccess(options, memberId, conversationId, input,
      session, inheritedSubjects, deadline);
    if (previous) return { status: 'appended' as const, sequence: previous.sequence };
    const command = { event, expectedSequence: facts.sequence, historyChecked: true as const,
      deadline: fresh.deadline };
    const result = await options.store.append(command);
    if (result.status === 'conflict') continue;
    if (result.status === 'appended') {
      const saved = await options.store.readEvent(result.sequence, deadline);
      verifyRetry(saved, event);
    }
    return result;
  }
  throw new ChatConflict('Preference changed; retry the original command');
}

/** Return progress only for a saved choice belonging to this member and join. */
export async function stateChange(options: ChatOptions, memberId: string,
  conversationId: string, commandId: string, joinEventId: string) {
  const deadline = performance.now() + 10_000;
  const facts = await stateFacts(options, memberId, conversationId, joinEventId, commandId, deadline);
  if (facts.previous === undefined) return undefined;
  const saved = await options.store.readEvent(facts.previous, deadline);
  const event = saved.event;
  const data = preferenceData.parse(event.data);
  if (event.id !== preferenceId(options.silo, memberId, commandId) ||
      event.silo !== options.silo || event.subject !== conversationPreferenceSubject(memberId) ||
      event.commandId !== commandId || event.principal?.kind !== 'human' ||
      event.principal.id !== memberId || data.memberId !== memberId ||
      data.conversationId !== conversationId || data.joinEventId !== joinEventId)
    return undefined;
  const checkpoint = await options.db.query<{ sequence: string }>(
    "SELECT sequence FROM projection_checkpoints WHERE name='conversations'");
  let content = 'applying';
  if (Number(checkpoint.rows[0]?.sequence) >= saved.sequence) content = 'current';
  return { status: 'appended' as const, conversationId, commandId, type: event.type,
    sequence: saved.sequence, projection: { content, iam: 'current' } };
}
