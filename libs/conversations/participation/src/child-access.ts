/**
 * @file Tie access to a side conversation to the parent chat it came from.
 *
 * People who joined through the parent lose access when they leave it. Someone invited directly
 * keeps their own access.
 */
import { parseEventByType } from '@opencrane/events/parse';
import { z } from 'zod';

import { legacyParticipation } from './legacy-participation.infra.ts';
import { participation } from './participation.ts';
import { chatMembership } from './chat-membership.infra.ts';
import { ParticipationRefused } from './participation-refusals.logic.ts';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';

const explicitJoin = z.object({
  contextKind: z.literal('shared_child'), joinKind: z.literal('explicit_child'),
});

type Options = { store: EventStore; db: Query; silo: string };
type Participation = Awaited<ReturnType<typeof participation>>;

/** Identify the parent and creator checks needed for an inherited child session. */
export function inheritedChildSubjects(access: Participation) {
  const created = access.created;
  if (!('contextKind' in created)) return [];
  if (access.joinEventId !== access.creation.event.id) {
    const parsed = parseEventByType(access.join.event);
    if (!parsed.success || access.join.event.type !== 'participant.added' ||
        !explicitJoin.safeParse(parsed.event.data).success) {
      throw new ParticipationRefused('Conversation refused');
    }
    return [];
  }
  return [`participation-${created.origin.parentConversationId}`, `member-${created.createdBy}`];
}

// Keep inherited access tied to the original joins. Rejoining cannot restore them.
/** Check the original parent joins of both the reader and the creator. */
export async function requireInheritedChildAccess(options: Options,
  access: Participation, readerId: string, deadline: number) {
  const subjects = inheritedChildSubjects(access);
  const created = access.created;
  if (!subjects.length || !('contextKind' in created)) return;
  if (!await chatMembership(options.store, options.silo, created.createdBy, deadline)) {
    throw new ParticipationRefused('Conversation refused');
  }
  const parentId = created.origin.parentConversationId;
  const legacy = await legacyParticipation(options.store, options.db, options.silo,
    parentId, deadline);
  const memberIds = new Set([readerId, created.createdBy]);
  const initialJoins = created.initialJoins;
  for (const memberId of memberIds) {
    /** Find the parent join recorded for this participant when the child was created. */
    function isRecorded(join: (typeof initialJoins)[number]) {
      return join.participantId === memberId;
    }
    const recorded = initialJoins.find(isRecorded);
    const parent = await participation(options.store, options.silo, parentId,
      memberId, legacy, deadline);
    if (!recorded || parent.joinEventId !== recorded.parentJoinEventId ||
        parent.joinPosition !== recorded.parentJoinPosition) {
      throw new ParticipationRefused('Conversation refused');
    }
  }
}
