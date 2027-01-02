# Call status examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Status of an approved tool call](../README.md) › Call status examples

**Recovering from a lost reply**

Create a sample attempt → **Test each evidence value** → Refuse private details

A permit may have been used even when no outcome was recorded, and that fact should stay
visible. These tests check each kind of evidence and refuse extra fields. A failure could
hide a used permit from a participant or let private data into the status.

## What it is responsible for

Check each evidence value and refuse extra fields that could disclose private data.

## Main files

[Call examples](original-call.test.ts) cover both direct and adapter observations.

## How it connects

Developers run the examples on evidence recorded directly and through an adapter, with no
gateway, agent or tool needed.

Vitest passes independent replies to the [status check](../src/original-call.ts).
The test needs no gateway, agent or tool.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/call-status/test` at the root.
