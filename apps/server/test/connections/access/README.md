# Access to connected accounts

Check what a member and an administrator can read or change about a personal account.
A saved profile never gives another member access to its credential.

## What it is responsible for

Read profile metadata, block calls and choose which account an assistant may use.
Check membership again when a change happens during a request. A retry must return
the original receipt without repeating the change.

## Main files

- [Member reads](../../connection-profile-read.test.ts) show only the owner's profile.
- [Administrator reads](../../connection-profile-admin-read.test.ts) check the grant
  needed to inspect another member's profile.
- [Blocking a profile](../../connection-profile-disable.test.ts) checks who can
  disable calls, including during a credential change.
- [Choosing a profile](../../connection-selection-http.test.ts) checks saved choices,
  clearance, retries and the list of allowed assistants.
- [Response checks](profile-responses.ts) read replies against their contracts and
  check that credentials stay out of responses and logs.

## How it connects

The [integration routes](../../../src/integrations/README.md) read saved accounts
and check the member's current grants. The tests use local account records,
signed sessions, an event store and an authorisation service.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connection-profile-read.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connection-profile-admin-read.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connection-profile-disable.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connection-selection-http.test.ts
```
