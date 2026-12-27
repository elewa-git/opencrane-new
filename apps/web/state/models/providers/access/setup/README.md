# Access during setup

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website state](../../../../README.md) › [Model use in the browser](../../../README.md) › [Which models a connection enables](../../README.md) › [Access to a model](../README.md) › Access during setup

**Setting up AI models**

Enable several models → **Check access for each** → Finish provider setup

Enabling a model does not by itself show who may use it. When an administrator enables two
models during setup, the website shows whether the grants for each have been checked. A
result for one model never stands in for another.

## What it is responsible for

Match each result to the saved revision. Discard results from an earlier model list or a
connection the administrator can no longer manage.

## Main files

The [setup store](provider-setup-access.store.ts) keeps a separate check for each model.

## How it connects

The setup panel passes on changes from the access editor, and the administrator uses the
results to see which models still need attention.

The [setup
panel](../../../../../src/app/features/models/providers/access/setup/provider-setup-access.component.ts)
reports changes from the [access editor](../README.md). A successful paid check cannot grant
access.

### Business logic

```mermaid
flowchart TD
  decision{"Does the result match this revision?"} -->|Yes| yesPath["Mark access as checked"]
  decision -->|No| noPath["Discard the result"]
```

- Each result must match the saved revision.
- Results from an earlier model list are discarded, as are those for a connection the
  administrator can no longer manage.
- A successful paid test does not grant anyone access.

## How to run or test it

Run the [setup tests](provider-setup-access.store.spec.ts) with the [provider
suite](../../README.md#how-to-run-or-test-it).
