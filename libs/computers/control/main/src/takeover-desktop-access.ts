import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { grantStream } from '@opencrane/authz/members';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  payingGroupAuthority, PayingGroupRefused, AuthorityApplying,
} from '@opencrane/people/paying-group';
import { ChatRefused } from '@opencrane/conversations/access';
import { hasSavedGroupMember } from '@opencrane/conversations/groups';
import type { ViewAccessOptions } from '@opencrane/computers-viewing/options';
import { ViewCheckUnavailable } from '@opencrane/computers-viewing/access';

// Refuse a removed member even if the permissions service still has its old record.
const activeSiloMembershipRequiredMessage = 'Active silo membership required';
type Grant = ReturnType<typeof grantGivenDataSchema.parse>;
type Grants = Map<Grant['granteeKind'], Map<string, string>>;

/** Start with no permission until the first saved grant. */
function emptyGrants(): Grants {
  return new Map<Grant['granteeKind'], Map<string, string>>();
}

/** Count active grants against the summary cache limit. */
function desktopGrantSize(grants: Grants) {
  let count = 0;
  for (const identities of grants.values()) {
    count += identities.size;
  }
  return count;
}

/** Keep each current grant until a matching revocation arrives. */
function addDesktopGrant(grants: Grants, row: StoredEvent) {
  const { event } = row;
  if (event.type === 'grant.given') {
    const data = grantGivenDataSchema.parse(event.data);
    requireGrantSubject(event.subject, data);
    let identities = grants.get(data.granteeKind);
    if (!identities) {
      identities = new Map<string, string>();
      grants.set(data.granteeKind, identities);
    }
    identities.set(data.granteeId, event.id);
  } else if (event.type === 'grant.revoked') {
    const data = grantRevokedDataSchema.parse(event.data);
    requireGrantSubject(event.subject, data);
    if (data.granteeKind) {
      grants.get(data.granteeKind)?.delete(data.granteeId);
      return;
    }
    // Old revocations did not name an identity kind. Revoke it in every kind.
    for (const identities of grants.values()) {
      identities.delete(data.granteeId);
    }
  }
}

/** Reject a grant saved against the wrong desktop. */
function requireGrantSubject(subject: string, data: Pick<Grant, 'resourceType' | 'resourceId'>) {
  if (data.resourceType !== 'shared_desktop' || subject !== grantStream(data.resourceType,
    data.resourceId)) {
    throw new ChatRefused('Desktop grant refused');
  }
}

// Keep only current grants. Limit how many grants all cached computers can hold.
const desktopGrantSummary: SummaryKind<Grants> = {
  name: 'desktop-grants', keep: 64, empty: emptyGrants, add: addDesktopGrant,
  budget: { limit: 8192, size: desktopGrantSize },
};

/** Find grants that could allow this member to control the desktop. */
function desktopGrants(store: EventStore, silo: string, resource: string, memberId: string,
  deadline = Infinity) {
  /** Include group grants so current membership can be checked separately. */
  function relevantGrants(grants: Grants) {
    const direct = grants.get('member')?.get(memberId);
    const teams = new Map(grants.get('team'));
    return { direct, teams };
  }
  return readStreamSummary(store, silo, resource, desktopGrantSummary, deadline, relevantGrants);
}

/** Distinguish a membership refusal from a delayed permissions update. */
async function confirmTeamAuthority(options: ViewAccessOptions, memberId: string,
  groupId: string) {
  try {
    return await payingGroupAuthority(
      options.store, options.silo, memberId, groupId, options.binding, options.deadline);
  } catch (error) {
    if (!(error instanceof PayingGroupRefused) && !(error instanceof AuthorityApplying)) {
      throw error;
    }
    if (error.message === activeSiloMembershipRequiredMessage) {
      throw error;
    }
    // Retry while the access system applies a team change or the store is slow.
    // Check events on each attempt so a real removal still denies access.
    const errorOptions = { cause: error };
    throw new ViewCheckUnavailable('authorisation', errorOptions);
  }
}

/** Require a direct grant or a grant through a current group. */
export async function controlDesktopAccess(options: ViewAccessOptions, memberId: string,
  conversationId: string, computerId: string) {
  const { store, silo } = options;
  const resource = grantStream('shared_desktop', computerId);
  const subjects = [`member-${memberId}`, `participation-${conversationId}`, resource];
  const fresh = await authorityFence(store, performance.now(), subjects, options.deadline);
  const { direct, teams } = await desktopGrants(store, silo, resource, memberId, options.deadline);
  if (direct) {
    return { receipts: [direct], fresh };
  }
  const groupFences: (() => Promise<void>)[] = [];
  const receipts: string[] = [];
  let unconfirmedTeam: ViewCheckUnavailable | undefined;
  for (const [groupId, eventId] of teams) {
    // Check saved membership even if OpenFGA still has the old record.
    if (!await hasSavedGroupMember(options, groupId, memberId, options.deadline)) {
      continue;
    }
    try {
      const groupFence = await confirmTeamAuthority(options, memberId, groupId);
      groupFences.push(groupFence);
      receipts.push(eventId);
    } catch (error) {
      if (!(error instanceof ViewCheckUnavailable)) {
        throw error;
      }
      // Keep checking other teams. One current team can grant control on its own.
      unconfirmedTeam = error;
    }
  }
  if (!receipts.length) {
    if (unconfirmedTeam) {
      throw unconfirmedTeam;
    }
    throw new ChatRefused('Desktop access required');
  }
  /** Check the grant and group positions again before allowing control. */
  async function checkFresh() {
    await fresh();
    for (const groupFence of groupFences) {
      await groupFence();
    }
  }
  return { receipts, fresh: checkFresh };
}
