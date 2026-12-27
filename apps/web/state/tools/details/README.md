# Integration details and status

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Tool requests and drafts](../README.md) › Integration details and status

**Managing an integration**

Find it in the register → **Check its details and status** → Review tool changes

An installed integration may still lack an account, an audience or a published set of tools.
This part gathers those facts for one integration so an administrator can see what is ready
and what to do next.

## What it is responsible for

Read the server before its policy. Show dated facts after a failed refresh. Keep separate
checks for installation, connection, audience and publication so a single mode cannot imply
permission.

## Main files

The [details store](integration-detail.store.ts) coordinates the reads. The [fact
list](facts/integration-facts-map.ts) explains each result. [Publication
status](integration-status.ts) supplies the message and the next available action.

The [page callbacks](integration-detail.types.ts) coordinate focus after a refusal. The
[publication states](integration-status.types.ts) identify which request needs a check.

## How it connects

The detail page displays these facts and uses them, with the comparison and publication
checks, before an administrator confirms tool changes.

The [publication contract](../../../../../libs/protocol/tools/publication/README.md)
names the results Server can confirm. Web keeps the current step of a
review separately so a lost reply leaves the right action available.
The [register API](../register-api.ts) checks the list before this store looks for
the selected server. The [detail
page](../../../src/app/features/tools/integrations/details/integration-detail.component.ts) displays
these facts. It uses the [comparison](../comparison/README.md) and [publication
checks](../publication/README.md) before confirming tool changes.

### Business logic

- The page checks the register before it looks up the selected tool server, then reads that
  server before its policy.
- Installation, connection, audience and publication are checked separately, because passing
  one check does not give permission.
- Earlier facts stay visible with their date after a failed refresh.
- A lost reply keeps the current review step, leaving the right action available.

## How to run or test it

Run the [detail store tests](integration-detail.store.spec.ts) with delayed reads and the
[fact tests](facts/integration-facts-map.spec.ts) with incomplete evidence.
