# Connect OpenAI from Spending

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Models and providers](../README.md) › Connect OpenAI from Spending

**Paying for AI models**

Open Spending → **Connect the OpenAI account** → Review the refreshed budget

Model calls cost money, so it helps to see the OpenAI connection beside the budget that pays
for them. This panel shows the saved connection and the next setup step available.

## What it is responsible for

Present the saved connection and the next available setup step. Tell the Spending page when
it needs to refresh or clear private details.

## Main files

The [connection panel](org-openai-connection.component.ts) supplies the
[form](org-openai-connection.component.html) with its current setup progress.

## How it connects

The Spending page hosts the panel and refreshes or clears private details when the panel
tells it to.

The [Spending page](../../spending/README.md) hosts the panel. Its [connection
store](../../../../../../state/models/providers/org-openai-connection.store.ts) checks each
reply and follows outstanding setup requests.

### Business logic

- Each reply is checked before the panel relies on it.
- Outstanding setup requests are followed until their result is known.

## How to run or test it

Run the [panel tests](org-openai-connection.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
