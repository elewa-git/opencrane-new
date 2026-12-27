# Review model access during setup

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Models in the website](../../../README.md) › [Models and providers](../../README.md) › [Edit model access](../README.md) › Review model access during setup

**Setting up AI for an organisation**

Enable the models → **Review who has access** → Complete setup

Before finishing setup, an admin needs to see who will be able to use each enabled model.
This step gives every model its own editor, so the people and assistants allowed to use it
can be reviewed one model at a time.

## What it is responsible for

Show one editor per model. Only show a confirmed result that matches the current saved
revision.

## Main files

The [setup panel](provider-setup-access.component.ts) binds the [grant list and completion
details](provider-setup-access.component.html).

## How it connects

The setup store follows the selected models, and each editor reports its own changes and
refusals.

The [setup store](../../../../../../../state/models/providers/access/setup/README.md)
follows the selected models. Each [editor](../README.md) reports its own changes and
refusals.

### Business logic

```mermaid
flowchart TD
  decision{"Matches saved revision?"} -->|Yes| yesPath["Show confirmed result"]
  decision -->|No| noPath["Withhold confirmation"]
```

- A confirmed result appears only when it matches the current saved revision.

## How to run or test it

Run the [setup tests](provider-setup-access.component.spec.ts) with the [provider
suite](../../README.md#how-to-run-or-test-it).
