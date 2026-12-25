# Provider controls

Give the Models page and the OpenAI panel in Spending the same keyboard and form behaviour.

## What it is responsible for

Forward the current key or consent entry to the relevant store. Return focus to the control
that opened a dialog and stop pending work when the page closes.

## Main files

The [shared controls](provider-controls.ts) connect form events to setup steps and focus
targets.

The [registry styles](registry-controls.css) are shared with the chat controls. The
[setup styles](provider-setup.css) also apply to the access step during setup.

## How it connects

The [Models page](../model-registry.component.ts) and [Spending
panel](../spending/org-openai-connection.component.ts) each supply their own [provider
store](../../../../../../state/models/providers/README.md).

## How to run or test it

Run the [Models](../model-registry.component.spec.ts) and [connection
tests](../spending/org-openai-connection.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
