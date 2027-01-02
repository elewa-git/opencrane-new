# Spending requests

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Spending checks](../README.md) › Spending requests

**Checking model spending**

Open the Spending page → **Check each reply** → Show budgets and calls

Spending figures guide real decisions, so a faulty reply should never appear as a valid
result. This part checks budget summaries, unresolved calls and saved decisions before
anything reaches the screen.

## What it is responsible for

Keep a refusal to change a selected budget separate from loss of access to the whole page.
Each reply belongs to the request that started it.

## Main files

The [spending requests](spending-reads.ts) validate HTTP replies for both the budget and
unresolved call sections.

## How it connects

The limit editor and call review use these checked replies while keeping their own drafts.

The [limit editor](../limits/README.md) and [call review](../effects/README.md) keep their
own drafts. Protocol checks the shapes returned by Server.

### Business logic

```mermaid
flowchart TD
  decision{"Does a refusal cover the whole page?"} -->|Yes| yesPath["Treat page access as lost"]
  decision -->|No| noPath["Refuse only that budget change"]
```

- A refusal to change one budget is handled separately from losing access to the whole page.
- Each reply belongs only to the request that started it.

## How to run or test it

Run the [request tests](spending-reads.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
