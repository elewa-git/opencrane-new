# Personal account controls

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Personal settings](../README.md) › Personal account controls

**Managing personal settings**

Open the Account page → **Compare budget and plan** → Choose a model in chat

A member may have two limits to watch, the organisation's monthly budget and their own
ChatGPT plan. These controls show each one separately because the figures come from
different sources.

## What it is responsible for

- Clear the live budget when its connection closes or the member changes.
- Link or disconnect the member’s own plan and check the result.
- Show a usage window only while the provider’s reading is current.

## Main files

[Account budget](budget/account-budget.component.ts) shows amounts in euros.
[ChatGPT connection](connection/chatgpt-connection.component.ts) asks for the member’s
current link before offering any actions.
[Plan usage](usage/plan-usage.component.ts) displays provider limits and reset times.

## How it connects

Account and Spending share the connection controls, while chat uses the budget and plan
displays to show what remains.

[Account](../README.md) and [Spending](../../models/spending/README.md)
use the same connection controls. [Chat](../../conversations/workspace/README.md) also
uses the budget and plan displays. Each card has its own [store](../../../../../state/account/README.md).
All three pages use the same [expiry check](../../../../../state/account/plan/current-plan-usage.ts).

### Business logic

```mermaid
flowchart TD
  decision{"Is the plan reading current?"} -->|Yes| yesPath["Show the usage window"]
  decision -->|No| noPath["Remove the old reading"]
```

- The live budget clears when its connection closes or a different member signs in.
- Members can link or disconnect only their own plan, and the card checks the result.
- A usage window stays visible only while the provider's reading is current.

## How to run or test it

The [budget tests](budget/account-budget.component.spec.ts) check member changes
and closed connections. The [plan tests](connection/chatgpt-connection.component.spec.ts)
check consent, deadlines and account access. Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/account/elements/**/*.spec.ts'
```
