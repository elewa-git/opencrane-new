# Provider setup during a visit

The Models screen and the OpenAI panel in Spending show different controls.
Each screen owns its own setup state. A key entered on one page cannot fill
a form on the other.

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

The [setup types](../setup/provider-setup.types.ts) define the steps, progress
and any outstanding command. Each screen gets its values from the page store.
These stores make no requests and keep no data outside the current visit.

## How to run or test it

Run the [provider screen checks](../../../../src/app/features/models/providers/README.md)
from the repository root. Check that a lost reply leaves the original request
available and that losing access clears the form.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/models/providers/**/*.spec.ts'
```
