# Memory fact fixtures

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Memory tool fixtures](../README.md) › Memory fact fixtures

**Checking an assistant's private Memory**

Create temporary keys for a member → **Save facts and their history** → Read, protect or remove those facts

Tests about a member's Memory need saved facts that can be thrown away afterwards. These
examples prepare the keys, saved history and search checks for each case, with search by
meaning switched off. A failure could mean that a search returned the wrong page or too many
facts, or that a saved version could not be matched to its key files.

## What it is responsible for

Build disposable data for a test and check its returned pages. The Server still decides
which facts a member may see. Keep semantic Recall off.

## Main files

- [memory-directory.ts](memory-directory.ts) finds the key directory for the current test.
- [memory-key-files.ts](memory-key-files.ts) locates the files associated with one saved revision.
- [memory-history-seed.ts](memory-history-seed.ts) saves the history used by delivery tests.
- [memory-search.ts](memory-search.ts) checks bounded reads and pages of matching facts.

## How it connects

Fact and delivery tests use this disposable data, while the Server still decides which facts
a member may see.

Use the test event store for history and the Memory projection for search. Work only
in the temporary key directory provided to the test.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/facts`.
