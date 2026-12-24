# Tool events

A saved tool catalogue lets the website and event readers agree on the tools a server reported.

## What it is responsible for

Define the evidence of discovery, inspection and credential use. [Tools](../../tools/README.md)
owns the decision to accept a change to a catalogue.

## Main files

[Catalogue](catalogue/README.md) checks tool descriptions and hosted runs.
[Credentials](credentials/README.md) checks what a tool requests at startup and records for one call.

## How it connects

The [event registry](../main/src/mcp-events.ts) and
[website contract](../../protocol/main/src/integrations.ts) read the same fields.
[Models](../../models/main/README.md) checks a release against the approved request and account.

## How to run or test it

Run the [catalogue](catalogue/README.md#how-to-run-or-test-it) and
[credential checks](credentials/README.md#how-to-run-or-test-it) at the repository root.
