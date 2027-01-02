# Spending stops in chat

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Spending checks](../README.md) › Spending stops in chat

**Chatting with an assistant**

Send a message → **See which budget stopped it** → Check the released amounts

An assistant can stop partway through a turn because a budget prevented it from finishing.
The person waiting needs to know which budget was responsible. This part matches the saved
refusal to the turn they are viewing.

## What it is responsible for

Keep checked amounts visible during a failed read. Clear them when access changes or the
person selects a different turn.

## Main files

The [stop store](budget-stop.store.ts) matches a saved refusal to the [visible
turn](budget-stop.types.ts).

## How it connects

The notice in chat uses the match to show only the amounts the server has released to that
reader.

The [notice](../../../../src/app/features/models/spending/stops/budget-stop-notice.component.ts)
shows only the amounts Server has released to this reader.

### Business logic

```mermaid
flowchart TD
  decision{"Same turn and access?"} -->|Yes| yesPath["Keep checked amounts"]
  decision -->|No| noPath["Clear the amounts"]
```

- Checked amounts stay visible when a later read fails.
- Amounts are cleared when access changes or another turn is selected.

## How to run or test it

Run the [stop tests](budget-stop.store.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
