# People and access

## What this is

People decides which membership belongs to someone who signs in to OpenCrane.
An invitation, a role and the ability to act can change at different times.
A person who leaves and later rejoins needs a new membership so earlier
permissions cannot follow them back in.

## Where it fits

[People and access](../../docs/architecture/areas.md#people-and-access) connects
sign-in to decisions about the organisation. The [server](../../apps/server/src/members/routes.ts)
passes in a verified account. The [main package](main/README.md) matches it to
saved membership changes and checks roles, groups and ownership. It runs
inside the caller. [Models](../models/README.md) checks who can pay for a
request. When reviewing a request to delegate work in a shared side chat,
it also asks People whether the member still has access.

The member table in PostgreSQL helps find likely matches. The saved events
in NATS JetStream settle whether a membership is still active. A permission
change may take longer to reach OpenFGA, the service that checks access.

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
import { sameAccount } from '@opencrane/people/admission';

const invited = { issuer: 'https://one.example', sub: '42' };
const signedIn = { issuer: 'https://two.example', sub: '42' };
const matches = sameAccount(invited, signedIn);
```

## Where to read more

- The [member API](../../docs/api/members.md) shows what the browser receives.
- [Membership rules](main/README.robot.md) explain conflicting matches and repeated invitations.
- [Permission checks](../authz/README.md) explain when a saved role can be used.
