# People and access

## What this is

Match signed-in accounts to members and check the progress of membership changes.
People can leave and rejoin. A new invitation must never bring back access from
a membership that has ended.

## Where it fits

The [server](../../../apps/server/README.md) checks the browser session and asks
People which membership belongs to the account. People checks saved events
because changes can take time to appear in the member table.

```mermaid
flowchart LR
  server["apps/server<br/>member and audit requests"] -.-> people["libs/people<br/>membership checks"]
  workers["Ops and Models"] -.->|check membership and ownership| people
  people -.-> handlers["libs/handlers<br/>ownership updates"]
  people -.-> events["libs/events<br/>chat ID rules"]
  people -.-> store["libs/event-store<br/>membership and refusal events"]
  people -.-> tables["libs/projections<br/>member and audit tables"]
  people -.-> authz["libs/authz<br/>permission updates"]
```

## What it is responsible for

- Record owner appointments and departures from the role. Check who can confirm them.
- Check whether the member can spend from a paying group.
- Require the saved role and current permission for a member operation.
- Check a group change before saving it and recognise a repeated command.
- Check whether a signed-in account has one active membership.
- Share the chat ID check and the error type for refused member requests.
- Find an existing invitation or choose a fresh member ID after someone leaves.
- Record refused invitations and joins without copying private request details.
- Show whether the read tables and permission service have each applied a change.

## Processes it handles

1. **Someone signs in.** People looks up possible matches, includes recent changes
   and checks the saved history for each candidate. Conflicting matches cannot
   identify an active member.
2. **An invitation or join is refused.** The server can ask People to record why.
   A repeated refusal for the same person and reason can reuse the saved record.
3. **An admin checks a change.** People checks the receipts for that change.
   A later role change cannot stand in for an earlier one. The server checks
   whether the caller still has access before sending the result.
4. **An owner wants to step down.** People checks the other owners against
   their current membership. The last active owner must wait until someone
   else has become an owner.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w @opencrane/people
nice -n 10 npx vitest run apps/server/test/email-admission.test.ts
```

Find the event stream that records who owns the installation called `acme`.

```ts
import { ownershipSubject } from '@opencrane/people';

const subject = ownershipSubject('acme');
```

## Where to read more

- [Source guide](src/README.md) lists the public operations.
- [Membership contracts](README.robot.md) describe the limits and failure cases.
- [Member API](../../../docs/api/members.md) explains what callers receive.
