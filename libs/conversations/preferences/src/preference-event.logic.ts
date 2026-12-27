/** @file Build a preference event and check that a retry asks for the same thing. */
import { isDeepStrictEqual } from 'node:util';

import type { z } from 'zod';

import { ChatConflict } from '@opencrane/conversations-writes';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { conversationPreferenceSubject } from '@opencrane/events-conversations/identity';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { sha256HexOfJson as preferenceHash } from '@opencrane/events-digest';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { DirectAction } from '@opencrane/protocol-conversations-list/preferences';

import type { PreferenceCommand, PreferenceJoin } from './state.types.ts';
import type { preferenceData } from './preference.validators.ts';

/** Bind an archive or read command to the member, the join and the full request. */
export function preferenceEvent(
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
export function preferenceId(silo: string, memberId: string, commandId: string)
{
  const identity = [silo, memberId, commandId];
  return preferenceHash(identity);
}

/** Refuse a reused command ID when the saved choice differs from this request. */
export function verifyRetry(saved: StoredEvent, expected: EventEnvelope)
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
