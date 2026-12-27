# Read table tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Projections](../README.md) › Read table tests

**Showing saved activity**

Save sample changes → **Rebuild and compare tables** → Trust what readers show

People should see the same information after a table has been rebuilt. These tests replay
saved changes and check chats, memory, tools and change history. A failure could mean
missing search results, a wrong tool status or a conversation that can no longer be opened
after an interrupted write.

## What it is responsible for

Exercise replay, recovery and the handling of protected fields. Check how interrupted writes affect
the keys needed to read a conversation.

## Main files

- [Catalogue replay](../../tools/register/test/mcp-evidence.test.ts) checks discovery details, saved tool counts,
  refusals before any database access and the fields kept in publication history.
  It compares each stored lifecycle with its event and checks the source and status
  shown in the register, including the fallback for an unfamiliar lifecycle.
- [`memory.test.ts`](../../memory/facts/test/memory.test.ts) checks search and retained links after replay.
- [`database.ts`](../../database/test/database.ts) sets up the test database.
- [`decision-index-lookup.test.ts`](../../conversations/decisions/test/decision-index-lookup.test.ts) checks which facts a call reads in a
  long chat and how much of the index PostgreSQL visits.
- [`decision-index-replay.test.ts`](../../conversations/decisions/test/decision-index-replay.test.ts) checks the decision index after replay.
- [`keys.test.ts`](../../conversations/key-custody/test/keys.test.ts) covers protected conversation keys and interrupted writes.
- [`audit.test.ts`](../../audit/history/test/audit.test.ts) checks what appears in change history.

## How it connects

Developers use these checks when changing the reading tables. Separate event storage tests
cover the original log and its recovery.

These checks exercise the [implementation](../src/README.md). The [event storage
tests](../../../event-store/main/test/README.md) cover the source log and its recovery.

See the [projections guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/projections/conversations/key-custody/test/keys.test.ts
```
