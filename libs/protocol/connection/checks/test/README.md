# Socket checks

Keep the greeting, error and event replies readable without opening a connection.

## What it is responsible for

Refuse unexpected fields and keep the original JSON event for the catalogue.

## Main files

[checks.test.ts](checks.test.ts) covers both directions of a greeting,
an unreadable request and the result of checking an event.

## How it connects

The [validators](../src/checks.ts) run in memory. The
[Server tests](../../../../../apps/server/test/process/startup/server.test.ts) check actual socket replies.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/connection/checks/test` at the root.
