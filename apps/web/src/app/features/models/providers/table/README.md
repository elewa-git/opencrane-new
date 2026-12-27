# Enabled models

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Models and providers](../README.md) › Enabled models

**Giving assistants access to models**

Enable a model → **Check which assistants have access** → Edit access for that model

Enabling a model does not guarantee that every assistant can use it. This table lists the
organisation's enabled models and shows whether the assistants using them have access.

## What it is responsible for

Keep the date of each check visible and distinguish an unchecked grant from a missing one.
Open the access editor for the chosen model.

## Main files

The [model table](model-table.component.ts) supplies the checked rows and actions to the
[template](model-table.component.html).

## How it connects

Owners and admins choose a row to open the access editor, then return to the same row when
they finish.

The [table store](../../../../../../state/models/providers/table/README.md) reads
assignments and grants. The [access editor](../access/model-access-editor.component.ts) returns to
the selected row.

### Business logic

```mermaid
flowchart TD
  decision{"Has the grant been checked?"} -->|Yes| yesPath["Show access and date"]
  decision -->|No| noPath["Mark as unchecked"]
```

- The date of each check stays visible, so readers can judge how recent it is.
- An unchecked grant is shown differently from a missing one.

## How to run or test it

Run the [table tests](model-table.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
