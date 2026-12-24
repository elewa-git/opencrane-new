# Web access settings

Let an administrator review the organisation’s permitted web domains before a change.

## What it is responsible for

Read the saved list and its revision together. Keep the editor disabled after an
uncertain response until the administrator checks the saved revision again.

## Main files

The [domain store](web-domains.store.ts) reads and saves the list for one visit.
Closing the editor cancels the current request.

## How it connects

The [editor](../../../../src/app/features/tools/integrations/web/README.md) passes
the new list to the store. The
[destinations contract](../../../../../../libs/protocol/computers/destinations/README.md)
checks the server reply before an edit can be saved.

## How to run or test it

Run the [revision tests](web-domains.store.spec.ts) and
[editor tests](../../../../src/app/features/tools/integrations/web/web-domains.component.spec.ts)
with the [tool tests](../../README.md#how-to-run-or-test-it).
