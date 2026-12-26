# OAuth consent and delivery

Check the link between the consent page and the account a tool uses.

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

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/oauth
```
