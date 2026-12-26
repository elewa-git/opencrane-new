# Overview cursor examples

Make sure an existing link can resume the same result after a code change.

## What it is responsible for

Check exact cursor bytes, the first unseen task and the response to invalid input.

## Main files

[Task pages](rows.test.ts) uses a fixed page position to check encoding and decoding separately.

## How it connects

Vitest calls [the page builder](../src/rows.ts) in memory.
[Server tests](../../../../apps/server/test/administration/org-overview.test.ts) check how sources supply rows.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/admin/overview/test` at the root.
