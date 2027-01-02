# Budget stop notice

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Spending](../README.md) › Budget stop notice

**Chatting with an assistant**

Send a message → **Learn which limit stopped the reply** → Check the permitted dates and amounts

A reply can stop because a spending limit has been reached. This notice tells the person in
the chat what happened, so the interruption makes sense.

## What it is responsible for

Show the permitted amounts and dates for this turn. Keep details for a different
conversation out of the notice.

## Main files

The [notice](budget-stop-notice.component.ts) formats the checked amounts for its
[message](budget-stop-notice.component.html).

## How it connects

The stop store follows the current turn and gives the notice the details to display.

The [stop store](../../../../../../state/models/spending/stops/README.md) follows the
current turn and removes stale details on a refusal.

### Business logic

```mermaid
flowchart TD
  decision{"May the reader see details?"} -->|Yes| yesPath["Show amounts and dates"]
  decision -->|No| noPath["Clear the details"]
```

- Only amounts and dates this reader may see are shown.
- Details from a different conversation stay out of the notice.

## How to run or test it

Run the [notice tests](budget-stop-notice.component.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
