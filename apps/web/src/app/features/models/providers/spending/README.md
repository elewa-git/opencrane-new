# Connect OpenAI from Spending

Open the organisation’s OpenAI settings beside the budget that will pay for model calls.

## What it is responsible for

Present the saved connection and the next available setup step. Tell the Spending page when
it needs to refresh or clear private details.

## Main files

The [connection panel](org-openai-connection.component.ts) supplies the
[form](org-openai-connection.component.html) with its current setup progress.

## How it connects

The [Spending page](../../spending/README.md) hosts the panel. Its [connection
store](../../../../../../state/models/providers/org-openai-connection.store.ts) checks each
reply and follows outstanding setup requests.

## How to run or test it

Run the [panel tests](org-openai-connection.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
