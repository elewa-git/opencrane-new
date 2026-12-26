# Signed requests for Memory tool tests

Prepare a request for one turn and collection, using the same local identity
and backend as the running test.

## What it is responsible for

Build calls that can reach a specific permission or evidence check. Let each
case change just the claim or input it needs. Validate replies before using
their preparation identifiers, references or proof.

## Main files

- [Recall](recall.ts) binds a selected scope to the live turn and its backend.
- [Remember](remember.ts) uses the returned fact revisions to prepare a write.
- [Changes](change.ts) prepare a correction or removal and the matching proof.
- [Request types](change.types.ts) name the expected fields and the deliberate
  changes used by refusal cases.

## How it connects

The [service fixture](../README.md) supplies the running gateway and Server.
[Recall checks](../../../../../../../libs/memory/recall/README.md) validate the
references. The tests inspect the effects through the saved events and replies.

## How to run or test it

With the [Server test services](../../../../README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-mcp.test.ts
```
