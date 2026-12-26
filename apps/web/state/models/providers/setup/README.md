# Connection setup

Explain the next step for each provider while keeping outstanding checks with the saved
revision.

## What it is responsible for

Distinguish a saved key from a reachable provider and a confirmed model answer. Tell the
administrator when to follow an existing check before trying another.

## Main files

The [setup steps](provider-setup.types.ts) describe the draft and pending changes. The
[provider list](provider-list.ts) replaces a changed row. The [display
rules](provider-display.ts) describe connection facts.

## How it connects

The [registry](../model-registry.store.ts) and [Spending
panel](../org-openai-connection.store.ts) use the same steps.

## How to run or test it

Run the [display tests](provider-display.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
