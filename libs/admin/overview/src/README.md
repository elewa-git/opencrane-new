# Choosing an overview page

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Administration](../../README.md) › [Organisation task pages](../README.md) › Choosing an overview page

**Reviewing organisation tasks**

Receive limited rows → **Remove duplicates and check position** → Return ordered page and progress

Several sources can describe the same record, so an administrator could otherwise see one
task more than once. The code here turns the limited set of rows supplied by Server into one
ordered list without duplicates. It also checks whether a saved page position still belongs
to the same result and reports the progress of each source.

## What it is responsible for

Order and deduplicate rows, check a saved position and report source progress.

## Main files

[Task pages](rows.ts) checks whether the same result can continue from the supplied cursor.
[Source and row types](rows.types.ts) add saved references and positions to the
[organisation fields](../../../protocol/organisation/overview/README.md).

## How it connects

[Server](../../../../apps/server/src/overview/README.md) owns reads and access checks.
Zod checks the cursor fields. The package needs no database or background service.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/admin-overview` at the root.
