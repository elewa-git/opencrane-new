# Model usage reply checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Model usage](../README.md) › Model usage reply checks

**Choosing models for assistants**

Save a model choice → **Check the saved choices** → Compare choices with grants

An administrator looking at the model table needs to see which assistants use each model.
The table can only show that if the saved choices and assistant names arrive intact. These
checks read each row and keep any extra fields the browser can safely read.

## What it is responsible for

Check each row while keeping extra fields that the browser can safely read as JSON.

## Main files

[Model usage](model-usage.ts) checks a single choice, the list of choices
for a provider and the list of assistants visible to the caller.

## How it connects

The web model table runs these checks on two replies, then compares the results with the
grants.

The [table store](../../../../../apps/web/state/models/providers/table/README.md)
checks the replies before comparing them with grants. [Provider events](../../../../events/models/providers/README.md)
name the allowed targets and states. [Protocol JSON](../../../json/README.md) checks extra fields.

### Business logic

```mermaid
flowchart TD
  decision{"Is one assistant the target?"} -->|Yes| yesPath["Row names that assistant"]
  decision -->|No| noPath["Row names the silo"]
```

- Each saved choice names either one assistant or the silo as its target.
- The assistant list covers only those the caller is allowed to see.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/usage/test` at the root.
