# Integration checks

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Tool requests and drafts](../../README.md) › [Integration details and status](../README.md) › Integration checks

**Managing an integration**

Read the register entry and policy → **Report four separate checks** → See what is missing

Someone looking at an integration card needs to know which part is holding it up. The card
reports installation, account, permissions and availability on separate rows, so an
installed tool with no account is easy to spot.

## What it is responsible for

Show when a check was last made. Keep a paused tool visible and explain which checks are
missing while its catalogue changes.

## Main files

The [fact builder](integration-facts-map.ts) turns a register entry and the checked policy
into the four rows on the card.

The [fact types](integration-facts.types.ts) describe the checked rows on tool and model cards.

## How it connects

The integration store supplies the register entry and checked policy, and the card shows the
resulting rows with the same display states as other connection screens.

The [integration store](../integration-detail.store.ts) supplies both replies and their read
state. The card uses the same display states as other connection screens.

### Business logic

```mermaid
flowchart TD
  decision{"Is a paused tool's catalogue changing?"} -->|Yes| yesPath["Show checks and explain what is missing"]
  decision -->|No| noPath["Show the four checks"]
```

- Each card shows when a check was last made.
- A paused tool stays visible while its catalogue changes, with an explanation of the
  missing checks.

## How to run or test it

Run the [fact tests](integration-facts-map.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
