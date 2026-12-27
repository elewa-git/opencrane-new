# Edit a budget

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Spending](../README.md) › Edit a budget

**Managing the cost of AI work**

Review current spending → **Set a daily or monthly limit** → See the confirmed budget

A spending limit stops new paid calls once it is reached, although a call already running
may go over it. An owner or administrator uses this form to change the daily or monthly
limit for the selected payer.

## What it is responsible for

Accept an amount in euros, show validation feedback and focus the relevant control. Keep the
draft in the editor store while new charges arrive.

## Main files

The [editor](budget-limit-editor.component.ts) connects the
[form](budget-limit-editor.component.html) to the current draft.

## How it connects

The limit stores check the selected budget and submit the new amount, then the Spending page
refreshes the confirmed figures.

The [limit stores](../../../../../../state/models/spending/limits/README.md) check the
selected budget and submit whole cents. The [Spending page](../README.md) refreshes the
confirmed amounts.

### Business logic

- Amounts are entered in euros and sent as whole cents.
- Invalid entries show feedback and move focus to the relevant control.
- The draft stays in place while new charges arrive.

## How to run or test it

Run the [editor tests](budget-limit-editor.component.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
