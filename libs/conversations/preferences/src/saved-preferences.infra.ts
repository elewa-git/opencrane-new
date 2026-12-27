/**
 * @file Find a member's earlier preference commands and current archive choices.
 *
 * The facts are kept in memory and topped up with new events, so a command does not reread the
 * member's whole preference history.
 */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import { parseEventByType } from '@opencrane/events/parse';
import { conversationPreferenceSubject } from '@opencrane/events-conversations/identity';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

import type { ArchiveChoice, PreferenceJoin, PreferenceSummary } from './state.types.ts';
import { preferenceData, text } from './preference.validators.ts';

const commandBytes = 256;

const archiveBytes = 512;

const retainedSummaries = 64;

const summaryLimitBytes = 8 * 1024 * 1024;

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
export function stateFacts(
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
