/** @file Describe the store, invitation reader and receipt checks supplied by People tests. */

import type { memberAuthorisation } from '@opencrane/authz/members';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { InvitationEmailOptions } from '@opencrane/people-invitations/access';

/** Supply the claim history and the signed-in account for the first invitation. */
export interface InvitationFixtureOptions {
  /** Read the owner and invitation streams saved by this scenario. */
  store: EventStore;
  /** Resolve the signed-in account using the same lookup as the invitation route. */
  memberId: InvitationEmailOptions['feed']['memberId'];
}

/** Identify the one admitted member whose permission receipt can be read only once. */
export interface ReceiptReadOptions {
  /** Intercept both forms of the receipt check on this service. */
  authorisation: ReturnType<typeof memberAuthorisation>;
  /** Count only reads of the specified admission event. */
  eventId: string;
}
