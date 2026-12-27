# Call review fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Model call reviews](../README.md) › Call review fields

**Settling a disputed model charge**

Load a call for review → **Check its charge and evidence** → Show the details in Web

A reviewer needs to see what a call used and what evidence supports its price. This folder
describes and checks those public details, along with any saved decision. It covers the
list, the detailed view and replies about conflicts.

## What it is responsible for

Check list, detail and conflict replies without reading the budget or changing
the browser's state.

## Main files

[Review checks](effects.ts) validate the charge and distinguish receipts from
proof that a call was never sent. [Review types](effects.types.ts) give Web the
fields of the list and the detailed reply.

## How it connects

Web stores load the checked replies and decide when to read them again.

Use the [spending choices](../../spending/src/spending.types.ts),
[event identifiers](../../../../events/fields/src/ids.ts) and
[amounts and digests](../../../../events/fields/README.md) to check each field.
The [Web stores](../../../../../apps/web/state/models/spending/README.md)
load the reply and decide when to read again.

### Business logic

```mermaid
flowchart TD
  decision{"Is there proof it was never sent?"} -->|Yes| yesPath["Treat the call as unsent"]
  decision -->|No| noPath["Look for a provider receipt"]
```

- A provider receipt and proof that a call was never sent are treated as different evidence.
- These checks leave the budget and the browser's state unchanged.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-models-effects` at the root.
