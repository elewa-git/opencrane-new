# Model grant fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Model access](../README.md) › Model grant fields

**Giving people access to models**

Find a recipient → **Check the grant details** → Track the saved change

An administrator editing model access needs to see who has a grant and whether a recent
change has taken effect. These checks cover the values the editor can show and the changes
it sends. Each recipient stays with their own grant, recorded change and progress.

## What it is responsible for

Keep each recipient with its grant, the recorded change and the progress of the readers.

## Main files

[Model access](model-access.ts) checks searches, commands, receipts and progress.
[Reply types](model-access.types.ts) follow the grant and candidate checks.

## How it connects

The model editor uses these fields to show each grant and to tell a saved change from one
that is already visible.

[Grant events](../../../../events/grants/README.md) define recipients and actions.
[Receipts](../../../record/receipts/README.md) distinguish a saved change from a visible one.

### Business logic

```mermaid
flowchart TD
  decision{"Is the saved change visible yet?"} -->|Yes| yesPath["Show it as in effect"]
  decision -->|No| noPath["Show it as saved"]
```

- A saved change remains distinct from one that is already visible.
- Searches, commands, receipts and progress reports are each checked.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
