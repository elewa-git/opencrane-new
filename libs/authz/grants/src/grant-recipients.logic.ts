/** @file Work out whose grants can change access for one request. */
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import type { EventEnvelope, EventFields } from '@opencrane/events-envelope/types';
import { legacyIdentifierTextSchema } from '@opencrane/events-grants/legacy-identifier';
import { data } from '@opencrane/events-envelope/fields';

import type { DecisionGrantRow } from './models/decision-grant-row.model.ts';

/** Find the teams that can change access for this request. */
export function authorityTeams(rows: DecisionGrantRow[], silo: string)
{
  const teams = new Set<string>();
  const grantedTeams = new Set<string>();
  for (const { event } of rows) {
    if (event.silo !== silo)
      continue;
    const fields = data(event);
    if (event.type === AssistantEventType.Created && fields['kind'] === AssistantKind.Team) {
      const ownerId = legacyIdentifierTextSchema.parse(fields['ownerId']);
      teams.add(`team-${ownerId}`);
    }
    const team = fields['granteeKind'] === GranteeKind.Team;
    if (event.type === GrantEventType.Given && team) {
      const teamId = legacyIdentifierTextSchema.parse(fields['granteeId']);
      grantedTeams.add(teamId);
    }
    // A revocation saved before recipient kinds were recorded also removes the team grant.
    if (event.type === GrantEventType.Revoked && (team || fields['granteeKind'] === undefined)) {
      const teamId = legacyIdentifierTextSchema.parse(fields['granteeId']);
      grantedTeams.delete(teamId);
    }
  }
  for (const team of grantedTeams)
    teams.add(`team-${team}`);
  return teams;
}

/** Include previously granted teams while permission changes may still be pending. */
export function grantReceiptGrantees(rows: DecisionGrantRow[], requester: string, assistant: string,
  forDecision: boolean, teamGrantees?: ReadonlySet<string>)
{
  if (!forDecision)
    return undefined;
  const grantees = new Set([`member-${requester}`, `assistant-${assistant}`]);
  if (teamGrantees) {
    for (const subject of teamGrantees)
      grantees.add(subject);
  }
  for (const { event } of rows) {
    const fields = data(event);
    // Keep teams whose grants were revoked too. The permissions service may
    // still allow the old grant until it applies the revocation.
    if (event.type === GrantEventType.Given && fields['granteeKind'] === GranteeKind.Team) {
      const team = legacyIdentifierTextSchema.parse(fields['granteeId']);
      grantees.add(`team-${team}`);
    }
  }
  return grantees;
}

/** Check the grantee against all applicable identity kinds. */
export function matchesGrantKind(fields: EventFields<EventEnvelope['data']>, grantees: Set<string>)
{
  const id = legacyIdentifierTextSchema.parse(fields['granteeId']);
  const kind = fields['granteeKind'];
  if (typeof kind === 'string') {
    return grantees.has(`${kind}-${id}`);
  }
  if (kind !== undefined)
    return false;
  for (const recipient of Object.values(GranteeKind)) {
    if (grantees.has(`${recipient}-${id}`))
      return true;
  }
  return false;
}
