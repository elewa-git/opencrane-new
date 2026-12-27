# Connection profiles

A profile identifies one account a member can use with a tool. These routes
let a member manage their accounts and an administrator block personal access.

## What it is responsible for

List the member’s profiles and show whether each can still be used.
A member can revoke a profile. An administrator can block access without
removing the stored key. Callers can use the original change reference to
check the result after losing a reply.

## Main files

[Request checks](profile-request.ts) reject unexpected fields.
[Public replies](../integration-failure.ts) map each error to a status.
A missing receipt tells the caller nothing about another member.

- [Profile reads](profile-routes.ts) distinguish the account owner’s view from
  the administrator’s view and check who may recover each change.
- [Profile lists](profile-list-route.ts) ask the member to restart paging if
  [Pagination](../../../../../libs/projections/pagination/README.md) reports
  a different list. [Request checks](profile-request.ts) reject unexpected bodies.
- [Revocation](profile-revoke-route.ts) disconnects an account for its owner.
  [Disabling](profile-disable-route.ts) accepts an administrator’s request.

## How it connects

[Server](../../../README.md) checks the session and site.
[Account settings](../../runtime/account-settings.ts) supply separate operations to
the key and OAuth forms. The other routes receive availability checks only.
[Tool accounts](../../../../../libs/tools/accounts/README.md) checks which
profile fields and receipts the caller may see.
[OAuth settings](../../../../../libs/tools/credentials/oauth/README.md) check the operator
configuration used when disconnecting a profile.
[Connection commands](../../../../../libs/models/main/src/bearer-connections.ts)
record the change. Agents still need permission to use a connected tool.
These routes never call the tool or return a stored key.

## How to run or test it

Start the [Server test services](../../../README.md). From the repository root,
check owner and administrator access, stale profiles and lost replies.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/{access,profiles}
```
