# Saved connections

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Personal connections](../README.md) › Saved connections

**Managing your connected accounts**

Open a tool's saved accounts → **Review what revoking will do** → Confirm or cancel

A member may no longer want OpenCrane to use an account they connected earlier. This part
shows the saved accounts for a tool and explains what will happen before one is revoked.

## What it is responsible for

Show saved profiles for the selected tool. Keep keyboard focus inside the review dialog and
return it to the opening control after cancellation.

## Main files

The [account list](tool-connections.component.ts) opens the review in the [connections
template](tool-connections.component.html).

## How it connects

The connection store checks the version of the saved account and follows the revocation
through to its result.

The [connection store](../../../../../../state/tools/personal/connections/tool-connections.store.ts) checks the
profile version and follows the original reference after a lost reply. The [key
controls](../credentials/README.md) handle new credentials and assistant choices.

### Business logic

- Cancelling the review returns keyboard focus to the control that opened it.
- If the reply to a revocation goes missing, the store follows the original request by its
  reference.

## How to run or test it

Run the [profile tests](tool-connections.component.spec.ts) with the [personal tools
suite](../README.md#how-to-run-or-test-it).
