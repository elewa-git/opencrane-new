# Connection setup

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Which models a connection enables](../README.md) › Connection setup

**Setting up AI models**

Save a provider key → **See what is confirmed** → Follow the next step

A saved key does not prove that a provider can be reached or that a model will answer. The
website shows an administrator which of those facts has been confirmed. It then explains
what to do next for that provider.

## What it is responsible for

Distinguish a saved key from a reachable provider and a confirmed model answer. Tell the
administrator when to follow an existing check before trying another.

## Main files

The [setup steps](provider-setup.types.ts) describe the draft and pending changes. The
[provider list](provider-list.ts) replaces a changed row. The [display
rules](provider-display.ts) describe connection facts.

## How it connects

The Models screen and the OpenAI panel in Spending follow the same setup steps, although
each has its own controls.

The [registry](../model-registry.store.ts) and [Spending
panel](../org-openai-connection.store.ts) use the same steps.

### Business logic

```mermaid
flowchart TD
  decision{"Is a check outstanding?"} -->|Yes| yesPath["Follow that check"]
  decision -->|No| noPath["Show the next setup step"]
```

- A saved key, a reachable provider and a confirmed model answer are shown as separate
  facts.
- An outstanding check stays with the saved revision it belongs to.
- The administrator is told when to follow an existing check before trying another.

## How to run or test it

Run the [display tests](provider-display.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
