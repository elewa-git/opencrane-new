import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import { memberAuthorisation } from '@opencrane/authz/members';
import { siloOwnerBootstrappedDataSchema } from '@opencrane/events-people-membership';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { currentMembership } from '@opencrane/people-ownership/state';
import type { Query } from '@opencrane/projections/db';
import type { GroupOptions } from '@opencrane/people-groups/options';

const bootstrapOwner = siloOwnerBootstrappedDataSchema.shape.memberId.value;
const claimWindowMs = 30_000;
const waitLimitMs = 5_000;
const pollIntervalMs = 100;

/** Supply the inviter lookup even when the route needs no projection or test clock. */
export type InvitationEmailOptions = Omit<GroupOptions, 'db'> & {
  db?: Query;
  now?: () => Date;
};

export interface InvitationAccount {
  issuer: string;
  sub: string;
}

type ClaimDependency = 'members_projection' | 'ownership_worker' | 'openfga';
type InvitationAccessOptions = Omit<GroupOptions, 'db'>;

export class InvitationAccessUnavailable extends Error {
  readonly dependency: ClaimDependency;

  /** Identify the service that prevented confirmation of the first owner. */
  constructor(dependency: ClaimDependency, message: string, options?: ErrorOptions) {
    super(message, options);
    this.dependency = dependency;
  }
}

/** Allow a recent first owner to invite a colleague while permissions catch up. */
export async function invitationActor(options: InvitationAccessOptions,
  account: InvitationAccount, time: Date, log: FastifyBaseLogger) {
  const deadline = performance.now() + waitLimitMs;
  let waitingFor: ClaimDependency | undefined;
  while (true) {
    const actor = await options.feed.memberId(options.silo, account.issuer, account.sub);
    if (actor && actor !== bootstrapOwner) {
      return actor;
    }
    const dependency = await claimStillApplying(options, account, actor, time, deadline);
    if (!dependency) {
      return actor;
    }
    if (waitingFor !== dependency) {
      log.warn({ dependency }, 'First-owner invitation access is still being applied');
      waitingFor = dependency;
    }
    const remainingMs = deadline - performance.now();
    if (remainingMs <= pollIntervalMs) {
      throw new InvitationAccessUnavailable(dependency, 'First-owner invitation access wait expired');
    }
    await delay(pollIntervalMs);
  }
}

/** Select events for the original owner’s membership. */
function isOwnerFact(row: StoredEvent) {
  return row.event.subject === `member-${bootstrapOwner}`;
}

/** Limit waiting to the same signed-in account and the recent claim window. */
function isRecentClaim(row: StoredEvent | undefined, account: InvitationAccount, time: Date) {
  if (row?.event.type !== 'silo.owner_bootstrapped') {
    return false;
  }
  const ageMs = time.getTime() - Date.parse(row.event.time);
  if (ageMs < 0 || ageMs >= claimWindowMs) {
    return false;
  }
  const { identity } = siloOwnerBootstrappedDataSchema.parse(row.event.data);
  return identity.issuer === account.issuer && identity.sub === account.sub;
}

/** Distinguish a pending account lookup, ownership update or permission receipt. */
async function claimStillApplying(options: InvitationAccessOptions, account: InvitationAccount,
  actor: string | undefined, time: Date, deadline: number): Promise<ClaimDependency | undefined> {
  const membership = await currentMembership(
    options.store, options.silo, bootstrapOwner, undefined, deadline);
  const claim = membership.facts.findLast(isOwnerFact);
  // Wait only for the account that made the live first-owner claim.
  if (!claim || membership.role !== 'owner' || !isRecentClaim(claim, account, time)) {
    return undefined;
  }
  if (!actor) {
    return 'members_projection';
  }
  const seed = membership.ownership[0];
  if (!seed) {
    return 'ownership_worker';
  }
  const auth = memberAuthorisation(options.binding);
  for (const row of [claim, seed]) {
    const receipt = await auth.checkApplied(row.event.id);
    if (receipt.status === 'unavailable') {
      const cause = { cause: receipt.error };
      throw new InvitationAccessUnavailable('openfga', 'OpenFGA receipt check unavailable', cause);
    }
    if (!receipt.allowed) {
      return 'openfga';
    }
  }
  // Keep the usual role and permission checks before the invitation is saved.
  return undefined;
}
