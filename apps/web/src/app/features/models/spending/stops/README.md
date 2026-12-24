# Budget stop notice

Explain why a spending limit interrupted an assistant reply.

## What it is responsible for

Show the permitted amounts and dates for this turn. Keep details for a different
conversation out of the notice.

## Main files

The [notice](budget-stop-notice.component.ts) formats the checked amounts for its
[message](budget-stop-notice.component.html).

## How it connects

The [stop store](../../../../../../state/models/spending/stops/README.md) follows the
current turn and removes stale details on a refusal.

## How to run or test it

Run the [notice tests](budget-stop-notice.component.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
