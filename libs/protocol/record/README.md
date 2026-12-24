# Record messages

These messages describe evidence a reader can see for a saved action.
A decision, a reported result and a charge may arrive at different times.

## What it is responsible for

Define the public fields the website can use to explain a recorded change.
Keep private event contents out of the reply.

## Main files

The [receipts package](receipts/README.md) confirms that a change has a saved position.
An upload also needs a file id.

[Identifiers](ids/README.md) checks references from links, form fields
and browser storage before Web sends a request.

[History](history/README.md) checks search filters, entries and pages of
evidence for one entry.

## How it connects

[Projections](../../projections/main/src/audit.ts) reads the saved facts.
[Server](../../../apps/server/src/audit/routes.ts) checks the reader's access.
[Web](../../../apps/web/state/record/README.md) checks each reply before showing it.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/history/test` at the root.
