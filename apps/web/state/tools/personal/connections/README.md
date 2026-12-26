# Saved connection state

Track the member’s saved profiles and one pending revocation for a chosen tool.

## What it is responsible for

Check the profile version before revoking access. When a reply goes missing, check the
original reference before reporting a result.

## Main files

The [connection store](tool-connections.store.ts) owns profile selection, review and
revocation.

## How it connects

The [connection screen](../../../../src/app/features/tools/personal/connections/README.md)
supplies the tool and manages keyboard focus. The [list states](../my-tools.types.ts)
distinguish a stale view from a refusal.

## How to run or test it

Run the [connection tests](tool-connections.store.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
