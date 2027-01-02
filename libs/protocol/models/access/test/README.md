# Model grant examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Model access](../README.md) › Model grant examples

**Giving people access to models**

Request an access change → **Test the grant reply** → Show the proven state

These examples test what the browser may conclude from a reply about model access. They
cover both grant operations, incomplete receipts, failure reasons and partial progress. A
failure could mean that the editor would tell an administrator a change was confirmed when
the evidence was missing.

## What it is responsible for

Cover both grant operations, incomplete receipts, failure reasons and partial progress.

## Main files

[Receipt examples](model-access.test.ts) keep the expected wire values independent of the checks.

## How it connects

Contributors run them in memory against the grant checks, and separate grant tests also
cover the shared recipient fields.

The [grant checks](../src/model-access.ts) run in memory.
The [grant tests](../../../tools/facts/test/integration-facts.test.ts) also check the shared recipient fields.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/access/test` at the root.
