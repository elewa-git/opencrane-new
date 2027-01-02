# Memory page tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Memory history](../README.md) › Memory page tests

**Testing Memory search pages**

Issue a signed page reference → **Try to open the reference** → Check the position or refusal

Moving to page two should continue the same search from the same point. These tests issue
signed page references, then ask the history reader to open them. They check that the first
page's time and position are kept, and that a reference is rejected if it belongs to another
search or its position cannot identify a fact. A failure could mean that a person sees
results from the wrong search or the wrong place in the list.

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
