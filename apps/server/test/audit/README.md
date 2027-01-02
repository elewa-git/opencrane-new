# Audit history

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Audit history

**Checking the organisation's audit history**

Record access or assistant activity → **Test the visible history** → Correct missing or exposed records

An administrator may need to see who changed access, what an assistant used or why a cost is
unsettled. These tests check that history and the limits on who can read it. A failure could
mean a record is wrong or private evidence has reached someone without permission.

## What it is responsible for

Check that Server returns only the records the reader may see. Keep private
evidence out of the reply, including when permission changes during a read.

## Main files

- [Membership history](access/README.md) checks changes to membership and ownership.
- [Task history](tasks/README.md) checks shared results, delegated work and scheduled tasks.
- [Browser history](audit-browser.test.ts) checks what an administrator can see on screen.
- [Saved values](choices.ts) keep test roles and outcomes independent of the service constants.
- [Event examples](example.ts) fill in the saved fields shared by both suites.
- [Dispatch](audit-dispatch.test.ts) follows requests and attempts to contact a provider.
- [Resolution](audit-resolution.test.ts) covers settlement, releases and late evidence.

## How it connects

Contributors run them against disposable local services and compare replies with the history
that the website can display.

The [Server fixtures](../README.md) use disposable NATS, PostgreSQL and
OpenFGA instances. The [history contract](../../../../libs/protocol/record/history/README.md)
describes the reply that Web can display.

## How to run or test it

From the repository root, run the tests with Docker available.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/audit
```
