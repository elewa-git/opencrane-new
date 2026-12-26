# Memory page tests

These tests check which page references the history reader accepts.

## What it is responsible for

Keep the time and position from the first page. Reject a page for another
search and an offset that cannot identify a fact.

## Main files

[cursor.test.ts](cursor.test.ts) issues signed references and asks the
reader to open them.

## How it connects

The tests call the [history reader](../src/reads.ts) directly. The
[Server tests](../../../../apps/server/test/memory/README.md) also check
access and the saved position in PostgreSQL.

## How to run or test it

Run from the repository root. No services are needed.

```sh
nice -n 10 npm test -- libs/memory/history/test
```
