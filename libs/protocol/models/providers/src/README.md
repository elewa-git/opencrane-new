# Provider reply checks

An administrator needs both the saved settings and the reason a change failed.

## What it is responsible for

Check the fields a screen uses. The server still checks who may read or change a connection.

## Main files

- [Registry](registry.ts) checks connections, model lists and change receipts.
- [Usage](model-usage.ts) checks saved choices and assistant names.
- [Refusals](refusals.ts) checks why an operation failed.
- [Refusal type](refusals.types.ts) describes a failed choice of model.

## How it connects

[Web](../../../../../apps/web/state/models/providers/README.md) parses the replies.
[Protocol JSON](../../../json/README.md) checks additional fields.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/providers/test` at the root.
