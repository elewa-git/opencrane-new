# Choosing an overview page

Turn the bounded results supplied by Server into one list of tasks.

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
