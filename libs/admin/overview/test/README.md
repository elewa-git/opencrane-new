# Overview cursor examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Administration](../../README.md) › [Organisation task pages](../README.md) › Overview cursor examples

**Reviewing organisation tasks**

Start from a known page position → **Check the cursor and next task** → Check replies to invalid input

An administrator's existing overview link should still resume the same result after a code
change. These tests use a known page position to check the exact saved cursor, which records
where the last page ended. They also check the first unseen task and the reply to invalid
input. A failure warns that a code change could break existing links, skip tasks or accept
bad input.

## What it is responsible for

Check exact cursor bytes, the first unseen task and the response to invalid input.

## Main files

[Task pages](rows.test.ts) uses a fixed page position to check encoding and decoding separately.

## How it connects

Vitest calls [the page builder](../src/rows.ts) in memory.
[Server tests](../../../../apps/server/test/administration/org-overview.test.ts) check how sources supply rows.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/admin/overview/test` at the root.
