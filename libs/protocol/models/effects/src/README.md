# Call review fields

Describe the public details of a call, an observation and a saved decision.

## What it is responsible for

Check list, detail and conflict replies without reading the budget or changing
the browser's state.

## Main files

[Review checks](effects.ts) validate the charge and distinguish receipts from
proof that a call was never sent. [Review types](effects.types.ts) give Web the
fields of the list and the detailed reply.

## How it connects

Use the [spending choices](../../spending/src/spending.types.ts),
[event identifiers](../../../../events/fields/src/ids.ts) and
[amounts and digests](../../../../events/fields/README.md) to check each field.
The [Web stores](../../../../../apps/web/state/models/spending/README.md)
load the reply and decide when to read again.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-models-effects` at the root.
