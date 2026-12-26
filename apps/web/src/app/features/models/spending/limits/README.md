# Edit a budget

Let an owner or administrator edit a daily or monthly limit for the selected payer.

## What it is responsible for

Accept an amount in euros, show validation feedback and focus the relevant control. Keep the
draft in the editor store while new charges arrive.

## Main files

The [editor](budget-limit-editor.component.ts) connects the
[form](budget-limit-editor.component.html) to the current draft.

## How it connects

The [limit stores](../../../../../../state/models/spending/limits/README.md) check the
selected budget and submit whole cents. The [Spending page](../README.md) refreshes the
confirmed amounts.

## How to run or test it

Run the [editor tests](budget-limit-editor.component.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
