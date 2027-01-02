# Saved connection state

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Tool requests and drafts](../../README.md) › [Personal tools](../README.md) › Saved connection state

**Managing a personal connection**

Choose a tool → **Review a saved profile** → Check the revocation result

A member may want to withdraw access from an account they connected earlier. This store
tracks their saved profiles for the chosen tool and follows one pending revocation at a
time.

## What it is responsible for

Check the profile version before revoking access. When a reply goes missing, check the
original reference before reporting a result.

## Main files

The [connection store](tool-connections.store.ts) owns profile selection, review and
revocation.

## How it connects

The connection screen supplies the tool, manages keyboard focus and shows the member the
saved profiles and the revocation result.

The [connection screen](../../../../src/app/features/tools/personal/connections/README.md)
supplies the tool and manages keyboard focus. The [list states](../my-tools.types.ts)
distinguish a stale view from a refusal.

### Business logic

- The profile version is checked before access is revoked.
- When a reply goes missing, the original reference is checked before any result is
  reported.
- A stale view is shown differently from a refusal.

## How to run or test it

Run the [connection tests](tool-connections.store.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
