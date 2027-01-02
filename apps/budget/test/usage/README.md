# Provider report tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Budget](../../README.md) › [Writer startup checks](../README.md) › Provider report tests

**Testing how AI usage is recorded**

Gateway saves a usage report → **Interrupt its delivery** → Replay from the first unconfirmed line

Usage reports can be interrupted by a lost reply, a dropped database session or the turn of
a month. These tests recreate those moments and check the recorded amount afterwards. A
failure could mean that usage was missed, a caller chose its own price or a timeout was
recorded before the token counts arrived.

## What it is responsible for

Reject the wrong service role, an unavailable lease and any attempt to
choose the price. Keep the same file offset if the receipt is lost.

## Main files

[Local polling tests](local-poll.test.ts) hold a read open and interrupt
the lease before each step. They check the original session before the
Gateway check, reject a second read and stop on a lost lease. They compare
a real broker timeout during delivery with the same failure during a lease
check. Only the first allows the launcher to retry.

[Transport tests](transport.test.ts) interrupt a reply after saving a report.
They replay that line and check the recorded amount at settlement. One
[Gateway reader](../../../agent-gateway/src/usage/reader.ts)
uses the same file after a refused report, then a replacement replays
the saved lines and rejects an incomplete last line. Repeating
an unmatched permit raises one alert without charging anyone. A temporary
listener also returns malformed receipts, a redirect and another permit.

The [Budget poll](../../src/usage/poll.ts) tests cross a month boundary
with one reported and one unsent call. They also interrupt a batch, lose
the database session and stop the event log check. Replaying the batch
must start at the first unconfirmed line. The tests hold back a report body
after authentication, once before the period check and once during it.
The writer must receive the counts before it can record a timeout.

## How it connects

A test Gateway sends reports to the listener using temporary identities. The tests then
check what the Budget writer records while it holds the lease.

[The Gateway fixture](../../../../infra/dev-stack/test/usage.ts) calls
[the listener](../../src/usage/listener.ts) using temporary identities.
Use a disposable PostgreSQL session for the lease and the local NATS fixture
for the writer's usual event permissions. The command-only writer has no
right to store provider evidence.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test/usage`
with the NATS test binary and Docker or disposable PostgreSQL.
