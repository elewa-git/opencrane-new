# Integration details and status

Explain what is installed, connected and available for a particular integration.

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

The [publication contract](../../../../../libs/protocol/tools/publication/README.md)
names the results Server can confirm. Web keeps the current step of a
review separately so a lost reply leaves the right action available.
The [register API](../register-api.ts) checks the list before this store looks for
the selected server. The [detail
page](../../../src/app/features/tools/integrations/details/integration-detail.component.ts) displays
these facts. It uses the [comparison](../comparison/README.md) and [publication
checks](../publication/README.md) before confirming tool changes.

## How to run or test it

Run the [detail store tests](integration-detail.store.spec.ts) with delayed reads and the
[fact tests](facts/integration-facts-map.spec.ts) with incomplete evidence.
