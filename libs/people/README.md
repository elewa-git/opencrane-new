# People and access

[OpenCrane](../../README.md) › [Libraries](../README.md) › People and access

**Joining, working in and leaving an organisation**

Person signs in → **Match the account to a membership** → Check what they can access

## What this is

Someone who leaves an organisation and later rejoins needs a new membership, so that earlier
permissions cannot follow them back in. After a person signs in, People works out which
current membership belongs to their account. It also handles invitations, roles, groups and
changes of ownership.

## Where it fits

The server passes in a verified account and gets back the matching active membership, while
Models asks who can pay for a request and whether a member still has access to a shared side
chat.

```mermaid
flowchart LR
  server["apps/server<br/>sign-in and invitations"] -.-> people["libs/people<br/>memberships and roles"]
  models["libs/models<br/>spending and shared chat checks"] -.-> people
  people -.-> tables["libs/projections<br/>member lookups"]
  people -.-> store["libs/event-store<br/>memberships and chat joins"]
  people -.-> access["libs/authz<br/>permission checks"]
  store -->|reads membership changes| log["NATS JetStream<br/>event history"]
  access -->|checks current access| fga["OpenFGA<br/>resource permissions"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is one active membership confirmed?"} -->|Yes| yesPath["Recognise the member"]
  decision -->|No| noPath["Refuse access as a member"]
```

- After sign-in, a person is recognised as a member only when the saved changes agree on one
  active membership.
- A removed person is refused under the old membership, even if the member table still lists
  them as active.
- An account is identified by both its identifier and the sign-in service that issued it,
  because two services can issue the same identifier.
- Another active owner must be able to take responsibility when an owner steps down.
- Permission changes can take longer to arrive, so administrators can see which parts of a
  particular change have taken effect.

<details>
<summary>Technical details</summary>

[People and access](../../docs/architecture/areas.md#people-and-access) connects
sign-in to decisions about the organisation. The [server](../../apps/server/src/members/routes.ts)
passes in a verified account. [Invitations](invitations/README.md) matches it to
saved membership changes and handles joining. [Access](access/README.md) checks
roles, group spending and chat participation.

The [main package](main/README.md) saves role changes and removals.
[Inventory](inventory/README.md) reviews access before someone leaves and checks
whether a change has taken effect. [Groups](groups/README.md) checks and saves
group changes, while [Ownership](ownership/README.md) handles owner appointments
and stepping down. These libraries run inside the caller.

[Models](../models/README.md) checks who can pay for a request. When reviewing
a request to delegate work in a shared side chat, it also asks Access whether
the member still has access.

The member table in PostgreSQL helps find likely matches. The saved events
in NATS JetStream settle whether a membership is still active. A permission
change may take longer to reach OpenFGA, the service that checks access.

</details>

## What it is responsible for

- Match a sign-in to one current membership.
- Invite a colleague and check the account accepting the invitation.
- Check roles and group membership before a person acts for someone else.
- Show an administrator what someone can access before they leave.
- Record changes to a person's role or membership after checking the request.
- Check that another active owner can take responsibility when someone steps down.
- Show administrators which parts of a membership change have taken effect.

## Processes it handles

1. **A member returns.** The server supplies the account identifier and the
   service that issued it. People checks the candidates and returns the one
   active membership if the saved changes agree.
2. **A person was removed.** The member table might still list them as active.
   People checks the removal and refuses to recognise the old membership,
   even if the person signs in again.
3. **An administrator follows up.** The [audit route](../../apps/server/src/audit/routes.ts)
   asks whether the table and the permission service have each applied that
   particular change. A later update cannot stand in for the missing one.

## How to run or test it

Run from the repository root. The [sign-in tests](../../apps/server/test/identity/email-admission.test.ts)
simulate a member table that has fallen behind the saved events.

```sh
nice -n 10 npm run typecheck -w @opencrane/people
nice -n 10 npx vitest run apps/server/test/identity/email-admission.test.ts
```

Two sign-in services can issue the same identifier. This comparison returns
`false` because each service identifies a different account.

```ts
import { sameAccount } from '@opencrane/people-invitations/account-membership';

const invited = { issuer: 'https://one.example', sub: '42' };
const signedIn = { issuer: 'https://two.example', sub: '42' };
const matches = sameAccount(invited, signedIn);
```

## Where to read more

- The [member API](../../docs/api/members.md) shows what the browser receives.
- [Membership rules](main/README.robot.md) explain conflicting matches and repeated invitations.
- [Permission checks](../authz/README.md) explain when a saved role can be used.
