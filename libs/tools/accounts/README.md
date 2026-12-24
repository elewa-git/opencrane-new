# Tool accounts

## What this is

List saved accounts, check the available sign-in method and renew tool connections.
A member can connect several services to their assistant. If one sign-in
expires, the other services can still be available for the turn.

## Where it fits

This part of [Tools and accounts](../README.md) runs in the
[Server chat bridge](../../../apps/server/src/chat/bridge-conversation.ts).
Server and its [models process](../../../apps/server/src/models-main.ts) supply
the database and account services for [renewal](src/oauth/oauth-refresh-runtime.ts).
The account package checks each selected account and uses
[Observability](../../observability/README.md) to report failures.
The bridge still checks which tools the member is allowed to use.
When a member signs in through the service, [Server](../../../apps/server/src/integrations/personal-oauth-routes.ts)
checks the browser session. Tools defines the [saved consent fields](src/oauth/personal-oauth-handoff.validator.ts),
[records the request](src/oauth/personal-oauth-actions.ts), checks the service’s
reply and verifies the returned identity. [Models](../../models/main/src/oauth-accounts.ts)
supplies the endpoint and renewal checks.
[Isolation](../../isolation/main/src/network/remote-https.ts) sends the HTTPS request to
the checked address. Tools checks the return address
and asks only for the permissions needed by the reviewed tools and the sign-in service.
The [personal key route](../../../apps/server/src/integrations/personal-key-routes.ts)
asks Tools to check the member’s access and verify the key with the service.
[Secrets](../../secrets/README.md) holds the key. Only its reference and the
result of the check go into the saved profile.
The [profile list route](../../../apps/server/src/integrations/profile-list-route.ts)
supplies the signed-in member. Tools finds the profile references in PostgreSQL
and reads their current status from the event log before checking membership.
The [profile routes](../../../apps/server/src/integrations/profile-routes.ts) also use Tools to
look up the original result of a change. [Models](../../models/main/src/README.robot.md#shared-account-checks)
provides the same account and server checks used when saving a profile.
The [routine check](../../../apps/server/src/routine-company-preflight.ts) also uses this package
to confirm that a company account still has the saved credential it needs.
The [Ops worker](../../../apps/ops/src/worker.ts) checks for unused private
copies of credentials on startup and every 15 minutes. It also uses
[Handlers](../../handlers/README.md) to respond to saved changes.

```mermaid
flowchart LR
  bridge["Server · accounts, routines and chat"] -.->|supplies member and services| accounts["Tool accounts"]
  accounts -.->|checks accounts, company choices and policy| models["Models"]
  ops["Ops · worker"] -.->|checks for unused credentials| accounts
  accounts -.->|contacts the approved sign-in service| isolation["Isolation"]
  accounts -.->|stores and removes credentials| secrets["Secrets"]
  accounts -->|looks up profile references| db["PostgreSQL"]
  accounts -.->|records changes to accounts and sign-in settings| store["Event Store"]
  accounts -.->|checks which tools would be offered| catalogue["Tool catalogue"]
  accounts -.->|returns remaining services| bridge
```

## What it is responsible for

- Record the sign-in request before returning a link to the member.
- Confirm the identity returned by the service before saving a connected account.
- Verify a personal key before saving it. Keep the choice of account separate.
- Record when a tool’s sign-in settings are changing and when the new settings are ready.
- Show members their own profiles, including the selected account.
- Tell a member when an eligible tool needs sign-in, setup or consent.
- Check current admin access before returning another member’s profile status.
- Recover an original save, selection or admin block without repeating the change.
- Check whether a service supports sign-in with an account or a key.
- Read the current sign-in settings for each service.
- Record an admin’s decision to allow or stop company accounts for a service.
- Verify a saved company profile before a routine uses it.
- Renew a personal account when due and record a member’s request to disconnect it.
- Keep the current key safe when removing an earlier one.
- Preserve the order of the services that remain available.
- Report a failed renewal and leave that service out of the result.

## Processes it handles

**A member starts sign-in.** Tools checks the selected service and the member’s
permission. It records a reference to the private request. A change to the
service or the member’s access before the final check prevents a link being returned.

**A member returns from sign-in.** The reply must match the original sign-in
request. If the service may already have received the code, Tools checks for
a saved reply. It cannot send the same code again.

**A member disconnects a service.** The [profile route](../../../apps/server/src/integrations/profile-revoke-route.ts)
checks who made the request. Once Tools records the change, a reply from a
renewal already in progress cannot restore the connection. The receipt
confirms the local change only.

**A member saves a key.** Only the identity check chosen by the admin receives
the key. If the member loses permission during the save, the new key cannot
become active. Once the save succeeds, the member can select the account.

**A member opens a chat.** [Server](../../../apps/server/src/integrations/personal-needs-route.ts)
asks which services need an account. Tools checks the same
[catalogue](../catalogue/src/turns/turn-tools.ts) used for a message.
A broken sign-in setting leaves that service waiting for setup.
The member can still see the other connection requests.

**A member opens the account list.** Server asks for one page for the selected
service. A change in the profile history makes the member restart the list.
Removed members cannot read the results, even when the page is empty.

**A reply is lost.** Server looks up the saved change by its original reference.
If there is no matching event, the result is unknown. A later change cannot
replace the original reply or give the caller permission to repeat the request.

**A member sends a message.** Server prepares the candidate services before
the time limit for reading tool permissions begins. A successful renewal
leaves the service available for that check.

**An admin allows company accounts.** The [Server route](../../../apps/server/src/integrations/company-opt-in-write.ts)
sends the choice for one installation. Tools checks that the member is still an
admin before saving it. Reinstalling the service requires a fresh choice.

**A company credential is missing.** The routine check refuses the saved profile
when it no longer matches the credential. It makes no request to the provider.

**A member replaces a key.** The [cleanup job](src/connection-cleanup.ts)
checks the saved change. It locks the profile and reads it again. If the
earlier key could still be in use, the job leaves it alone.

**One connection fails.** The bridge gets the other services in their original
order. It cannot use an old token from the failed connection for that turn.

## How to run or test it

Run from the repository root. The bridge tests use local test services.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-accounts
nice -n 10 npx vitest run apps/server/test/bridge-turn-tools.test.ts
nice -n 10 npx vitest run apps/server/test/connection-profile-read.test.ts
nice -n 10 npx vitest run libs/models/main/test/connection-custody.test.ts
```

The caller supplies a renewal function for services that need one.

```ts
import { prepareOAuthToolServers } from '@opencrane/tools-accounts';

const candidates = await prepareOAuthToolServers(servers, memberId, renew);
```

## Where to read more

- [Key tests](../../../apps/server/test/personal-key-turn.test.ts) cover a revoked grant during a save.
- [Personal profile tests](../../../apps/server/test/connection-profile-list.test.ts) cover paging and removal.
- [Source guide](src/README.md) links the bridge and renewal operation.
- [Renewal rules](README.robot.md) explain ordering and errors.
- [Secrets](../../secrets/README.md) explains who holds credentials.
