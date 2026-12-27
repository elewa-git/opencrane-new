# Tool accounts

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Tool accounts

**Using connected services in chat**

Member connects a service → **Check and renew the saved account** → Check permission for each tool

## What this is

A member might connect a calendar and a document service to the same assistant. If the
calendar sign-in expires, the documents can still be available for that turn. These packages
save accounts, show their status and renew sign-ins when they are due.

## Where it fits

Server asks the [main package](main/README.md) to prepare accounts before a chat turn, then
checks permission separately for each tool that remains.

```mermaid
flowchart LR
  server["apps/server<br/>profiles and chat"] -.-> accounts["libs/tools/accounts<br/>personal and company connections"]
  accounts -->|checks registration and history| profiles["Tool credentials"]
  accounts -->|checks account selection| models["Models"]
  gateway["apps/agent-gateway<br/>personal tool calls"] -->|requests renewal| accounts
  accounts -.-> secrets["libs/secrets<br/>credential storage"]
  accounts -->|reads profiles and checks page tokens| views["Projections<br/>PostgreSQL index and pagination"]
  accounts -.-> store["libs/event-store<br/>saved account changes"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the renewal succeed?"} -->|Yes| yesPath["Keep the service for permission checks"]
  decision -->|No| noPath["Leave it out and report the failure"]
```

- A failed renewal removes that service from the turn and leaves the others in order. Its
  old token is not sent.
- A sign-in reply must match its original request, and the same code is never sent twice.
  Losing access before the final check prevents a sign-in link or a new key from becoming
  usable.
- Disconnecting blocks later renewal replies from restoring the account. The receipt
  confirms the local change only.
- If a reply is lost, the original saved change is looked up. With no matching event the
  result is unknown, and the caller gains no permission to repeat the request.
- An administrator must allow company accounts for each installation, and a routine is
  refused when the saved profile no longer matches its credential.

<details>
<summary>Technical details</summary>

