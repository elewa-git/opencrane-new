# Read table tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Projections](../README.md) › Read table tests

**Showing saved activity**

Save sample changes → **Rebuild and compare tables** → Trust what readers show

People should see the same information after a table has been rebuilt. These tests replay
saved changes through the runner and check the Routine tables. A failure could mean a skipped
change, a wrong saved position or a review that misses an existing routine.

## What it is responsible for

Exercise replay, rollback and restart in the shared runner. Check that Routine rebuilds restore
the same rows and keep encrypted content private.

## Main files

- [`runner.test.ts`](runner.test.ts) uses the [member tables](../../people/members/README.md) to compare
  rollback, restart and rebuild results. It also checks that an incomplete replay is refused
  and that test databases are removed.
- [`routines.test.ts`](routines.test.ts) checks rebuilt instructions and runs, interrupted rebuilds
  and refusals for events from the wrong stream or silo.
- [`provider-routine-presence.test.ts`](provider-routine-presence.test.ts) checks whether a silo has
  saved routines, including when the table is behind or has been rebuilt.
- [`database.ts`](../../database/test/database.ts) sets up the test database.

Tests for other tables sit with their owners, including [memory facts](../../memory/facts/README.md),
[conversation keys](../../conversations/key-custody/README.md),
[the tool register](../../tools/register/README.md) and [audit history](../../audit/history/README.md).

## How it connects

Developers use these checks when changing the reading tables. Separate event storage tests
cover the original log and its recovery.

These checks exercise the [implementation](../src/README.md). The [event storage
tests](../../../../tests/integration/event-store/README.md) cover the source log and its recovery.

See the [projections guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root. The [package guide](../README.md#how-to-run-or-test-it) explains
how to fetch the local NATS test server.

```sh
nice -n 10 npm test -- libs/projections/main/test
```
