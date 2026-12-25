# Side conversation recovery

Check how Server resumes an interrupted start and how a person can retry
a failed request without starting the same work twice.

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
