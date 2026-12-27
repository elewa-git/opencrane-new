# Side conversation recovery

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Side conversation tests](../README.md) › Side conversation recovery

**Getting help in a side conversation**

Request a side conversation → **Recover an interrupted start** → Continue with the assistant

Server may restart while an assistant is being prepared, or a person may retry after an
error. These tests check that the chosen message, assistant and audience survive, and that
access still holds before the next attempt. A failure could mean the same work starts twice
or an old error is blamed on a new attempt.

## What it is responsible for

Preserve the chosen message, assistant and audience across restarts.
Check that a late failure applies to the right attempt and that access
still holds when the next attempt begins.

## Main files

- [A failed attempt](child-failure.test.ts) checks which request a saved
  failure belongs to.
- [Retrying](child-retry.test.ts) checks the receipt returned to a person
  who repeats a request.
- [Recovery cases](recovery-cases.ts) name the interrupted stages and
  expected replies alongside the [shared wire examples](../wire-examples.ts).
- [Restart recovery](child-recovery.test.ts) resumes a saved request
  without a second HTTP submission.
- [Bridge retries](child-bridge-retry.test.ts) check how Server keeps a
  prepared conversation available after a failed start.

## How it connects

The tests interrupt Server's chat handlers at named stages, then compare the resumed work
and the reply with the saved request.

The [OpenFGA client](../../../../../../libs/authz/main/src/client.ts) lets
the restart test withhold a receipt and then restore it. Server must wait
until the permission update is visible.

[Server chat handlers](../../../../src/chat/README.md) read pending work
from PostgreSQL and the saved conversation history from NATS. The
[side conversation rules](../../../../../../libs/conversations/main/src/turns/children/README.md)
determine whether that work may continue.

## How to run or test it

With the [Server test services](../../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children/recovery/`.
