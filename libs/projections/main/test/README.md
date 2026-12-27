# Read table tests

These tests check that rebuilding a table from saved changes produces the information that readers
expect.

## What it is responsible for

Exercise replay, recovery and the handling of protected fields. Check how interrupted writes affect
the keys needed to read a conversation.

## Main files

- [Catalogue replay](mcp-evidence.test.ts) checks discovery details, saved tool counts,
  refusals before any database access and the fields kept in publication history.
  It compares each stored lifecycle with its event and checks the source and status
  shown in the register, including the fallback for an unfamiliar lifecycle.
- [`memory.test.ts`](memory.test.ts) checks search and retained links after replay.
- [`database.ts`](database.ts) sets up the test database.
- [`decision-index-lookup.test.ts`](decision-index-lookup.test.ts) checks which facts a call reads in a
  long chat and how much of the index PostgreSQL visits.
- [`decision-index-replay.test.ts`](decision-index-replay.test.ts) checks the decision index after replay.
- [`keys.test.ts`](keys.test.ts) covers protected conversation keys and interrupted writes.
- [`audit.test.ts`](audit.test.ts) checks what appears in change history.

## How it connects

These checks exercise the [implementation](../src/README.md). The [event storage
tests](../../../event-store/main/test/README.md) cover the source log and its recovery.

See the [projections guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/projections/main/test/keys.test.ts
```
