# Enabled models

Show which models the organisation has enabled and whether the assistants using them have
access.

## What it is responsible for

Keep the date of each check visible and distinguish an unchecked grant from a missing one.
Open the access editor for the chosen model.

## Main files

The [model table](model-table.component.ts) supplies the checked rows and actions to the
[template](model-table.component.html).

## How it connects

The [table store](../../../../../../state/models/providers/table/README.md) reads
assignments and grants. The [access editor](../access/model-access-editor.component.ts) returns to
the selected row.

## How to run or test it

Run the [table tests](model-table.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
