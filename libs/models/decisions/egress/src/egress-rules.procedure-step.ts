/**
 * @file
 * Check the people and destination behind one web connection.
 *
 * Each check reads saved history. Membership checks also need the matching receipt from the
 * permission service. A refusal is kept apart from an outage, because only a refusal means that
 * access was taken away.
 */
import { z } from 'zod';

import { MembershipStream, changesTeamMembership } from '@opencrane/events-people-membership';
import type { EgressCapability } from '@opencrane/auth-tokens';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { SessionAssistant } from '@opencrane/events-agents/types';
import { legacyMemberRole, noMembership } from '@opencrane/events-people-membership/records';
import { egressPolicySubject } from '@opencrane/events-egress/domains';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { readEgressDomains } from '@opencrane/isolation-network-egress/domains';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { PermissionStatus } from '@opencrane/authz/models/permission-status';
import { AssistantKind } from '@opencrane/events-agents/kinds';

import type { Fresh, Read } from './models/egress-check.model.ts';

const teamMember = z.object({ memberId: z.string() });

/** Show that access was taken away. An open connection then closes as revoked, not as an outage. */
export class Revoked extends Error
{}

/** Show that the organisation's website rules changed or do not allow this address. */
export class MissingRule extends Revoked
{}

/** Distinguish a missing permission receipt from an unavailable permission service. */
export async function requireApplied(auth: ReturnType<typeof memberAuthorisation>, eventId: string)
{
  const result = await auth.checkApplied(eventId);
  // Record a service outage separately from a confirmed missing receipt.
  if (result.status === PermissionStatus.Unavailable) {
    throw result.error;
  }
  if (!result.allowed) {
    throw new Revoked('Egress refused');
  }
}

/** Check the requester's access to the team named by the turn. */
export async function checkTeam(binding: Binding, requester: string, assistant: SessionAssistant,
  fresh: Fresh, read: Read)
{
  if (assistant.kind !== AssistantKind.Team)
    return;
  const subject = `${MembershipStream.Team}-${assistant.ownerId}`;
  fresh.include(subject);
  const team = await read(subject, fresh.deadline);
  const auth = memberAuthorisation(binding);
  for (const change of team)
  {
    const membershipChange = changesTeamMembership(change.event.type);
    // Ignore other members' membership receipts. Keep all team-wide authority checks.
    if (membershipChange && readEventFields(change.event, teamMember).data?.memberId !== requester)
      continue;
    await requireApplied(auth, change.event.id);
  }
}

/** Confirm the requester still belongs to the organisation. */
export async function checkMember(actor: BudgetActor, binding: Binding, claims: EgressCapability,
  fresh: Fresh, read: Read)
{
  const auth = memberAuthorisation(binding);
  const members = await read(`${MembershipStream.Member}-${claims.requester}`, fresh.deadline);
  let member = false;
  for (const row of members) {
    const role = legacyMemberRole(row.event);
    if (role !== undefined) {
      member = role !== noMembership;
      await requireApplied(auth, row.event.id);
    }
  }
  if (!member)
    throw new Revoked('Egress refused');
}

/** Check the destination against the organisation's current rules. */
export async function checkRules(actor: BudgetActor, claims: EgressCapability, fresh: Fresh)
{
  fresh.include(egressPolicySubject(actor.silo));
  const policy = await readEgressDomains(actor.store, actor.silo, fresh.deadline);
  if (policy.sequence !== claims.siloPosition) {
    throw new MissingRule('domain_setting_changed');
  }
  if (policy.domains.length > 0 && !policy.domains.includes(claims.host)) {
    throw new MissingRule('domain_not_allowed');
  }
}
