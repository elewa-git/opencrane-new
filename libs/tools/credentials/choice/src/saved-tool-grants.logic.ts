/** @file Work out from saved events whether a member was granted a tool server. */
import { TeamMembershipEvent } from '@opencrane/events-people-membership';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { data } from '@opencrane/events-envelope/fields';
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';

/** Check the latest membership and retain this member’s records for permission checks. */
export function savedTeamMembership(rows: StoredEvent[], userId: string)
{
  let member = false;
  const receipts: StoredEvent[] = [];
  for (const row of rows) {
    if (data(row.event)['memberId'] !== userId) {
      continue;
    }
    receipts.push(row);
    if (row.event.type === TeamMembershipEvent.Added) {
      member = true;
    } else if (row.event.type === TeamMembershipEvent.Removed) {
      member = false;
    }
  }
  return { member, receipts };
}

/** Apply the latest matching grant or revocation, including older untyped revocations. */
export function savedGrant(
  rows: StoredEvent[],
  serverId: string,
  kind: typeof GranteeKind.Member | typeof GranteeKind.Team,
  granteeId: string,
)
{
  let allowed = false;
  for (const row of rows) {
    const fields = data(row.event);
    if (fields['resourceType'] !== AssistantGrantResource.ToolServer || fields['resourceId'] !== serverId ||
        fields['granteeId'] !== granteeId) {
      continue;
    }
    const untypedRevoke = row.event.type === GrantEventType.Revoked &&
      fields['granteeKind'] === undefined;
    if (fields['granteeKind'] !== kind && !untypedRevoke) {
      continue;
    }
    if (row.event.type === GrantEventType.Given) {
      allowed = true;
    } else if (row.event.type === GrantEventType.Revoked) {
      allowed = false;
    }
  }
  return allowed;
}
