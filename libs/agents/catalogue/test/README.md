# Catalogue examples

These tests supply replies without opening a network connection.

## What it is responsible for

Check the exact tool definitions an administrator can review. Show when one
invalid tool can be excluded and when the entire list must be refused.

## Main files

[inventory.test.ts](inventory.test.ts) covers schema declarations, metadata,
revisions and the lifetime of the returned list.

## How it connects

The [agent](../src/discover.ts) requests pages from the test reader.
The [JSON validator](../../../../protocol/json/README.md) checks each saved
tool definition before it is compared with the original.
[Gateway tests](../../../../apps/agent-gateway/test/discovery/README.md) cover
the active registration and timeout rules separately.

## How to run or test it

Run the [agent tests](../README.md#how-to-run-or-test-it) from the repository root.
