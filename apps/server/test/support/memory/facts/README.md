# Memory fact fixtures

Prepare keys and saved facts for tests that read, protect or remove a member's Memory.

## What it is responsible for

Build disposable data for a test and check its returned pages. The Server still decides
which facts a member may see. Keep semantic Recall off.

## Main files

- [memory-directory.ts](memory-directory.ts) finds the key directory for the current test.
- [memory-key-files.ts](memory-key-files.ts) locates the files associated with one saved revision.
- [memory-history-seed.ts](memory-history-seed.ts) saves the history used by delivery tests.
- [memory-search.ts](memory-search.ts) checks bounded reads and pages of matching facts.

## How it connects

Use the test event store for history and the Memory projection for search. Work only
in the temporary key directory provided to the test.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory.test.ts`.
