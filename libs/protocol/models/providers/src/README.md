# Provider reply checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Provider replies](../README.md) › Provider reply checks

**Managing model providers**

Request a provider change → **Check settings and refusal reasons** → Show the outcome on screen

Saving a provider key and proving that its connection works are separate events. This folder
checks the replies that let an administrator tell them apart. It also reads model lists,
change receipts and the reasons an operation failed.

## What it is responsible for

Check the fields a screen uses. The server still checks who may read or change a connection.

## Main files

- [Settings](settings.ts) names each action and distinguishes saved keys from checked connections.
- [Registry](registry.ts) checks connections, model lists and change receipts.
- [Refusals](refusals.ts) checks why an operation failed.
- [Refusal type](refusals.types.ts) describes a failed choice of model.

## How it connects

Web uses the checked fields on its provider screens, while Server decides who may read or
change a connection.

[Web](../../../../../apps/web/state/models/providers/README.md) parses the replies.
[Provider events](../../../../events/models/providers/README.md) name the services,
targets and states. [Receipts](../../../record/receipts/README.md) check the saved status.
[Model usage](../../usage/README.md) checks bindings and assistant names separately.

### Business logic

```mermaid
flowchart TD
  decision{"Has the saved connection been checked?"} -->|Yes| yesPath["Show the check result"]
  decision -->|No| noPath["Show it as saved but unchecked"]
```

- A saved key and a checked connection are reported as different states.
- Failed operations carry a reason that the screen can use.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/providers/test` at the root.
