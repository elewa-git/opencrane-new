# Enabled model table

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Which models a connection enables](../README.md) › Enabled model table

**Managing AI models**

Enable models → **Compare access and use** → Fix missing grants

An organisation with several models needs one place to see which are enabled, what they are
used for and who has access. This table brings those facts together. It can point out a
shared assistant that uses a model without its own grant.

## What it is responsible for

Explain missing assistant access only when the saved bindings and grants can both be
checked. Treat an incomplete read as missing information.

## Main files

The [table store](model-table.store.ts) builds [display rows](model-table.types.ts) and
checks [assistant use](model-usage.ts). [Model usage contracts](../../../../../../libs/protocol/models/usage/README.md)
check the saved choices and visible names before the table compares counts.

## How it connects

Administrators open the access editor from the Models table, and closing it refreshes the
affected grants.

The [Models table](../../../../src/app/features/models/providers/table/model-table.component.ts)
opens the [access editor](../access/README.md). Closing the editor refreshes the affected
grants.

### Business logic

```mermaid
flowchart TD
  decision{"Were both lists read?"} -->|Yes| yesPath["Compare assistant access"]
  decision -->|No| noPath["Show missing information"]
```

- A warning about missing assistant access appears only when both the saved assignments and
  the grants can be checked.
- An incomplete read is shown as missing information.

## How to run or test it

Run the [table
tests](../../../../src/app/features/models/providers/table/model-table.component.spec.ts) with the
[provider suite](../README.md#how-to-run-or-test-it).
