# People and access

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [People and access](../README.md) › Main

**Managing membership of an organisation**

Invite a colleague → **Check membership and access** → Work, change role or leave

## What this is

People join an organisation, change roles, leave and sometimes return. This package decides
who belongs at each moment and what they may do. Someone who rejoins starts with a fresh
member ID, so access from their ended membership stays closed.

## Where it fits

Server, Models and Conversations ask People which member is acting and what access they
have. The Ops worker uses its checks to confirm ownership changes and finish departures.

```mermaid
flowchart LR
  server["apps/server<br/>membership requests"] -.-> people["libs/people/main<br/>membership rules"]
  workers["apps/ops<br/>departure jobs"] -.-> people
  models["libs/models and libs/conversations<br/>spending and chat"] -.-> people
  people -.-> store["libs/event-store<br/>saved membership changes"]
  people -.-> tables["libs/projections<br/>member and audit tables"]
  people -.-> protocol["libs/protocol<br/>membership requests"]
  people -.-> authz["libs/authz<br/>permission checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Has access changed since the review?"} -->|Yes| yesPath["Review it again"]
  decision -->|No| noPath["Continue the removal checks"]
```

- Conflicting account matches cannot identify an active member.
- Renewing an invitation stops the old link, and joining requires a matching verified
  address and an inviter who still has permission.
- The last active owner must wait for another owner before stepping down.
- If access changes after a removal review, the administrator must review it again.
- A saved removal ends access immediately while cleanup continues, and a retry after a lost
  reply recovers the saved result.

<details>
<summary>Technical details</summary>

This package owns the membership and access checks in the [People domain](../README.md).
The [server](../../../apps/server/README.md) checks the browser session and asks
People which membership belongs to the account. People checks saved events
because changes can take time to appear in the member table.

The [Ops worker](../../../apps/ops/src/worker.ts) runs the ownership checks
registered with [Handlers](../../handlers/README.md). [Models](../../models/README.md)
uses People to check access before spending. Models and
[Conversations](../../conversations/main/README.md) both ask People who joined
when a chat began. Before admitting delegated work, Models asks People
whether the requester still belongs to the shared side chat. These checks
run inside each caller.

[Agents](../../agents/personal/README.md) and
[Computers](../../computers/lifecycle/README.md) use the same personal
assistant ID for a member. People supplies that ID even before a computer
exists. Callers still check the saved assignment and membership.

[Event Store](../../event-store/README.md) reads and saves events in
NATS JetStream. [Authz](../../authz/README.md) checks
permissions in OpenFGA. People uses the caller's PostgreSQL connection for
member counts and access reviews. [Projections](../../projections/README.md)
supplies the index of changes for each review.
[Protocol](../../protocol/people/removal/README.md) checks the removal request before
People verifies the administrator’s permission and the reviewed revision.
[Group contracts](../../protocol/people/groups/README.md) check the complete
command before People checks the actor and the saved group history.

</details>

## What it is responsible for

- Check and save requests to appoint an owner or step down.
- Check whether the member can spend from a paying group. [Desktop control](../../computers/control/main/README.md)
  also uses this check when a group grants access.
- Identify the people listed in a saved chat creation event.
- Check whether a person still has access through the original chat or a direct invitation.
- Require the saved role and current permission for a member operation.
- Review grants, group access and retained history before a member leaves.
- Save a role change or removal and recover the same result after a lost reply.
- Report directory totals only when the records for each count are current.
- Check a group change before saving it and recognise a repeated command.
- Check whether a signed-in account has one active membership.
- Derive the same personal assistant ID for each use of a member's saved ID.
- Share the chat ID check and the error type for refused member requests.
- Save invitations, renew them and check the verified account before a person joins.
- Choose a fresh member ID after someone leaves.
- Record refused invitations and joins without copying private request details.
- Show whether the read tables and permission service have each applied a change.

## Processes it handles

1. **Someone signs in.** People looks up possible matches, includes recent changes
   and checks the saved history for each candidate. Conflicting matches cannot
   identify an active member.
2. **An administrator renews an invitation.** The original link stops working.
   When the colleague follows the new link, People checks their verified address
   and that the administrator can still invite them.
3. **An admin checks a change.** People checks the receipts for that change.
   A later role change cannot stand in for an earlier one. The server checks
   whether the caller still has access before sending the result.
4. **An owner wants to step down.** People checks the other owners against
   their current membership. The last active owner must wait until someone
   else has become an owner.
5. **An administrator removes someone.** If the person's access has changed
   since the review, the administrator must review it again. After a saved
   removal, access ends even while [Ops](../../../apps/ops/src/departure-cleanup.ts)
   is still clearing permissions and computer access. During
   [cleanup](src/membership/departure/README.md), People checks the saved removal
   and identifies the grants to revoke. If a reply is lost, the next attempt
   recognises the saved change.

## How to run or test it

Run from the repository root. The [removal tests](../../../apps/server/test/people/members/member-removal.test.ts)
use [local NATS, PostgreSQL and OpenFGA](README.robot.md#checks).

```sh
nice -n 10 npm run typecheck -w @opencrane/people
nice -n 10 npx vitest run apps/server/test/identity/email-admission.test.ts
nice -n 10 npx vitest run apps/server/test/people/members/member-removal.test.ts
```

Find the event stream that records who owns the installation called `acme`.

```ts
import { ownershipSubject } from '@opencrane/people/ownership/state';

const subject = ownershipSubject('acme');
```

## Where to read more

- [Source guide](src/README.md) lists the public operations.
- [Membership contracts](README.robot.md) describe the limits and failure cases.
- [Member API](../../../docs/api/members.md) explains what callers receive.
