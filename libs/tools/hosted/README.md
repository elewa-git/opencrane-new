# Hosted tools

A hosted tool runs in the customer’s silo. An administrator needs to know
which tools a particular run actually offered before deciding what to publish.

## What it is responsible for

Connect the approved image and the observed Pod to the list of tools a worker
records for review. [Image checks](../images/README.md) and
[instance management](../instances/README.md) have separate owners.

## Main files

[Admission](admission/README.md) checks the registration and the evidence from
the image scanner. It can also request another check of an expired result.
[Capture](capture/README.md) checks the run before and after the catalogue
agent requests the list. It also handles a lost reply from the event log.

## How it connects

Within [Tools](../README.md), [Catalogue](../catalogue/README.md) records
the installation. Admission reads the resulting image decision. The [catalogue agent](../../agents/catalogue/README.md)
requests the definitions. Only the tests currently supply a hosted connection.

## How to run or test it

Follow the [capture checks](capture/README.md#how-to-run-or-test-it) to try
a saved list, a replaced Pod and a lost reply with a disposable event log.
