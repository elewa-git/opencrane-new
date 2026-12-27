/** @file Prepare the member’s private onboarding key when Ops handles a saved join. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import {
  memberJoinedDataSchema,
  siloOwnerBootstrappedDataSchema,
} from '@opencrane/events-people-membership';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers/registration';
import { currentMembership } from '@opencrane/people/ownership/state';
import type { conversationKeys } from '@opencrane/projections/keys';

const membershipData = memberJoinedDataSchema.or(siloOwnerBootstrappedDataSchema);
/** Prepare a private conversation key for each current member when the worker is enabled. */
export function personalKeyHandler(store: Pick<EventStore, 'readStream'>,
  keys: ReturnType<typeof conversationKeys>) {
  /** Refuse a mismatched event and skip a past join when the member has since left. */
  async function preparePersonalKey(event: EventEnvelope): Promise<void> {
    if (!parseEventByType(event).success) {
      throw new Error('Invalid membership event');
    }
    const fields = membershipData.parse(event.data);
    if (event.subject !== `member-${fields.memberId}`) {
      throw new Error('Invalid member subject');
    }
    // Check current membership before handling an old join. Never restore access or an assistant.
    const membership = await currentMembership(store, event.silo, fields.memberId,
      undefined, performance.now() + 10_000);
    if (!membership.role) {
      return;
    }
    keys.provision(event.silo, `personal:${fields.memberId}`);
  }
  return registerHandler('prepare-personal-key', preparePersonalKey);
}
