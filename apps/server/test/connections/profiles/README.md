# Connection profiles

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Connection tests](../README.md) › Connection profiles

**Connecting a personal account**

Set up a connection → **List private profiles** → Select or revoke one

A member's list of connected accounts is private, as are the records of changes made to it.
These tests check what each member can see, who may withdraw a key and whether an earlier
result can be recovered after a lost reply. A failure could reveal another member's account,
allow revocation without a valid session or select an account twice.

## What it is responsible for

Check that members see only their own profiles, selections and change receipts and that
revocation requires a valid session.

## Main files

- [Account setup](personal-connection-setup.test.ts) checks when to offer a key or OAuth and
  which setup advice a member may see. Type checks pin the distinct store operations
  needed for OAuth sign-in and renewal.
- [Profile receipts](connection-change-read.test.ts) recover the original key change after
  a lost reply, a later rotation or a member leaving the organisation.
- [Profile lists](connection-profile-list.test.ts) keep saved account details private.
- [Revocation](connection-profile-revoke.test.ts) checks who may withdraw a key.
- [Selection receipts](connection-selection-change-read.test.ts) recover the saved choice
  without selecting the account again.

## How it connects

Server reads the profiles and checks who may select them, while the fixtures supply
sessions, account changes and delayed replies.

Server reads [profiles](../../../src/integrations/profiles/README.md) and checks
[who can select a profile](../../../src/integrations/access/README.md). The
[receipt fixture](../../support/connections/profiles/README.md) supplies sessions,
saved account changes and delayed replies from the event store.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx tsc --noEmit -p apps/server/tsconfig.json
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/profiles
```
