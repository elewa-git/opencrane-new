# Catalogue examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Agents](../../README.md) › [Catalogue agent](../README.md) › Catalogue examples

**Checking what administrators see before tool review**

Supply sample replies → **Check the resulting list** → Compare saved definitions

Administrators rely on the tool list being accurate when they decide what an assistant may
use. These tests feed made-up server replies to the catalogue agent and check the list it
returns. A failure could mean that a tool's definition was altered, an invalid tool slipped
through or an expired list looked current. No network connection is opened, so the tests say
nothing about a live tool server. Gateway's own tests cover active registration and
timeouts.

## What it is responsible for

Check the exact tool definitions an administrator can review. Show when one
invalid tool can be excluded and when the entire list must be refused.

## Main files

[inventory.test.ts](inventory.test.ts) covers schema declarations, metadata,
revisions and the lifetime of the returned list.

## How it connects

The [agent](../src/discover.ts) requests pages from the test reader.
The [JSON validator](../../../protocol/json/README.md) checks each saved
tool definition before it is compared with the original.
[Gateway tests](../../../../apps/agent-gateway/test/discovery/README.md) cover
the active registration and timeout rules separately.

## How to run or test it

Run the [agent tests](../README.md#how-to-run-or-test-it) from the repository root.
