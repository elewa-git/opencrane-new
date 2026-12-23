# Tool accounts

## What this is

List saved accounts, check the available sign-in method and renew tool connections.
A member can connect several services to their assistant. If one sign-in
expires, the other services can still be available for the turn.

## Where it fits

This part of [Tools and accounts](../README.md) runs in the
[Server chat bridge](../../../apps/server/src/chat/bridge-conversation.ts).
Server supplies the renewal operation from [Models](../../models/README.md).
The account package calls it for each candidate and uses
[Observability](../../observability/README.md) to report failures.
The bridge still checks which tools the member is allowed to use.
The [profile list route](../../../apps/server/src/integrations/profile-list-route.ts)
supplies the signed-in member. Tools finds the profile references in PostgreSQL
and reads their current status from the event log before checking membership.
The [profile routes](../../../apps/server/src/integrations/profile-routes.ts) also use Tools to
look up the original result of a change. [Models](../../models/main/src/README.robot.md#shared-account-checks)
provides the same account and server checks used when saving a profile.
The [routine check](../../../apps/server/src/routine-company-preflight.ts) also uses this package
to confirm that a company account still has the saved credential it needs.

```mermaid
flowchart LR
  bridge["Server · chat bridge"] -.->|supplies member and services| accounts["Tool accounts"]
  accounts -.->|checks saved accounts and renews sign-in| models["Models"]
  routine["Server · routine check"] -.->|reads the saved company profile| accounts
  accounts -.->|checks the matching credential| secrets["Secrets"]
  accounts -->|looks up profile references| db["PostgreSQL"]
  accounts -.->|checks personal profiles| store["Event Store"]
  accounts -.->|records a failure| logs["Observability"]
  accounts -.->|returns remaining services| bridge
```

## What it is responsible for

- Show members their own profiles, including the selected account.
- Check current admin access before returning another member’s profile status.
- Recover an original save, selection or admin block without repeating the change.
- Check whether a service supports sign-in with an account or a key.
- Read the current sign-in settings for each service.
- Verify a saved company profile before a routine uses it.
- Ask for renewal separately for each service.
- Preserve the order of the services that remain available.
- Report a failed renewal and leave that service out of the result.

## Processes it handles

**A member opens the account list.** Server asks for one page for the selected
service. A change in the profile history makes the member restart the list.
Removed members cannot read the results, even when the page is empty.

**A reply is lost.** Server looks up the saved change by its original reference.
If there is no matching event, the result is unknown. A later change cannot
replace the original reply or give the caller permission to repeat the request.

**A member sends a message.** Server prepares the candidate services before
the time limit for reading tool permissions begins. A successful renewal
leaves the service available for that check.

**A company credential is missing.** The routine check refuses the saved profile
when it no longer matches the credential. It makes no request to the provider.

**One connection fails.** The bridge gets the other services in their original
order. It cannot use an old token from the failed connection for that turn.

## How to run or test it

Run from the repository root. The bridge tests use local test services.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-accounts
nice -n 10 npx vitest run apps/server/test/bridge-turn-tools.test.ts
nice -n 10 npx vitest run apps/server/test/connection-profile-read.test.ts
```

The caller supplies a renewal function for services that need one.

```ts
import { prepareOAuthToolServers } from '@opencrane/tools-accounts';

const candidates = await prepareOAuthToolServers(servers, memberId, renew);
```

## Where to read more

- [Personal profile tests](../../../apps/server/test/connection-profile-list.test.ts) cover paging and removal.
- [Source guide](src/README.md) links the bridge and renewal operation.
- [Renewal rules](README.robot.md) explain ordering and errors.
- [Secrets](../../secrets/README.md) explains who holds credentials.
