# Hosted tools

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Hosted tools

**Publishing a hosted tool**

Check the tool's image → **Record what the run offers** → Review the tools for publication

A hosted tool runs inside the customer's own silo. Before publishing anything, an
administrator needs to know which tools a particular run actually offered. This area
connects the approved image and the running copy to that recorded list.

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

The catalogue agent requests the tool definitions for review, although only the tests
currently supply a hosted connection.

Within [Tools](../README.md), [Catalogue](../catalogue/README.md) records
the installation. Admission reads the resulting image decision. The [catalogue agent](../../agents/catalogue/README.md)
requests the definitions. Only the tests currently supply a hosted connection.

### Business logic

- The registration and image scan evidence are checked first, and an expired result can be
  checked again.
- The running copy is checked before and after its tools are listed.
- If the event log's reply is lost, the capture step handles the recovery.

## How to run or test it

Follow the [capture checks](capture/README.md#how-to-run-or-test-it) to try
a saved list, a replaced Pod and a lost reply with a disposable event log.
