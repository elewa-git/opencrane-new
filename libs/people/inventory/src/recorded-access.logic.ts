/** @file Find the group memberships and grants that still apply from the saved events. */
import { z } from 'zod';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import {
  teamMembershipEventPrefix,
  TeamMembershipEvent, teamCreated, teamCreatedDataSchema,
} from '@opencrane/events-people-membership';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { grantEventPrefix, GrantEventType } from '@opencrane/events-grants/changes';

import type { Grant, GrantFact } from './models/grant-fact.model.ts';

/** Read which team and member a membership change names. */
const membershipFields = z.object({ teamId: z.string(), memberId: z.string() });

/** Retain removals until their permission updates have been confirmed. */
export function groupFacts(rows: StoredEvent[], memberId: string)
{
  const names = new Map<string, string>();
  const memberships = new Map<string, StoredEvent>();
  const removals = new Map<string, StoredEvent>();
  for (const row of rows) {
    if (row.event.type === teamCreated) {
      const group = teamCreatedDataSchema.parse(row.event.data);
      names.set(group.teamId, group.name);
    } else if (row.event.type.startsWith(teamMembershipEventPrefix)) {
      const fields = membershipFields.parse(row.event.data);
      if (fields.memberId !== memberId)
        continue;
      if (row.event.type === TeamMembershipEvent.Added) {
        memberships.set(fields.teamId, row);
        removals.delete(fields.teamId);
      } else {
        memberships.delete(fields.teamId);
        // Keep the removal so an empty group list still checks its IAM receipt.
        removals.set(fields.teamId, row);
      }
    }
  }
  return { names, memberships, removals };
}

/** Retain the most recent grant or revocation for each resource and recipient. */
export function latestGrants(rows: StoredEvent[])
{
  const grants = new Map<string, GrantFact>();
  for (const row of rows) {
    if (!row.event.type.startsWith(grantEventPrefix))
      continue;
    let fields: Grant | ReturnType<typeof grantRevokedDataSchema.parse>;
    if (row.event.type === GrantEventType.Given)
      fields = grantGivenDataSchema.parse(row.event.data);
    else fields = grantRevokedDataSchema.parse(row.event.data);
    let kinds: Grant['granteeKind'][] = Object.values(GranteeKind);
    if (fields.granteeKind)
      kinds = [fields.granteeKind];
    for (const kind of kinds) {
      const key = JSON.stringify([fields.resourceType, fields.resourceId, kind, fields.granteeId]);
      // Keep removals until their receipts confirm that OpenFGA has applied them.
      const grant = { ...fields, granteeKind: kind };
      const fact = { record: row, grant };
      grants.set(key, fact);
    }
  }
  return grants;
}
