# Model usage reply checks

Read the saved model choices and assistant names used by the model table.

## What it is responsible for

Check each row while keeping extra fields that the browser can safely read as JSON.

## Main files

[Model usage](model-usage.ts) checks a single choice, the list of choices
for a provider and the list of assistants visible to the caller.

## How it connects

The [table store](../../../../../apps/web/state/models/providers/table/README.md)
checks the replies before comparing them with grants. [Provider events](../../../../events/models/providers/README.md)
name the allowed targets and states. [Protocol JSON](../../../json/README.md) checks extra fields.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/usage/test` at the root.
