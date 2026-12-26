# Writing a request or decision

These files keep a member’s request and the answer on one event stream.

## What it is responsible for

Check the submitted fields and the caller’s current role before saving a change.
Leave installation and permission grants to their own commands.

## Main files

- [addon-requests.ts](addon-requests.ts) checks each request and decision before writing.
- [addon-append.types.ts](addon-append.types.ts) ties the write to the reviewed tool revision.

## How it connects

The [routes](../../../../apps/server/src/integrations/requests/addon-requests.ts)
supply session details. The [event store](../../../event-store/main/README.md)
records the result, from which [Projections](../../../projections/main/README.md)
can rebuild the member and administrator lists.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
