/** @file Prepare the member’s private onboarding key when Ops handles a saved join. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import {
  memberJoinedDataSchema,
  siloOwnerBootstrappedDataSchema,
} from '@opencrane/events-people-membership';
import { HandlerQueue } from '@opencrane/events/handlers';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers/registration';
import { currentMembership } from '@opencrane/people/ownership/state';
import { onboardingKeyIdentity, type conversationKeys } from '@opencrane/projections-conversations-key-custody';

/** Limit the membership lookup after a delayed delivery or a replay. */
const membershipDeadlineMs = 10_000;

/** Read the member identifier from a join or the creation of the installation’s first owner. */
const membershipData = memberJoinedDataSchema.or(siloOwnerBootstrappedDataSchema);

/** Prepare the same key that the survey and welcome steps use for this member. */
export function personalKeyHandler(store: Pick<EventStore, 'readStream'>,
  keys: ReturnType<typeof conversationKeys>)
{
  /** Refuse a mismatched event and skip a past join when the member has since left. */
  async function preparePersonalKey(event: EventEnvelope): Promise<void>
  {
    const parsed = parseEventByType(event);
    if (!parsed.success) {
      throw new Error('Invalid membership event');
    }
    const fields = membershipData.parse(event.data);
    if (event.subject !== `member-${fields.memberId}`) {
      throw new Error('Invalid member subject');
    }
    // Check current membership before handling an old join. Never restore access or an assistant.
    const deadline = performance.now() + membershipDeadlineMs;
    const membership = await currentMembership(store, event.silo, fields.memberId,
      undefined, deadline);
    if (!membership.role) {
      return;
    }
    const key = onboardingKeyIdentity(fields.memberId);
    keys.provision(event.silo, key);
  }
  return registerHandler(HandlerQueue.PreparePersonalKey, preparePersonalKey);
}
