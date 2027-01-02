# Web access settings

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Tool requests and drafts](../../README.md) › [Who can use an integration](../README.md) › Web access settings

**Controlling access to tools**

Read permitted domains → **Review and edit the list** → Confirm the saved version

An organisation can limit which web domains are permitted. This part lets an administrator
review the saved list before changing it. The list and its version are read together, so an
edit relates to what they saw.

## What it is responsible for

Read the saved list and its revision together. Keep the editor disabled after an
uncertain response until the administrator checks the saved revision again.

## Main files

The [domain store](web-domains.store.ts) reads and saves the list for one visit.
Closing the editor cancels the current request.

## How it connects

The editor passes the new list here and waits for a checked reply.

The [editor](../../../../src/app/features/tools/integrations/web/README.md) passes
the new list to the store. The
[destinations contract](../../../../../../libs/protocol/computers/destinations/README.md)
checks the server reply before an edit can be saved.

### Business logic

- After an uncertain response, editing stays disabled until the saved version is checked
  again.

## How to run or test it

Run the [revision tests](web-domains.store.spec.ts) and
[editor tests](../../../../src/app/features/tools/integrations/web/web-domains.component.spec.ts)
with the [tool tests](../../README.md#how-to-run-or-test-it).
