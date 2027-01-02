# Requests to change a saved fact

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Memory messages](../../README.md) › [Correcting and forgetting a fact](../README.md) › Requests to change a saved fact

**Keeping saved facts accurate**

Prepare a change request → **Test good and bad requests** → Refuse unclear requests

These tests send valid and malformed correction and removal requests to the input checks. A
failure could mean that an ambiguous path is accepted, or that text slips into a request to
forget a fact. It could also mean that a member's request is confused with an assistant's
correction.

## What it is responsible for

Check valid and malformed paths and inputs for correction and removal.

## Main files

[memory-target.test.ts](memory-target.test.ts) includes ambiguous paths,
missing or unexpected dependencies and attempts to send text during removal.
It also checks that revisions are positive safe integers.

## How it connects

Contributors run them without a service or database, and the Memory service still decides
who may write.

The [input checks](../src/README.md) run without a service or a database.
[Memory changes](../../../../memory/changes/README.md) decides who may write.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/memory/changes/test` at the root.
