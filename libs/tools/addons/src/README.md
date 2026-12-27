# Writing a request or decision

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Requests for new tools](../README.md) › Writing a request or decision

**Requesting a new tool**

Member or administrator submits a form → **Check and save the change** → Rebuild the request lists

A request for a tool and its eventual answer belong together, so the decision can be traced
back to the original need. This code checks the submitted fields and the caller's current
role, then saves each change on the same event stream.

## What it is responsible for

Check the submitted fields and the caller’s current role before saving a change.
Leave installation and permission grants to their own commands.

## Main files

- [addon-requests.ts](addon-requests.ts) checks each request and decision before writing.
- [addon-append.types.ts](addon-append.types.ts) ties the write to the reviewed tool revision.

## How it connects

Server's routes supply the session details, and Projections uses the saved events to rebuild
the lists for members and administrators.

The [routes](../../../../apps/server/src/integrations/requests/addon-requests.ts)
supply session details. The [event store](../../../event-store/main/README.md)
records the result, from which [Projections](../../../projections/main/README.md)
can rebuild the member and administrator lists.

### Business logic

- An acceptance is tied to the exact tool revision that was reviewed.
- Installing a tool and granting permission are handled by separate commands.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
