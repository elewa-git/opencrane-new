# Signed requests for Memory tool tests

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Server](../../../../../README.md) › [Server request and recovery tests](../../../../README.md) › [Server test fixtures](../../../README.md) › [Memory tool fixtures](../../README.md) › [Local gateway and private Memory fixtures](../README.md) › Signed requests for Memory tool tests

**Checking an assistant's private Memory**

Choose a turn and a Memory collection → **Sign a request to recall, save or change a fact** → Check the reply and saved events

A Memory tool request must match its turn and the facts it refers to. These helpers build
signed requests in which a test can alter a single detail to reach a particular check. A
failure could mean that the service accepted a mismatched request, refused a valid one or
returned references that cannot be trusted.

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

Memory tool tests send these requests to the running gateway, then use the validated replies
to prepare later writes, corrections or removals.

The [service fixture](../README.md) supplies the running gateway and Server.
[Recall checks](../../../../../../../libs/memory/recall/README.md) validate the
references. The tests inspect the effects through the saved events and replies.

## How to run or test it

With the [Server test services](../../../../README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/
```
