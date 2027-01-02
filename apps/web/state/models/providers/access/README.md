# Access to a model

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Model use in the browser](../../README.md) › [Which models a connection enables](../README.md) › Access to a model

**Setting up AI models**

Pick a model → **Grant or remove access** → Confirm who can use it

An admin may need to give a group access to one model or take it away from a person. The
website follows each change until its result is clear. The admin can see whether an earlier
change still needs checking before making another.

## What it is responsible for

Keep the original command reference during a lost reply. Clear private details on refusal
and ignore later replies for the previous model.

## Main files

The [access store](model-access.store.ts) follows the [grant states](model-access.types.ts).
The [recovery code](model-access-recovery.ts) checks the saved reference before offering
another change.

## How it connects

The access editor uses these results to show current grants, and provider setup keeps a
separate check for each enabled model.

The [grant choices](../../../access/README.md) name actions and saved operations.
The [grant contracts](../../../../../../libs/protocol/models/access/README.md)
check replies before the store updates the page. The [access
editor](../../../../src/app/features/models/providers/access/model-access-editor.component.ts)
controls focus. The [setup store](setup/README.md) keeps checks separate for each enabled
model.

### Business logic

```mermaid
flowchart TD
  decision{"Is the last change clear?"} -->|Yes| yesPath["Allow another change"]
  decision -->|No| noPath["Check its saved reference"]
```

- A lost reply keeps its original reference so the result can be looked up.
- A refusal clears private details.
- Late replies for a previously opened model are ignored.

## How to run or test it

Run the [access
tests](../../../../src/app/features/models/providers/access/model-access-editor.component.spec.ts)
with the [provider suite](../README.md#how-to-run-or-test-it).
