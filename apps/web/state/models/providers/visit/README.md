# Provider setup during a visit

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Which models a connection enables](../README.md) › Provider setup during a visit

**Setting up AI models**

Open a setup screen → **Enter keys and choices** → Submit the change

An administrator can set up a provider from the Models screen or from Spending. Each screen
keeps its own entries for the current visit. A key typed on one page therefore cannot appear
in a form on the other.

## What it is responsible for

Keep changes in private signals and let controls read the current values.
The [page store](../provider-page.store.ts) handles requests and permission
loss. Only the actions for a particular part of setup can update its signals.

## Main files

- [ProviderFeedbackStore](provider-feedback.store.ts) — Report the status and outcome of the current provider change.
- [ProviderKeyInputStore](provider-key-input.store.ts) — Keep the first provider key separate from a proposed replacement.
- [ProviderCommandsStore](provider-commands.store.ts) — Keep outstanding provider commands separate from consent to run a paid test.
- [ProviderSelectionStore](provider-selection.store.ts) — Keep the current provider and model choices with their setup step.
- [ProviderCatalogueStore](provider-catalogue.store.ts) — Keep the visible provider catalogue with its prices, routing and refresh status.

## How it connects

The page store handles requests and passes the current values to the controls on its own
screen.

The [setup types](../setup/provider-setup.types.ts) define the steps, progress
and any outstanding command. Each screen gets its values from the page store.
These stores make no requests and keep no data outside the current visit.

### Business logic

```mermaid
flowchart TD
  decision{"Does access remain?"} -->|Yes| yesPath["Keep this visit's entries"]
  decision -->|No| noPath["Clear the form"]
```

- A first key is kept separate from a proposed replacement.
- Outstanding requests are kept apart from consent to run a paid test.
- A lost reply leaves the original request available to check during the visit.
- Losing access clears the form, and its entries are not kept in the browser after the
  visit.

## How to run or test it

Run the [provider screen checks](../../../../src/app/features/models/providers/README.md)
from the repository root. Check that a lost reply leaves the original request
available and that losing access clears the form.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/models/providers/**/*.spec.ts'
```
