# Provider controls

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Models and providers](../README.md) › Provider controls

**Setting up AI models**

Open a provider connection → **Enter a key or consent** → Check the connection

An admin can enter an OpenAI key from either the Models page or Spending. These shared
controls make typing, keyboard use and closing a dialog work the same way in both places.

## What it is responsible for

Forward the current key or consent entry to the relevant store. Return focus to the control
that opened a dialog and stop pending work when the page closes.

## Main files

The [shared controls](provider-controls.ts) connect form events to setup steps and focus
targets.

The [registry styles](registry-controls.css) are shared with the chat controls. The
[setup styles](provider-setup.css) also apply to the access step during setup.

## How it connects

The Models page and the Spending panel each supply their own provider store, which receives
the key or consent entry.

The [Models page](../model-registry.component.ts) and [Spending
panel](../spending/org-openai-connection.component.ts) each supply their own [provider
store](../../../../../../state/models/providers/README.md).

### Business logic

- Closing a dialog returns focus to the control that opened it.
- Closing the page stops pending work.

## How to run or test it

Run the [Models](../model-registry.component.spec.ts) and [connection
tests](../spending/org-openai-connection.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
