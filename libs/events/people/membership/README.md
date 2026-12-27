# Membership records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [People events](../README.md) › Membership records

**Managing an organisation's members**

A member's role changes → **Check the saved change** → Rebuild the member list

## What this is

When someone is invited to an organisation, a member ID is reserved before they join. Later
changes to their role or teams must remain clear to anyone rebuilding the history. This
package checks those saved changes, including both the old and new role.

## Where it fits

These [People events](../README.md) belong to the [Record domain](../../../../docs/architecture/areas.md#record).
[People](../../../people/main/README.md) uses the checks when handling membership
requests. The [event registry](../../main/src/registry.ts) uses them during
replay. They run in memory, without a database or a network connection.

```mermaid
flowchart LR
  people["People<br/>membership requests"] -.-> records["Membership<br/>check saved changes"]
  registry["Events<br/>registry and replay"] -.-> records
  views["Projections<br/>rebuild member lists"] -.-> records
  records -.-> ownership["Ownership<br/>confirmed owners"]
  records -.-> definitions["Definitions<br/>event names and examples"]
  records -.-> fields["Event fields<br/>names, IDs and reasons"]
  records -.-> zod["Zod<br/>check records"]
```

### Business logic

- Separate code in People checks whether the person responding may use the invitation.
- A role change records the old and new role, so access checks can tell when a role was
  granted or lost.

## What it is responsible for

- Check the organisation name and the identity of the first owner when a silo is created.
- Check an invitation, its acceptance, a role change or a removal.
- Distinguish adding a member to a team from removing one.
- Keep records from before identity checks and expiry dates readable.
- Record a refusal without an email address or the original command.
- List completed actions after a member leaves the organisation.

## Processes it handles

**Invite a member.** A member sends an invitation. The record links the invitation
to the reserved member ID. The [acceptance code](../../../people/main/src/membership/invitations/join.ts)
checks whether the person who responds may use it.

**Rebuild a member list.** A worker reads saved role changes in order.
The [member projection](../../../projections/people/members/src/members.ts) checks the
record before updating the list. [Role history](src/records.ts) also tells
access checks which changes grant a role and when a member lost it.
An invitation alone changes no permissions.

## How to run or test it

From the repository root, run `nice -n 10 npx vitest run libs/events/people/membership/test`.
Run `nice -n 10 npm run check:events` to compare the registry with the event catalogue.

For example, check which team a member left.

```ts
import { teamMemberRemovedDataSchema } from '@opencrane/events-people-membership';

const saved = { teamId: 'support', memberId: 'sam', removedBy: 'alex' };
const removal = teamMemberRemovedDataSchema.parse(saved);
```

## Where to read more

See the [stored formats](README.robot.md), the [checks](src/README.md)
and the [event catalogue](../../../../docs/architecture/events.md).