The [Server chat bridge](../../../apps/server/src/chat/turns/bridge-conversation.ts)
asks the [account helper](main/src/prepare-oauth-tool-servers.ts) to prepare a turn.
[Ops](../../../apps/ops/src/worker.ts) checks which private credentials are safe to remove.
[Account setup](../account-setup/README.md) prepares [renewal](personal/src/oauth-refresh-runtime.ts) for chat.
[Agent Gateway](../../../apps/agent-gateway/src/credentials/personal-dispatch.ts) prepares it for tool calls.
The bridge checks permission separately for each tool.
When a member signs in through the service, [Server](../../../apps/server/src/integrations/personal/personal-oauth-routes.ts)
checks the browser session. Tools defines the [saved consent fields](oauth/context/src/personal-oauth-handoff.validator.ts),
[records the request](oauth/consent/src/personal-oauth-actions.ts), checks the service’s
reply and verifies the identity. Registration checks identify the [endpoint](../credentials/registration/src/server.ts)
while [Tool credentials](../credentials/oauth/src/oauth-refresh-fold.ts) checks token renewal.
[Isolation](../../isolation/network/https/src/remote-https.ts) sends the HTTPS request to
the checked address. Tools checks the return address
and asks only for the permissions needed by the reviewed tools and the sign-in service.
The [personal key route](../../../apps/server/src/integrations/personal/personal-key-routes.ts)
uses [Personal keys](../credentials/personal/README.md) to check access and verify the account.
[Secrets](../../secrets/README.md) holds the key. Only its reference and the
result of the check go into the saved profile.
The [profile list](../../../apps/server/src/integrations/profiles/profile-list-route.ts)
uses the [profile index](../../projections/connections/profiles/README.md) for order
and saved events for status. [Pagination](../../projections/pagination/README.md)
checks the next page. Tools checks membership before returning the list or
the [original result](../../../apps/server/src/integrations/profiles/profile-routes.ts).
[Profile history](../credentials/history/README.md) rebuilds the saved generation.
[Profiles](../credentials/profiles/README.md) checks account identity.
[Models](../../models/main/src/README.robot.md#shared-account-checks) checks the selected profile.
The [routine check](../../../apps/server/src/routines/restrictions/routine-company-preflight.ts)
confirms the saved company credential.
[Ops](../../../apps/ops/src/worker.ts) checks at startup and every 15 minutes.
[Handlers](../../handlers/README.md) use the [cleanup queue](../../events/main/src/handlers.ts) after changes.

</details>

## What it is responsible for

- [Record the sign-in request](oauth/consent/README.md) before returning a link to the member.
- [Confirm the identity](oauth/identity/README.md) returned by the service before saving a connected account.
- Record when a tool’s [sign-in settings](oauth/settings/README.md) are changing and when the new settings are ready.
- Show members [their own profiles](profiles/personal/README.md), including the selected account.
- Tell a member when an eligible tool [needs sign-in, setup or consent](personal/README.md).
- Check [current admin access](profiles/admin/README.md) before returning another member’s profile status.
- Recover an original [save or selection](profiles/personal/README.md) or an [admin block](profiles/admin/README.md) without repeating the change.
- Check whether a service supports sign-in with an account or a key.
- Read the [current sign-in settings](oauth/settings/README.md) for each service.
- Record an admin’s decision to [allow or stop company accounts](company/README.md) for a service.
- [Verify a saved company profile](company/README.md) before a routine uses it.
- [Renew a personal account](oauth/renewal/README.md) when due and record a member’s request to [disconnect it](oauth/revocation/README.md).
- Keep the current key safe when [removing an earlier one](maintenance/README.md).
- [Preserve the order](main/README.md) of the services that remain available.
- Report a failed renewal and [leave that service out](main/README.md) of the result.

## Processes it handles

**A member starts sign-in.** Tools checks the selected service and the member’s
permission. It records a reference to the private request. A change to the
service or the member’s access before the final check prevents a link being returned.

**A member returns from sign-in.** The reply must match the original sign-in
request. If the service may already have received the code, Tools checks for
a saved reply. It cannot send the same code again.

**A member disconnects a service.** The [profile route](../../../apps/server/src/integrations/profiles/profile-revoke-route.ts)
checks who made the request. Once Tools records the change, a reply from a
renewal already in progress cannot restore the connection. The receipt
confirms the local change only.

**A member saves a key.** Only the identity check chosen by the admin receives
the key. If the member loses permission during the save, the new key cannot
become active. Once the save succeeds, the member can select the account.

**A member opens a chat.** [Server](../../../apps/server/src/integrations/access/personal-needs-route.ts)
asks which services need an account. Tools checks the same
[tool list](../offers/src/turn-tools.ts) used for a message.
A broken sign-in setting leaves that service waiting for setup.
The member can still see the other connection requests.

**A member opens the account list.** Server asks for one page for the selected
service. A change in the profile history makes the member restart the list.
Removed members cannot read the results, even when the page is empty.

**A reply is lost.** Server looks up the saved change by its original reference.
If there is no matching event, the result is unknown. A later change cannot
replace the original reply or give the caller permission to repeat the request.

**A member sends a message.** Server renews accounts before checking tool permissions.
If one renewal fails, the bridge omits that service and keeps the others in order.
It cannot use the old token from the failed connection.

**An admin allows company accounts.** The [Server route](../../../apps/server/src/integrations/company/company-opt-in-write.ts)
sends the choice for one installation. Tools checks that the member is still an
admin before saving it. Reinstalling the service requires a fresh choice.

**A company credential is missing.** The routine check refuses the saved profile
when it no longer matches the credential. It makes no request to the provider.

**A member replaces a key.** The [cleanup job](maintenance/src/connection-cleanup.ts)
checks the saved change under the profile lock. It keeps any key that could
still be in use. Only the scheduled scan can list private copies.

## How to run or test it

Run from the repository root with the [Server test services](../../../apps/server/README.md#how-to-run-or-test-it).
The first command checks the main package. Use another package’s workspace name to check that package.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-accounts
nice -n 10 npx vitest run --maxWorkers=1 bridge-turn-tools.test.ts connection-profile-read.test.ts
nice -n 10 npx vitest run --maxWorkers=1 connection-custody.test.ts libs/tools/accounts
```

The bridge supplies a renewal function and checks which services remain available.

```ts
import { prepareOAuthToolServers } from '@opencrane/tools-accounts/prepare-oauth-tool-servers';

type RenewAccount = NonNullable<Parameters<typeof prepareOAuthToolServers>[2]>;

export function prepareForChat(memberId: string, renew: RenewAccount)
{
  const servers = [{ serverId: 'calendar' }, { serverId: 'mail' }];
  return prepareOAuthToolServers(servers, memberId, renew);
}
```

## Where to read more

- [Tools and accounts](../README.md) explains how the packages fit together.
- [Key tests](../../../apps/server/test/connections/credentials/personal-key-turn.test.ts) cover a revoked grant during a save.
- [Personal profile tests](../../../apps/server/test/connections/profiles/connection-profile-list.test.ts) cover paging and removal.
- [Main package](main/README.md) covers startup options and preparing tool servers.
- [Sign-in packages](oauth/README.md) include [starting sign-in](oauth/start/README.md), [provider requests](oauth/provider/README.md), [sign-in context](oauth/context/README.md) and [retained access](oauth/retention/README.md).
- [Profile packages](profiles/README.md) cover member and admin access to profiles.
- [Technical guide](README.robot.md) gives the detailed contracts for every package, including renewal ordering and errors.
- [Secrets](../../secrets/README.md) explains who holds credentials.
