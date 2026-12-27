# Task history

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Audit history](../README.md) › Task history

**Checking the organisation's audit history**

Assistant completes a task → **Test the shared history** → Check private work stays hidden

Sharing an assistant's result should leave the private conversation behind it private. These
tests follow delegated work, nightly Memory reviews and routines through the organisation
history. A failure could expose a private conversation, confuse a cost with an outcome or
leave a link visible after access ends.

## What it is responsible for

Verify that sharing a result leaves the child conversation private. Keep costs separate
from task outcomes. Check that a task link disappears when the reader loses access.

## Main files

[Publication and task history](audit-child-publication.test.ts) follows delegated work,
nightly Memory reviews and routines through the list, detail and replay paths.

## How it connects

Contributors replay saved events through the history requests and compare the replies with
what readers should receive.

[Server’s history routes](../../../src/audit/README.md) check membership and access to
each conversation separately. These tests replay saved events through the PostgreSQL
projections and check the replies against the [history contract](../../../../../libs/protocol/record/history/README.md).

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/audit/tasks
```
