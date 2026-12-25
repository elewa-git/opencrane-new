# Spending stops in chat

Explain which budget prevented the assistant from completing the current turn.

## What it is responsible for

Keep checked amounts visible during a failed read. Clear them when access changes or the
person selects a different turn.

## Main files

The [stop store](budget-stop.store.ts) matches a saved refusal to the [visible
turn](budget-stop.types.ts).

## How it connects

The [notice](../../../../src/app/features/models/spending/stops/budget-stop-notice.component.ts)
shows only the amounts Server has released to this reader.

## How to run or test it

Run the [stop tests](budget-stop.store.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
