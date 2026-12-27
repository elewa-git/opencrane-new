# Catalogue permission messages

Check each page request before either service relies on it.

## What it is responsible for

Keep each request specific to a single page of a registered catalogue.
Leave the address and cursor with the Gateway worker.

## Main files

[Reference validation](reference.ts) checks the installation and refresh
positions. [Reference types](reference.types.ts) define the callback that
returns a decision for the same request.

## How it connects

Use the shared [record IDs](../../../events/fields/src/ids.ts) and
[read methods](../../../protocol/tools/requests/src/inventory.types.ts).
Gateway and Approver exchange only these checked messages.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
