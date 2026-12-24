# Shared assistant reply examples

Show the fields that belong on each screen.

## What it is responsible for

Check that a session excludes grant details, that an administrator can read
earlier saved grants and that a status reply includes both updates.

## Main files

[Shared assistant examples](shared-assistants.test.ts) exercise the package’s public checks.

## How it connects

The tests supply decoded rows to [the validators](../src/README.md)
without starting a browser or a server.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/shared/test` at the root.
