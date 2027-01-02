# Edit model access

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Models in the website](../../README.md) › [Models and providers](../README.md) › Edit model access

**Setting up AI for an organisation**

Choose a model → **Decide who may use it** → Confirm the saved access

Enabling a model still leaves the question of who may use it. This editor lets an owner or
admin choose the people, groups and assistants with access, for example one team or a shared
assistant.

## What it is responsible for

Show a saved grant until a removal is confirmed. Keep an unconfirmed command available for
another check without submitting it twice.

## Main files

The [editor](model-access-editor.component.ts) links [selection and
confirmation](model-access-editor.component.html) to the selected model.

## How it connects

The model table and the setup panel open the same editor, which reads current permissions
and checks the result of each change.

The [access store](../../../../../../state/models/providers/access/README.md) reads grants
and checks the result. The [table](../table/README.md) and [setup panel](setup/README.md)
open the same editor.

### Business logic

```mermaid
flowchart TD
  decision{"Is the change confirmed?"} -->|Yes| yesPath["Show updated access"]
  decision -->|No| noPath["Offer another check"]
```

- Existing access stays on screen until its removal is confirmed.
- An unconfirmed change can be checked again without submitting it twice.

## How to run or test it

Run the [access tests](model-access-editor.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
