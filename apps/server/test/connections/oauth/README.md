# OAuth consent and delivery

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Connection tests](../README.md) › OAuth consent and delivery

**Connecting a personal account**

Give consent → **Prepare account for tools** → Call the tool

After a member approves access on a consent page, a tool must use that same account. These
tests follow the account from consent until tools can use it, including retries, then check
that calls use the renewed account. A failure could mean that a tool uses the wrong account
or continues with a cancelled attempt.

## What it is responsible for

Follow one account from consent through publication and retry. Verify that dispatch uses the
renewed account and honours cancelled attempts.

## Main files

- [Credential refresh](refresh/README.md) covers expiry, revocation and a change of account.
- [personal-oauth-dispatch.test.ts](personal-oauth-dispatch.test.ts)
- [personal-oauth-publication.test.ts](personal-oauth-publication.test.ts)
- [personal-oauth-recovery.test.ts](personal-oauth-recovery.test.ts)
- [personal-oauth-routes.test.ts](personal-oauth-routes.test.ts)
- [personal-oauth-selection-failure.test.ts](personal-oauth-selection-failure.test.ts)

## How it connects

Integration routes handle the requests, and local tool responses let maintainers see which
account was used.

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/oauth
```
