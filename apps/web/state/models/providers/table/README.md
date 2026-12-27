# Enabled model table

Match enabled models to provider connections, task routes and access grants.

## What it is responsible for

Explain missing assistant access only when the saved bindings and grants can both be
checked. Treat an incomplete read as missing information.

## Main files

The [table store](model-table.store.ts) builds [display rows](model-table.types.ts) and
checks [assistant use](model-usage.ts). [Model usage contracts](../../../../../../libs/protocol/models/usage/README.md)
check the saved choices and visible names before the table compares counts.

## How it connects

The [Models table](../../../../src/app/features/models/providers/table/model-table.component.ts)
opens the [access editor](../access/README.md). Closing the editor refreshes the affected
grants.

## How to run or test it

Run the [table
tests](../../../../src/app/features/models/providers/table/model-table.component.spec.ts) with the
[provider suite](../README.md#how-to-run-or-test-it).
