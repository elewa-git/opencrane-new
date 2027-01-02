# Desktop control records

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Computer events](../../README.md) › [Desktop control events](../README.md) › Desktop control records

**Defining desktop control events and proofs**

Use the shared stop messages → **Check the saved control record** → Return the checked fields

A different Computer could take over the same job, and a handover meant for the earlier one
might then be accepted by mistake. Saved control records therefore name a generation, which
must match. The site currently allows watching only.

## What it is responsible for

Describe a pause, its receipt, the resulting control lease and proof of closure.

## Main files

[Control](control.ts) checks saved events. [Stop proof](stop-proof.ts) names
the messages that the Computer and Server exchange before control can start.

## How it connects

The [registry](../../../main/src/registry.ts) loads the event definitions.
The Computer image includes only the stop values and checks its installed copy.

## How to run or test it

Run the [control checks](../README.md#how-to-run-or-test-it) from the repository root.
