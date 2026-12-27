# Access to connected accounts

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Connection tests](../README.md) › Access to connected accounts

**Connecting a personal account**

Open a saved profile → **Check who may act** → Read, block or choose

Members manage their own connected accounts, while an administrator needs a specific grant
to inspect someone else's profile. These tests check who can read a profile, block its use
or choose it for an assistant, even if membership changes during the request. A failure
could expose private account details, accept a change from the wrong person or repeat a
change when a request is retried.

## What it is responsible for

Read profile metadata, block calls and choose which account an assistant may use.
Check membership again when a change happens during a request. A retry must return
the original receipt without repeating the change.

## Main files

- [Member reads](connection-profile-read.test.ts) show only the owner's profile.
- [Administrator reads](connection-profile-admin-read.test.ts) check the grant
  needed to inspect another member's profile.
- [Blocking a profile](connection-profile-disable.test.ts) checks who can
  disable calls, including during a credential change.
- [Choosing a profile](connection-selection-http.test.ts) checks saved choices,
  clearance, retries and the list of allowed assistants.
- [Response checks](profile-responses.ts) read replies against their contracts and
  check that credentials stay out of responses and logs.

## How it connects

Maintainers use the results to check the integration routes, including that credentials stay
out of replies and logs.

The [integration routes](../../../src/integrations/README.md) read saved accounts
and check the member's current grants. The tests use local account records,
signed sessions, an event store and an authorisation service.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/access
```
