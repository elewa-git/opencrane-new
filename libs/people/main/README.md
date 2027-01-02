# People and access

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [People and access](../README.md) › Main

**Changing roles and ending membership**

Administrator requests a change → **Check the role change or removal** → Save it and finish any cleanup

## What this is

People join an organisation, change roles, leave and sometimes return. This package handles
role changes and removals. Someone who rejoins starts with a fresh member ID, so access from
their ended membership stays closed.

## Where it fits

The server uses this package to save role changes and removals, and the Ops worker uses it to
finish departures. Agents and Computers use it to find a member's personal assistant ID.

```mermaid
flowchart LR
  server["apps/server<br/>role changes and removals"] -.-> people["libs/people/main<br/>membership rules"]
  workers["apps/ops<br/>departure jobs"] -.-> people
  assistants["libs/agents and libs/computers<br/>personal assistants"] -.-> people
  people -.-> store["libs/event-store<br/>saved membership changes"]
  people -.-> tables["libs/projections<br/>member and audit tables"]
  people -.-> protocol["libs/protocol<br/>removal requests"]
  people -.-> authz["libs/authz<br/>permission checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Has access changed since the review?"} -->|Yes| yesPath["Review it again"]
  decision -->|No| noPath["Continue the removal checks"]
```

- A repeated role change recovers the saved result only when it matches the original request
  from the same person.
- If access changes after a removal review, the administrator must review it again.
- A saved removal ends access immediately while cleanup continues, and a retry after a lost
  reply recovers the saved result.

<details>
<summary>Technical details</summary>

This package owns role changes, removals and departure checks in the [People domain](../README.md).
The [server](../../../apps/server/README.md) checks the browser session and asks
[Invitations](../invitations/README.md) which membership belongs to the account.
Invitations checks saved events because changes can take time to appear in the
member table.

The [Ops worker](../../../apps/ops/src/worker.ts) runs the
[ownership checks](../ownership/README.md) registered with [Handlers](../../handlers/README.md).
[Models](../../models/README.md) uses [Access](../access/README.md) to check access before
spending. [Desktop control](../../computers/control/main/README.md) uses the same check when
a group grants access. Models and [Conversations](../../conversations/main/README.md) both ask
Access who joined when a chat began. Before admitting delegated work, Models asks Access
whether the requester still belongs to the shared side chat. These checks
run inside each caller.

[Agents](../../agents/personal/README.md) and
[Computers](../../computers/lifecycle/README.md) use the same personal
assistant ID for a member. This package supplies that ID even before a computer
exists. Callers still check the saved assignment and membership.

[Event Store](../../event-store/README.md) reads and saves events in
NATS JetStream. [Authz](../../authz/README.md) checks
permissions in OpenFGA. [Inventory](../inventory/README.md) uses the caller's
PostgreSQL connection for member counts and access reviews.
[Projections](../../projections/README.md) supplies the index of changes for each review.
[Protocol](../../protocol/people/removal/README.md) checks the removal request before
People verifies the administrator’s permission and the reviewed revision.
[Group contracts](../../protocol/people/groups/README.md) check the complete
command before [Groups](../groups/README.md) checks the actor and the saved group history.

</details>

## What it is responsible for

- Check changes between member and administrator before saving them.
- Check that an access review is still current before saving a removal.
- Save a role change or removal and recover the same result after a lost reply.
- Check the saved removal and identify the grants to revoke during cleanup.
- Derive the same personal assistant ID for each use of a member's saved ID.
- Share the error type that tells callers whether to stop, wait for access to take effect or
  try again later.

## Processes it handles

1. **Someone signs in.** Invitations looks up possible matches, includes recent changes
   and checks the saved history for each candidate. Conflicting matches cannot
   identify an active member.
2. **An administrator renews an invitation.** The original link stops working.
   When the colleague follows the new link, Invitations checks their verified address
   and that the administrator can still invite them.
3. **An admin checks a change.** Inventory checks the receipts for that change.
   A later role change cannot stand in for an earlier one. The server checks
   whether the caller still has access before sending the result.
4. **An owner wants to step down.** Ownership checks the other owners against
   their current membership. The last active owner must wait until someone
   else has become an owner.
5. **An administrator removes someone.** If the person's access has changed
   since the review, the administrator must review it again. After a saved
   removal, access ends even while [Ops](../../../apps/ops/src/departure-cleanup.ts)
   is still clearing permissions and computer access. During
   [cleanup](src/membership/departure/README.md), People checks the saved removal
   and identifies the grants to revoke. If a reply is lost, the next attempt
   recognises the saved change. The [removal checks](src/membership/removal-review.logic.ts)
   match the actor, review and membership position before returning that receipt.

## How to run or test it

Run from the repository root. The [removal tests](../../../apps/server/test/people/members/member-removal.test.ts)
use [local NATS, PostgreSQL and OpenFGA](README.robot.md#checks).

```sh
nice -n 10 npm run typecheck -w @opencrane/people
nice -n 10 npx vitest run apps/server/test/identity/email-admission.test.ts
nice -n 10 npx vitest run apps/server/test/people/members/member-removal.test.ts
```

Use the [ownership package](../ownership/README.md) to find the event stream that records who
owns the installation called `acme`.

```ts
import { ownershipSubject } from '@opencrane/people-ownership/state';

const subject = ownershipSubject('acme');
```

## Where to read more

- [Source guide](src/README.md) lists the public operations.
- [Membership contracts](README.robot.md) describe the limits and failure cases.
- [Member API](../../../docs/api/members.md) explains what callers receive.
