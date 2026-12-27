# Assistant evidence examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Facts behind an assistant’s change](../README.md) › Assistant evidence examples

**Testing assistant changes to Memory**

Prepare a saved turn → **Try valid and faulty evidence** → Check refusals and unchanged facts

An assistant should be able to cite only the facts it received in its turn. These tests try
saves, corrections and deletions with a different requester, an inactive turn, a missing
fact, a later edit and a repeated reference. A failure could mean that an assistant can
change Memory using evidence it never received, or that a valid correction alters the
supplied list of facts.

## What it is responsible for

Reject a different requester, inactive turn, missing fact, later edit or
repeated reference. Keep the supplied list intact after a valid correction.

## Main files

[Evidence tests](evidence.test.ts) cover saves, corrections and deletions.

## How it connects

These examples supply [the evidence check](../src/evidence.ts) with a
saved turn and signed request fields. [Server checks](../../../../apps/server/test/memory/mcp/README.md)
also exercise requests through the running service.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/memory/agent-evidence/test
```
