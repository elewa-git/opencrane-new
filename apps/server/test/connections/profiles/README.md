# Connection profiles

Exercise a member’s private list of connected accounts.

## What it is responsible for

Check that members see only their own profiles, selections and change receipts and that
revocation requires a valid session.

## Main files

- [Account setup](personal-connection-setup.test.ts) checks when to offer a key or OAuth and
  which setup advice a member may see.
- [connection-change-read.test.ts](connection-change-read.test.ts)
- [connection-profile-list.test.ts](connection-profile-list.test.ts)
- [connection-profile-revoke.test.ts](connection-profile-revoke.test.ts)
- [connection-selection-change-read.test.ts](connection-selection-change-read.test.ts)

## How it connects

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/profiles
```
